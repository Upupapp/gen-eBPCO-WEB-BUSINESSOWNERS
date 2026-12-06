import { lguFormUrl } from '../lgu/lgu-state';

/**
 * The blank forms a citizen is asked to upload filled in, keyed by the
 * requirement that asks for them.
 *
 * Only the Building Permit asks for one (2026-10-01, the server's own
 * requirement lists): the Unified Building Permit Form, which the applicant,
 * the lot owner and the engineer or architect sign and a notary notarises,
 * and the ancillary permit forms, signed and sealed by licensed professionals.
 * Neither can be signed online, so the citizen needs the blank one to print.
 * Every other permit is filed entirely online, so it gets no form: the link
 * sits on the document row that asks for the form, and nowhere else. The
 * mobile app does the same (its `permit_forms.dart`).
 *
 * The forms are the LGU's own: each LGU uploads them on the Admin Portal's
 * Settings page, and GET /lgu lists them under `forms`, keyed by permit type
 * (the API's form keys). This portal bundles none, since a bundled form would
 * be one municipality's printed form offered to every other one. A form the
 * LGU has not uploaded gets no link.
 */
export interface BlankForm {
  /** The API's form key: the permit type the form is for. */
  key: string;
  /** What the link reads. */
  label: string;
  /** The LGU's uploaded file on the API (GET /lgu `forms`), absolute. */
  url: string;
  /** The name it downloads under: the form's, the same as the mobile app's. */
  downloadName: string;
}

/** Requirement code (the server's) and label (shared with the static catalog), and the LGU form each asks for. */
const BLANK_FORMS: ReadonlyArray<{ code: string; requirementLabel: string; key: string; label: string }> = [
  { code: 'bpnc-unified-form', requirementLabel: 'Unified Building Permit Form',
    key: 'Building Permit', label: 'Unified Application Form for Building Permit' },
  { code: 'bpnc-ancillary-electrical', requirementLabel: 'Electrical Permit (ancillary application form)',
    key: 'Electrical Permit', label: 'Electrical Permit Form' },
  { code: 'bpnc-ancillary-fencing', requirementLabel: 'Fencing Permit (ancillary application form)',
    key: 'Fencing Permit', label: 'Fencing Permit Form' },
  { code: 'bpnc-ancillary-architectural', requirementLabel: 'Architectural Permit (ancillary application form)',
    key: 'Architectural Permit', label: 'Architectural Permit Form' },
  { code: 'bpnc-ancillary-sanitary-plumbing', requirementLabel: 'Sanitary/Plumbing Permit (ancillary application form)',
    key: 'Sanitary Permit', label: 'Sanitary Permit Form' },
  { code: 'bpnc-ancillary-mechanical', requirementLabel: 'Mechanical Permit (ancillary application form)',
    key: 'Mechanical Permit', label: 'Mechanical Permit Form' },
  { code: 'bpnc-ancillary-civil-structural', requirementLabel: 'Civil/Structural Permit (ancillary application form)',
    key: 'Civil / Structural Permit', label: 'Civil/Structural Permit Form' },
  { code: 'bpnc-ancillary-excavation', requirementLabel: 'Excavation Permit (ancillary application form)',
    key: 'Excavation Permit', label: 'Excavation and Ground Preparation Permit Form' },
  { code: 'bpnc-ancillary-electronics', requirementLabel: 'Electronics Permit (ancillary application form)',
    key: 'Electronics Permit', label: 'Electronics Permit Form' },
];

/** Every form key a requirement can ask for. */
export const BLANK_FORM_KEYS: readonly string[] = BLANK_FORMS.map((entry) => entry.key);

/**
 * The blank form the requirement asks the citizen to fill in and upload, or
 * null when it asks for no form (the usual answer) or the LGU uploaded none.
 * By the server's code first; by label for a requirement from the built-in
 * catalog, whose ids differ. Read when shown: the forms arrive with GET /lgu,
 * after the first paint.
 */
export function blankFormFor(code: string | null | undefined, label?: string | null): BlankForm | null {
  const entry = BLANK_FORMS.find((e) => e.code === code)
    ?? BLANK_FORMS.find((e) => label !== undefined && label !== null && e.requirementLabel === label);
  if (entry === undefined) return null;
  const url = lguFormUrl(entry.key);
  // A file name holds no slash: "Civil/Structural" downloads as "Civil-Structural".
  const downloadName = `${entry.label.replaceAll('/', '-')}.pdf`;
  return url === null ? null : { key: entry.key, label: entry.label, url, downloadName };
}
