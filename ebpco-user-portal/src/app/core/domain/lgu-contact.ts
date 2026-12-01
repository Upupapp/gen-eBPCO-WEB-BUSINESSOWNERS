import { lguContact, lguOffice, lguOfficialName } from '../lgu/lgu-state';

/**
 * The LGU's offices and contact details, as the LGU itself set them up.
 *
 * ── What changed, and why the shapes did not ────────────────────────────
 *
 * This file used to hold the Municipality of Castilla's real details as
 * constants, sourced from its own bundled PDFs — office names, `meocastilla@
 * gmail.com`, `09054818572`, "Castilla Town Hall, Cumadcad, Castilla,
 * Sorsogon". That was right when the portal served one municipality and is
 * wrong now that one deploy answers every municipality's subdomain: another
 * LGU's citizen would have been told to email Castilla's engineer.
 *
 * The values now come from `GET /lgu`, which the API has served since the LGU
 * became a settings row. The EXPORTS are deliberately unchanged in name and
 * shape — `OFFICES.buildingOfficial.name` still reads the same way — because
 * they are consumed in about ten places and the point of this change is the
 * data, not a refactor of everything that reads it.
 *
 * They are getters rather than constants, which is the whole trick: the
 * property access each consumer already writes now resolves against whatever
 * municipality is loaded, at the moment it is read.
 *
 * ── Blanks, never placeholders ──────────────────────────────────────────
 *
 * Where an LGU has not filled something in, these return ''. The screens
 * already cope with that — the house rule in this portal is to render nothing
 * rather than something untrue. A plausible-looking phone number for an office
 * that never published one is worse than no number: somebody dials it.
 */

export interface LguOffice {
  /** The office's one full name (OFFICES below). */
  readonly name: string;
  readonly shortName: string;
  readonly email: string;
  /** Empty where no published number exists — render nothing, never a placeholder. */
  readonly mobile: string | null;
  readonly handles: string;
}

/** One office as every screen and document names it: the full name, and the short form for chips and tight cells only. */
export interface OfficeName {
  readonly name: string;
  readonly short: string;
}

/**
 * The ONE place an office's name comes from (design review, 4 Nov 2026: one
 * citizen permit named its issuer three ways, and the pay page sent cash to a
 * fourth). Each reads the matching office the LGU configured; the API's keys
 * are `obo`, `zoning`, `fire`, `health`, `treasury` and `mayor`.
 *
 * The fallbacks are the national, LGU-neutral names for these offices — the
 * ones the law and the permit forms use whichever municipality is issuing —
 * so a half-configured LGU still reads correctly rather than blankly.
 */
export const OFFICES: Record<'buildingOfficial' | 'zoning' | 'fireStation' | 'treasurer', OfficeName> = {
  get buildingOfficial(): OfficeName {
    return named('obo', 'Office of the Building Official', 'OBO');
  },
  get zoning(): OfficeName {
    return named('zoning', 'Municipal Planning and Development Office (Zoning Administrator)', 'MPDO');
  },
  get fireStation(): OfficeName {
    return named('fire', 'Bureau of Fire Protection', 'BFP');
  },
  get treasurer(): OfficeName {
    return named('treasury', "Municipal Treasurer's Office", "Treasurer's Office");
  },
};

/**
 * Where a citizen pays (design review I2): the Treasurer's Office, whose
 * Cashier verifies the payment and issues the Official Receipt. The pay page,
 * the Order of Payment, the Payments list and the receipt all read this, so the
 * screen and the paper the citizen brings say the same thing.
 */
export const MUNICIPAL_TREASURER = {
  get name(): string {
    return OFFICES.treasurer.name;
  },
  get short(): string {
    return OFFICES.treasurer.short;
  },
  /** The LGU's own address for its treasury, falling back to the hall's. */
  get place(): string {
    return lguOffice('treasury').address || lguContact().address || lguOfficialName();
  },
  cashierLabel: 'Cashier',
};

/** The office that issues building permits, ancillary permits and occupancy certificates. */
export const MUNICIPAL_ENGINEER: LguOffice = {
  get name(): string {
    return OFFICES.buildingOfficial.name;
  },
  get shortName(): string {
    return OFFICES.buildingOfficial.short;
  },
  get email(): string {
    return lguOffice('obo').email;
  },
  get mobile(): string | null {
    return lguOffice('obo').phone || null;
  },
  handles: 'Building permits, ancillary permits and certificates of occupancy',
};

/** The office that issues locational clearance and zoning compliance. */
export const PLANNING_AND_DEVELOPMENT: LguOffice = {
  get name(): string {
    return OFFICES.zoning.name;
  },
  get shortName(): string {
    return OFFICES.zoning.short;
  },
  get email(): string {
    return lguOffice('zoning').email;
  },
  get mobile(): string | null {
    return lguOffice('zoning').phone || null;
  },
  handles: 'Locational clearance and certificates of zoning compliance',
};

/**
 * The LGU's public address.
 *
 * A plain `const` before, which is exactly the kind of thing that cannot stay
 * one: it appeared on printed Orders of Payment, and a citizen was being told
 * to bring cash to another municipality's hall.
 */
export function municipalHallAddress(): string {
  return lguContact().address;
}

/** How quickly an office answers. Generic: no bundled document sets this per LGU. */
export const INQUIRY_TURNAROUND = 'Inquiries are answered within 3 working days.';

/**
 * Deliberately absent: OFFICE HOURS. The API carries an `hours` field per
 * office, and where an LGU fills it in the screens read it from there. Nothing
 * is invented here — the previous version of this file carried a plausible and
 * entirely unsourced "Monday to Friday, 8:00 AM – 5:00 PM", which is the exact
 * failure this comment exists to prevent.
 */

function named(
  key: 'obo' | 'zoning' | 'fire' | 'health' | 'treasury' | 'mayor',
  fallbackName: string,
  fallbackShort: string,
): OfficeName {
  const office = lguOffice(key);
  return {
    name: office.name || fallbackName,
    short: office.shortName || fallbackShort,
  };
}
