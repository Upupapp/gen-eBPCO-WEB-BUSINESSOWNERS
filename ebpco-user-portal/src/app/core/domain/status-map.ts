import { signal } from '@angular/core';

/**
 * The ONE key -> label -> colour map per status family (standards round,
 * 6 Dec 2026; ED-33, EV-08), served by the API as GET /public/status-map so
 * the Admin Portal, this portal and the app say and colour a status the same
 * way. The stored keys stay as they are; this says how each one reads.
 *
 * `BUNDLED_STATUS_MAP` is a copy of the server's map, used ONLY when the call
 * fails (an API from before the standards round answers 404). One deliberate
 * difference: its civil status list is the five values that older API
 * accepts, so a citizen on the fallback is never offered a choice the server
 * would refuse (Live-in and Annulled arrive with the new API's own list).
 */

export type StatusColour = 'grey' | 'blue' | 'amber' | 'green' | 'red';

export interface StatusEntry {
  readonly label: string;
  readonly colour: StatusColour;
}

export type StatusFamilyName =
  | 'application' | 'applicantStatus' | 'payment' | 'gcashCheckout' | 'document' | 'assessment'
  | 'release' | 'delivery' | 'business' | 'verification' | 'recordClaim' | 'documentReview';

export type ChoiceListName = 'receiveBy' | 'releaseMethod' | 'sex' | 'civilStatus';

export interface StatusMap {
  readonly families: Readonly<Record<string, Readonly<Record<string, StatusEntry>>>>;
  readonly choices: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

const e = (label: string, colour: StatusColour): StatusEntry => ({ label, colour });

export const BUNDLED_STATUS_MAP: StatusMap = {
  families: {
    application: {
      Draft: e('Draft', 'grey'),
      Submitted: e('Submitted', 'blue'),
      Received: e('Received', 'blue'),
      'Document Verification': e('Document Verification', 'blue'),
      'Under Evaluation': e('Under Evaluation', 'blue'),
      'Revision Required': e('Revision Required', 'amber'),
      Assessed: e('Assessed', 'amber'),
      'Payment Submitted': e('Payment Submitted', 'blue'),
      'Payment Under Verification': e('Payment Under Verification', 'blue'),
      'Payment Verified': e('Payment Verified', 'blue'),
      'For Approval': e('For Approval', 'blue'),
      Approved: e('Approved', 'green'),
      'Permit Generated': e('Permit Generated', 'green'),
      'Ready for Release': e('Ready for Release', 'green'),
      'Out for Delivery': e('Out for Delivery', 'blue'),
      Released: e('Released', 'green'),
      Completed: e('Completed', 'green'),
      Rejected: e('Rejected', 'red'),
      Cancelled: e('Cancelled', 'grey'),
      Expired: e('Expired', 'red'),
    },
    applicantStatus: {
      Draft: e('Draft', 'grey'),
      Submitted: e('Submitted', 'blue'),
      'Under Review': e('Under Review', 'blue'),
      'Payment Verification': e('Payment Verification', 'blue'),
      Approved: e('Approved', 'green'),
      'Ready for Release': e('Ready for Release', 'green'),
      Rejected: e('Rejected', 'red'),
      Expired: e('Expired', 'red'),
    },
    payment: {
      'Not Yet Available': e('Not Yet Available', 'grey'),
      'Pending Verification': e('Pending Verification', 'blue'),
      Paid: e('Paid', 'green'),
      Overdue: e('Overdue', 'red'),
      Rejected: e('Rejected', 'red'),
      Voided: e('Voided', 'grey'),
      Reversed: e('Reversed', 'amber'),
      Refunded: e('Refunded', 'grey'),
    },
    gcashCheckout: {
      Pending: e('Pending', 'blue'),
      Paid: e('Paid', 'green'),
      Failed: e('Failed', 'red'),
      Cancelled: e('Cancelled', 'grey'),
      Expired: e('Expired', 'grey'),
    },
    document: {
      Pending: e('Pending', 'blue'),
      Approved: e('Approved', 'green'),
      Rejected: e('Rejected', 'red'),
      Missing: e('Missing', 'amber'),
    },
    assessment: {
      Draft: e('Draft', 'grey'),
      Submitted: e('Submitted', 'blue'),
      Approved: e('Approved', 'green'),
      Issued: e('Issued', 'green'),
      Withdrawn: e('Withdrawn', 'grey'),
    },
    release: {
      'Not Ready': e('Not Ready', 'grey'),
      'Ready for Release': e('Ready for Release', 'green'),
      Released: e('Released', 'green'),
    },
    delivery: {
      requested: e('Requested', 'blue'),
      'out-for-delivery': e('Out for Delivery', 'blue'),
      delivered: e('Delivered', 'green'),
      received: e('Received', 'green'),
      closed: e('Closed', 'grey'),
      returned: e('Returned', 'amber'),
    },
    business: {
      Active: e('Active', 'green'),
      Inactive: e('Inactive', 'grey'),
    },
    verification: {
      unsubmitted: e('Not Submitted', 'grey'),
      pending: e('Pending', 'blue'),
      verified: e('Verified', 'green'),
      rejected: e('ID not accepted', 'red'),
    },
    recordClaim: {
      pending: e('Pending', 'blue'),
      confirmed: e('Confirmed', 'green'),
      rejected: e('Rejected', 'red'),
    },
    // A document's review state (its 8-value vocabulary, not documents.status).
    // The server's map has no family for it yet, so this one is the portal's
    // own until it does; the colours follow the map's five. No review yet
    // ("" key) is "Not yet reviewed", grey: never the green of done.
    documentReview: {
      '': e('Not yet reviewed', 'grey'),
      Missing: e('Missing', 'amber'),
      Uploaded: e('Uploaded', 'blue'),
      Submitted: e('Submitted', 'blue'),
      'Under Review': e('Under Review', 'blue'),
      Accepted: e('Accepted', 'green'),
      Rejected: e('Rejected', 'red'),
      'Revision Required': e('Revision Required', 'amber'),
      Expired: e('Expired', 'red'),
    },
  },
  choices: {
    receiveBy: { pickup: 'Pick up at the office', delivery: 'Delivery by courier' },
    releaseMethod: {
      'Physical Claim': 'Picked up by the holder',
      'Authorized Representative': 'Picked up by a representative',
      'Courier Delivery': 'Delivered by courier',
    },
    sex: { Male: 'Male', Female: 'Female', 'Prefer not to say': 'Prefer not to say' },
    // The older API's five (see the module comment); the new API serves seven.
    civilStatus: { Single: 'Single', Married: 'Married', Widowed: 'Widowed', Separated: 'Separated', Divorced: 'Divorced' },
  },
};

const COLOURS: ReadonlySet<string> = new Set(['grey', 'blue', 'amber', 'green', 'red']);

/** The server's answer, if it has the shape this portal reads; null otherwise (then the bundled copy stays). */
export function parseStatusMap(body: unknown): StatusMap | null {
  if (typeof body !== 'object' || body === null) return null;
  const { families, choices } = body as { families?: unknown; choices?: unknown };
  if (typeof families !== 'object' || families === null) return null;
  const outFamilies: Record<string, Record<string, StatusEntry>> = {};
  for (const [family, entries] of Object.entries(families as Record<string, unknown>)) {
    if (typeof entries !== 'object' || entries === null) continue;
    const out: Record<string, StatusEntry> = {};
    for (const [key, entry] of Object.entries(entries as Record<string, unknown>)) {
      const { label, colour } = (entry ?? {}) as { label?: unknown; colour?: unknown };
      if (typeof label !== 'string' || label.trim() === '') continue;
      out[key] = { label, colour: typeof colour === 'string' && COLOURS.has(colour) ? colour as StatusColour : 'grey' };
    }
    outFamilies[family] = out;
  }
  if (!outFamilies['application'] || !outFamilies['applicantStatus']) return null;
  // A family the server does not serve (yet) keeps the bundled copy's.
  for (const [family, entries] of Object.entries(BUNDLED_STATUS_MAP.families)) {
    if (!outFamilies[family]) outFamilies[family] = { ...entries };
  }
  const outChoices: Record<string, Record<string, string>> = { ...BUNDLED_STATUS_MAP.choices };
  if (typeof choices === 'object' && choices !== null) {
    for (const [name, list] of Object.entries(choices as Record<string, unknown>)) {
      if (typeof list !== 'object' || list === null) continue;
      const out: Record<string, string> = {};
      for (const [key, label] of Object.entries(list as Record<string, unknown>)) {
        if (typeof label === 'string') out[key] = label;
      }
      if (Object.keys(out).length > 0) outChoices[name] = out;
    }
  }
  return { families: outFamilies, choices: outChoices };
}

/** A stored key's label and colour in one family; an unknown key reads as itself, grey. */
export function lookupStatus(map: StatusMap, family: StatusFamilyName, key: string | null | undefined): StatusEntry {
  const text = key ?? '';
  const entries = map.families[family];
  const entry = entries && Object.prototype.hasOwnProperty.call(entries, text) ? entries[text] : undefined;
  return entry ?? { label: text === '' ? '—' : text, colour: 'grey' };
}

/** The badge class for each colour (styles.scss). */
export const COLOUR_CLASS: Readonly<Record<StatusColour, string>> = {
  grey: 'badge-gray',
  blue: 'badge-blue',
  amber: 'badge-amber',
  green: 'badge-green',
  red: 'badge-red',
};

/**
 * The map in use: the bundled copy until GET /public/status-map answers
 * (StatusMapService), then the server's. A signal, so a screen already drawn
 * re-reads its labels when the server's map arrives.
 */
const current = signal<StatusMap>(BUNDLED_STATUS_MAP);

export function currentStatusMap(): StatusMap {
  return current();
}

export function useStatusMap(map: StatusMap): void {
  current.set(map);
}

/** A stored key's label and colour in one family of the map in use. */
export function statusEntry(family: StatusFamilyName, key: string | null | undefined): StatusEntry {
  return lookupStatus(current(), family, key);
}

/** The labelled choices of one list, in the server's order: sign-up and profile selects, pick-up vs delivery. */
export function choiceList(name: ChoiceListName): { value: string; label: string }[] {
  return Object.entries(current().choices[name] ?? {}).map(([value, label]) => ({ value, label }));
}

/** One choice's label; the value itself when the list does not know it. */
export function choiceLabel(name: ChoiceListName, value: string | null | undefined): string {
  const text = value ?? '';
  return current().choices[name]?.[text] ?? text;
}
