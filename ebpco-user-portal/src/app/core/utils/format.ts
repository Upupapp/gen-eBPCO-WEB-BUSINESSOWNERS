/**
 * The portal's one formatter for each kind of value (standards round,
 * 6 Dec 2026): empty values (EV-17), money (EV-23, ED-28), plurals (EV-22),
 * file sizes (EV-31, ED-38) and Philippine mobile numbers (EV-18, ED-09).
 * Dates live in manila-date.ts.
 */

/** What an empty value reads as on a screen. Papers have their own phrases ("Not on file"). */
export const EMPTY_VALUE = '—';

/** The value, trimmed, or "—" when there is none. */
export function orDash(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return EMPTY_VALUE;
  const text = String(value).trim();
  return text === '' ? EMPTY_VALUE : text;
}

/** Integer centavos as "₱1,234.00" (never "PHP 1,234.00"); "—" when there is no amount. */
export function pesos(centavos: number | null | undefined): string {
  if (centavos === null || centavos === undefined || !Number.isFinite(centavos)) return EMPTY_VALUE;
  const sign = centavos < 0 ? '-' : '';
  const amount = Math.abs(centavos) / 100;
  return `${sign}₱${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * A typed peso amount ("1,234.50", "₱ 1234.5") as integer centavos, or null
 * when it is not an amount with at most 2 decimals.
 */
export function parsePesos(text: string | null | undefined): number | null {
  const cleaned = (text ?? '').replace(/[₱,\s]/g, '').replace(/^PHP/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ''] = cleaned.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** A date or an amount inside running text, kept on one line: its spaces become no-break spaces. */
export function noBreak(text: string): string {
  return text.replace(/ /g, '\u00a0');
}

/** "1 file", "2 files"; pass the plural when it is not the word plus "s" ("1 business", "2 businesses"). */
export function plural(count: number, one: string, many: string = `${one}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

/** Bytes as "512 B", "120 KB", "1.5 MB" (1024 to a KB, the same everywhere). */
export function fileSize(bytes: number | string | null | undefined): string {
  const n = typeof bytes === 'string' ? Number(bytes) : bytes;
  if (n === null || n === undefined || !Number.isFinite(n) || n < 0) return EMPTY_VALUE;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  const mb = n / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1).replace(/\.0$/, '') : Math.round(mb)} MB`;
}

/**
 * Any way a Philippine mobile is written (09XXXXXXXXX, +639XXXXXXXXX,
 * 639XXXXXXXXX, 9XXXXXXXXX, with spaces, dashes, dots or brackets) as the
 * stored 09XXXXXXXXX; null when it is not one. The server's own rule
 * (common/standards/phone.ts), so what the portal accepts the server keeps.
 */
export function normaliseMobile(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  if (text === '' || /[^\d\s\-.()+]/.test(text)) return null;
  if (text.indexOf('+') > 0) return null;
  const digits = text.replace(/\D/g, '');
  const match = /^(?:63|0)?(9\d{9})$/.exec(digits);
  return match ? `0${match[1]}` : null;
}

/** A mobile as "0917 123 4567"; anything else as it was written; "—" when empty. */
export function formatMobile(value: string | null | undefined): string {
  const mobile = normaliseMobile(value);
  if (mobile === null) return orDash(value);
  return `${mobile.slice(0, 4)} ${mobile.slice(4, 7)} ${mobile.slice(7)}`;
}

/** The hint and refusal for a mobile box. */
export const MOBILE_HINT = 'Example: 0917 123 4567';
export const MOBILE_PROBLEM = 'Enter a Philippine mobile number, like 0917 123 4567.';
