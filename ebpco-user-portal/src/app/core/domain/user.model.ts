import { AccountVerification, RegisteredAs } from './account-verification';

// Reconciles Admin's Applicant (core/domain/applicant.model.ts) with
// mobile's UserModel (ebpco-mobile/lib/core/models/user_model.dart) into
// the one account shape this portal owns and authenticates directly —
// unlike the Admin Portal, this app IS the applicant's real login surface.
// Email only. The LGU records a mobile number and does not verify it — there
// is no SMS provider and no intention to add one — so a "Mobile OTP" method
// and a mobile verification state were removed (2026-09-20) rather than left
// as badges nothing could ever change. (Account verification, the
// Municipality checking a valid ID, is a different thing: `verification` below.)
export type VerificationMethod = 'Email Verification Link';
export type VerificationStatus = 'Unverified' | 'Pending Verification' | 'Verified' | 'Verification Failed';

export interface ContactVerification {
  status: VerificationStatus;
  method: VerificationMethod | null;
  verifiedAt: string | null;
}

export function unverifiedContact(): ContactVerification {
  return { status: 'Unverified', method: null, verifiedAt: null };
}

/**
 * Civil status and sex: the server's lists, served with the status map
 * (`choices.civilStatus`, `choices.sex`; owner ED-16: Live-in and Annulled
 * added, "Prefer not to say" kept). Typed as text because the list is the
 * server's, not this portal's.
 */
export type CivilStatus = string;
export type Sex = string;

/** The name suffixes the server accepts (standards round, 6 Dec 2026). "None" is no suffix. */
export const NAME_SUFFIXES: readonly string[] = ['Jr.', 'Sr.', 'II', 'III', 'IV', 'V'];

export interface UserAccount {
  id: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  /** Jr., Sr., II, III, IV or V; null for none (standards round, 6 Dec 2026). */
  suffix: string | null;
  /**
   * The display name as the SERVER writes it, "Juan S. Dela Cruz Jr." (`GET
   * /me`'s `name`). Shown as it comes: this portal never joins, splits or
   * re-cases a name itself. '' from an API before the standards round.
   */
  name: string;
  dateOfBirth: string | null;
  sex: Sex | null;
  civilStatus: CivilStatus | null;
  nationality: string;
  email: string;
  mobileNumber: string;
  landlineNumber: string | null;
  /** What they said at sign-up they will apply for; null for an account from before it was asked. Never restricts anything. */
  registeredAs: RegisteredAs | null;
  street: string;
  barangay: string;
  city: string;
  province: string;
  postalCode: string;
  /** Whether `GET /me/photo` has bytes — never the bytes/URL themselves. See `AuthService.photoUrl` for the real, fetched image. */
  hasPhoto: boolean;
  /**
   * The Municipality's verification of this account (migration 067), which
   * decides whether it may submit applications. Null when the server sent
   * none (one from before that migration). Not the same thing as
   * `emailVerification` below, which only says the email address is theirs.
   */
  verification: AccountVerification | null;
  emailVerification: ContactVerification;
  registeredSince: string;
}

/**
 * The person's name for screens: the server's own `name` (standards round,
 * "Juan S. Dela Cruz Jr."). Only an API from before the round, which sends
 * no `name`, gets the parts joined as they were saved, unchanged.
 */
export function fullName(user: Pick<UserAccount, 'firstName' | 'middleName' | 'lastName'> & Partial<Pick<UserAccount, 'name' | 'suffix'>>): string {
  if (user.name && user.name.trim() !== '') return user.name;
  return [user.firstName, user.middleName, user.lastName, user.suffix].filter(Boolean).join(' ');
}

// Notification preferences moved to `citizen-api.models.ts`'s
// `NotificationPreferencesResponse` — the real `GET`/`PUT
// /notification-preferences` shape (six named categories plus quiet hours),
// not this eight-checkbox local model. That model never matched what the
// server actually stores (`emailNotifications`/`smsNotifications`/
// `pushNotifications` were CHANNEL preferences no route has ever accepted),
// and `AuthService.updateNotificationPreferences()` only ever wrote to an
// in-memory signal nothing persisted past a reload.
