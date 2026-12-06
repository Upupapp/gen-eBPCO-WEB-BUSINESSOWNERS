import { StatusEntry, currentStatusMap, lookupStatus } from './status-map';

// Canonical application status model — ported from the Admin Portal's
// core/domain/status.model.ts so the two apps describe the same record.
// This Citizen Portal only ever DISPLAYS the coarser citizen-facing label
// (see LIFECYCLE_TO_MOBILE_LABEL / applicantStatusOf below); the full
// 20-value lifecycle exists here so a future shared backend has one
// definition to implement, not two.
export type ApplicationLifecycleStatus =
  | 'Draft'
  | 'Submitted'
  | 'Received'
  | 'Document Verification'
  | 'Under Evaluation'
  | 'Revision Required'
  | 'Assessed'
  | 'Payment Submitted'
  | 'Payment Under Verification'
  | 'Payment Verified'
  | 'For Approval'
  | 'Approved'
  | 'Permit Generated'
  | 'Ready for Release'
  // Server migration 070: handed to a courier. Off the numbered happy path
  // below — a delivery goes Permit Generated / Ready for Release → Out for
  // Delivery → Completed (the citizen confirms), or back to Ready for Release
  // when the courier returns it.
  | 'Out for Delivery'
  | 'Released'
  | 'Completed'
  | 'Rejected'
  | 'Cancelled'
  | 'Expired';

export const LIFECYCLE_SEQUENCE: ApplicationLifecycleStatus[] = [
  'Draft',
  'Submitted',
  'Received',
  'Document Verification',
  'Under Evaluation',
  'Assessed',
  'Payment Submitted',
  'Payment Under Verification',
  'Payment Verified',
  'For Approval',
  'Approved',
  'Permit Generated',
  'Ready for Release',
  'Released',
  'Completed',
];

const TERMINAL_STATUSES: ReadonlySet<ApplicationLifecycleStatus> = new Set([
  'Rejected',
  'Cancelled',
  'Expired',
  'Completed',
]);

export function isTerminalStatus(status: ApplicationLifecycleStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

/**
 * The server's placeholder on a draft, since server migration 064 (QA
 * TC-37, 2026-10-03): the official E-BPCO number is assigned when the
 * application is filed, so an abandoned draft leaves no gap in the numbering.
 */
export const DRAFT_REFERENCE_PREFIX = 'DRAFT-';
export const DRAFT_REFERENCE_LABEL = 'Draft (no number yet)';

/** What to show for an application's number: a draft's placeholder is not one. */
export function displayReference(reference: string): string {
  return reference.startsWith(DRAFT_REFERENCE_PREFIX) ? DRAFT_REFERENCE_LABEL : reference;
}

/** The citizen-facing vocabulary — identical to ebpco-mobile's ApplicationStatus. Every screen in this portal renders this, never the raw 20-value lifecycle. */
export type ApplicantStatus =
  | 'Draft'
  | 'Submitted'
  | 'Under Review'
  | 'Payment Verification'
  | 'Approved'
  | 'Ready for Release'
  | 'Rejected'
  // Standards round (6 Dec 2026, EV-01): an expired application is Expired,
  // not Rejected — nobody refused it; an Order went unpaid or a revision
  // unanswered. The server's applicantStatus says so too.
  | 'Expired';

export const LIFECYCLE_TO_APPLICANT_STATUS: Record<ApplicationLifecycleStatus, ApplicantStatus> = {
  Draft: 'Draft',
  Submitted: 'Submitted',
  Received: 'Submitted',
  'Document Verification': 'Under Review',
  'Under Evaluation': 'Under Review',
  'Revision Required': 'Under Review',
  Assessed: 'Payment Verification',
  'Payment Submitted': 'Payment Verification',
  'Payment Under Verification': 'Payment Verification',
  'Payment Verified': 'Payment Verification',
  'For Approval': 'Payment Verification',
  Approved: 'Approved',
  'Permit Generated': 'Approved',
  'Ready for Release': 'Ready for Release',
  'Out for Delivery': 'Ready for Release',
  Released: 'Ready for Release',
  Completed: 'Ready for Release',
  Rejected: 'Rejected',
  Cancelled: 'Rejected',
  Expired: 'Expired',
};

/** A status this portal knows. The server may add one before the portal learns it; that must never break a screen. */
export function isKnownStatus(status: string): status is ApplicationLifecycleStatus {
  return Object.prototype.hasOwnProperty.call(LIFECYCLE_TO_APPLICANT_STATUS, status);
}

export function applicantStatusOf(status: ApplicationLifecycleStatus): ApplicantStatus {
  // An unknown status is still the office working on it.
  return isKnownStatus(status) ? LIFECYCLE_TO_APPLICANT_STATUS[status] : 'Under Review';
}

/**
 * Which entry of the ONE status map (GET /public/status-map, standards round
 * 6 Dec 2026) a citizen's pill shows for a lifecycle status. The label and
 * colour come from the map; this only picks the key.
 *
 * Mostly the citizen category (`applicantStatus`: Submitted, Under Review,
 * Payment Verification, Approved, Ready for Release, Rejected, Expired). A
 * few statuses show their own lifecycle name, because the category's word
 * would say something that did not happen: "Rejected" on an application the
 * citizen withdrew (found live 2026-09-25), "Ready for Release" on one
 * already collected (2026-09-27), "Payment Verification" on a verified
 * payment (2026-09-28), "Under Review" / "Payment Verification" while the
 * office waits on the citizen (2026-09-30), and a courier hand-off.
 * Categories (filters, counts) are unchanged.
 */
const OWN_NAME_ON_PILL: ReadonlySet<string> = new Set([
  'Revision Required', 'Assessed', 'Payment Verified', 'Out for Delivery', 'Released', 'Completed', 'Cancelled',
]);

export function citizenStatusKey(
  status: ApplicationLifecycleStatus | string,
  applicantStatus?: string | null,
): { family: 'application' | 'applicantStatus'; key: string } {
  if (status === 'For Approval') return { family: 'application', key: 'Payment Verified' };
  if (OWN_NAME_ON_PILL.has(status)) return { family: 'application', key: status };
  if (isKnownStatus(status)) return { family: 'applicantStatus', key: LIFECYCLE_TO_APPLICANT_STATUS[status] };
  // A status this portal does not know yet: the server's own category when it
  // sent one, else the status as the server wrote it (grey).
  if (applicantStatus) return { family: 'applicantStatus', key: applicantStatus };
  return { family: 'application', key: String(status ?? '') };
}

/** The citizen pill's label and colour for a lifecycle status, from the status map. */
export function applicantStatusEntry(status: ApplicationLifecycleStatus | string, applicantStatus?: string | null): StatusEntry {
  const { family, key } = citizenStatusKey(status, applicantStatus);
  return lookupStatus(currentStatusMap(), family, key);
}

/** The word on the citizen's pill (English status name, from the status map). */
export function applicantStatusLabel(status: ApplicationLifecycleStatus | string): string {
  return applicantStatusEntry(status).label;
}

/**
 * The short plain phrase that may sit beside the pill (owner ruling EV-24:
 * the pill is the English status name; a plain phrase may sit beside it).
 * Only where the status waits on the citizen or ended without a refusal.
 */
export function citizenStatusPhrase(status: ApplicationLifecycleStatus | string): string | null {
  switch (status) {
    case 'Revision Required': return 'Waiting for your changes';
    case 'Assessed': return 'Waiting for your payment';
    case 'Out for Delivery': return 'On its way to you';
    case 'Expired': return 'Not completed in time';
    default: return null;
  }
}

/** Plain-language "what happens next" line for the Application Details screen, keyed by the internal lifecycle status. */
export const NEXT_STEP_TEXT: Record<ApplicationLifecycleStatus, string> = {
  Draft: 'Finish your application and submit it when ready.',
  Submitted: 'Your application has been received and is queued for review.',
  Received: 'Your application has been received and is queued for review.',
  'Document Verification': 'Your submitted documents are being checked for completeness.',
  'Under Evaluation': 'Your application is under technical evaluation by the reviewing office.',
  'Revision Required': 'The office returned your application. Read what they need below, fix it, then click Send Back to the Office.',
  Assessed: 'An Order of Payment has been issued. Please view your assessment and proceed to payment.',
  'Payment Submitted': 'Your payment has been submitted and is awaiting verification.',
  'Payment Under Verification': 'Your payment is being verified by the collecting office.',
  'Payment Verified': 'Your payment has been verified. Your application is proceeding to final approval.',
  'For Approval': 'Your application is awaiting final approval.',
  Approved: 'Your application has been approved. Your permit is being generated.',
  'Permit Generated': 'Your permit has been generated and is being prepared for release.',
  'Ready for Release': 'Your permit is ready for release. Visit the issuing office or check for pickup instructions.',
  'Out for Delivery': 'Your permit is on its way by courier. Confirm here when you receive it.',
  Released: 'Your permit has been released.',
  Completed: 'This application is complete.',
  Rejected: 'Your application was rejected. See remarks for details.',
  Cancelled: 'This application was cancelled.',
  Expired: 'This application has expired.',
};

/** The "what happens next" line, with a plain one for a status the portal does not know yet. */
export function nextStepTextOf(status: ApplicationLifecycleStatus): string {
  return isKnownStatus(status) ? NEXT_STEP_TEXT[status] : 'The office is working on your application. Check back here for updates.';
}

export type EvaluationStage = 'Initial' | 'Zoning' | 'Fire Safety' | 'OBO' | 'Final Approval';
export type EvaluationResult = 'Pending' | 'Passed' | 'Revision Required' | 'Rejected';

export type PaymentStatus = 'Not Yet Available' | 'Pending Verification' | 'Partially Paid' | 'Paid' | 'Overdue';

export type PermitReleaseStatus = 'Not Ready' | 'Ready for Release' | 'Released';
