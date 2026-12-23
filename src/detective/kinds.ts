/** What a column holds, judged from its values first and its name second, with the reason in words. */
import { countryOf, dateForm, isBlankLike, isCode, isEmail, isPhone, isUuid, isYesNo, numberLook, tokens } from './values';

export type Kind = 'id' | 'date' | 'money' | 'number' | 'email' | 'phone' | 'country' | 'category' | 'name' | 'yes/no' | 'text' | 'empty';

export interface ColumnSample {
  rows: number;
  /** Rows with something other than spaces in them. */
  filled: number;
  distinct: number;
  /** Distinct values, trimmed, and how many rows have each: the most common, and a spread of the rest. */
  values: { v: string; n: number }[];
}

export interface Judged {
  kind: Kind;
  why: string;
}

const has = (list: string[], words: string) => list.some((t) => new RegExp(`^(${words})s?$`).test(t));

const ID_WORDS = 'id|ids|no|nr|num|number|code|ref|reference|key|sku|uuid|guid|barcode|ean|isbn|serial|zip|postcode|postal|identifier';
/** Things that have records of their own, so a bare "customer" or "order" column usually points at one. */
export const ENTITY_WORDS = 'customer|client|cust|patient|student|learner|member|account|order|invoice|product|item|supplier|vendor|employee|staff|user|ticket|warehouse|store|branch|doctor|teacher|project|booking|payment|shipment|station|asset|policy|parent|contact|cliente|pedido|fatura|produto';
const MONEY_WORDS =
  'price|amount|total|subtotal|cost|fee|salary|wage|pay|balance|value|vat|tax|net|gross|spent|revenue|budget|freight|mrr|arr|discount|premium|rent|income|profit|debit|credit|refund|deposit|turnover|sales|valor|preco|montant|betrag';
const NAME_WORDS = 'name|surname|firstname|lastname|fullname|forename|contact|manager|person|company|firm|owner|author|nome|employee|agent|teacher|doctor';
const TEXT_WORDS = 'note|comment|description|remark|message|detail|summary|address|title|reason|feedback|text|memo|body';
const CATEGORY_WORDS = 'category|type|status|state|city|town|region|province|group|class|department|dept|gender|sex|size|colour|color|method|plan|priority|source|channel|level|grade|industry|segment|tag|currency|language|brand|event|carrier|subject';
const MEASURE_WORDS = 'qty|quantity|count|weight|kg|g|height|width|length|age|score|mark|rating|temp|temperature|humidity|minute|hour|day|percent|pct|rate|stock|distance|km|m|level|units?|speed|volume|duration|elevation|installment|points?';

const pct = (x: number) => `${x >= 0.995 ? (x === 1 ? 'all' : 'nearly all') : `${Math.floor(x * 100)}%`}`;
const ofValues = (x: number) => (x === 1 ? 'every value' : x >= 0.995 ? 'nearly every value' : `${pct(x)} of the values`);

export function judgeColumn(name: string, s: ColumnSample): Judged {
  const words = tokens(name);
  const real = s.values.filter(({ v }) => !isBlankLike(v));
  const pool = real.length ? real : [];
  const total = pool.reduce((sum, x) => sum + x.n, 0);
  if (!total) return { kind: 'empty', why: s.filled ? 'it only holds blank-like values such as “N/A”' : 'it has no values' };
  const share = (test: (v: string) => unknown) => pool.reduce((sum, x) => sum + (test(x.v) ? x.n : 0), 0) / total;
  const distinct = Math.max(1, s.distinct - (s.values.length - real.length));
  const filled = Math.max(1, s.filled - s.values.reduce((sum, x) => sum + (isBlankLike(x.v) ? x.n : 0), 0));
  const unique = distinct / filled;
  const called = `the name says “${name}”`;

  const email = share(isEmail);
  if (email >= 0.8) return { kind: 'email', why: `${ofValues(email)} ${email === 1 ? 'is an email address' : 'are email addresses'}` };

  const date = share((v) => dateForm(v));
  if (date >= 0.8) return { kind: 'date', why: `${ofValues(date)} can be read as a date` };
  if (has(words, 'date|dob|datum|fecha') && share((v) => /^(19|20)\d{6}$/.test(v)) >= 0.8) return { kind: 'date', why: `${called} and the values look like 20250131` };

  const yes = share(isYesNo);
  if (yes >= 0.95 && distinct <= 6) return { kind: 'yes/no', why: 'it only holds yes/no answers' };
  if (distinct <= 2 && pool.every(({ v }) => v === '0' || v === '1') && filled > 4) return { kind: 'yes/no', why: 'it only holds 0 and 1' };

  const uuid = share(isUuid);
  if (uuid >= 0.9) return { kind: 'id', why: 'the values are long unique codes' };

  const idName = has(words, ID_WORDS) || (words.length <= 2 && has(words.slice(-1), ENTITY_WORDS));
  const number = share((v) => numberLook(v));
  const phoneName = has(words, 'phone|tel|telephone|mobile|cell|fax|whatsapp|telefone|celular|telemovel');
  const phone = share(isPhone);
  if (phoneName && phone + share((v) => /^\d{7,15}$/.test(v)) >= 0.6) return { kind: 'phone', why: `${called} and the values are shaped like phone numbers` };
  if (phone >= 0.85 && number < 0.8 && !idName) return { kind: 'phone', why: `${ofValues(phone)} ${phone === 1 ? 'is' : 'are'} shaped like a phone number` };

  // R101 and MT5 are rooms and models as often as rand and meticais, so only a money name makes them amounts.
  const stuck = share((v) => /^[a-z]+\d+$/i.test(v)) >= 0.8 && !has(words, MONEY_WORDS);
  if (number >= 0.8 && !stuck) {
    const whole = share((v) => /^\d+$/.test(v));
    const zeros = share((v) => /^0\d/.test(v));
    if (zeros > 0.02 && whole > 0.95) return { kind: 'id', why: 'the numbers have leading zeros, which only codes do' };
    const currency = share((v) => numberLook(v)?.currency);
    const cents = share((v) => /[.,]\d\d\D*$/.test(v));
    if (whole > 0.95 && idName && !(has(words, MONEY_WORDS) && !has(words, 'id|code|ref|reference|key'))) {
      const measured = has(words, MEASURE_WORDS) || has(words, 'of');
      if (!measured || has(words, 'id|code|ref|key')) return { kind: 'id', why: `${called}${unique > 0.99 ? ' and no value repeats' : ' and the values are whole numbers'}` };
    }
    if (currency >= 0.05) return { kind: 'money', why: `${ofValues(currency)} ${currency >= 0.995 ? 'carries' : 'carry'} a currency sign` };
    const measure = has(words, MEASURE_WORDS);
    if (has(words, MONEY_WORDS) && !(measure && whole > 0.95) && !(whole > 0.99 && has(words, 'order|item|visit|count'))) return { kind: 'money', why: `${called} and the values are numbers` };
    if (!measure && cents >= 0.95 && whole < 0.05 && distinct > 5) return { kind: 'money', why: 'every number has exactly two decimals' };
    if (whole === 1 && pool.every(({ v }) => v.length >= 10)) return { kind: 'id', why: 'the values are very long whole numbers' };
    return { kind: 'number', why: `${ofValues(number)} ${number === 1 ? 'is a number' : 'are numbers'}` };
  }

  const country = share(countryOf);
  const isCountryName = has(words, 'country|nation|nationality|pais');
  if (country >= (isCountryName ? 0.6 : 0.9)) {
    const codes = share((v) => v.length <= 3);
    if (isCountryName || (codes < 0.5 && !has(words, NAME_WORDS)) || (distinct >= 4 && country === 1 && !has(words, 'state|size|province|region')))
      return { kind: 'country', why: `${ofValues(country)} ${country === 1 ? 'is a country' : 'are countries'}` };
  }

  const code = share(isCode);
  if (code >= 0.8 && (idName || unique > 0.5 || distinct > 12)) return { kind: 'id', why: unique > 0.99 ? 'the values are codes and none repeats' : 'the values are codes, not words' };
  const tight = share((v) => !/\s/.test(v) && v.length <= 24);
  if (idName && !has(words, NAME_WORDS) && tight >= 0.95 && !has(words, CATEGORY_WORDS)) return { kind: 'id', why: `${called} and the values are single words or codes` };

  if (unique > 0.99 && filled >= 5 && share((v) => /^[A-Z\d]{2,6}$/.test(v)) === 1) return { kind: 'id', why: 'the values are short codes and none repeats' };

  const spaces = pool.reduce((sum, x) => sum + (x.v.split(/\s+/).length - 1) * x.n, 0) / total;
  const length = pool.reduce((sum, x) => sum + x.v.length * x.n, 0) / total;
  const letters = share((v) => /^[\p{L}][\p{L}\d .,'’&()/-]*$/u.test(v));
  const thing = has(words, 'product|item|article|service|event|file|course|category|status');
  if (has(words, NAME_WORDS) && !thing && letters >= 0.8 && length < 45 && !has(words, 'title|email')) return { kind: 'name', why: `${called} and the values are short names` };
  if (has(words, TEXT_WORDS) || thing && unique > 0.5) {
    if (!(distinct <= 12 && unique < 0.1 && spaces < 1)) return { kind: 'text', why: `${called} and the values are written out in words` };
  }
  const sentences = spaces >= 2 && !has(words, CATEGORY_WORDS);
  const few = !sentences && distinct <= 60 && (unique <= 0.35 || (filled < 30 && unique <= 0.7) || (has(words, CATEGORY_WORDS) && length < 30));
  if (few && spaces < 3.5) return { kind: 'category', why: `only ${distinct} different ${distinct === 1 ? 'value' : 'values'} in ${filled.toLocaleString('en')} rows` };
  const twoNames = share((v) => /^\p{Lu}[\p{L}'’.-]+( (van|de|der|da|dos|von|la|le|\p{Lu}[\p{L}'’.-]*)){1,4}$/u.test(v));
  if (twoNames >= 0.9 && unique > 0.4 && spaces < 2.5 && !thing && !has(words, CATEGORY_WORDS)) return { kind: 'name', why: 'the values look like people’s names' };
  return { kind: 'text', why: spaces >= 2 ? 'the values are written out in words' : 'the values are words that rarely repeat' };
}

export const KIND_LABEL: Record<Kind, string> = {
  id: 'ID or code', date: 'Date', money: 'Money', number: 'Number', email: 'Email', phone: 'Phone', country: 'Country',
  category: 'Category', name: 'Name', 'yes/no': 'Yes/No', text: 'Free text', empty: 'Empty',
};
