import {
  daysFromToday, formatDate, formatDateTime, isRealDay, manilaDay, manilaToday, paperDate,
} from './manila-date';

/** The portal's one date module (standards round, 6 Dec 2026): the Manila day, whatever the device's zone. */
describe('Manila dates', () => {
  it('shows a screen date as "Nov 4, 2026" and an instant with its Manila time', () => {
    expect(formatDate('2026-11-04')).toBe('Nov 4, 2026');
    // 16:40 UTC on Nov 3 is 12:40 AM on Nov 4 in Manila (EV-03).
    expect(formatDate('2026-11-03T16:40:00.000Z')).toBe('Nov 4, 2026');
    expect(formatDateTime('2026-11-04T08:00:00.000Z')).toBe('Nov 4, 2026 · 4:00 PM');
  });

  it('never moves a bare calendar day by a time zone', () => {
    expect(formatDate('2026-01-01')).toBe('Jan 1, 2026');
    expect(formatDateTime('2026-01-01')).toBe('Jan 1, 2026');
    expect(paperDate('2026-12-06')).toBe('December 6, 2026');
  });

  it('shows "—" for no date and the text itself for one it cannot read', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('')).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');
    expect(formatDate('soon')).toBe('soon');
  });

  it("knows today's Manila day between midnight and 8 AM (the UTC day is the day before)", () => {
    expect(manilaToday(new Date('2026-11-30T17:30:00.000Z'))).toBe('2026-12-01');
    expect(manilaToday(new Date('2026-11-30T15:59:00.000Z'))).toBe('2026-11-30');
    expect(manilaDay('2026-11-30T16:00:00.000Z')).toBe('2026-12-01');
  });

  it('checks a real day', () => {
    expect(isRealDay('2026-02-28')).toBe(true);
    expect(isRealDay('2026-02-30')).toBe(false);
    expect(isRealDay('2026-2-3')).toBe(false);
    expect(isRealDay(null)).toBe(false);
  });

  it('counts whole Manila days to a day', () => {
    const now = new Date('2026-09-03T20:00:00.000Z'); // already Sep 4 in Manila
    expect(daysFromToday('2026-09-04', now)).toBe(0);
    expect(daysFromToday('2026-09-03', now)).toBe(-1);
    expect(daysFromToday('nope', now)).toBeNull();
  });
});
