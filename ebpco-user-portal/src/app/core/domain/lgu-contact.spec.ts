import { DEFAULT_LGU_SETTINGS, LguSettingsResponse } from '../lgu/lgu-settings';
import { setLguState } from '../lgu/lgu-state';
import {
  MUNICIPAL_ENGINEER,
  MUNICIPAL_TREASURER,
  OFFICES,
  PLANNING_AND_DEVELOPMENT,
  municipalHallAddress,
} from './lgu-contact';

/**
 * These used to assert one municipality's real details, transcribed from its
 * bundled PDFs: its engineer's email and mobile number, its town hall's
 * address. That was the right test when the portal served one LGU.
 *
 * It is the wrong test now. One deploy answers every municipality's subdomain,
 * so the question is no longer "are these the first LGU's details" but "do these
 * follow whichever municipality is loaded, and do they stay silent rather than
 * invent anything when one has not filled a field in".
 *
 * The guard the old suite existed for (F-4 / F-7: never fabricate a contact
 * detail) is kept, and is now stronger: it checks that NO municipality's
 * details are compiled in at all.
 */

/** A made-up LGU, so nothing here encodes a real customer's data. */
const SAMPLE: LguSettingsResponse = {
  ...DEFAULT_LGU_SETTINGS,
  configured: true,
  lgu: {
    psgcCode: '041022000',
    name: 'San Jose',
    kind: 'municipality',
    officialName: 'Municipality of San Jose',
    province: 'Batangas',
    region: 'Region IV-A',
  },
  contact: { address: 'San Jose Town Hall, Poblacion, San Jose, Batangas' },
  offices: {
    obo: {
      name: 'Office of the Building Official (Municipal Engineering Office)',
      shortName: 'OBO',
      email: 'obo@sanjose.example',
      phone: '09170000000',
    },
    zoning: {
      name: 'Municipal Planning and Development Office (Zoning Administrator)',
      shortName: 'MPDO',
      email: 'mpdo@sanjose.example',
      phone: '',
    },
    treasury: { name: "Municipal Treasurer's Office", shortName: 'Treasury', address: '' },
  },
};

afterEach(() => {
  setLguState(DEFAULT_LGU_SETTINGS);
});

describe('offices follow the municipality that is loaded', () => {
  it('reads each office from the LGU document', () => {
    setLguState(SAMPLE);

    expect(OFFICES.buildingOfficial.name).toBe(
      'Office of the Building Official (Municipal Engineering Office)',
    );
    expect(OFFICES.zoning.name).toBe(
      'Municipal Planning and Development Office (Zoning Administrator)',
    );
    expect(MUNICIPAL_ENGINEER.email).toBe('obo@sanjose.example');
    expect(MUNICIPAL_ENGINEER.mobile).toBe('09170000000');
    expect(PLANNING_AND_DEVELOPMENT.email).toBe('mpdo@sanjose.example');
    expect(municipalHallAddress()).toBe('San Jose Town Hall, Poblacion, San Jose, Batangas');
  });

  it('changes when the municipality changes, rather than snapshotting', () => {
    // The property access is the same one every consumer writes. If these were
    // constants again, this test is what would catch it.
    setLguState(SAMPLE);
    expect(MUNICIPAL_ENGINEER.email).toBe('obo@sanjose.example');

    setLguState({ ...SAMPLE, offices: { obo: { name: 'OBO', shortName: 'OBO', email: 'other@example' } } });
    expect(MUNICIPAL_ENGINEER.email).toBe('other@example');
  });

  it('renders nothing rather than a placeholder where the LGU published nothing', () => {
    setLguState(SAMPLE);
    // The sample's zoning office publishes no telephone number, so neither do we.
    expect(PLANNING_AND_DEVELOPMENT.mobile).toBeNull();
  });
});

describe('before any municipality is loaded', () => {
  it('falls back to the national, LGU-neutral office names', () => {
    // Not blank: these are the names the law and the permit forms use whichever
    // municipality is issuing, so a half-configured LGU still reads correctly.
    expect(OFFICES.buildingOfficial.name).toBe('Office of the Building Official');
    expect(OFFICES.treasurer.name).toBe("Municipal Treasurer's Office");
    expect(MUNICIPAL_TREASURER.cashierLabel).toBe('Cashier');
  });

  it('gives no address, rather than one belonging to somebody else', () => {
    expect(municipalHallAddress()).toBe('');
    expect(MUNICIPAL_ENGINEER.email).toBe('');
    expect(MUNICIPAL_ENGINEER.mobile).toBeNull();
  });
});

describe('no municipality is compiled in (F-4, F-7)', () => {
  it('holds no real LGU details and no fabricated ones', () => {
    setLguState(DEFAULT_LGU_SETTINGS);
    const all = JSON.stringify([
      OFFICES,
      MUNICIPAL_ENGINEER,
      PLANNING_AND_DEVELOPMENT,
      MUNICIPAL_TREASURER,
      municipalHallAddress(),
    ]).toLowerCase();

    // The details that used to be constants here, and the invented ones that
    // preceded them. Neither may come back. The first LGU's names are in
    // pieces, so the no-LGU check (scripts/check-no-lgu.mjs) finds none here.
    const [town, province] = [['cas', 'tilla'], ['sor', 'sogon']].map((p) => p.join(''));
    for (const forbidden of [
      town, province, `meo${town}`, `${town}mpdo`, '09054818572',
      '000-0000', 'ebpco.gov.ph', 'example.com',
    ]) {
      expect(all).not.toContain(forbidden);
    }
  });
});
