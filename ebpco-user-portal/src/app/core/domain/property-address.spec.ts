import {
  addressLine, barangayIn, matchBarangay, propertyLine, propertyRows, siteFromLocation, siteLocation,
} from './property-address';
import { setLguBarangays, setLguState } from '../lgu/lgu-state';
import { SAMPLE_LGU, clearLgu, installSampleLgu } from '../lgu/lgu-settings.testing';

/** The property a printed document shows: the application's own address first, the business's only when it gave none. */
describe('property-address', () => {
  // The barangay list is no longer compiled in — it arrives from
  // `GET /lgu/barangays` for whichever municipality is loaded. These tests seed
  // it the way the app does, which is also what proves the detection follows
  // the LGU rather than a hardcoded town.
  beforeEach(() => {
    setLguBarangays(['San Isidro', 'Poblacion', 'Cogon', 'Oras']);
  });
  afterEach(() => {
    setLguBarangays([]);
  });

  const business = { street: '123 Rizal Street', barangay: 'Poblacion', city: 'Castilla', province: 'Sorsogon' };

  it('finds the one barangay of the loaded LGU that an address names, and guesses nothing else', () => {
    expect(barangayIn('Purok 3, San Isidro, Castilla')).toBe('San Isidro');
    expect(barangayIn('purok 3, san isidro')).toBe('San Isidro');
    expect(barangayIn('Sitio Malapad, Castilla, Sorsogon')).toBeNull();
    // Two named: not guessed.
    expect(barangayIn('Cogon Road, Poblacion')).toBeNull();
    // Part of a longer word is not a barangay.
    expect(barangayIn('Oraside Subdivision')).toBeNull();
  });

  it("prints the application's address once, as one Location row, over the business's", () => {
    // No Barangay row beside it: the address already names the barangay (design review I3).
    expect(propertyRows(' 12 Rizal St., Poblacion, Castilla ', business)).toEqual([
      { label: 'Location', value: '12 Rizal St., Poblacion, Castilla', wide: true },
    ]);
    expect(propertyRows('Lot 4, Sitio Malapad', undefined)).toEqual([
      { label: 'Location', value: 'Lot 4, Sitio Malapad', wide: true },
    ]);
    expect(propertyLine('Lot 4, Sitio Malapad', business)).toBe('Lot 4, Sitio Malapad');
  });

  it("falls back to the business's whole address on one line, else 'Not on file'", () => {
    expect(propertyRows(null, business).map((r) => [r.label, r.value])).toEqual([
      ['Location', '123 Rizal Street, Poblacion, Castilla, Sorsogon'],
    ]);
    expect(propertyRows('   ', undefined).every((r) => r.value === 'Not on file')).toBe(true);
    expect(propertyLine(undefined, business)).toBe('123 Rizal Street, Poblacion, Castilla, Sorsogon');
    expect(propertyLine(null, undefined)).toBe('Not on file');
  });

  it('joins only the parts of an address that are filled in', () => {
    expect(addressLine(['10 Rizal Street', 'Bonga', ' ', null, 'Sorsogon'])).toBe('10 Rizal Street, Bonga, Sorsogon');
    expect(addressLine([undefined, ''])).toBe('');
  });
});

/**
 * The application's site (standards round, ED-12): a barangay of the loaded
 * LGU plus a street, and the one line built from them names the LGU's own
 * municipality and province, whichever LGU that is.
 */
describe('property-address: the site, from the loaded LGU', () => {
  beforeEach(() => installSampleLgu());
  afterEach(() => clearLgu());

  it("builds the one-line site with the LGU's own municipality and province", () => {
    expect(siteLocation('12 Rizal Street', 'Poblacion')).toBe('12 Rizal Street, Barangay Poblacion, San Jose, Batangas');
    expect(siteLocation(' ', 'Cogon', 'screen')).toBe('Brgy. Cogon, San Jose, Batangas');
    expect(siteLocation('12 Rizal Street', '')).toBe('12 Rizal Street');
  });

  it("matches only the LGU's barangays, in the list's spelling", () => {
    expect(matchBarangay('brgy. san isidro')).toBe('San Isidro');
    expect(matchBarangay('Barangay Oras')).toBe('Oras');
    expect(matchBarangay('Malaya')).toBeNull();
  });

  it("reopens a saved line as barangay + street, dropping the LGU's own municipality and province", () => {
    expect(siteFromLocation('45 Bonifacio Ave, Barangay Poblacion, San Jose, Batangas'))
      .toEqual({ barangay: 'Poblacion', street: '45 Bonifacio Ave' });
    // Another town's name is part of the street, not dropped: only this LGU's is.
    expect(siteFromLocation('45 Bonifacio Ave, Riverside')).toEqual({ barangay: null, street: '45 Bonifacio Ave, Riverside' });
  });

  it('reads the province as GET /lgu sends it ({ code, name })', () => {
    setLguState({ ...SAMPLE_LGU, lgu: { ...SAMPLE_LGU.lgu!, province: { code: '041000000', name: 'Batangas' } as unknown as string } });
    expect(siteLocation('', 'Oras')).toBe('Barangay Oras, San Jose, Batangas');
  });

  it('names no municipality before an LGU is loaded', () => {
    clearLgu();
    setLguBarangays(['Poblacion']);
    expect(siteLocation('12 Rizal Street', 'Poblacion')).toBe('12 Rizal Street, Barangay Poblacion');
  });
});
