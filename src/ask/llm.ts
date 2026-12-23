/**
 * The small language model, run by llama.cpp compiled to WebAssembly
 * (@wllama/wllama) in a worker of its own. Loaded only once someone chooses to
 * use a model. It has no tools and no network: text in, one line of JSON out.
 */
import type { Wllama } from '@wllama/wllama';
import type { ChatMessage } from './wire';

export interface Speed {
  /** Tokens read and written, and how long each took. */
  promptTokens: number;
  promptMs: number;
  outTokens: number;
  outMs: number;
}

export class LocalModel {
  private constructor(
    private readonly engine: Wllama,
    /** Whether the graphics card does the work. Without one it is slower. */
    readonly gpu: boolean,
    readonly loadMs: number,
  ) {}

  last?: Speed;

  static async load(file: Blob): Promise<LocalModel> {
    const [{ Wllama, LoggerWithoutDebug }, { default: wasm }] = await Promise.all([
      import('@wllama/wllama'),
      import('@wllama/wllama/esm/wasm/wllama.wasm?url'),
    ]);
    const adapter = await (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter().catch(() => null);
    const start = performance.now();
    const attempt = async (gpu: boolean) => {
      const engine = new Wllama({ default: new URL(wasm, document.baseURI).href }, { logger: LoggerWithoutDebug, suppressNativeLog: true });
      // Its fallback build would come from a CDN, which this page never contacts.
      engine.setCompat(null);
      await engine.loadModel([file], { n_ctx: 4096, n_parallel: 1, ...(gpu ? {} : { n_gpu_layers: 0 }) });
      return new LocalModel(engine, gpu, performance.now() - start);
    };
    if (!adapter) return attempt(false);
    // A graphics card that can't take the model is no reason to give up.
    return attempt(true).catch(() => attempt(false));
  }

  async complete(messages: ChatMessage[], grammar: string, signal?: AbortSignal): Promise<string> {
    const reply = await this.engine.createChatCompletion({
      messages,
      grammar,
      // Always the likeliest answer, so the same question gives the same plan.
      temperature: 0,
      max_tokens: 400,
      cache_prompt: true,
      chat_template_kwargs: { enable_thinking: false },
      ...(signal ? { abortSignal: signal } : {}),
    });
    const t = (reply as { timings?: Record<string, number> }).timings;
    if (t) this.last = { promptTokens: t.prompt_n ?? 0, promptMs: t.prompt_ms ?? 0, outTokens: t.predicted_n ?? 0, outMs: t.predicted_ms ?? 0 };
    return reply.choices[0]?.message.content ?? '';
  }

  /** Has the model read these messages, so a question that starts the same way is answered sooner. */
  async warm(messages: ChatMessage[]): Promise<void> {
    await this.engine.createChatCompletion({
      messages,
      temperature: 0,
      max_tokens: 1,
      cache_prompt: true,
      chat_template_kwargs: { enable_thinking: false },
    });
  }

  close(): Promise<void> {
    return this.engine.exit();
  }
}
