import { MOBILE_PROBLEM, normaliseMobile, orDash } from '../utils/format';
import { AccountVerification, RegisteredAs } from '../domain/account-verification';

/**
 * The citizen's own profile — `GET /me` and `PATCH /me`.
 *
 * RA 10173 s.16(d), the right to rectification. Field names are the SERVER's,
 * taken from its schema rather than from ours: `street`, not `address`, because
 * `businesses` already calls it street and a second spelling of one idea inside
 * one service is the defect D-10 spent a migration undoing. `postalCode` is
 * ours only because no server field existed to match. Where the server has a
 * name, the server's name wins.
 */
/** The profile fields both responses carry. */
export interface CitizenProfile {
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  /** Standards round (6 Dec 2026): Jr., Sr., II, III, IV or V; null for none. Absent from an older API. */
  suffix?: string | null;
  /** The display name the server writes, "Juan S. Dela Cruz Jr."; show it as it comes. Absent from an older API. */
  name?: string | null;
  /** The sorted name, "Dela Cruz, Juan S. Jr." Absent from an older API. */
  nameSort?: string | null;
  mobileNumber: string | null;
  street: string | null;
  barangay: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  /**
   * Migration 038, collected at registration (not correctable via PATCH /me
   * today — see `RegisterPersonalInfo` and `auth.service.ts`'s class doc).
   * Present on both responses because the server's `rectify()` re-reads the
   * whole profile and returns it as a strict superset of `GET /me`.
   */
  dateOfBirth: string | null;
  sex: string | null;
  civilStatus: string | null;
  nationality: string | null;
}

/**
 * `GET /me`. Identity fields, plus verification state.
 *
 * Re-verified 2026-09-15 against the live `auth.controller.ts` (`MeController.me`,
 * the `common` object): GET now carries `mobileVerifiedAt` too, alongside
 * `id`/`kind`/`email`/`emailVerifiedAt` — the doc comment here used to say GET
 * carried none, which was true only until F-32's fix landed. PATCH's response
 * is still not a superset of this one: it carries `mobileVerificationCleared`,
 * which describes what a correction DID rather than a fact about the account,
 * and has no `id`/`kind`/`email`/`emailVerifiedAt`.
 *
 * `email` is present here and MUST NOT be offered for editing: PATCH refuses it
 * with a 400 because it is the sign-in identity.
 */
export interface MeResponse extends CitizenProfile {
  id: string;
  kind: string;
  email: string;
  emailVerifiedAt: string | null;
  mobileVerifiedAt: string | null;
  /** Whether `GET /me/photo` has bytes to return — not the bytes themselves. See that route's own doc comment for why. */
  hasPhoto: boolean;
  /**
   * Migration 067. What the citizen said at sign-up they will apply for, and
   * the Municipality's verification of the account. Absent from an older
   * server; null on `registeredAs` for an account from before it was asked.
   */
  registeredAs?: RegisteredAs | null;
  verification?: AccountVerification | null;
}

/** What PATCH /me answers with: the new profile, plus what the change cost. */
export interface RectificationResult extends CitizenProfile {
  /** Null means the number has not been verified — not that there is no number. */
  mobileVerifiedAt: string | null;
  /**
   * True when this change un-verified the mobile number.
   *
   * Stated by the server rather than inferred, and it must be shown. The
   * verification belonged to the OLD number, where a code was sent and
   * answered; a client that does not re-prompt leaves a citizen holding an
   * unverified contact they believe is verified.
   */
  mobileVerificationCleared: boolean;
}

/** Fields a citizen may correct. `null` CLEARS; absent LEAVES ALONE. */
export type ProfileRectification = Partial<{
  firstName: string;
  middleName: string | null;
  lastName: string;
  /** Sent only to an API from the standards round on (an older one's `.strict()` refuses it). */
  suffix: string | null;
  mobileNumber: string;
  street: string | null;
  barangay: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
}>;

/** Fields that may be cleared outright. Names cannot: an account needs one. */
const CLEARABLE = ['middleName', 'suffix', 'street', 'barangay', 'city', 'province', 'postalCode'] as const;
const REQUIRED = ['firstName', 'lastName', 'mobileNumber'] as const;

/** Trimmed, inner spaces collapsed: never re-cased (the server keeps mixed case as typed, standards round). */
export function collapseSpaces(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

/** Two mobiles are the same number however each is written. */
function sameValue(key: string, a: string, b: string | null | undefined): boolean {
  if (key === 'mobileNumber') return (normaliseMobile(a) ?? a) === (normaliseMobile(b) ?? b ?? '');
  return a === (b ?? '');
}

/**
 * Build the patch from what the citizen actually changed.
 *
 * `null` and absent are DIFFERENT and the difference is the feature: absent
 * leaves a field alone, null clears it. A citizen who typed a middle name by
 * mistake, or has none, must be able to remove it — a right to correct that
 * cannot remove is half a right. So an emptied optional field becomes `null`,
 * never an omission and never `''` (the server's `.min(1)` would reject that).
 *
 * Unchanged fields are omitted rather than echoed back. Sending the whole
 * profile every time would overwrite a field a second device changed in the
 * meantime with a value this screen loaded before it happened.
 *
 * Standards round (6 Dec 2026): text is trimmed with its spaces collapsed,
 * never re-cased; a mobile written any Philippine way goes as 09XXXXXXXXX and
 * the same number written another way is not a change.
 */
export function buildRectification(
  original: CitizenProfile,
  edited: Record<string, string>,
): ProfileRectification {
  const patch: Record<string, string | null> = {};

  for (const key of REQUIRED) {
    const next = collapseSpaces(edited[key]);
    if (!next || sameValue(key, next, original[key])) continue;
    patch[key] = key === 'mobileNumber' ? normaliseMobile(next) ?? next : next;
  }

  for (const key of CLEARABLE) {
    const raw = edited[key];
    if (raw === undefined) continue;
    const next = collapseSpaces(raw);
    const before = original[key];
    if (next === '') {
      // Emptied. Only a change if something was there — clearing an already
      // empty field is not a correction, and would make every save a write.
      if (before !== null && before !== undefined && before !== '') patch[key] = null;
    } else if (next !== before) {
      patch[key] = next;
    }
  }

  return patch as ProfileRectification;
}

export const POSTAL_CODE = /^[0-9]{4}$/;

/**
 * Checks the patch before it is sent. Mobiles are checked by the server's
 * own rule (any Philippine way of writing one, standards round), no longer
 * the old "09XXXXXXXXX or +639XXXXXXXXX only", which refused 639XXXXXXXXX.
 */
export function rectificationProblem(patch: ProfileRectification): string | null {
  if (patch.postalCode != null && !POSTAL_CODE.test(patch.postalCode)) {
    // "An address the office cannot post to is worse than none, because it
    // gets acted on."
    return 'A Philippine postal code is four digits.';
  }
  if (patch.mobileNumber != null && normaliseMobile(patch.mobileNumber) === null) {
    return MOBILE_PROBLEM;
  }
  return null;
}

/**
 * How to show a value the office does not hold.
 *
 * Null means NOT RECORDED, not blank. Nobody has ever been asked for these
 * fields, so rendering null as "the citizen left it empty" would report a
 * decision they were never given the chance to make.
 */
export function heldValue(v: string | null): string {
  // "—" on screen for a value not on file (standards round, EV-17).
  return orDash(v);
}
