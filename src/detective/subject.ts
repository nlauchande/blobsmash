/**
 * What a file is probably about, scored from its name, the thing its rows are numbered by, and
 * the mix of columns it has. The reasons that scored are the reasons shown.
 */
import type { Kind } from './kinds';
import { tokens } from './values';

export interface SubjectColumn {
  name: string;
  kind: Kind;
  /** Every row has its own value. */
  unique: boolean;
}

export interface SubjectGuess {
  /** Such as "customers"; undefined when nothing points clearly one way. */
  subject?: string;
  sure: boolean;
  why: string[];
}

/** Words that mean the same thing, under one name. Also used to tell which file a key points at. */
const ENTITIES: Record<string, string> = {
  customer: 'customer|client|cust|member|subscriber|buyer|shopper|guest|lead|account|acct|cliente|user|contact|tenant',
  order: 'order|purchase|sale|pedido',
  product: 'product|prod|item|article|sku|part|catalog|catalogue|merchandise|produto',
  payment: 'payment|receipt|charge|payout|remittance|pagamento',
  invoice: 'invoice|inv|bill|fatura',
  supplier: 'supplier|vendor|fornecedor',
  employee: 'employee|staff|personnel|worker|emp|headcount|payroll|doctor|teacher|nurse|agent|driver|funcionario',
  ticket: 'ticket|case|complaint|helpdesk|support',
  shipment: 'shipment|delivery|dispatch|parcel|consignment|waybill',
  booking: 'booking|appointment|reservation|appt|consultation',
  subscription: 'subscription|sub|membership',
  student: 'student|learner|pupil|enrolment|enrollment',
  patient: 'patient',
  place: 'place|branch|store|warehouse|office|depot|shop|outlet|site|location|wh',
  expense: 'expense|claim|reimbursement',
  event: 'event|log|visit|session|activity|checkin|click|login',
  survey: 'survey|response|questionnaire|poll|feedback',
  stock: 'stock|inventory',
  mark: 'mark|result|exam|assessment',
  reading: 'reading|sensor|measurement|meter|telemetry|observation',
  transaction: 'transaction|statement|bank|ledger|txn',
};
const ENTITY_OF = new Map(Object.entries(ENTITIES).flatMap(([e, words]) => words.split('|').map((w) => [w, e] as const)));

const single = (t: string) => (/(sses|xes|ches|shes)$/.test(t) ? t.slice(0, -2) : /ies$/.test(t) ? `${t.slice(0, -3)}y` : t.length > 3 && /[^s]s$/.test(t) ? t.slice(0, -1) : t);

const NOISE = /^(id|ids|no|nr|num|number|code|ref|reference|key|uuid|guid|the|of|a|by|for|to|from|new|old|copy|final|export|exported|list|data|dataset|file|table|sheet|report|master|v|q|\d+|v\d+|csv|xlsx|backup|all|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|name|full|primary|legal|address|unified|term\d*)$/;

/** The things a name mentions, in order: "cust_ref" → ["customer"], "from_warehouse" → ["place"]. */
export function thingsIn(name: string): string[] {
  return [...new Set(tokens(name).map(single).filter((t) => !NOISE.test(t)).map((t) => ENTITY_OF.get(t) ?? t))];
}
export const isEntity = (thing: string) => thing in ENTITIES;

/** A file's name without folders and extension; for a workbook, its sheet's name unless that says nothing ("Sheet1"). */
function baseName(path: string): string {
  const [file, sheet] = path.split(' › ');
  if (sheet && !/^(sheet|blad|tabelle|folha|planilha|hoja|feuil)\s*\d*$/i.test(sheet.trim())) return sheet;
  return file!.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
}

/** The thing a file's name says it lists: "orders_export (2).csv" → "order". */
export function thingOfFile(path: string): string | undefined {
  const things = thingsIn(baseName(path));
  return things.filter(isEntity).at(-1) ?? things.at(-1);
}

interface Rule {
  subject: string;
  entity?: string;
  /** Column features: a pattern on the column's name (words joined by spaces), its kind, points and how to say it. */
  marks: { re?: RegExp; kind?: Kind[]; points: number; say: string }[];
}

const RULES: Rule[] = [
  { subject: 'customers', entity: 'customer', marks: [
    { kind: ['email'], points: 1.2, say: 'email addresses' },
    { kind: ['phone'], points: 0.8, say: 'phone numbers' },
    { kind: ['name'], points: 0.8, say: 'names' },
    { re: /sign ?up|joined|registered|subscribed|last login|marketing|newsletter|loyalty/, points: 1, say: 'sign-up details' },
  ] },
  { subject: 'orders', entity: 'order', marks: [
    { re: /\border(ed)? (date|time|day|on|at)\b|date ordered|purchase/, kind: ['date'], points: 1.5, say: 'an order date' },
    { re: /ship|deliver|fulfil/, points: 1, say: 'delivery details' },
    { re: /^status$|order status/, kind: ['category'], points: 0.5, say: 'a status' },
    { re: /total|amount/, kind: ['money'], points: 0.6, say: 'a total' },
    { re: /customer|client|cust\b/, kind: ['id', 'name', 'email'], points: 0.8, say: 'who ordered' },
  ] },
  { subject: 'order lines', marks: [
    { re: /qty|quantity|units/, kind: ['number'], points: 1.4, say: 'a quantity' },
    { re: /price|amount|value/, kind: ['money'], points: 0.8, say: 'a price' },
  ] },
  { subject: 'products', entity: 'product', marks: [
    { re: /product|item|title|description/, kind: ['text', 'name'], points: 1, say: 'product names or descriptions' },
    { re: /price|cost/, kind: ['money'], points: 1, say: 'a price' },
    { re: /category|brand|colou?r|size|weight|vendor|supplier/, points: 0.6, say: 'product details' },
    { re: /discontinued|in stock|published/, points: 0.6, say: 'whether it is for sale' },
  ] },
  { subject: 'payments', entity: 'payment', marks: [
    { re: /\bpaid (on|date|at)\b|payment date|date paid/, kind: ['date'], points: 1.5, say: 'a payment date' },
    { re: /method|tender|payment type|\bcard\b|paid by/, kind: ['category'], points: 1, say: 'how it was paid' },
    { re: /amount|paid|value/, kind: ['money'], points: 0.8, say: 'an amount' },
    { re: /refund/, points: 0.8, say: 'refunds' },
    { re: /receipt/, points: 1, say: 'receipt numbers' },
  ] },
  { subject: 'invoices', entity: 'invoice', marks: [
    { re: /due/, kind: ['date'], points: 1.5, say: 'a due date' },
    { re: /\bvat\b|\btax\b|\bnet\b|gross/, kind: ['money'], points: 1, say: 'tax or net amounts' },
    { re: /invoice date|date issued|issued/, kind: ['date'], points: 1.5, say: 'an invoice date' },
    { re: /total|amount/, kind: ['money'], points: 0.5, say: 'an amount' },
  ] },
  { subject: 'suppliers', entity: 'supplier', marks: [
    { re: /terms|lead time/, points: 1, say: 'payment terms' },
    { kind: ['email', 'phone'], points: 0.4, say: 'contact details' },
    { kind: ['name'], points: 0.6, say: 'company names' },
  ] },
  { subject: 'employees', entity: 'employee', marks: [
    { re: /salary|wage|pay grade|payroll/, points: 2, say: 'salaries' },
    { re: /job|position|role|title|speciality|specialty/, kind: ['category', 'text', 'name'], points: 1, say: 'job titles' },
    { re: /hire|start date|joined|employment|contract/, points: 1.2, say: 'when they were hired' },
    { re: /department|dept|manager|cost (center|centre)/, points: 1, say: 'departments' },
    { kind: ['name'], points: 0.6, say: 'names' },
  ] },
  { subject: 'support tickets', entity: 'ticket', marks: [
    { re: /priority|severity|urgency/, points: 1.5, say: 'a priority' },
    { re: /subject|summary|issue|problem/, kind: ['text'], points: 1, say: 'what the problem was' },
    { re: /opened|closed|resolved|requested/, kind: ['date'], points: 0.8, say: 'when it was opened' },
    { re: /status|channel|assignee|agent/, points: 0.5, say: 'a status or channel' },
  ] },
  { subject: 'bank transactions', entity: 'transaction', marks: [
    { re: /balance/, kind: ['money'], points: 2, say: 'a running balance' },
    { re: /description|narrative|payee|details|reference/, kind: ['text'], points: 0.8, say: 'a description' },
    { re: /amount|debit|credit/, kind: ['money'], points: 0.8, say: 'amounts' },
  ] },
  { subject: 'shipments', entity: 'shipment', marks: [
    { re: /tracking|waybill/, points: 2, say: 'tracking numbers' },
    { re: /carrier|courier/, points: 1.5, say: 'a carrier' },
    { re: /dispatched|delivered|shipped|\beta\b/, kind: ['date'], points: 1, say: 'dispatch dates' },
    { re: /weight/, kind: ['number'], points: 0.6, say: 'weights' },
  ] },
  { subject: 'bookings', entity: 'booking', marks: [
    { re: /appointment|booking|check ?(in|out)|slot/, kind: ['date'], points: 1.5, say: 'an appointment date' },
    { re: /room|doctor|practitioner/, points: 0.8, say: 'who or what was booked' },
    { re: /status/, kind: ['category'], points: 0.4, say: 'a status' },
  ] },
  { subject: 'subscriptions', entity: 'subscription', marks: [
    { re: /renew|period|trial/, points: 1.3, say: 'renewal dates' },
    { re: /plan|tier/, points: 1.3, say: 'plans' },
    { re: /mrr|arr/, kind: ['money'], points: 1.5, say: 'recurring revenue' },
  ] },
  { subject: 'expenses', entity: 'expense', marks: [
    { re: /reimburs|claim/, points: 1.5, say: 'whether it was paid back' },
    { re: /category|expense type|merchant/, points: 0.6, say: 'a category' },
    { re: /employee|paid by/, points: 0.6, say: 'who spent it' },
    { re: /amount|cost/, kind: ['money'], points: 0.6, say: 'amounts' },
  ] },
  { subject: 'stock', entity: 'stock', marks: [
    { re: /on hand|in stock|stock|available|quantity|qty/, kind: ['number'], points: 1.6, say: 'how many are left' },
    { re: /reorder|minimum|min level/, points: 1.6, say: 'reorder levels' },
    { re: /warehouse|location|bin|shelf/, points: 1, say: 'where they are kept' },
  ] },
  { subject: 'students', entity: 'student', marks: [
    { re: /grade|class|school|course/, kind: ['category', 'number'], points: 1, say: 'a grade or class' },
    { re: /parent|guardian/, points: 1.2, say: 'parents' },
    { kind: ['name'], points: 0.6, say: 'names' },
  ] },
  { subject: 'marks', entity: 'mark', marks: [
    { re: /mark|score|grade|result/, kind: ['number'], points: 1.4, say: 'marks' },
    { re: /subject|course|module|exam|test/, kind: ['category'], points: 1.2, say: 'a school subject' },
    { re: /student|learner|pupil/, points: 1.2, say: 'which student' },
  ] },
  { subject: 'patients', entity: 'patient', marks: [
    { re: /birth|dob/, kind: ['date'], points: 0.8, say: 'dates of birth' },
    { re: /medical|blood|allerg|diagnos|insurance/, points: 1.5, say: 'medical details' },
    { re: /gender|sex/, points: 0.4, say: 'gender' },
  ] },
  { subject: 'places', entity: 'place', marks: [
    { re: /address|street/, points: 1.4, say: 'addresses' },
    { re: /city|town|region/, points: 0.8, say: 'towns' },
    { re: /manager|phone|opening/, points: 0.4, say: 'who runs it' },
  ] },
  { subject: 'events', entity: 'event', marks: [
    { re: /\bevent\b|action|activity/, kind: ['category', 'text'], points: 1.2, say: 'what happened' },
    { re: /timestamp|time|date/, kind: ['date'], points: 0.8, say: 'when' },
    { re: /minutes|duration|seconds/, kind: ['number'], points: 0.8, say: 'how long' },
  ] },
  { subject: 'survey answers', entity: 'survey', marks: [
    { re: /\?|^q\d+\b/, points: 1.5, say: 'questions as column names' },
    { re: /score|rating|satisf|recommend/, points: 1, say: 'scores' },
    { re: /comment|feedback|anything else/, kind: ['text'], points: 0.8, say: 'comments' },
  ] },
  { subject: 'readings', entity: 'reading', marks: [
    { re: /temp|humidity|pressure|voltage|rainfall|wind|kwh/, kind: ['number'], points: 1.4, say: 'measurements' },
    { re: /station|sensor|device|meter/, points: 1, say: 'which device' },
    { re: /observed|recorded|timestamp|date|time/, kind: ['date'], points: 0.5, say: 'when' },
  ] },
];

export function judgeSubject(path: string, columns: SubjectColumn[]): SubjectGuess {
  const fileThings = thingsIn(baseName(path));
  const file = thingOfFile(path);
  const own = columns.find((c) => c.kind === 'id' && c.unique);
  const ownThing = own && thingsIn(own.name).filter(isEntity).at(-1);
  const flat = columns.map((c) => ({ ...c, flat: `${tokens(c.name).join(' ')}${/\?/.test(c.name) ? ' ?' : ''}` }));
  const lines = fileThings.includes('order') && /\b(item|line|detail)s?\b/.test(tokens(baseName(path)).join(' ')) || /\bline ?items?\b/.test(tokens(baseName(path)).join(' '));

  const scored = RULES.map((rule) => {
    let score = 0;
    const why: string[] = [];
    if (rule.entity && !(lines && (rule.entity === 'order' || rule.entity === 'product'))) {
      if (file === rule.entity) (score += 3), why.push(`${path.includes(' › ') ? 'it' : 'the file'} is called “${baseName(path)}”`);
      else if (fileThings.includes(rule.entity)) (score += 1.2), why.push(`${path.includes(' › ') ? 'it' : 'the file'} is called “${baseName(path)}”`);
      if (ownThing === rule.entity) (score += 2.5), why.push(`every row has its own “${own!.name}”`);
      // A file with someone else's numbers in it is about something else.
    }
    if (rule.subject === 'order lines') {
      if (lines) (score += 3.5), why.push(`${path.includes(' › ') ? 'it' : 'the file'} is called “${baseName(path)}”`);
      const refs = columns.filter((c) => c.kind === 'id' && !c.unique).map((c) => thingsIn(c.name));
      const [o, p] = [refs.some((t) => t.includes('order')), refs.some((t) => t.includes('product'))];
      if (o && p) (score += 2.5), why.push('it links orders to products');
    }
    const found: string[] = [];
    for (const mark of rule.marks) {
      const hit = flat.find((c) => (!mark.re || mark.re.test(c.flat)) && (!mark.kind || mark.kind.includes(c.kind)));
      if (hit) (score += mark.points), found.push(mark.say);
    }
    if (found.length) why.push(`it has ${list(found)}`);
    return { subject: rule.subject, score, why };
  }).sort((a, b) => b.score - a.score);

  const [first, second] = scored as [(typeof scored)[0], (typeof scored)[0]];
  if (first.score < 2.2 || first.score - second.score < 0.2) return { sure: false, why: ['neither its name nor its columns point clearly one way'] };
  return { subject: first.subject, sure: first.score >= 4 && first.score - second.score >= 1, why: first.why };
}

export function list(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}
