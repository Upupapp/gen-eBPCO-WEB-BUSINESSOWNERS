import { Business } from './business.model';
import { lguBarangays, lguPlace } from '../lgu/lgu-state';

/**
 * The property an application is for, as its printed documents (the permit,
 * the payment receipt, the Order of Payment) show it.
 *
 * The application's own project / property address (`location`, typed in the
 * wizard's Details step) comes first: a Residential application names no
 * business, so reading the business's address printed "Not on file" for every
 * home (4 Nov 2026). The business's registered address is used only for an
 * application that gave none. The same rule as the app's
 * lib/domain/property_address.dart.
 */

type BusinessAddress = Pick<Business, 'street' | 'barangay' | 'city' | 'province'>;

/** One row of a document's "Property" section; `wide` spans both columns (a whole address). */
export interface PropertyRow {
  readonly label: string;
  readonly value: string;
  readonly wide: boolean;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The one barangay of the LGU's that `address` names, or null when it names none, or more than one (a street can share a barangay's name), so nothing is guessed. */
export function barangayIn(address: string): string | null {
  const text = address.toLowerCase();
  const named = new Set<string>();
  for (const barangay of lguBarangays()) {
    if (new RegExp(`(^|[^a-z])${escapeRegExp(barangay.toLowerCase())}($|[^a-z])`).test(text)) named.add(barangay);
  }
  return named.size === 1 ? [...named][0] : null;
}

/** "Brgy. X" in lists and running text, "Barangay X" on papers (standards round, EV-19). */
export function barangayLabel(barangay: string, on: 'screen' | 'paper' = 'screen'): string {
  return `${on === 'paper' ? 'Barangay' : 'Brgy.'} ${barangay}`;
}

/** The list's spelling of one of the LGU's barangays typed in any case, with or without "Brgy."/"Barangay"; null otherwise. */
export function matchBarangay(value: string | null | undefined): string | null {
  const folded = fold(value ?? '').replace(/^(barangay|brgy|bgy|brg)\s+/, '');
  return lguBarangays().find((b) => fold(b) === folded) ?? null;
}

function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * An application's one-line site, as the server builds it from the site
 * barangay and street (standards round, ED-12): "street, Barangay X,
 * Municipality, Province" (the current LGU's own), skipping a blank street.
 * Sent as `location` to an API from before the round, which takes only that.
 */
export function siteLocation(street: string | null | undefined, barangay: string | null | undefined, on: 'screen' | 'paper' = 'paper'): string {
  if (!barangay) return addressLine([street]);
  const { municipality, province } = lguPlace();
  return addressLine([street, barangayLabel(barangay, on), municipality, province]);
}

/**
 * The barangay and street of a saved one-line location, to reopen a draft:
 * the barangay when the text names exactly one (a "Barangay X" part, or one
 * part that is a barangay's name), the rest less the LGU's own municipality
 * and province as the street. Never a guess from a word inside a street name.
 */
export function siteFromLocation(location: string | null | undefined): { barangay: string | null; street: string } {
  const parts = (location ?? '').split(',').map((part) => part.replace(/\s+/g, ' ').trim()).filter((part) => part !== '');
  const found = new Set<string>();
  for (const part of parts) {
    const named = matchBarangay(part);
    if (named) found.add(named);
  }
  const barangay = found.size === 1 ? [...found][0] : null;
  const { municipality, province } = lguPlace();
  const place = new Set([fold(municipality), fold(province)].filter((part) => part !== ''));
  const street = parts
    .filter((part) => !(barangay && matchBarangay(part) === barangay))
    .filter((part) => !place.has(fold(part)))
    .join(', ');
  return { barangay, street };
}

/** A business's registered address on screen: "street, Brgy. X, Municipality, Province" (EV-19); "—" when empty. */
export function businessAddressLine(business: BusinessAddress | null | undefined): string {
  const line = addressLine([
    business?.street, business?.barangay ? barangayLabel(business.barangay) : null, business?.city, business?.province,
  ]);
  return line !== '' ? line : '—';
}

/** The parts of an address that are filled in, joined on one line: "10 Rizal Street, Poblacion, San Jose, Batangas". Empty when none is. */
export function addressLine(parts: ReadonlyArray<string | null | undefined>): string {
  return parts.map((part) => part?.trim() ?? '').filter((part) => part !== '').join(', ');
}

/**
 * The "Property" section: one "Location" row, printed once (design review,
 * 4 Nov 2026: a Barangay row repeated what the address already said, beside
 * an Owner address that said it a third time). The application's address as
 * filed; else the business's registered address on one line; else "Not on
 * file". The Admin Portal's permit preview prints the same row.
 */
export function propertyRows(location: string | null | undefined, business: BusinessAddress | undefined): PropertyRow[] {
  return [{ label: 'Location', value: propertyLine(location, business), wide: true }];
}

/** The one-line property, by the same rule (the Order of Payment's "Property"). */
export function propertyLine(location: string | null | undefined, business: BusinessAddress | undefined): string {
  const address = location?.trim() ?? '';
  if (address !== '') return address;
  const registered = addressLine([business?.street, business?.barangay, business?.city, business?.province]);
  return registered !== '' ? registered : 'Not on file';
}
