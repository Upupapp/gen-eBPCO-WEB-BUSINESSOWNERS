/**
 * The three citizen endpoints, typed from
 * `contract/citizen-endpoints.openapi.yaml` in eBPCOBackend (C-1 f7eb40e,
 * C-2 5a0f18a, D-8 18028a8).
 *
 * Every field here is pinned by that contract against RECORDED responses — real
 * bytes from the real controllers over real PostgreSQL — and a parity spec on
 * their side fails if the contract and the samples disagree in either direction.
 * So these types describe what the server sends, not what we imagine it sends.
 * Do not add a field that is not in the contract.
 */

/** The office's verdict on one document. NULL IS ITS OWN STATE — see below. */
export type DocumentReviewStatus =
  | 'Missing'
  | 'Uploaded'
  | 'Submitted'
  | 'Under Review'
  | 'Accepted'
  | 'Rejected'
  | 'Revision Required'
  | 'Expired';

export interface ReviewReason {
  /** Switch on this. */
  code: string;
  /** Display THIS. Never keep a local copy of the catalogue — the LGU edits it. */
  label: string;
  description: string;
}

export interface PermitRelease {
  status: 'Not Ready' | 'Ready for Release' | 'Released';
  /** 'Courier Delivery' once a delivered permit is confirmed or closed (migration 070). */
  method: 'Physical Claim' | 'Authorized Representative' | 'Courier Delivery' | null;
  releasedAt: string | null;
  /** Where, when and with what to collect it — as the Releasing Officer typed them. Absent from an older server; null when not given. */
  claimLocation?: string | null;
  officeHours?: string | null;
  bringWithYou?: readonly string[];
}

/** `GET /applications/{id}/instructions` — what the office asked for when it returned the application. */
export interface InstructionLetter {
  letterId: string;
  issuedAt: string;
  items: ReadonlyArray<{ id: string; subject: string; remark: string; resolvedAt: string | null }>;
}

/** `GET /public/permits/{number}` — the no-login check behind the permit's QR code. Never the owner's details. */
export interface PublicPermitRecord {
  permitNumber: string;
  permitType: string;
  businessName: string | null;
  issuedDate: string;
  /** The Manila day it was issued (YYYY-MM-DD; standards round, 6 Dec 2026). Show this; absent from an older server. */
  issuedOn?: string;
  released: boolean;
  releasedAt: string | null;
  /** As printed on the permit, since server migration 064 (QA TC-04); null on a permit issued without them. Absent from an older server. */
  expiresOn?: string | null;
  approvingOffice?: string | null;
  /**
   * Issued on paper before eBPCO and carried in from the Municipality's
   * register (migration 069). Such a permit also reads `released: true`, but
   * eBPCO never released it, so the page says where it was found instead.
   * Absent from an older server.
   */
  issuedBeforeEbpco?: boolean;
}

export interface PermitResponse {
  permitNumber: string;
  issuedDate: string;
  /**
   * Standards round (6 Dec 2026): the Manila day it was issued (YYYY-MM-DD),
   * shown on screens, and the same day as papers print it ("December 6,
   * 2026", owner EV-21). Absent from an older server: derived from
   * `issuedDate` then.
   */
  issuedOn?: string;
  issuedOnText?: string;
  /** Null when the officer recorded none. */
  scope: string | null;
  /**
   * What the permit REQUIRES of the holder. Render in full: "a citizen who
   * cannot read these cannot comply with them." Empty array when there are none.
   */
  conditions: string[];
  /**
   * What the permit prints about itself, since server migration 064 (QA
   * TC-04, TC-18): its last valid day, who approved it, for which office.
   * Null on a permit issued without them; absent from an older server.
   */
  expiresOn?: string | null;
  approvingOfficial?: string | null;
  approvingOffice?: string | null;
  /**
   * The Owner / Applicant block as the permit was issued, kept on the permit
   * since server migration 073 so a later profile edit does not rewrite it.
   * Null where nothing was on file; absent from an older server.
   */
  ownerName?: string | null;
  ownerAddress?: string | null;
  ownerContact?: string | null;
  /**
   * ALWAYS PRESENT, and null until an officer has prepared the release.
   * **Null is a fact to render — "not yet ready to collect" — not a missing
   * value.** Both branches are recorded server-side, so a client that treats
   * null as "no data" is contradicting a deliberate answer.
   */
  release: PermitRelease | null;
}

export interface ApplicationDocumentResponse {
  id: string;
  label: string;
  fileName: string;
  contentType: string;
  /**
   * A STRING, not a number. The column is a bigint and JSON numbers lose
   * precision. Do not `Number()` it for anything but display.
   */
  byteSize: string;
  sha256: string;
  uploadedAt: string;
  expiresOn: string | null;
  /**
   * The OFFICER's verdict. **NULL MEANS NOBODY HAS LOOKED YET.** It does not
   * mean nothing is wrong. Rendering null as a tick would tell an applicant
   * their document passed when it has not been opened.
   */
  reviewStatus: DocumentReviewStatus | null;
  reviewedAt: string | null;
  /** Null when none was cited. */
  reviewReason: ReviewReason | null;
  /** Free text written for THIS applicant about THIS document. */
  reviewRemark: string | null;
  supersedesDocumentId: string | null;
  supersededByDocumentId: string | null;
  /**
   * Malware scan completed and passed. A DIFFERENT AXIS from reviewStatus:
   * an officer's rejection does not mean a virus.
   */
  scanCleared: boolean;
  /**
   * Held by the malware scanner. **Not an evaluation outcome** — a quarantined
   * file is not a verdict on the application.
   */
  quarantined: boolean;
  /** Which checklist entry this answers (C-6). Null means unattributed, never "answers none". */
  requirementCode: string | null;
}

export interface ResubmitRequest {
  fileName: string;
  label: string;
  contentBase64: string;
}

/**
 * `GET /applications` (one row) and `GET /applications/{id}` — the
 * applicant's own view of an application, built server-side by
 * `toApplicantView()` (`applicant-view.ts`), which whitelists fields onto a
 * fresh object precisely so nothing officer-scoped (an evaluation stage, an
 * officer's name) ever reaches this payload. Re-verified 2026-09-15 by
 * reading that function directly rather than assuming a shape.
 */
export interface ApplicationSummary {
  id: string;
  referenceNumber: string;
  serviceDomain: string;
  permitType: string;
  applicationAction: string;
  businessId: string | null;
  businessName: string | null;
  /**
   * Migration 067: who the application is for. The server derives it from
   * `form.applyingAs`, else from whether a business is named. Absent from an
   * older server.
   */
  applyingAs?: 'residential' | 'business';
  location: string | null;
  /** The permit this Renewal/Amendment renews, when it's a real one already on file. Null for New, and also null on the unverified claim path — see priorPermitClaim. */
  renewsPermitNumber: string | null;
  /** The permit this Renewal/Amendment renews, self-reported because it predates eBPCO. Never verified. Mutually exclusive with renewsPermitNumber. */
  priorPermitClaim: string | null;
  lifecycleStatus: string;
  /** The coarse, citizen-facing status — computed server-side. Prefer this over deriving one locally from lifecycleStatus. */
  applicantStatus: string;
  requiresApplicantAction: boolean;
  dateSubmitted: string | null;
  updatedAt: string;
  openInstructionCount: number;
  /** The applicant's own answers, as filed. */
  form: Record<string, unknown>;
  /** Absent — not present as a key at all — when the LGU's charter has no pledge for this permit type. */
  classification?: string;
  pledge?: {
    pledgedWorkingDays: number;
    dueDate: string | null;
    approximate: boolean;
    suspended: boolean;
    suspendedSince: string | null;
  };
  payment: {
    status: 'Not Yet Available' | 'Pending Verification' | 'Paid' | 'Overdue';
    /** Absent — not present, not null — until an officer has issued one. No key means no amount to render, not zero. */
    orderOfPayment?: {
      number: string;
      assessedAt: string;
      dueDate: string | null;
      feeScheduleVersion: string;
      fees: {
        filing: number;
        processing: number;
        architectural: number;
        structural: number;
        electrical: number;
        others: number;
      };
      totalCentavos: number;
    };
  };
}

/**
 * `GET /limits` — `@Public()`, no token needed: an upload screen has to
 * validate a file before the citizen has signed in to send it.
 */
export interface LimitsResponse {
  upload: {
    /** The largest whole REQUEST the server will read. Over this is a bare 413, not a problem document. */
    maxRequestBytes: number;
    /** The largest FILE that fits once base64 + envelope overhead is accounted for — the number a client actually needs. */
    maxFileBytes: number;
    encoding: 'base64-in-json';
  };
}

/**
 * `POST /documents` — upload not yet attached to an application (or
 * attached directly, if `applicationId`/`requirementCode` are given).
 */
export interface UploadDocumentRequest {
  fileName: string;
  label: string;
  applicationId?: string | null;
  requirementCode?: string | null;
  /**
   * The citizen's own document this upload copies (reusing it on another
   * application). Without it, a file they already have is refused 409 — see
   * `duplicateOf`.
   */
  reuseOf?: string | null;
  contentBase64: string;
}

export interface UploadDocumentResult {
  documentId: string;
  status: string;
  removedMetadata: string[];
}

/**
 * `POST /businesses` and `GET /businesses` — matches `businessShape` in
 * `businesses.controller.ts` exactly, `.strict()` on the server.
 * `registrationNumber`/`dateRegistered` are REQUIRED here — unlike the old
 * local-only mock, the server does not generate these itself.
 */
export interface SubmitBusinessRequest {
  name: string;
  category: 'Retail' | 'Food Service' | 'Services' | 'Manufacturing' | 'Construction' | 'Transport' | 'Agriculture' | 'Other';
  street: string;
  barangay: string;
  city: string;
  province: string;
  registrationNumber: string;
  /** YYYY-MM-DD. */
  dateRegistered: string;
}

/** A warning the server gives with a saved business, never a refusal (standards round, ED-08). */
export interface BusinessWarning {
  code: 'same-name' | string;
  message: string;
  businessId: string;
}

export interface BusinessSummary extends SubmitBusinessRequest {
  id: string;
  status: string;
  /** Saved, but worth a look: the same owner has a business with the same name. Absent from an older server. */
  warnings?: BusinessWarning[];
  /**
   * In the Municipality's business registry before eBPCO, imported from it
   * and matched to this account by an officer (migration 069). Absent from an
   * older server.
   */
  importedBeforeEbpco?: boolean;
}

/**
 * `PATCH /businesses/:id` — matches `businessUpdateShape` in
 * `businesses.controller.ts`: the owner-editable subset only. `status` is
 * not here at all — the server rejects it (`.strict()`). The registration
 * number and date may be corrected by the owner until an application filed
 * under the business reaches the office; after that the server answers 409
 * and the office corrects them (QA TC-24, server migration 064).
 */
export interface UpdateBusinessRequest {
  name: string;
  category: SubmitBusinessRequest['category'];
  street: string;
  barangay: string;
  city: string;
  province: string;
  registrationNumber?: string;
  /** YYYY-MM-DD. */
  dateRegistered?: string;
}

/** `GET /businesses` — `{ data }`, not a bare array. */
export interface BusinessListResponse {
  data: BusinessSummary[];
}

/**
 * `GET /notifications` — matches the wire shape built by
 * `NotificationsController.feed()` exactly (it does its own field-by-field
 * translation from the domain, so this is the contract, not an internal
 * shape leaking through).
 */
export type NotificationCategory =
  'applicationUpdates' | 'payments' | 'permitStatus' | 'documentReminders' | 'appointments' | 'account';

export interface NotificationEntry {
  id: string;
  type: string;
  category: NotificationCategory;
  applicationId: string | null;
  title: string;
  body: string;
  deepLink: string | null;
  createdAt: string;
  readAt: string | null;
  resolvedAt: string | null;
  requiresAction: boolean;
}

export interface NotificationFeedResponse {
  data: NotificationEntry[];
  nextCursor: string | null;
  unresolvedCount: number;
}

/**
 * `GET /me/changes` — the live-update check (`LiveRefresh`). `v` is a version
 * of everything this citizen can see: equal to the last one, nothing changed.
 * `t` has one stamp per topic (applications, payments, notifications,
 * account), saying what did.
 */
export interface ChangeStampResponse {
  v: string;
  t: Record<string, string>;
}

/**
 * `GET`/`PUT /notification-preferences` — a boolean per category (true means
 * NOT muted, i.e. "send me this"), plus one shared do-not-disturb window.
 * `start`/`end` are `HH:MM`, required even when `enabled` is false so
 * switching quiet hours off does not lose the times a citizen already set.
 */
export interface QuietHours {
  enabled: boolean;
  start: string;
  end: string;
}

export interface NotificationPreferencesResponse {
  categories: Record<NotificationCategory, boolean>;
  quietHours: QuietHours;
}

/** `POST /me/export` — RA 10173 §18 data portability. Same request replayed while queued, not a new one. */
export interface ExportRequestResult {
  requestId: string;
  requestedAt: string;
}

/** `GET /me/export/{requestId}` — polled, not pushed: no notification catalog entry exists for this yet. */
export interface ExportStatusResult {
  requestId: string;
  status: string;
  requestedAt: string;
  completedAt: string | null;
  expiresAt: string | null;
  byteSize: number | null;
  sha256: string | null;
  failureDetail: string | null;
}

/** `GET /me/export/{requestId}/content` — a short-lived signed URL, not the bytes. */
export interface ExportContentResult {
  url: string;
}

/** `DELETE /me` — RA 10173 §16(e) right to erasure. */
export interface ErasureReceipt {
  acceptedAt: string;
  erasedCategories: string[];
  retainedCategories: { category: string; basis: string; until: string | null }[];
}

/**
 * `POST /applications/{id}/payments` — submit proof of payment against an
 * already-issued Order of Payment. Matches `paymentShape` in
 * `applicant-write.controller.ts` exactly.
 */
export interface SubmitPaymentRequest {
  referenceNumber: string;
  /** 'GCash' is accepted too (ebpco-api 071), but a GCash payment is lodged by its checkout, never through here. */
  method: 'Bank Transfer' | 'Onsite' | 'GCash';
  /** YYYY-MM-DD. */
  paidOn: string;
  amountCentavos: number;
  /** A real, already-uploaded document id (see `UploadDocumentResult`) — the bank-transfer receipt, if any. */
  proofDocumentId?: string | null;
  /** The bank's own reference number, Bank Transfer only (standards round, ED-30). New API only. */
  bankReference?: string | null;
}

export interface SubmitPaymentResult {
  paymentId: string;
  /** True when this was a retried Idempotency-Key, not a new submission. */
  replayed: boolean;
  /** Whether this payment settles the balance in full. */
  settles: boolean;
}

/**
 * `POST /applications` — matches `submissionShape` in
 * `applicant-write.controller.ts` exactly, `.strict()` on the server: a
 * field not listed here is refused 400, not silently dropped.
 */
export interface SubmitApplicationRequest {
  permitType: string;
  applicationAction: 'New' | 'Renewal' | 'Amendment';
  /** The permit this renews/amends, as printed on the applicant's copy. Must already be on file — the server resolves it against issued permits. Use this OR priorPermitClaim, never both. */
  renewsPermitNumber?: string | null;
  /** The permit this renews/amends, when it predates eBPCO and so is not on file. Self-reported, never verified — requires a `prior-permit-proof` document attached. */
  priorPermitClaim?: string | null;
  /** A real business UUID, or null for a residential application (`form.applyingAs: 'residential'`). */
  businessId?: string | null;
  location?: string | null;
  /**
   * Standards round (6 Dec 2026, ED-12): the site's barangay (one of the LGU's barangays)
   * and its street/purok; the server builds `location` from them. Sent only
   * to the new API (its status map answered): an older one's `.strict()`
   * refuses them, and takes `location` alone.
   */
  siteBarangay?: string | null;
  siteStreet?: string | null;
  /** Real, already-uploaded document ids. Empty until document upload is wired (Stage 6). */
  documentIds?: string[];
  form?: Record<string, unknown>;
  /** Files at Draft instead of Submitted — a real, resumable row with a real reference number, just not yet filed. */
  saveAsDraft?: boolean;
}

/**
 * `PATCH /applications/{id}` — keeps editing a Draft. Every field optional:
 * a partial save is the normal case, the citizen changed one thing and
 * nothing else. Mirrors `SubmitApplicationRequest` minus the fields a Draft
 * cannot change about itself (there are none) plus `documentIds`, which
 * here means "attach these newly uploaded documents", not "replace the
 * whole set" — see `SubmissionService.updateDraft`'s own doc comment.
 */
export interface DraftPatchRequest {
  permitType?: string;
  applicationAction?: 'New' | 'Renewal' | 'Amendment';
  renewsPermitNumber?: string | null;
  priorPermitClaim?: string | null;
  businessId?: string | null;
  location?: string | null;
  siteBarangay?: string | null;
  siteStreet?: string | null;
  form?: Record<string, unknown>;
  documentIds?: string[];
}

/** `GET /applications` — `{ data, nextCursor }`, not a bare array (unlike documents/timeline). */
export interface ApplicationListResponse {
  data: ApplicationSummary[];
  nextCursor: string | null;
}

/** `GET /applications/{id}/timeline` — a bare array, applicant's own vocabulary (no `fromStatus`, no officer/office). */
export interface TimelineEntryResponse {
  status: string;
  occurredAt: string;
  remarks: string | null;
}

/**
 * `GET /applications/{id}/payments` — a bare array, every real payment
 * attempt this citizen has submitted, oldest first. Each submission is its
 * own row server-side (never updated in place), so a rejected attempt stays
 * visible here alongside whatever was submitted after it.
 */
export interface PaymentHistoryEntry {
  id: string;
  /** For a GCash payment, the checkout's own reference (`GC-TEST-…` in test mode). */
  referenceNumber: string;
  method: 'Bank Transfer' | 'Onsite' | 'GCash';
  amountCentavos: number;
  /** The real server vocabulary — no 'Rejected' value exists; a rejection resets this to 'Not Yet Available' and is told apart by `rejectionReason` below, not by status. */
  status: 'Not Yet Available' | 'Pending Verification' | 'Paid' | 'Overdue' | 'Voided' | 'Reversed' | 'Refunded';
  submittedAt: string;
  verifiedAt: string | null;
  officialReceiptNumber: string | null;
  /** Set only when THIS submission was rejected. Null means it never was. */
  rejectionReason: string | null;
  rejectedAt: string | null;
  /** Set only for a settled payment later Voided/Reversed/Refunded — a different, later kind of undo than a rejection. */
  exceptionReason: string | null;
  exceptionAt: string | null;
  /**
   * Standards round (6 Dec 2026, ED-34): what to SHOW — "Rejected" for a
   * rejected proof (stored 'Not Yet Available'), otherwise `status`. Keep
   * filtering on `status`. Absent from an API before the round.
   */
  displayStatus?: string;
  /** The day the citizen said they paid (YYYY-MM-DD, Manila; owner ED-25). Null for older payments; absent before the round. */
  paidOn?: string | null;
  /** The bank's own reference number on a bank transfer (owner ED-30). Absent before the round. */
  bankReference?: string | null;
}

/**
 * `GET /documents/me` — every document this citizen has ever uploaded,
 * attached or not. Used to return only unattached documents; broadened so a
 * document already doing duty on one application (`applicationId` set) is
 * still visible and still reusable on another — filing one permit must not
 * consume a citizen's only copy of a document.
 */
export interface DocumentHistoryEntry {
  id: string;
  label: string;
  fileName: string;
  contentType: string;
  /** A STRING — the column is a bigint and JSON numbers lose precision. */
  byteSize: string;
  uploadedAt: string;
  requirementCode: string | null;
  /** Null means NO EXPIRY RECORDED, never "does not expire". */
  expiresOn: string | null;
  /** When the issuing office certified it — not when it was uploaded. Null means NOT RECORDED. */
  certifiedOn: string | null;
  scanCleared: boolean;
  quarantined: boolean;
  /** Null means unattached — freely reusable. Set means it is currently doing duty on a real filing (still reusable; just not idle). */
  applicationId: string | null;
  applicationReference: string | null;
  /** Null for an unattached document — nothing has reviewed it because there is no application to review it against. */
  reviewStatus: DocumentReviewStatus | null;
  /**
   * Every application a copy of this FILE is on. The list shows each file
   * once, however many copies reuse made (ebpco-api 061). Absent from an
   * older server.
   */
  applications?: { id: string; referenceNumber: string | null }[];
  /** How many copies stand behind this entry. Absent from an older server. */
  copies?: number;
}

/** `GET /applications/{id}/requirements` — the checklist snapshot taken at filing, not the live catalogue. */
export interface RequirementsChecklistResponse {
  requirements: ReadonlyArray<{
    code: string;
    label: string;
    description: string;
    required: boolean;
    /** Paper copies to bring (ebpco-api 071); 0 when the server sent none (an older one). See `CitizenApiClient`. */
    hardCopies: number;
    hardCopyNote: string | null;
    documentIds: string[];
    status: 'provided' | 'not-provided';
  }>;
  unattributedDocuments: number;
  attributionComplete: boolean;
}

/** `GET /requirements/{permitType}` — the live checklist, before an application even exists: what a permit type currently asks for, as the LGU has it configured right now (`requirements.controller.ts`'s "applicant's copy" route). */
/**
 * `GET /applications/renewal-check` — whether a typed permit number may be
 * renewed or amended on this filing: issued by eBPCO to this citizen, for the
 * selected business, and (when one is given) of the same permit type. A
 * mismatch is a 200 with `valid: false`; `message` is written for the citizen
 * and shown under the field as-is. Filing re-checks on the server regardless.
 */
export type RenewalCheckResponse =
  | {
      valid: true;
      permit: { permitNumber: string; permitType: string; businessName: string | null; issuedDate: string; issuedOn?: string };
    }
  | {
      valid: false;
      reason: 'permit-not-found' | 'permit-business-mismatch' | 'permit-type-mismatch' | string;
      message: string;
    };

export interface PermitRequirementsResponse {
  permitType: string;
  /**
   * Who may apply for this type (migration 068). Absent from an older server:
   * read through `applicantKindsFrom`, which takes that as both.
   */
  applicantKinds?: ReadonlyArray<'residential' | 'business'>;
  /** The kind this checklist was built for, when `applyingAs` was sent. */
  applyingAs?: 'residential' | 'business';
  documents: ReadonlyArray<{
    code: string;
    label: string;
    description: string;
    required: boolean;
    /**
     * Set on a row asked only of one kind of applicant: the business's own
     * `business-signatory-authority` (optional). Such rows come back only
     * when `applyingAs` names that kind.
     */
    applicantKind?: 'residential' | 'business';
    /**
     * How many paper copies to bring (ebpco-api 071): 0 is online only, the
     * BFP's documents ask for 1. `CitizenApiClient` reads an absent value (an
     * older server) as 0 and an absent note as null.
     */
    hardCopies: number;
    hardCopyNote: string | null;
  }>;
}

/**
 * `GET /payment-methods` (ebpco-api 071) — a BARE ARRAY of the methods the
 * LGU accepts right now, ordered by name. GCash is listed only while its
 * provider is on, with `mode: 'test'` while that provider is the test one.
 */
export interface PaymentMethodOption {
  method: 'Bank Transfer' | 'Onsite' | 'GCash';
  label: string;
  instructions: string;
  mode?: 'test';
}

/** `POST /applications/{id}/payments/gcash` (201) — a new checkout for the Order of Payment in force. */
export interface GcashCheckoutStart {
  checkoutId: string;
  reference: string;
  /** PESOS, for display only (e.g. 6820.5); `amountCentavos` is the exact amount. */
  amount: number;
  amountCentavos: number;
  expiresAt: string;
  mode: 'test';
  /** The portal's own `/pay/gcash/{checkoutId}?t=…` page; the link's secret is in `t`. */
  checkoutUrl: string;
}

export type GcashCheckoutStatus = 'Pending' | 'Paid' | 'Failed' | 'Cancelled' | 'Expired';

/**
 * `GET /payments/gcash/checkouts/{id}?t=` — PUBLIC, token-checked, like a
 * gateway's hosted page: the amount, the reference and which application it
 * is for, and nothing about the person. A Pending checkout past `expiresAt`
 * reads as Expired.
 */
export interface GcashCheckoutView {
  checkoutId: string;
  reference: string;
  amount: number;
  amountCentavos: number;
  status: GcashCheckoutStatus;
  mode: 'test';
  merchant: string;
  /** For "Back to my application". */
  applicationId: string;
  applicationReference: string;
  permitType: string;
  expiresAt: string;
  completedAt: string | null;
}

/** `POST /payments/gcash/checkouts/{id}/simulate?t=` (200): the checkout as it now stands. */
export interface GcashSimulateResult extends GcashCheckoutView {
  /** The payment a 'paid' outcome lodged (Pending Verification); null otherwise. */
  paymentId: string | null;
  /** True when this outcome had already been recorded: the same result, not a second payment. */
  replayed: boolean;
}

/** `GET /permit-types` (migration 068) — who may apply for each active permit type. */
export interface PermitTypesResponse {
  items: ReadonlyArray<{
    permitType: string;
    applicantKinds?: ReadonlyArray<'residential' | 'business'>;
  }>;
}

export interface ResubmitResult {
  /** The NEW document. */
  documentId: string;
  supersedesDocumentId: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Missing';
  /**
   * Metadata stripped from the file — EXIF, GPS. Returned rather than silently
   * dropped, because a photograph of a site carries its coordinates and the
   * applicant is entitled to know the LGU removed them. **Show this.**
   */
  removedMetadata: string[];
}

/**
 * `GET /me/earlier-permits` (migration 069): a permit the Municipality issued
 * on paper before eBPCO, from its register, once an officer has matched it to
 * this account. Finished history: nothing to track, download or print.
 */
export interface EarlierPermit {
  id: string;
  /** eBPCO's own reference for the record, `PRE-<year>-<NNNNNN>`. */
  referenceNumber: string;
  permitType: string;
  /** The number on the paper permit, as the register writes it (may hold `/`, `.` or spaces). */
  permitNumber: string;
  /** YYYY-MM-DD. */
  dateIssued: string;
  /** YYYY-MM-DD, or null when the register gives none. */
  validUntil: string | null;
  location: string | null;
  scopeOfWork: string | null;
  businessName: string | null;
  /** The business it was issued for, when it is on this account (absent from an older server). */
  businessId?: string | null;
  issuedBy: string | null;
  /** The register's own page or logbook reference. */
  registerRef: string | null;
}

export interface EarlierPermitListResponse {
  data: EarlierPermit[];
}

/** `GET`/`POST /me/record-claims` — "this permit from before eBPCO is mine", decided by an officer. */
export interface RecordClaim {
  id: string;
  permitNumber: string;
  /** YYYY-MM-DD, as the citizen gave it. */
  dateIssued: string | null;
  orNumber: string | null;
  status: 'pending' | 'confirmed' | 'rejected';
  /** The officer's note; when declined, the reason. */
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface RecordClaimListResponse {
  data: RecordClaim[];
}

/** The date issued OR the OR number must come with the permit number (the server answers 400 otherwise). */
export interface RecordClaimRequest {
  permitNumber: string;
  /** YYYY-MM-DD. */
  dateIssued: string | null;
  orNumber: string | null;
}

export interface RecordClaimResult {
  claim: RecordClaim;
}
