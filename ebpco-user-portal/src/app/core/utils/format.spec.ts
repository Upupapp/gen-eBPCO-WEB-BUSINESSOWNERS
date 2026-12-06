import { fileSize, formatMobile, normaliseMobile, orDash, parsePesos, pesos, plural } from './format';

/** One formatter per kind of value (standards round, 6 Dec 2026). */
describe('Formatters', () => {
  it('writes money as "₱1,234.00"', () => {
    expect(pesos(123400)).toBe('₱1,234.00');
    expect(pesos(5)).toBe('₱0.05');
    expect(pesos(100000000)).toBe('₱1,000,000.00');
    expect(pesos(null)).toBe('—');
  });

  it('reads a typed amount as centavos, at most 2 decimals', () => {
    expect(parsePesos('1,234.5')).toBe(123450);
    expect(parsePesos('₱ 20')).toBe(2000);
    expect(parsePesos('1.234')).toBeNull();
    expect(parsePesos('abc')).toBeNull();
  });

  it('shows "—" for an empty value', () => {
    expect(orDash(null)).toBe('—');
    expect(orDash('  ')).toBe('—');
    expect(orDash(' Poblacion ')).toBe('Poblacion');
  });

  it('counts with one plural helper', () => {
    expect(plural(1, 'file')).toBe('1 file');
    expect(plural(2, 'file')).toBe('2 files');
    expect(plural(0, 'business', 'businesses')).toBe('0 businesses');
    expect(plural(1200, 'record')).toBe('1,200 records');
  });

  it('shows file sizes by 1024', () => {
    expect(fileSize(512)).toBe('512 B');
    expect(fileSize(1024 * 120)).toBe('120 KB');
    expect(fileSize(1024 * 1024 * 1.5)).toBe('1.5 MB');
    expect(fileSize('2048')).toBe('2 KB');
    expect(fileSize(null)).toBe('—');
  });

  it('accepts any Philippine way of writing a mobile, stores 09XXXXXXXXX and shows "0917 123 4567"', () => {
    for (const typed of ['09171234567', '+639171234567', '639171234567', '9171234567', '0917 123 4567', '+63 917-123-4567', '(0917) 123.4567']) {
      expect(normaliseMobile(typed)).toBe('09171234567');
    }
    expect(normaliseMobile('0817 123 4567')).toBeNull();
    expect(normaliseMobile('12+639171234567')).toBeNull();
    expect(normaliseMobile('0917123456')).toBeNull();
    expect(formatMobile('+639171234567')).toBe('0917 123 4567');
    expect(formatMobile('')).toBe('—');
  });
});
