/** A problem to show as it is, rather than as DuckDB's own message. */
export class OpenError extends Error {}

/** The query engine itself didn't load, so trying again may work. */
export class EngineError extends OpenError {}

export const ENGINE_FAILED = 'The query engine didn’t download. Check your connection and try again.';

/**
 * Downloads one of the engine's files and waits for all of it, so a failed
 * download is noticed here. When DuckDB's own download fails, its worker never
 * answers. DuckDB then reads the same file from the browser's cache.
 */
export async function fetchEngine(url: string, get: typeof fetch = fetch): Promise<void> {
  try {
    const response = await get(url);
    if (!response.ok) throw new Error(`${response.status} for ${url}`);
    await response.blob();
  } catch (error) {
    throw new EngineError(ENGINE_FAILED, { cause: error });
  }
}
