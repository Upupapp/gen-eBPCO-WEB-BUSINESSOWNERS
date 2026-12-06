import { privacyPolicySections, privacyPolicyText, termsSections } from './legal-copy';
import { clearLgu, installSampleLgu } from '../lgu/lgu-settings.testing';

// The copy names the loaded LGU (GET /lgu): the suite loads the sample LGU.
beforeEach(() => installSampleLgu());
afterEach(() => clearLgu());

const PRIVACY_POLICY_TEXT = (): string => privacyPolicyText();
const ALL = (): string => privacyPolicySections().flatMap((s) => [s.heading, ...s.paragraphs]).join('\n');

/**
 * Guards F-6: two enforced consent checkboxes on the registration form point at
 * this copy, so what it says IS the consent a citizen gives. It was one
 * sentence.
 */
describe('Privacy notice (F-6: informed consent needs a real notice)', () => {
  it('leads with what this build actually does, not an assurance', () => {
    // Applications/documents/payments/businesses became real (Hardening
    // Pass, Part 3c) — the original "stays in your browser, not transmitted"
    // disclosure was itself overtaken and became the false claim rule 1
    // exists to prevent, the opposite direction from what it first fixed.
    expect(PRIVACY_POLICY_TEXT()).not.toContain('demonstration');
    expect(PRIVACY_POLICY_TEXT()).toContain('genuinely created, transmitted and stored by the Municipality of San Jose.');
  });

  it('names the personal information controller: the loaded LGU, or no LGU before one loads', () => {
    expect(ALL()).toContain('The personal information controller is the Municipality of San Jose, Batangas, the local government unit (LGU)');
    clearLgu();
    expect(ALL()).toContain('The personal information controller is the local government unit (LGU) that runs this portal.');
    expect(PRIVACY_POLICY_TEXT()).toContain('stored by the Municipality.');
  });

  it("reaches the Office of the Building Official only by the ways the LGU set up", () => {
    expect(ALL()).toContain('You can reach the Office of the Building Official (Municipal Engineering Office) at 09170000001 or obo@sanjose.example, or in person at San Jose Town Hall, Poblacion, San Jose, Batangas.');
    clearLgu();
    expect(ALL()).toContain('You can reach the Office of the Building Official through the Municipality.');
  });

  it('enumerates the categories of data actually collected', () => {
    for (const field of ['date of birth', 'civil status', 'mobile number', 'OCT/TCT']) {
      expect(ALL()).toContain(field);
    }
  });

  it('states the citizen rights RA 10173 confers, and the route to complain', () => {
    for (const right of ['right to be informed', 'object', 'access', 'correct', 'erased', 'damages', 'portability']) {
      expect(ALL().toLowerCase()).toContain(right.toLowerCase());
    }
    expect(ALL()).toContain('National Privacy Commission');
  });

  it('declares the gaps instead of inventing LGU facts to fill them', () => {
    // Retention period, DPO identity and recipient offices are the
    // Municipality's to state. A plausible "we keep your data for 5 years"
    // would be a fabrication with legal weight.
    expect(ALL()).toContain('Not yet determined');
    expect(ALL()).toContain('how long your data will be retained');
    expect(ALL()).toContain('Data Protection Officer');
  });

  it('does not assert bare DPA compliance in place of disclosing anything', () => {
    expect(PRIVACY_POLICY_TEXT()).not.toContain('in accordance with the Philippine Data Privacy Act');
  });
});

/** QA TC-36 (2026-10-03): the Terms & Conditions a citizen agrees to on every application were one sentence. */
describe('Terms & Conditions', () => {
  const TERMS = (): string => termsSections().flatMap((s) => [s.heading, ...s.paragraphs]).join('\n');

  it('covers the account, what is submitted, fees, the permit, withdrawal and data', () => {
    for (const heading of ['Your account', 'What you submit', 'Fees and payment', 'Your permit', 'Withdrawing an application', 'Your data']) {
      expect(termsSections().map((s) => s.heading)).toContain(heading);
    }
  });

  it('invents no fee, deadline or processing time the Municipality has not published', () => {
    expect(TERMS()).not.toMatch(/\u20B1|PHP\s?\d|\bwithin \d+ (working )?days\b/);
  });

  it('no longer says the public verification page is unconnected', () => {
    expect(privacyPolicySections().flatMap((s) => s.paragraphs).join('\n')).not.toContain('does not yet check');
  });
});
