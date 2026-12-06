// Mirrors the Admin Portal's core/domain/payment.model.ts. 'GCash' since
// ebpco-api 071: paid through its checkout (test mode until the LGU has a
// merchant account), then verified by the Cashier like any other payment.
export type PaymentMethod = 'Bank Transfer' | 'Onsite' | 'GCash';
/** One name per payment method on every screen (standards round, ED-21): "Onsite" reads "Onsite Payment". */
export function paymentMethodLabel(method: string | null | undefined): string {
  if (method === 'Onsite') return 'Onsite Payment';
  return method ?? '';
}
export type PaymentTransactionStatus = 'Pending Verification' | 'Verified' | 'Rejected' | 'Voided';
/**
 * Who collects the money. The Municipal Treasurer's Office collects every
 * permit fee and issues the Official Receipt (design review I2); 'OBO/LGU' was
 * the old placeholder, printed as the receipt's collecting agency.
 */
export type CollectingAgency = "Municipal Treasurer's Office" | 'BFP';

/**
 * The treasury as a CODE, not as a name on a screen.
 *
 * These two were the same string until the offices became per-municipality,
 * and conflating them was only safe while there was one LGU. `agency` is
 * stored on a payment and compared against; an LGU renaming its treasury
 * office must not change the meaning of records already written, nor split one
 * agency into two values that no longer match.
 *
 * What a citizen READS is `MUNICIPAL_TREASURER.name`, which does follow the
 * LGU. Use this for the stored value and that for the label.
 */
export const TREASURY_AGENCY: CollectingAgency = "Municipal Treasurer's Office";

/**
 * While `orNumber` is null, any receipt referencing this transaction must
 * display "Payment Acknowledgment", never "Official Receipt" — an OR
 * number is only ever entered by the collecting office's cashier, never
 * fabricated client-side. See master command Section 10.4.
 */
export interface PaymentTransaction {
  id: string;
  assessmentId: string;
  applicationId: string;
  amountCentavos: number;
  method: PaymentMethod;
  agency: CollectingAgency;
  transactionReference: string;
  proofFileName: string | null;
  status: PaymentTransactionStatus;
  submittedAt: string;
  verifiedAt: string | null;
  rejectionReason: string | null;
  orNumber: string | null;
  orDate: string | null;
}

export interface BankTransferInfo {
  bankName: string;
  accountName: string;
  accountNumber: string;
  branch: string;
}

/**
 * The LGU's deposit account, once the Municipality supplies it.
 *
 * `null` means "not supplied", and the payment screen must render an honest
 * "not yet available" state rather than anything an applicant could copy.
 *
 * This was previously a fabricated literal — a real bank ("Land Bank of the
 * Philippines"), a real branch ("Castilla, Sorsogon Branch") and an invented
 * account number ("1234-5678-90"), unmarked, presented as the account to send
 * permit fees to. Every other invented value in this build is either seeded
 * demo data behind a login or explicitly labelled; that one was an instruction
 * to move money, which is why it is null and not a marked placeholder: a
 * labelled fake account number can still be copied, and a partially-real one
 * (right bank, wrong number) is the most dangerous form of all.
 *
 * Checked before filing as blocked, per standing rule: no bundled LGU document
 * carries these details. `docs/08-Reusable-Stitch/10-Payment-Stitch.md` names
 * the FIELDS only. This genuinely awaits the Municipality.
 */
export const DEFAULT_BANK_INFO: BankTransferInfo | null = null;
