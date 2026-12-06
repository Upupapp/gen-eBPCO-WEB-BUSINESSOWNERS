import { ALL_PERMIT_TYPES, ApplicationAction, PermitType } from './permit.model';
import { OFFICES } from './lgu-contact';

// The single source of truth for "what documents does permit type X need."
// Transcribed directly from the Admin Portal's
// core/domain/requirements-catalog.ts — same 19 entries, same document
// labels/required flags, same verification-status honesty convention. Do
// not invent or drop a document here without updating the Admin Portal's
// copy too; the two must stay in sync until a shared backend serves both.
export interface RequirementDocument {
  id: string;
  label: string;
  required: boolean;
  description?: string;
  /**
   * Asked only of this kind of applicant (migration 068): today just the
   * business's optional signing authority. Absent means everyone.
   */
  applicantKind?: 'residential' | 'business';
  /**
   * How many paper copies to bring (ebpco-api 071). Hard copies are up to the
   * LGU, which may do away with them, so 0 (online only) is the default; the
   * BFP requires one. Absent reads as 0. Shown through `hardCopiesText`.
   */
  hardCopies?: number;
  /** Where or why, under the count (the BFP's: where to submit it). Null or absent when there is none. */
  hardCopyNote?: string | null;
}

/** The one line above a document list that says how documents are sent; each one needing paper says so itself. */
export const ONLINE_ONLY_NOTE = 'Upload everything online. Paper copies only where marked.';

/**
 * The chip on a document that needs paper copies ("Hard copies: 1"); null for
 * one sent online only. "Online only" is said once above a list
 * (ONLINE_ONLY_NOTE), not on every row: 21 rows of "Online only, no hard copy"
 * buried the one real paper requirement (design review I13; this replaces
 * CONTRACT2 §3's per-row line).
 */
export function hardCopiesText(hardCopies: number | undefined): string | null {
  return hardCopies !== undefined && hardCopies > 0 ? `Hard copies: ${hardCopies}` : null;
}

/**
 * A description without the "Only if applicable:" it opens with on some
 * server rows (071): the chip or the section already says If applicable, and
 * the two read as the same words twice (design review I13). The backend's own
 * text is for a migration to fix; this keeps the screen clean meanwhile.
 */
export function withoutIfApplicablePrefix(description: string | null | undefined): string {
  const text = (description ?? '').trim();
  const rest = text.replace(/^only if applicable\s*[:—-]\s*/i, '');
  if (rest === text) return text;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/**
 * One row of the server's checklist (`GET /requirements/{permitType}`, as
 * `CitizenApiClient` hands it over) as this portal's own document shape.
 */
export function requirementFromApi(row: {
  code: string; label: string; description: string; required: boolean;
  applicantKind?: 'residential' | 'business'; hardCopies: number; hardCopyNote: string | null;
}): RequirementDocument {
  return {
    id: row.code,
    label: row.label,
    required: row.required,
    description: withoutIfApplicablePrefix(row.description) || undefined,
    ...(row.applicantKind ? { applicantKind: row.applicantKind } : {}),
    hardCopies: row.hardCopies,
    hardCopyNote: row.hardCopyNote,
  };
}

/**
 * Where an entry's documents came from, as the Admin Portal's catalog says it:
 * LGU_OFFICIAL_FORM_VERIFIED when built from an official form read in full (the
 * BFP's national FSEC and FSIC forms); PENDING_LGU_VERIFICATION until the
 * Municipality's own office confirms its checklist.
 */
export type SourceVerificationStatus = 'LGU_OFFICIAL_FORM_VERIFIED' | 'PENDING_LGU_VERIFICATION';

export interface ApplicationTypeRequirements {
  permitType: PermitType;
  requiredForm: string;
  documents: RequirementDocument[];
  /**
   * Present only where the checklist genuinely differs by application
   * action — today just Building Permit, since backend migration 047
   * consolidated its three former permit-type entries ('– New
   * Construction' / '– Renovation / Alteration' / '– Addition / Extension')
   * into one. `documents` above still holds a real, non-empty answer (the
   * 'New' set) for any caller that reads only that field.
   */
  documentsByAction?: Partial<Record<ApplicationAction, RequirementDocument[]>>;
  reviewingOffice: string;
  validityMonths: number | null;
  validityRules: string;
  verificationStatus: SourceVerificationStatus;
  sourceNote: string;
}

function doc(id: string, label: string, required: boolean, description?: string): RequirementDocument {
  return { id, label, required, description, hardCopies: 0, hardCopyNote: null };
}

/** The BFP's note on every document it checks (stage 'Fire Safety' on the server, 071), worded for any LGU as the API words it (079). */
const BFP_HARD_COPY_NOTE = 'The BFP requires a hard copy. Submit it at the local BFP fire station.';

/** A document the BFP checks: one hard copy, as 071 sets for the Fire Safety stage. */
function bfp(d: RequirementDocument): RequirementDocument {
  return { ...d, hardCopies: 1, hardCopyNote: BFP_HARD_COPY_NOTE };
}

const FSEC_DESCRIPTION =
  'Issued by the Bureau of Fire Protection, not by the Municipality. Apply online at BFP-FSIS (fsis.e-bfp.com) or at your local BFP fire station, then upload the FSEC you receive here.';

const COMMON_DOCS: RequirementDocument[] = [
  doc('land-title', 'Land Title or Tax Declaration of the property', true),
  doc('owner-consent', "Owner's Written Consent (if applicant is not the lot owner)", false),
  doc('brgy-clearance', 'Barangay Clearance', true),
  doc('locational', 'Locational Clearance / Zoning Certification', true),
  doc('valid-id', 'Valid Government-Issued ID of Applicant/Owner', true),
];

const COMMON_DOCS_NO_LOCATIONAL: RequirementDocument[] = COMMON_DOCS.filter((d) => d.id !== 'locational');

const PENDING_NOTE =
  "Documentary requirements follow the generic national-law/reference format (PD 1096 for building-related permits, RA 9514 for fire-safety permits); the Municipality's own confirmed checklist for this specific permit type is still pending verification with the Office of the Building Official — confirm before production launch.";

// `prior-permit-proof`'s id and wording match the backend's own seed (053)
// exactly, on both these lists — the wizard's `isRequired()` override keys
// on this literal id to make it required specifically on the claim path
// (eBPCO has no matching permit on file for this citizen), the same as the
// live, staff-published checklist already does.
const RENOVATION_ALTERATION_DOCS: RequirementDocument[] = [
  ...COMMON_DOCS,
  bfp(doc('fsec', 'Fire Safety Evaluation Clearance (FSEC)', true, FSEC_DESCRIPTION)),
  doc('renovation-plan', 'Renovation/Alteration Plans (signed and sealed)', true),
  doc('prior-permit-proof', 'Copy of your existing/prior permit', false),
  doc('renovation-bom', 'Bill of Materials and Specifications', true),
  doc('renovation-prc', 'PRC License and PTR of Engineer/Architect of Record', true),
];

const ADDITION_EXTENSION_DOCS: RequirementDocument[] = [
  ...COMMON_DOCS,
  bfp(doc('fsec', 'Fire Safety Evaluation Clearance (FSEC)', true, FSEC_DESCRIPTION)),
  doc('addition-plan', 'Addition / Extension Plans (signed and sealed)', true),
  doc('prior-permit-proof', 'Copy of your existing/prior permit', false),
  // If applicable since 071, with the server's own description.
  doc('addition-struct-plan', 'Structural Analysis for the added load (signed and sealed)', false, 'When the added load needs structural computations, as the Office of the Building Official advises.'),
  doc('addition-bom', 'Bill of Materials and Specifications', true),
  doc('addition-prc', 'PRC License and PTR of Engineer/Architect of Record', true),
];

export const REQUIREMENTS_CATALOG: Record<PermitType, ApplicationTypeRequirements> = {
  'Building Permit': {
    permitType: 'Building Permit',
    requiredForm: 'Unified Building Permit Form',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance; work must commence within one year or the permit lapses and must be renewed.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: "Transcribed from one Office of the Building Official's own \"Building Permit Documentary Requirements\" checklist. Another municipality's may ask for more or less, so it stays pending until the Municipality's own is checked.",
    documents: [
      doc('bpnc-oct-tct', 'Certified True Copy of OCT/TCT', true, 'Or Deed of Sale, Deed of Donation, Lease Contract, or Assignment of Rights if not the registered owner.'),
      doc('bpnc-survey-plan', 'Survey Plan', true),
      doc('bpnc-design-plans', 'Design Plans (duly signed and sealed)', true, 'Architectural, Civil/Structural, Electrical, Sanitary/Plumbing, and Mechanical as applicable.'),
      doc('bpnc-unified-form', 'Unified Building Permit Form', true),
      doc('bpnc-ancillary-electrical', 'Electrical Permit (ancillary application form)', false, 'If the project scope includes electrical work.'),
      doc('bpnc-ancillary-fencing', 'Fencing Permit (ancillary application form)', false, 'If the project scope includes fencing.'),
      doc('bpnc-ancillary-architectural', 'Architectural Permit (ancillary application form)', false),
      doc('bpnc-ancillary-sanitary-plumbing', 'Sanitary/Plumbing Permit (ancillary application form)', false, 'If the project scope includes sanitary/plumbing work.'),
      doc('bpnc-ancillary-mechanical', 'Mechanical Permit (ancillary application form)', false, 'If the project scope includes mechanical work.'),
      doc('bpnc-ancillary-civil-structural', 'Civil/Structural Permit (ancillary application form)', false),
      doc('bpnc-ancillary-excavation', 'Excavation Permit (ancillary application form)', false, 'If the project scope includes excavation.'),
      doc('bpnc-ancillary-electronics', 'Electronics Permit (ancillary application form)', false, 'If the project scope includes electronics/communications installation.'),
      doc('bpnc-cost-estimate', 'Cost Estimate (duly signed and sealed)', true),
      doc('bpnc-technical-specs', 'Technical Specifications (duly signed and sealed)', true),
      // The four "if applicable" documents (LGU, 4 Nov 2026; ebpco-api 071):
      // not asked of every project, with the server's own descriptions.
      doc('bpnc-structural-design-analysis', 'Structural Design and Analysis', false, 'For structures that need structural computations, as the Office of the Building Official advises.'),
      doc('bpnc-soil-analysis', 'Soil Analysis / Plate Load Test / Seismic Analysis', false, 'When the structural design or the Building Official calls for it.'),
      doc('bpnc-professional-licenses', 'Valid Licenses (PRC) of all involved professionals', true),
      doc('bpnc-valid-id', 'Valid ID of Applicant and Owner of Lot', true),
      doc('bpnc-zoning-locational', 'Zoning / Locational Clearance', true, `Issued by the ${OFFICES.zoning.name}.`),
      bfp(doc('bpnc-fire-safety-clearance', 'Fire Safety Evaluation Clearance', true, FSEC_DESCRIPTION)),
      doc('bpnc-construction-safety-health', 'Approved Construction Safety and Health Program', false, 'Not required for the building permit since NBCDO Memorandum Circular No. 02, s. 2026. Your contractor files the CSHP with DOLE before construction starts; attach the approved CSHP here only if you already have it.'),
      doc('bpnc-road-clearance', 'Road Clearance', false, 'Issued by DPWH or the Provincial Engineering Office. Only if the project is along, or opens onto, a national or provincial road.'),
    ],
    // 047 mapped New Construction -> 'New', Renovation/Alteration -> 'Renewal',
    // Addition/Extension -> 'Amendment', in the order the product owner gave
    // the three names in. `documents` above IS the 'New' set — see
    // `documentsFor()` below, which falls back to it for an action with no
    // entry here.
    documentsByAction: {
      Renewal: RENOVATION_ALTERATION_DOCS,
      Amendment: ADDITION_EXTENSION_DOCS,
    },
  },
  'Demolition Permit': {
    permitType: 'Demolition Permit',
    requiredForm: 'Application for Demolition Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 6,
    validityRules: 'Valid for six (6) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('demolition-method', 'Method of Demolition / Work Plan', true),
      doc('demolition-safety', 'Structural Safety Assessment and Safety Measures Plan', true),
      doc('demolition-prc', 'PRC License and PTR of Engineer of Record', true),
      doc('demolition-utility-clearance', 'Utility Disconnection Clearance (water/power)', false),
    ],
  },
  'Zoning / Locational Clearance': {
    permitType: 'Zoning / Locational Clearance',
    requiredForm: 'Application for Locational Clearance / Certificate of Zoning Compliance (Form FM-MPD-12)',
    reviewingOffice: OFFICES.zoning.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance, per standard LGU clearance practice.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: "Transcribed from one municipality's own planning office form (FM-MPD-12); not verified for this Municipality until checked against its own. This clearance is itself a prerequisite document for most other permit types.",
    documents: [
      ...COMMON_DOCS_NO_LOCATIONAL,
      doc('zoning-letter-request', 'Notarized Letter Request addressed to the Zoning Administrator', true),
      doc('zoning-site-plan', 'Site Development Plan', true),
      doc('zoning-vicinity-map', 'Vicinity Map', true),
      doc('zoning-sketch-plan', 'Sketch Plan of the House', true),
      doc('zoning-bom', 'Bill of Materials', true),
      doc('zoning-ownership', 'Proof of Ownership', true),
      doc('zoning-tax-dec', 'Tax Declaration / Certificate of Title (COT) / OCT', true),
      doc('zoning-land-tax', 'Land Tax Receipt (Current Year)', true),
      doc('zoning-brgy-building-clearance', 'Barangay Building Clearance', true),
      doc('zoning-cedula', 'Cedula (Photocopy)', true),
      doc('zoning-dpwh', 'DPWH Clearance (if applicable)', false),
      doc('zoning-ecc', 'Environmental Compliance Certificate / ECC (if applicable)', false),
    ],
  },
  'Architectural Permit': {
    permitType: 'Architectural Permit',
    requiredForm: 'Application for Architectural Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('arch-plan', 'Architectural Plans (signed and sealed)', true),
      doc('arch-prc', 'PRC License and PTR of Architect of Record', true),
    ],
  },
  'Civil / Structural Permit': {
    permitType: 'Civil / Structural Permit',
    requiredForm: 'Application for Civil / Structural Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('struct-plan', 'Structural Plans (signed and sealed)', true),
      doc('struct-analysis', 'Structural Design Analysis', true),
      doc('struct-prc', 'PRC License and PTR of Civil Engineer of Record', true),
    ],
  },
  'Electrical Permit': {
    permitType: 'Electrical Permit',
    requiredForm: 'Application for Electrical Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('elec-plan', 'Electrical Plans (signed and sealed)', true),
      doc('elec-prc', 'PRC License and PTR of Professional Electrical Engineer of Record', true),
    ],
  },
  'Mechanical Permit': {
    permitType: 'Mechanical Permit',
    requiredForm: 'Application for Mechanical Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('mech-plan', 'Mechanical Plans (signed and sealed)', true),
      doc('mech-prc', 'PRC License and PTR of Professional Mechanical Engineer of Record', true),
    ],
  },
  'Sanitary Permit': {
    permitType: 'Sanitary Permit',
    requiredForm: 'Application for Sanitary Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('sanplumb-plan', 'Sanitary / Plumbing Plans (signed and sealed)', true),
      doc('sanplumb-prc', 'PRC License and PTR of Sanitary Engineer/Master Plumber of Record', true),
    ],
  },
  'Plumbing Permit': {
    permitType: 'Plumbing Permit',
    requiredForm: 'Application for Plumbing Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('plumb-plan', 'Plumbing Layout Plans (signed and sealed)', true),
      doc('plumb-prc', 'PRC License and PTR of Master Plumber of Record', true),
    ],
  },
  'Electronics Permit': {
    permitType: 'Electronics Permit',
    requiredForm: 'Application for Electronics Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('electronics-plan', 'Electronics/Communications Layout Plans (signed and sealed)', true),
      doc('electronics-prc', 'PRC License and PTR of Professional Electronics Engineer of Record', true),
    ],
  },
  'Interior Design Permit': {
    permitType: 'Interior Design Permit',
    requiredForm: 'Application for Interior Design Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('interior-plan', 'Interior Design Layout Plans (signed and sealed)', true),
      doc('interior-prc', 'PRC License and PTR of Interior Designer of Record', true),
    ],
  },
  'Fencing Permit': {
    permitType: 'Fencing Permit',
    requiredForm: 'Application for Fencing Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 6,
    validityRules: 'Valid for six (6) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [...COMMON_DOCS, doc('fencing-plan', 'Fence Plan / Site Development Plan', true)],
  },
  'Sign Permit': {
    permitType: 'Sign Permit',
    requiredForm: 'Application for Signboard/Billboard Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 12,
    validityRules: 'Valid for twelve (12) months from issuance; subject to annual renewal.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('sign-plan', 'Sign Design and Structural Detail (if elevated or free-standing)', true),
      doc('sign-prc', 'PRC License and PTR of Engineer of Record (required for elevated/structural signs)', false),
    ],
  },
  'Excavation Permit': {
    permitType: 'Excavation Permit',
    requiredForm: 'Application for Excavation Permit',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: 6,
    validityRules: 'Valid for six (6) months from issuance.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('excavation-plan', 'Excavation/Site Development Plan', true),
      doc('excavation-geotech', 'Geotechnical/Soil Assessment (if excavation exceeds regulated depth)', false),
      doc('excavation-prc', 'PRC License and PTR of Engineer of Record', true),
    ],
  },
  'FSEC for Building Permit (BFP)': {
    permitType: 'FSEC for Building Permit (BFP)',
    requiredForm: 'Fire Safety Evaluation Clearance Application Form (BFP-QSF-FSED-001)',
    reviewingOffice: OFFICES.fireStation.name,
    validityMonths: 12,
    validityRules: 'Serves as a prerequisite to Building Permit issuance under RA 9514; the form itself prints no fixed validity/expiry period.',
    verificationStatus: 'LGU_OFFICIAL_FORM_VERIFIED',
    sourceNote: 'Transcribed directly from the BFP\'s own FSEC application form (BFP-QSF-FSED-001). An authorized representative must present an authorization letter and a copy of the owner\'s ID.',
    documents: [
      ...COMMON_DOCS,
      bfp(doc('fsec-plan-set', 'Three (3) complete sets of proposed plans: Architectural, Civil/Structural, Electrical, Mechanical, Plumbing, Electronics, Sanitary, and Fire Protection documents', true)),
      bfp(doc('fsec-fscr', 'Fire Safety Compliance Report (FSCR), one (1) set (if necessary)', false)),
      bfp(doc('fsec-cost-estimate', 'Cost Estimate of the building, including labor cost, signed, sealed, and notarized, one (1) set', true)),
      bfp(doc('fsec-hotworks-clearance', 'Fire Safety Clearance for Welding, Cutting, and other Hot Work Operations (if required)', false)),
    ],
  },
  'Certificate of Occupancy': {
    permitType: 'Certificate of Occupancy',
    requiredForm: 'Application for Certificate of Occupancy',
    reviewingOffice: OFFICES.buildingOfficial.name,
    validityMonths: null,
    validityRules: 'Valid for the life of the structure unless a change in use, occupancy, or ownership requires re-certification.',
    verificationStatus: 'PENDING_LGU_VERIFICATION',
    sourceNote: PENDING_NOTE,
    documents: [
      ...COMMON_DOCS,
      doc('coo-asbuilt', 'As-Built Plans', true),
      doc('coo-completion', 'Certificate of Completion', true),
      bfp(doc('coo-fsic', 'Fire Safety Inspection Certificate (final)', true, 'Issued by the Bureau of Fire Protection after it inspects the finished building. Apply online at BFP-FSIS (fsis.e-bfp.com) or at your local BFP fire station, then upload the FSIC you receive here.')),
      doc('coo-electrical-final', 'Certificate of Final Electrical Inspection', true),
    ],
  },
  'FSIC for Occupancy Permit (BFP)': {
    permitType: 'FSIC for Occupancy Permit (BFP)',
    requiredForm: 'Fire Safety Inspection Certificate Application Form — FSIC for Certificate of Occupancy (BFP-QSF-FSED-002)',
    reviewingOffice: OFFICES.fireStation.name,
    validityMonths: 12,
    validityRules: 'A final FSIC is a statutory prerequisite to a Certificate of Occupancy under RA 9514 Sec. 5(g)/7(a); the form prints no fixed validity/expiry period.',
    verificationStatus: 'LGU_OFFICIAL_FORM_VERIFIED',
    sourceNote: 'Transcribed directly from the BFP\'s own FSIC application form (BFP-QSF-FSED-002), "FSIC FOR CERTIFICATE OF OCCUPANCY" section.',
    documents: [
      ...COMMON_DOCS,
      bfp(doc('fsic-asbuilt', 'As-Built Plan (if necessary)', false)),
      bfp(doc('fsic-obo-endorsement', 'Endorsement from the Office of the Building Official (OBO)', true)),
      bfp(doc('fsic-completion-cert', 'Certificate of Completion', true)),
      bfp(doc('fsic-assessment-copy', 'Certified True Copy of the Assessment Fee for securing the Certificate of Occupancy from OBO', true)),
      bfp(doc('fsic-fsccr', 'Fire Safety Compliance and Commissioning Report (FSCCR), one (1) set (if necessary)', false)),
    ],
  },
};

export function requirementsFor(permitType: PermitType): ApplicationTypeRequirements {
  return REQUIREMENTS_CATALOG[permitType];
}

/**
 * The checklist for one permit type AND ONE ACTION — falls back to the
 * type's plain `documents` for a type that does not distinguish by action
 * (everything but Building Permit today) or for an action with no override.
 * This is the static, disclosed fallback only; the real answer is
 * `CitizenApiClient.getRequirementsForPermitType(permitType, action)`.
 */
export function documentsFor(permitType: PermitType, action: ApplicationAction): RequirementDocument[] {
  const entry = REQUIREMENTS_CATALOG[permitType];
  return entry.documentsByAction?.[action] ?? entry.documents;
}

/** The simpler, fixed 3-item checklist used only by the generic New Application wizard (Section 8 of the master command) — kept separate from the 19-type catalog above, never merged into it. */
export const GENERIC_APPLICATION_DOCUMENTS: RequirementDocument[] = [
  doc('generic-valid-id', 'Valid Government ID', true),
  doc('generic-brgy-clearance', 'Barangay Clearance', true),
  doc('generic-proof-address', 'Proof of Business Address', true),
];

export function assertCatalogComplete(): void {
  for (const type of ALL_PERMIT_TYPES) {
    if (!REQUIREMENTS_CATALOG[type]) {
      throw new Error(`REQUIREMENTS_CATALOG is missing an entry for permit type "${type}"`);
    }
  }
}
