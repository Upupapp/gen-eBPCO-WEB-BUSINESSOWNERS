import {
  ApplicationLifecycleStatus, applicantStatusEntry, applicantStatusLabel, applicantStatusOf, citizenStatusPhrase,
  displayReference, isTerminalStatus, nextStepTextOf,
} from './status.model';
import { BUNDLED_STATUS_MAP, parseStatusMap, useStatusMap } from './status-map';

describe('applicantStatusLabel', () => {
  it('says the payment is verified once the Cashier has verified it', () => {
    // Found live 2026-09-28: the Admin Portal showed For Approval with an
    // Official Receipt recorded, while the citizen still read "Payment
    // Verification", as if the payment were still being checked.
    expect(applicantStatusLabel('Payment Verified')).toBe('Payment Verified');
    expect(applicantStatusLabel('For Approval')).toBe('Payment Verified');
  });

  it('keeps a submitted, unverified payment as Payment Verification', () => {
    for (const s of ['Payment Submitted', 'Payment Under Verification'] as const) {
      expect(applicantStatusLabel(s)).toBe('Payment Verification');
    }
  });

  it('says when the application is waiting on the citizen', () => {
    expect(applicantStatusLabel('Revision Required')).toBe('Revision Required');
    // The pill is the English status name from the one status map; the plain
    // phrase sits beside it (owner ruling EV-24, standards round).
    expect(applicantStatusLabel('Assessed')).toBe('Assessed');
    expect(citizenStatusPhrase('Assessed')).toBe('Waiting for your payment');
    expect(applicantStatusOf('Revision Required')).toBe('Under Review');
    expect(applicantStatusOf('Assessed')).toBe('Payment Verification');
  });

  it('leaves the filter category unchanged', () => {
    expect(applicantStatusOf('For Approval')).toBe('Payment Verification');
    expect(applicantStatusOf('Payment Verified')).toBe('Payment Verification');
  });
});

/** Server migration 070: a permit handed to a courier. */
describe('Out for Delivery', () => {
  it('says so on screen, and is counted with Ready for Release', () => {
    expect(applicantStatusLabel('Out for Delivery')).toBe('Out for Delivery');
    expect(applicantStatusOf('Out for Delivery')).toBe('Ready for Release');
  });

  it('tells the citizen to confirm when it arrives', () => {
    expect(nextStepTextOf('Out for Delivery'))
      .toBe('Your permit is on its way by courier. Confirm here when you receive it.');
  });

  it('is not the end of the application', () => {
    expect(isTerminalStatus('Out for Delivery')).toBe(false);
  });
});

/** A status the server adds before this portal learns it must never break a screen. */
describe('an unknown status', () => {
  const unknown = 'Sent to the Archive' as ApplicationLifecycleStatus;

  it('is shown as the server wrote it, with a plain next step', () => {
    expect(applicantStatusLabel(unknown)).toBe('Sent to the Archive');
    expect(nextStepTextOf(unknown)).toContain('The office is working on your application');
    expect(applicantStatusOf(unknown)).toBe('Under Review');
  });
});

/** QA TC-37 (2026-10-03): a draft took an official E-BPCO number. The server now gives it a DRAFT- placeholder. */
describe('displayReference', () => {
  it('shows a draft as having no number yet', () => {
    expect(displayReference('DRAFT-1A2B3C4D5E')).toBe('Draft (no number yet)');
  });

  it('shows a filed application\'s number as it is', () => {
    expect(displayReference('E-BPCO-2026-000002')).toBe('E-BPCO-2026-000002');
  });
});

/** Standards round (6 Dec 2026): the ONE status map, and Expired. */
describe('the status map', () => {
  afterEach(() => useStatusMap(BUNDLED_STATUS_MAP));

  it('shows an expired application as Expired, in red, not Rejected (EV-01)', () => {
    expect(applicantStatusEntry('Expired')).toEqual({ label: 'Expired', colour: 'red' });
    expect(applicantStatusOf('Expired')).toBe('Expired');
    expect(isTerminalStatus('Expired')).toBe(true);
  });

  it("keeps a citizen's own withdrawal as Cancelled (grey), not Rejected", () => {
    expect(applicantStatusEntry('Cancelled')).toEqual({ label: 'Cancelled', colour: 'grey' });
    expect(applicantStatusEntry('Rejected')).toEqual({ label: 'Rejected', colour: 'red' });
  });

  it("uses the server's labels and colours once its map arrives", () => {
    const served = parseStatusMap({
      colours: ['grey', 'blue', 'amber', 'green', 'red'],
      families: {
        application: { ...BUNDLED_STATUS_MAP.families['application'], Assessed: { label: 'Assessed', colour: 'amber' } },
        applicantStatus: { ...BUNDLED_STATUS_MAP.families['applicantStatus'], 'Under Review': { label: 'Under Review', colour: 'green' } },
      },
      choices: { civilStatus: { Single: 'Single', 'Live-in': 'Live-in', Annulled: 'Annulled' } },
    });
    expect(served).not.toBeNull();
    useStatusMap(served!);
    expect(applicantStatusEntry('Under Evaluation')).toEqual({ label: 'Under Review', colour: 'green' });
    // A family the server does not send keeps the bundled copy's.
    expect(served!.families['documentReview']).toEqual(BUNDLED_STATUS_MAP.families['documentReview']);
    expect(Object.keys(served!.choices['civilStatus'])).toContain('Live-in');
  });

  it('keeps the bundled copy when the answer is not a status map, and an unknown key reads as itself, grey', () => {
    expect(parseStatusMap({ message: 'Not Found' })).toBeNull();
    expect(parseStatusMap(null)).toBeNull();
    expect(applicantStatusEntry('Sent to the Archive', 'Under Review')).toEqual({ label: 'Under Review', colour: 'blue' });
    expect(applicantStatusEntry('Sent to the Archive')).toEqual({ label: 'Sent to the Archive', colour: 'grey' });
  });
});
