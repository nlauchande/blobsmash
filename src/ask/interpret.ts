/**
 * From a question to a plan: find what the question says, ask the model, check
 * its reply, ask once more if that reply can't be used or left something out,
 * then match its values to the file. The page and the eval both run this.
 */
import { beyond, findMentions } from './mentions';
import { fitWords, linkValues, type ValuesOf } from './link';
import { planProblems, type Plan } from './plan';
import { buildGrammar, buildMessages, fillIn, readPlan, unused, type AskColumn, type ChatMessage, type Reading } from './wire';

export type Interpreted =
  | {
      kind: 'plan';
      plan: Plan;
      /** The model's own plan, before our code filled in or matched anything. */
      asRead: Plan;
      /** What was changed to fit the file, in plain sentences. */
      notes: string[];
      /** Dates, numbers and values in the question that the plan doesn't use. */
      unused: string[];
    }
  /** `byRule`: the question's own words say so, and the model wasn't asked. */
  | { kind: 'cannot'; byRule?: true }
  | { kind: 'unreadable'; why: string };

export interface Tools {
  /** One reply from the model, held to the grammar. */
  complete(messages: ChatMessage[], grammar: string): Promise<string>;
  valuesOf: ValuesOf;
}

/** 2026-03-31 as "31 March 2026", which can't be read two ways. */
const longDate = (day: string) =>
  new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export async function interpret(question: string, columns: AskColumn[], today: string, tools: Tools): Promise<Interpreted> {
  if (beyond(question, columns.map((c) => c.name))) return { kind: 'cannot', byRule: true };
  const found = findMentions(question, today);
  const mentions = { ...found, fits: await fitWords(found.spans, columns, tools.valuesOf, [...found.dates, ...found.numbers].map((m) => m.text), found.named) };
  const messages = buildMessages(question, columns);
  const grammar = buildGrammar(columns, mentions);
  const read = (reply: string): Reading => {
    const reading = readPlan(reply, columns, mentions);
    if (reading.kind !== 'plan') return reading;
    const problems = planProblems(reading.plan, columns);
    return problems.length > 0 ? { kind: 'unreadable', why: problems.join(' ') } : reading;
  };
  const missed = (r: Reading) => {
    if (r.kind !== 'plan') return [];
    const full = fillIn(r.plan, r.dates, columns, mentions);
    return unused(full.plan, full.dates, mentions);
  };

  const first = await tools.complete(messages, grammar);
  let reading = read(first);
  const left = missed(reading);
  if (reading.kind === 'unreadable' || left.length > 0) {
    const why = reading.kind === 'unreadable' ? reading.why : `That leaves out ${left.map((t) => `"${t}"`).join(' and ')}.`;
    const second = read(
      await tools.complete(
        [...messages, { role: 'assistant', content: first }, { role: 'user', content: `${why} Write the corrected JSON.` }],
        grammar,
      ),
    );
    // Keep the first try unless the second is a usable plan that leaves less out.
    if (second.kind === 'plan' && (reading.kind === 'unreadable' || missed(second).length < left.length)) reading = second;
  }
  if (reading.kind !== 'plan') return reading;
  const full = fillIn(reading.plan, reading.dates, columns, mentions);
  const { plan, notes } = await linkValues(full.plan, columns, tools.valuesOf);
  const days = full.dates
    .filter((d) => !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(d.text))
    .map((d) => `Read “${d.text}” as ${d.from === d.to ? longDate(d.from) : `${longDate(d.from)} to ${longDate(d.to)}`}.`);
  return { kind: 'plan', plan, asRead: reading.plan, notes: [...full.notes, ...days, ...notes], unused: missed(reading) };
}
