const PLAIN = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * One column's numbers, as shown on the page. A column with a decimal value holds amounts: they get
 * separators, and as many decimals as the longest one. Whole numbers may be years or account numbers, so a
 * column of those stays as it is. Works on the digits as text, so nothing is rounded.
 */
export function showNumbers(values: string[], locale?: string): string[] {
  const parts = values.map((value) => PLAIN.exec(value));
  if (!parts.some((part) => /[1-9]/.test(part?.[3] ?? ''))) return values;
  const format = new Intl.NumberFormat(locale);
  const point = new Intl.NumberFormat(locale, { minimumFractionDigits: 1 }).formatToParts(0).find((p) => p.type === 'decimal')!.value;
  const digits = Array.from({ length: 10 }, (_, digit) => format.format(digit));
  const decimals = Math.max(...parts.map((part) => part?.[3]?.length ?? 0));
  return values.map((value, i) => {
    const part = parts[i];
    if (!part) return value;
    const [, minus, whole, fraction = ''] = part;
    const shown = [...fraction.padEnd(decimals, '0')].map((digit) => digits[Number(digit)]).join('');
    return `${minus ? '−' : ''}${format.format(BigInt(whole!))}${point}${shown}`;
  });
}
