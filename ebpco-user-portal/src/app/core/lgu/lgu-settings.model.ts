/**
 * The LGU document's shape and its neutral defaults.
 *
 * Split out of lgu-settings.ts to break an import cycle: the service publishes
 * the document to `lgu-state.ts`, and `lgu-state.ts` needs the defaults to
 * start from. With both in one file the two modules imported each other, and at
 * module-init time whichever loaded second saw `undefined` — which showed up as
 * "Cannot read properties of undefined (reading 'offices')" the moment any
 * screen read an office name before the first fetch.
 *
 * Types and constants only. Nothing here imports Angular.
 */
export interface LguColours {
  readonly primary: string;
  readonly deep: string;
  readonly accent: string;
}

export interface LguIdentity {
  readonly psgcCode: string;
  readonly name: string;
  readonly kind: 'city' | 'municipality';
  readonly officialName: string;
  readonly province: string;
  readonly region: string;
}

export interface LguSettingsResponse {
  readonly configured: boolean;
  readonly systemName: string;
  readonly tagline: string;
  readonly shortCode: string;
  readonly lgu: LguIdentity | null;
  readonly colours: LguColours;
  readonly seal: { url: string } | null;
  readonly photo: { url: string } | null;
  readonly contact: Record<string, unknown>;
  readonly offices: Record<string, unknown>;
  readonly signatories: Record<string, unknown>;
  readonly numberFormats: Record<string, string>;
  readonly forms: Record<string, { url: string }>;
}

/**
 * The neutral default: the system's own blue, no municipality named.
 *
 * Deliberately NOT the old brand red. A red portal showing no LGU name would
 * read as one particular municipality's to anyone who has seen it before, and
 * "unconfigured" has to look unconfigured.
 */
export const DEFAULT_COLOURS: LguColours = {
  primary: '#1f4e8c',
  deep: '#0f2747',
  accent: '#ffe096',
};

export const DEFAULT_LGU_SETTINGS: LguSettingsResponse = {
  configured: false,
  systemName: 'eBPCO',
  tagline: 'Electronic Building Permit and Certificate of Occupancy',
  shortCode: '',
  lgu: null,
  colours: DEFAULT_COLOURS,
  seal: null,
  photo: null,
  contact: {},
  offices: {},
  signatories: {},
  numberFormats: {},
  forms: {},
};

const HEX = /^#[0-9a-f]{6}$/i;

/** Anything that is not a plain six-digit hex is dropped: this reaches CSS. */
function colour(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX.test(value) ? value : fallback;
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fallback;
}

/** Defensive: an API that answers with a field missing must not blank the portal. */
export function normalise(body: unknown): LguSettingsResponse {
  if (body === null || typeof body !== 'object') return DEFAULT_LGU_SETTINGS;
  const raw = body as Record<string, unknown>;
  const colours = (raw['colours'] ?? {}) as Record<string, unknown>;
  const lgu = raw['lgu'];

  return {
    configured: raw['configured'] === true,
    systemName: text(raw['systemName'], DEFAULT_LGU_SETTINGS.systemName),
    tagline: text(raw['tagline'], DEFAULT_LGU_SETTINGS.tagline),
    shortCode: text(raw['shortCode']),
    lgu: lgu !== null && typeof lgu === 'object' ? (lgu as LguIdentity) : null,
    colours: {
      primary: colour(colours['primary'], DEFAULT_COLOURS.primary),
      deep: colour(colours['deep'], DEFAULT_COLOURS.deep),
      accent: colour(colours['accent'], DEFAULT_COLOURS.accent),
    },
    seal: urlOf(raw['seal']),
    photo: urlOf(raw['photo']),
    contact: objectOf(raw['contact']),
    offices: objectOf(raw['offices']),
    signatories: objectOf(raw['signatories']),
    numberFormats: objectOf(raw['numberFormats']) as Record<string, string>,
    forms: objectOf(raw['forms']) as Record<string, { url: string }>,
  };
}

function urlOf(value: unknown): { url: string } | null {
  if (value === null || typeof value !== 'object') return null;
  const url = (value as Record<string, unknown>)['url'];
  return typeof url === 'string' && url !== '' ? { url } : null;
}

function objectOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

