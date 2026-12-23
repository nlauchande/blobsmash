/**
 * What a single value looks like: a date in some form, a number written some way, an email…
 * The regular expressions are kept to what DuckDB (RE2) also understands where SQL needs them.
 */

export const tokens = (name: string): string[] =>
  name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/#/g, ' no ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z\d?]+/)
    .filter(Boolean);

// ── Blank-like values ────────────────────────────────────────────────────────

/** Nobody means anything by these except "nothing here". */
export const BLANK_SURE = ['n/a', '#n/a', 'n.a.', 'n.a', 'n/a.', 'nan', 'null', '(null)', '<null>', '#null!', '-', '--', '---', '–', '—', '(blank)', '(empty)', '0000-00-00'];
/** Usually nothing, but can be a real answer in a column of words. */
export const BLANK_MAYBE = ['na', 'none', 'nil', 'unknown', '?', '??', 'tbd', 'tba', 'not available', 'not applicable', 'missing', '.', 'x'];

const SURE = new Set(BLANK_SURE);
const MAYBE = new Set(BLANK_MAYBE);
export const isBlankLike = (v: string) => SURE.has(v.toLowerCase()) || MAYBE.has(v.toLowerCase());

// ── Dates ────────────────────────────────────────────────────────────────────

const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const TIME = '([T ]+\\d{1,2}:\\d{2}(:\\d{2}(\\.\\d+)?)?( ?[ap]\\.?m\\.?)?( ?(Z|UTC|[+-]\\d{2}:?\\d{2}))?)?';
const WEEKDAY = '((mon|tue|wed|thu|fri|sat|sun)[a-z]*,? +)?';

/** Every way of writing a date that is recognised. `y`, `m`, `d` are regex group numbers. */
export const DATE_FORMS = {
  iso: { re: `^(\\d{4})-(\\d{2})-(\\d{2})${TIME}$`, y: 1, m: 2, d: 3, time: 4, like: '2025-01-31' },
  ymd: { re: `^(\\d{4})[/.-](\\d{1,2})[/.-](\\d{1,2})${TIME}$`, y: 1, m: 2, d: 3, time: 4, like: '2025/01/31' },
  dmon: { re: `^${WEEKDAY}(\\d{1,2})(st|nd|rd|th)?[ -]+(of )?${MON}[ ,-]+(\\d{4})$`, y: 7, mon: 6, d: 3, like: '31 Jan 2025' },
  mond: { re: `^${WEEKDAY}${MON} +(\\d{1,2})(st|nd|rd|th)?,? +(\\d{4})$`, y: 6, mon: 3, d: 4, like: 'January 31, 2025' },
  dmonyy: { re: `^(\\d{1,2})[ -]+${MON}[ -]+'?(\\d{2})$`, yy: 3, mon: 2, d: 1, like: '31-Jan-25' },
} as const;

/** Dates of three numbers, where only the numbers can tell day from month. */
export const SEPARATORS = ['/', '.', '-'] as const;
export type Separator = (typeof SEPARATORS)[number];
export const numericDate = (sep: Separator, years: 2 | 4) => `^(\\d{1,2})[${sep === '-' ? '-' : sep}](\\d{1,2})[${sep === '-' ? '-' : sep}](\\d{${years}})${TIME}$`;

export type DateForm = keyof typeof DATE_FORMS | `num${Separator}` | `yy${Separator}`;

const compiled = Object.entries(DATE_FORMS).map(([form, f]) => [form as DateForm, new RegExp(f.re, 'i')] as const);
const numeric = SEPARATORS.flatMap((sep) => [
  [`num${sep}` as DateForm, new RegExp(numericDate(sep, 4), 'i')] as const,
  [`yy${sep}` as DateForm, new RegExp(numericDate(sep, 2), 'i')] as const,
]);

/** Which date form a value has, if it could be a real date. */
export function dateForm(v: string): DateForm | undefined {
  if (v.length < 6 || v.length > 40 || !/\d/.test(v)) return undefined;
  for (const [form, re] of compiled) {
    const m = re.exec(v);
    if (!m) continue;
    if (form === 'iso' || form === 'ymd') return Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1 && Number(m[3]) <= 31 ? form : undefined;
    return form;
  }
  for (const [form, re] of numeric) {
    const m = re.exec(v);
    if (!m) continue;
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a >= 1 && b >= 1 && a <= 31 && b <= 31 && (a <= 12 || b <= 12)) return form;
  }
  return undefined;
}

// ── Numbers ──────────────────────────────────────────────────────────────────

const CODE = 'ZAR|USD|EUR|GBP|MZN|KES|NGN|BWP|NAD|INR|JPY|CHF|AUD|CAD|SEK|NOK|DKK|PLN|BRL|CNY';
export const CURRENCY = `US\\$|R\\$|[$€£¥₹]|${CODE}|Rs\\.?|kr\\.?|MT|R|zł`;
/** Spaces people use between thousands: normal, no-break, thin and narrow no-break. */
const GAP = ' \\x{00A0}\\x{2009}\\x{202F}';
const jsRe = (re: string) => new RegExp(re.replace(/\\x\{([0-9A-F]{4})\}/g, '\\u$1'), 'i');
/** Groups: 1 "(", 2 sign, 3 currency, 4 sign, 5 the digits, 6 currency, 7 trailing minus, 8 ")". */
export const NUMBER_RE = `^(\\()?[${GAP}]*([-+])?[${GAP}]*(${CURRENCY})?[${GAP}]*(-)?[${GAP}]*(\\d[\\d.,'’${GAP}]*\\d|\\d)[${GAP}]*(${CURRENCY})?[${GAP}]*(-)?(\\))?$`;
const NUMBER_JS = jsRe(NUMBER_RE);
const DIGITS_OK = jsRe(`^(\\d+|\\d{1,3}([.,'’${GAP}]\\d{3})+)([.,]\\d+)?$`);

export interface NumberLook {
  /** Already a plain number: 1234.5 */
  plain: boolean;
  currency?: string;
  digits: string;
}

export function numberLook(v: string): NumberLook | undefined {
  if (/^-?\d+(\.\d+)?$/.test(v)) return { plain: true, digits: v.replace('-', '') };
  if (/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(v) || /^-?\.\d+$/.test(v)) return { plain: true, digits: v };
  const m = NUMBER_JS.exec(v);
  if (!m || !DIGITS_OK.test(m[5]!) || (m[1] === undefined) !== (m[8] === undefined)) return undefined;
  return { plain: false, currency: m[3] ?? m[6], digits: m[5]! };
}

// ── The rest ─────────────────────────────────────────────────────────────────

export const isEmail = (v: string) => /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i.test(v);

export function isPhone(v: string): boolean {
  if (!/^(\+|00)?[\d\s().\-/]{7,22}$/.test(v) || dateForm(v)) return false;
  const digits = v.replace(/\D/g, '').length;
  return digits >= 7 && digits <= 15 && (/^(\+|0|\()/.test(v) || /\d[\s.\-/]\d/.test(v)) && !/^\d+\.\d+$/.test(v) && !/^0+\d{0,5}$/.test(v);
}

export const isUuid = (v: string) => /^[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}$/i.test(v);
/** One word mixing letters and digits, or digits with a leading zero or hash: C-1003, INV2025001, 000123, #1001. */
export const isCode = (v: string) => /^[#A-Z\d][A-Z\d_\-/.]{1,40}$/i.test(v) && /\d/.test(v) && (/[A-Z#]/i.test(v) || /^0\d/.test(v)) && !dateForm(v);

const YES_NO = new Set(['yes', 'no', 'y', 'n', 'true', 'false', 'ja', 'nein', 'sim', 'nao', 'não', 'oui', 'non', 'si', 'sí']);
export const isYesNo = (v: string) => YES_NO.has(v.toLowerCase());

const ISO2 =
  'AF AX AL DZ AS AD AO AI AQ AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BQ BA BW BR IO BN BG BF BI CV KH CM CA KY CF TD CL CN CX CC CO KM CG CD CK CR CI HR CU CW CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FK FO FJ FI FR GF PF TF GA GM GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT VA HN HK HU IS IN ID IR IQ IE IM IL IT JM JP JE JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG NU NF MK MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA RE RO RU RW BL SH KN LC MF PM VC WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA GS SS ES LK SD SR SJ SE CH SY TW TJ TZ TH TL TG TK TO TT TN TR TM TC TV UG UA AE GB US UM UY UZ VU VE VN VG VI WF EH YE ZM ZW'.split(' ');
const fold = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.’']/g, '').replace(/[\s_-]+/g, ' ').trim();
let countries: Map<string, string> | undefined;
/** The country a value names (its two-letter code), by English name, common short name or code. */
export function countryOf(v: string): string | undefined {
  if (!countries) {
    countries = new Map();
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    for (const code of ISO2) countries.set(fold(names.of(code) ?? code).replace(/&/g, 'and'), code);
    const more = { US: ['usa', 'united states of america', 'us'], GB: ['uk', 'great britain', 'england', 'scotland', 'wales'], AE: ['uae'], ZA: ['rsa'], NL: ['holland', 'the netherlands'], CI: ['ivory coast'], CZ: ['czech republic'], SZ: ['swaziland'], TR: ['turkey'], CD: ['drc', 'dr congo'], MM: ['burma'], KR: ['korea', 'south korea'], RU: ['russian federation'] };
    for (const [code, list] of Object.entries(more)) for (const name of list) countries.set(name, code);
  }
  if (/^[A-Z]{2}$/.test(v)) return ISO2.includes(v) ? v : v === 'UK' ? 'GB' : undefined;
  return v.length < 2 || v.length > 50 ? undefined : countries.get(fold(v).replace(/&/g, 'and'));
}
export const foldCountry = fold;
