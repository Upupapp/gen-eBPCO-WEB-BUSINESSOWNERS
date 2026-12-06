import { paymentAttemptView } from './payments-list.page';
import { PaymentHistoryEntry } from '../../core/api/citizen-api.models';

function entry(overrides: Partial<PaymentHistoryEntry> = {}): PaymentHistoryEntry {
  return {
    id: 'pay-1', referenceNumber: 'ONSITE-1', method: 'Onsite', amountCentavos: 525000,
    status: 'Pending Verification', submittedAt: '2026-10-01T02:00:00.000Z',
    verifiedAt: null, officialReceiptNumber: null, rejectionReason: null, rejectedAt: null,
    exceptionReason: null, exceptionAt: null,
    ...overrides,
  };
}

/** The payment history on the Payments page (2026-10-01): each payment sent, in the citizen's words. */
describe('paymentAttemptView', () => {
  it('a payment still being checked says so, and that nothing more is needed', () => {
    const view = paymentAttemptView(entry());
    expect(view.key).toBe('Pending Verification');
    expect(view.pill.label).toBe('Pending Verification');
    expect(view.tone).toBe('amber');
  });

  it('a confirmed payment shows its Official Receipt number', () => {
    const view = paymentAttemptView(entry({
      status: 'Paid', officialReceiptNumber: 'OR-2026-123456', verifiedAt: '2026-10-01T05:00:00.000Z',
    }));
    expect(view.key).toBe('Paid');
    expect(view.tone).toBe('green');
    expect(view.detail).toContain('OR-2026-123456');
  });

  it('a rejected payment is told by its reason, since the server keeps no Rejected status', () => {
    const view = paymentAttemptView(entry({
      status: 'Not Yet Available', rejectionReason: 'The reference number does not match.',
      rejectedAt: '2026-10-01T04:00:00.000Z',
    }));
    expect(view.key).toBe('Rejected');
    expect(view.pill).toEqual({ label: 'Rejected', colour: 'red' });
    expect(view.tone).toBe('red');
    expect(view.detail).toBe('The reference number does not match.');
  });

  it('a refunded payment says so, with the office reason', () => {
    const view = paymentAttemptView(entry({
      status: 'Refunded', exceptionReason: 'Paid twice; the second payment was returned.',
      exceptionAt: '2026-10-01T06:00:00.000Z', officialReceiptNumber: 'OR-1', verifiedAt: '2026-10-01T05:00:00.000Z',
    }));
    expect(view.key).toBe('Refunded');
    expect(view.detail).toContain('returned');
  });

  it("shows the server's displayStatus (standards round, ED-34) and the OR as \"OR no.\"", () => {
    const rejected = paymentAttemptView(entry({ status: 'Not Yet Available', displayStatus: 'Rejected', rejectionReason: null }));
    expect(rejected.key).toBe('Rejected');
    const paid = paymentAttemptView(entry({ status: 'Paid', displayStatus: 'Paid', officialReceiptNumber: 'OR-9', verifiedAt: null }));
    expect(paid.detail).toBe('OR no. OR-9');
  });

  it('keeps a confirmed date on one line inside the text (no break inside "Oct 1, 2026")', () => {
    const view = paymentAttemptView(entry({
      status: 'Paid', officialReceiptNumber: 'OR-1', verifiedAt: '2026-10-01T05:00:00.000Z',
    }));
    expect(view.detail).toBe('OR no. OR-1 · confirmed Oct\u00a01,\u00a02026');
  });
});
