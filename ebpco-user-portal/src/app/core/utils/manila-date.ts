/**
 * The portal's ONE date module (standards round, 6 Dec 2026; EV-04, EV-07,
 * ED-23, ED-26). The municipality's day is the Asia/Manila day, whatever the device's
 * own time zone: a citizen abroad, or a laptop left on UTC, still sees the
 * day the Municipality sees.
 *
 * Screens: "Nov 4, 2026" and "Nov 4, 2026 · 4:00 PM" (eBPCO's own "·",
 * design review I22). Papers: "December 6, 2026" (owner, EV-21); the server
 * sends that text as `issuedOnText` and `paperDate` is only the fallback for
 * a server from before it. Empty is "—". Never raw ISO.
 *
 * A bare `YYYY-MM-DD` is a calendar day (a date of birth, a due date, a
 * permit's `issuedOn`): it is shown as that day, never moved by a zone. A
 * full timestamp is an instant: it is shown as the Manila day and time.
 */

export const MANILA_TIME_ZONE = 'Asia/Manila';

const EMPTY = '—';
const BARE_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const DAY_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: MANILA_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});
const SCREEN_DAY = (timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'short', day: 'numeric' });
const PAPER_DAY = (timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'long', day: 'numeric' });
const SCREEN_DAY_MANILA = SCREEN_DAY(MANILA_TIME_ZONE);
const SCREEN_DAY_UTC = SCREEN_DAY('UTC');
const PAPER_DAY_MANILA = PAPER_DAY(MANILA_TIME_ZONE);
const PAPER_DAY_UTC = PAPER_DAY('UTC');
const TIME_MANILA = new Intl.DateTimeFormat('en-US', {
  timeZone: MANILA_TIME_ZONE, hour: 'numeric', minute: '2-digit',
});

/** Newer ICU puts a narrow no-break space before AM/PM; screens and tests expect a plain one. */
function plainSpaces(text: string): string {
  return text.replace(/[  ]/g, ' ');
}

/** True for a real calendar day written YYYY-MM-DD ("2026-02-30" is not one). */
export function isRealDay(value: string | null | undefined): boolean {
  const m = BARE_DAY.exec(value ?? '');
  if (!m) return false;
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return day.getUTCFullYear() === Number(m[1]) && day.getUTCMonth() === Number(m[2]) - 1 && day.getUTCDate() === Number(m[3]);
}

/** A bare day as a UTC-midnight Date (formatted in UTC so no zone moves it), else null. */
function bareDay(value: string): Date | null {
  return isRealDay(value) ? new Date(`${value}T00:00:00Z`) : null;
}

/** An instant, or null when the text is not a date. */
function instant(value: string | Date): Date | null {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** The Manila day of an instant, YYYY-MM-DD; a bare day is returned as it is; null when it is not a date. */
export function manilaDay(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string' && BARE_DAY.test(value)) return isRealDay(value) ? value : null;
  const d = instant(value);
  if (!d) return null;
  const parts = DAY_PARTS.formatToParts(d);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Today in Manila, YYYY-MM-DD: a date input's `max`, a "paid on" default, an expiry check. */
export function manilaToday(now: Date = new Date()): string {
  return manilaDay(now)!;
}

/** "Nov 4, 2026"; "—" when empty; the text itself when it is not a date. */
export function formatDate(value: string | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return EMPTY;
  if (typeof value === 'string') {
    const day = bareDay(value);
    if (day) return SCREEN_DAY_UTC.format(day);
    if (BARE_DAY.test(value)) return value;
  }
  const d = instant(value);
  if (!d) return String(value);
  return SCREEN_DAY_MANILA.format(d);
}

/** "Nov 4, 2026 · 4:00 PM" in Manila time; a bare day has no time, so it reads as `formatDate`. */
export function formatDateTime(value: string | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return EMPTY;
  if (typeof value === 'string' && BARE_DAY.test(value)) return formatDate(value);
  const d = instant(value);
  if (!d) return String(value);
  return `${SCREEN_DAY_MANILA.format(d)} · ${plainSpaces(TIME_MANILA.format(d))}`;
}

/** "4:00 PM", Manila time. */
export function formatTime(value: string | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return EMPTY;
  const d = instant(value);
  return d ? plainSpaces(TIME_MANILA.format(d)) : String(value);
}

/** "December 6, 2026", as papers print a date (owner, EV-21). Prefer the server's `issuedOnText` where it sends one. */
export function paperDate(value: string | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return EMPTY;
  if (typeof value === 'string') {
    const day = bareDay(value);
    if (day) return PAPER_DAY_UTC.format(day);
    if (BARE_DAY.test(value)) return value;
  }
  const d = instant(value);
  return d ? PAPER_DAY_MANILA.format(d) : String(value);
}

/** Whole days from today (Manila) to a day; negative when it has passed. Null when it is not a date. */
export function daysFromToday(day: string | null | undefined, now: Date = new Date()): number | null {
  const target = manilaDay(day ?? null);
  if (!target) return null;
  const today = manilaToday(now);
  return Math.round((Date.parse(`${target}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}
