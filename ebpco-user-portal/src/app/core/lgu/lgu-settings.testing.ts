import { DEFAULT_LGU_SETTINGS, LguSettingsResponse } from './lgu-settings.model';
import { setLguBarangays, setLguState } from './lgu-state';

/**
 * A made-up municipality for the tests.
 *
 * Deliberately not a real LGU. The specs used to assert one municipality's
 * actual contact details — `09054818572`, `meocastilla@gmail.com` — which was
 * reasonable when the portal served that municipality and is not now: a test
 * suite that pins a real customer's phone number is a test suite that fails the
 * day that customer changes it, and encodes one tenant's data in a codebase
 * that is supposed to have none.
 *
 * The same sample LGU the backend ships as its preset (Municipality of San
 * Jose, Batangas), so a value traced from the API to a screen reads the same in
 * both suites.
 */
export const SAMPLE_LGU: LguSettingsResponse = {
  ...DEFAULT_LGU_SETTINGS,
  configured: true,
  systemName: 'eBPCO',
  shortCode: 'SJO',
  lgu: {
    psgcCode: '041022000',
    name: 'San Jose',
    kind: 'municipality',
    officialName: 'Municipality of San Jose',
    province: 'Batangas',
    region: 'Region IV-A',
  },
  contact: {
    address: 'San Jose Town Hall, Poblacion, San Jose, Batangas',
    phone: '(043) 000-0000',
    email: 'info@sanjose.example',
    website: 'https://sanjose.example',
    zipCode: '4227',
  },
  offices: {
    obo: {
      name: 'Office of the Building Official (Municipal Engineering Office)',
      shortName: 'OBO',
      email: 'obo@sanjose.example',
      phone: '09170000001',
      address: 'San Jose Town Hall, Poblacion, San Jose, Batangas',
      hours: '',
    },
    zoning: {
      name: 'Municipal Planning and Development Office (Zoning Administrator)',
      shortName: 'MPDO',
      email: 'mpdo@sanjose.example',
      phone: '',
      address: '',
      hours: '',
    },
    treasury: {
      name: "Municipal Treasurer's Office",
      shortName: "Treasurer's Office",
      email: 'treasury@sanjose.example',
      phone: '',
      address: 'San Jose Town Hall, Poblacion, San Jose, Batangas',
      hours: '',
    },
    fire: { name: 'Bureau of Fire Protection — San Jose Fire Station', shortName: 'BFP', email: '', phone: '', address: '', hours: '' },
  },
};

export const SAMPLE_BARANGAYS: readonly string[] = [
  'Poblacion', 'San Isidro', 'Cogon', 'Oras', 'Bagong Silang',
];

/** Loads the sample LGU, as the app does after `GET /lgu`. */
export function installSampleLgu(): void {
  setLguState(SAMPLE_LGU);
  setLguBarangays(SAMPLE_BARANGAYS);
}

/** Back to "no municipality loaded", so one spec cannot leak into the next. */
export function clearLgu(): void {
  setLguState(DEFAULT_LGU_SETTINGS);
  setLguBarangays([]);
}
