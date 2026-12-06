// The single, fixed, complete list of permit types this system supports.
// Mirrors EBPCO WEB ADMIN/E-BPCO-Software-main's core/domain/permit.model.ts
// exactly (PermitType union + ALL_PERMIT_TYPES order) — this is the shared
// contract between the Admin Portal and this Citizen Portal. Do not add,
// rename, reorder, or alias any entry without updating both apps.
//
// Backend migration 047 (2026-09-19) consolidated what used to be three
// entries here — 'Building Permit – New Construction', '– Renovation /
// Alteration', '– Addition / Extension' — into one 'Building Permit'. What
// documents it asks for now varies by `ApplicationAction` (below) instead of
// by a permit-type name; see `requirements-catalog.ts` and
// `citizen-api.client.ts`'s `getRequirementsForPermitType`.
export type PermitType =
  | 'Building Permit'
  | 'Demolition Permit'
  | 'Zoning / Locational Clearance'
  | 'Architectural Permit'
  | 'Civil / Structural Permit'
  | 'Electrical Permit'
  | 'Mechanical Permit'
  | 'Sanitary Permit'
  | 'Plumbing Permit'
  | 'Electronics Permit'
  | 'Interior Design Permit'
  | 'Fencing Permit'
  | 'Sign Permit'
  | 'Excavation Permit'
  | 'FSEC for Building Permit (BFP)'
  | 'Certificate of Occupancy'
  | 'FSIC for Occupancy Permit (BFP)';

export const ALL_PERMIT_TYPES: PermitType[] = [
  'Building Permit',
  'Demolition Permit',
  'Zoning / Locational Clearance',
  'Architectural Permit',
  'Civil / Structural Permit',
  'Electrical Permit',
  'Mechanical Permit',
  'Sanitary Permit',
  'Plumbing Permit',
  'Electronics Permit',
  'Interior Design Permit',
  'Fencing Permit',
  'Sign Permit',
  'Excavation Permit',
  'FSEC for Building Permit (BFP)',
  'Certificate of Occupancy',
  'FSIC for Occupancy Permit (BFP)',
];

/**
 * Groupings used only for the Permit Services catalog UI — mirrors ebpco-mobile's applications_screen.dart grouping. Not a separate data domain.
 *
 * The Certificate of Occupancy sits right after the Building Permit (2026-10-23):
 * alone in a "Certificates" group at the very bottom it was easy to miss. Not
 * the FSEC or the FSIC: see RETIRED_PERMIT_TYPES.
 */
export const PERMIT_TYPE_GROUPS: { label: string; types: PermitType[] }[] = [
  {
    label: 'Building & Occupancy',
    types: ['Building Permit', 'Certificate of Occupancy', 'Zoning / Locational Clearance', 'Demolition Permit'],
  },
  {
    label: 'Ancillary Permits',
    types: [
      'Architectural Permit',
      'Civil / Structural Permit',
      'Electrical Permit',
      'Mechanical Permit',
      'Sanitary Permit',
      'Plumbing Permit',
      'Electronics Permit',
      'Interior Design Permit',
    ],
  },
  {
    label: 'Other Permits',
    types: ['Fencing Permit', 'Sign Permit', 'Excavation Permit'],
  },
];

const ALL_PERMIT_TYPES_SET: ReadonlySet<string> = new Set(ALL_PERMIT_TYPES);

/**
 * Still recognised on old records, no longer filed through eBPCO (ebpco-api
 * migration 060, which refuses them). The Bureau of Fire Protection issues the
 * FSEC and the FSIC itself, through its own online system BFP-FSIS (BFP
 * Memorandum Circular 2024-024). The citizen gets it there and uploads it with
 * their Building Permit or Certificate of Occupancy, where the Fire Safety
 * stage verifies it.
 */
export const RETIRED_PERMIT_TYPES: ReadonlySet<PermitType> = new Set<PermitType>([
  'FSEC for Building Permit (BFP)',
  'FSIC for Occupancy Permit (BFP)',
]);

/** What a citizen can apply for today — every list that starts an application. */
export const FILEABLE_PERMIT_TYPES: PermitType[] = ALL_PERMIT_TYPES.filter((type) => !RETIRED_PERMIT_TYPES.has(type));

/** Where the BFP's own online system is, for every notice that sends a citizen there. */
export const BFP_FSIS_URL = 'https://fsis.e-bfp.com';

export function isValidPermitType(value: string): value is PermitType {
  return ALL_PERMIT_TYPES_SET.has(value);
}

export type ApplicationAction = 'New' | 'Renewal' | 'Amendment';

/**
 * Where a permit record came from. This is the ONLY signal that may clear the
 * "not a real permit" watermark on a printed document, so it must never be
 * derivable from anything a portal user can drive themselves.
 *
 * 'demo'   — minted in-browser by the demo lifecycle advance, or seeded. No
 *            office reviewed it and no office issued it.
 * 'issued' — genuinely issued by the LGU and read back from the backend.
 *            NOTHING sets this today; it is the seam the backend will fill.
 *
 * While there is no backend, every record is 'demo' and every printed document
 * is therefore watermarked. That is the correct behaviour, not a placeholder.
 */
export type PermitProvenance = 'demo' | 'issued';

/**
 * The issuing office's own word on whether a permit is currently good.
 *
 * This exists because the public verification page must NOT compute validity.
 * It used to: given an issued permit that had not expired, it returned 'Valid'.
 * That derivation has no term for revocation, so the moment a backend sets
 * `provenance: 'issued'`, a permit the Municipality had REVOKED would have been
 * reported to the public as Valid. Nobody would have had to make a mistake for
 * that to happen — it was the default.
 *
 * A verification surface can only relay what the office says. So this is the
 * office's answer, and `null` means the office has not given one.
 *
 * The values are what this PAGE can render, not a claim about Castilla's
 * lifecycle — that belongs to the backend and has not been settled (see
 * SWEEP-2026-08-31.md, L-2). `isPermitStanding()` fails closed on anything
 * else, so a state we have not been told about renders as Unverified rather
 * than as Valid. Extend the union when the LGU's revocation model is defined;
 * do NOT widen the guard to accept unknown strings.
 */
export type PermitStanding = 'Valid' | 'Revoked' | 'Suspended' | 'Cancelled';

const PERMIT_STANDINGS: readonly string[] = ['Valid', 'Revoked', 'Suspended', 'Cancelled'];

export function isPermitStanding(value: unknown): value is PermitStanding {
  return typeof value === 'string' && PERMIT_STANDINGS.includes(value);
}

/**
 * Every permit type that can arrive on the wire — the office's construction
 * permits PLUS `'Business Permit'`. **Eighteen, not seventeen.**
 *
 * D-10 made the office's own names the server's keys but deliberately did
 * NOT remove `'Business Permit'`: the legacy business-permit flow still files
 * against it, and `033_permit_vocabulary.sql` says so in as many words —
 * *"Deleting it here would strand that flow."* (The office's own count was
 * nineteen until migration 047 consolidated three Building Permit sub-type
 * names into one, making it seventeen — this file's own list above.)
 *
 * The mobile lane held a PermitType-only union and hit exactly this:
 * validation failed, the type came through `null`, and those applications
 * rendered as "Not recorded" — the client claiming not to know something the
 * server had said plainly. Nothing threw. 443 tests stayed green.
 *
 * This portal was worse. It carried the office's own names plus a literal
 * `'Business Permit'` — a THIRD spelling, invented here, that no server
 * has ever sent and none would accept. That is the "cast" the D-10 migration
 * complains about: a spelling with no authority, in a place no client can see.
 *
 * If a value beyond these ever appears, add it here and nowhere else.
 */
export type PublishedPermitType = PermitType | 'Business Permit';

export interface GeneratedPermit {
  applicationId: string;
  permitNumber: string;
  provenance: PermitProvenance;
  /**
   * The conditions the office attached to THIS permit — cash bond, setbacks,
   * notice before excavation, and so on. `GET /applications/{id}/permit`
   * returns them as `conditions[]`.
   *
   * Empty means the office has not supplied them, and the document says so.
   * It does NOT mean there are none, and it must never be filled from the
   * client's own catalogue: `requirements-catalog.ts` carries `validityRules`,
   * a sentence WE wrote — one of them reads "per standard LGU clearance
   * practice", which is an inference, not the office's word. Rendering that
   * under a heading reading "Conditions" told a citizen their obligations were
   * a validity note.
   *
   * A summary of a legal instrument is a different instrument. Render every
   * item, verbatim, or say plainly that none have been supplied.
   */
  conditions: readonly string[];
  /**
   * NOTHING sets this today, exactly like `provenance`. It is the seam the
   * backend fills, and until it does the verification page reports Unverified.
   */
  standing: PermitStanding | null;
  issuedDateValue: Date;
  issuedDate: string;
  /** The Manila day it was issued, YYYY-MM-DD: what screens show (standards round, ED-24). */
  issuedOn: string;
  /** The same day as papers print it, "December 6, 2026" (owner EV-21). */
  issuedOnText: string;
  expiryDateValue: Date | null;
  expiryDate: string | null;
  /**
   * `null` when the office has recorded a permit but not who approved it or
   * which office — a real, current gap in the backend's `generated_permits`
   * table, not a missing value from a slow client. Render it as a fact
   * ("Not on file", matching this portal's existing convention for a field
   * with no source — see `permit-document.page.ts`'s applicant address
   * fields), never as "Pending", which would wrongly imply the
   * office still intends to fill it in.
   */
  approvingOfficial: string | null;
  approvingOffice: string | null;
}
