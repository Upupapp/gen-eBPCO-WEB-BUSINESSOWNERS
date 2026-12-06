import { signal } from '@angular/core';

import { DEFAULT_LGU_SETTINGS, LguSettingsResponse } from './lgu-settings.model';
import { configuredApiBaseUrl } from '../api/api-config';

/**
 * The LGU document, reachable without dependency injection.
 *
 * `lgu-settings.ts` is the service that fetches and owns it. This is the same
 * document held at module level so that plain domain code — `lgu-contact.ts`,
 * `legal-copy.ts`, the generated-document helpers — can read it too. Those are
 * not components and not services; they are constants that happen to vary by
 * municipality, and threading an injector through them would turn a hundred
 * call sites into DI plumbing for no gain.
 *
 * A signal rather than a plain variable so anything reading it inside a
 * computed or a template re-renders when the document arrives, which it does
 * after the first paint.
 */
const current = signal<LguSettingsResponse>(DEFAULT_LGU_SETTINGS);

const barangays = signal<readonly string[]>([]);

/**
 * The municipality's barangays, from `GET /lgu/barangays`.
 *
 * Empty until they load, and the dropdowns that read this already render an
 * empty list as "no options yet" rather than as an error. They are NOT bundled
 * per municipality for the obvious reason: the API derives them from the LGU's
 * PSGC code against the national list it ships, so there is one source for
 * 42,046 barangays instead of a copy per tenant.
 */
export function setLguBarangays(list: readonly string[]): void {
  barangays.set(list);
}

export function lguBarangays(): readonly string[] {
  return barangays();
}

/** Called by LguSettings.install(). Nothing else should set this. */
export function setLguState(settings: LguSettingsResponse): void {
  current.set(settings);
}

export function lguState(): LguSettingsResponse {
  // The `?? DEFAULT` is not redundant. A module-init ordering problem once left
  // this signal holding `undefined`, and the symptom was every screen that
  // named an office throwing before the first fetch. The cycle that caused it
  // is gone (see lgu-settings.model.ts), and this makes the class of bug
  // non-fatal rather than relying on nobody reintroducing it.
  return current() ?? DEFAULT_LGU_SETTINGS;
}

export interface LguOfficeView {
  readonly name: string;
  readonly shortName: string;
  readonly email: string;
  readonly phone: string;
  readonly address: string;
  readonly hours: string;
}

const EMPTY_OFFICE: LguOfficeView = {
  name: '', shortName: '', email: '', phone: '', address: '', hours: '',
};

/**
 * One office as the LGU set it up, or blanks.
 *
 * Blanks rather than placeholders, deliberately: every screen that shows an
 * office already has to cope with a field the LGU has not filled in, and the
 * house rule in this portal is to render nothing rather than something untrue.
 * A fake phone number is worse than no phone number — someone will dial it.
 */
export function lguOffice(key: 'obo' | 'zoning' | 'fire' | 'health' | 'treasury' | 'mayor'): LguOfficeView {
  const offices = lguState().offices as Record<string, unknown>;
  const office = offices[key];
  if (office === null || typeof office !== 'object') return EMPTY_OFFICE;
  const raw = office as Record<string, unknown>;
  return {
    name: text(raw['name']),
    shortName: text(raw['shortName']),
    email: text(raw['email']),
    phone: text(raw['phone']),
    address: text(raw['address']),
    hours: text(raw['hours']),
  };
}

/** The LGU's own public contact block. */
export function lguContact(): { address: string; phone: string; email: string; website: string } {
  const contact = lguState().contact as Record<string, unknown>;
  return {
    address: text(contact['address']),
    phone: text(contact['phone']),
    email: text(contact['email']),
    website: text(contact['website']),
  };
}

/** "Municipality of San Jose", or the system's own name when none is set. */
export function lguOfficialName(): string {
  const state = lguState();
  return state.lgu?.officialName ?? state.systemName;
}

/** "San Jose, Batangas" — empty before an LGU is chosen. */
export function lguAddressTail(): string {
  const { municipality, province } = lguPlace();
  return [municipality, province].filter((part) => part !== '').join(', ');
}

/**
 * The LGU's official name as it reads after "the": "Municipality of San Jose"
 * ("City of …" for a city); "Municipality" before an LGU loads, so a sentence
 * written "issued by the …" still reads.
 */
export function lguTitle(): string {
  return lguState().lgu?.officialName?.trim() || 'Municipality';
}

/** lguTitle() and the LGU's province, when it has one: "Municipality of San Jose, Batangas". */
export function lguTitleWithProvince(): string {
  const province = lguState().lgu === null ? '' : lguPlace().province;
  return province === '' ? lguTitle() : `${lguTitle()}, ${province}`;
}

/**
 * The LGU's ZIP code from its contact settings, or '' when it set none: the
 * default for an address in the LGU, never a guess.
 */
/**
 * The absolute URL of a blank form the LGU uploaded (GET /lgu `forms`, keyed by
 * the API's form keys: a permit type's name, or `checklist`), or null when it
 * uploaded none or no API is configured. The API sends its own path
 * (`/lgu/forms/Building%20Permit?v=…`), so it is put on the API's host.
 */
export function lguFormUrl(key: string): string | null {
  const ref: unknown = lguState().forms[key];
  const url = ref !== null && typeof ref === 'object' ? (ref as { url?: unknown }).url : undefined;
  if (typeof url !== 'string' || url === '') return null;
  if (/^https?:\/\//i.test(url)) return url;
  const base = configuredApiBaseUrl();
  return base === null ? null : `${base}${url}`;
}

export function lguZipCode(): string {
  const zip = text((lguState().contact as Record<string, unknown>)['zipCode']);
  return /^\d{4}$/.test(zip) ? zip : '';
}

/**
 * The LGU's own municipality (or city) and province, as an address names
 * them; blanks before an LGU is chosen. "Inside the municipality" means this
 * one. `GET /lgu` sends the province as `{ code, name }`; a plain string (the
 * sample LGU's) is read too.
 */
export function lguPlace(): { municipality: string; province: string } {
  const lgu = lguState().lgu;
  if (lgu === null) return { municipality: '', province: '' };
  const province: unknown = lgu.province;
  return {
    municipality: text(lgu.name),
    province: typeof province === 'string'
      ? province.trim()
      : province !== null && typeof province === 'object' ? text((province as Record<string, unknown>)['name']) : '',
  };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}
