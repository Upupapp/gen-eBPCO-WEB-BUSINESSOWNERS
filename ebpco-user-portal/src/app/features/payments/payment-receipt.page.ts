import { Component, computed, inject, signal } from '@angular/core';
import { LguSeal } from '../../shared/ui/lgu-seal';
import { lguTitle, lguTitleWithProvince } from '../../core/lgu/lgu-state';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApplicationStore } from '../../core/stores/application.store';
import { BusinessStore } from '../../core/stores/business.store';
import { propertyRows } from '../../core/domain/property-address';
import { AuthService } from '../../core/session/auth.service';
import { CitizenApiClient } from '../../core/api/citizen-api.client';
import { PaymentHistoryEntry, ApplicationSummary } from '../../core/api/citizen-api.models';
import { PaymentTransaction, CollectingAgency, TREASURY_AGENCY, paymentMethodLabel } from '../../core/domain/payment.model';
import { agencyHeaderFor } from '../../core/domain/generated-document.helpers';
import { fullName } from '../../core/domain/user.model';
import { businessNameOnDocument } from '../../core/domain/application.model';
import { pesos } from '../../core/domain/assessment.model';
import { BALANCE, feeLinesOf } from '../../core/domain/assessment-view';
import { MUNICIPAL_TREASURER } from '../../core/domain/lgu-contact';
import { formatDateTime, paperDate } from '../../core/utils/manila-date';
import { BackLinkComponent } from '../../shared/ui/back-link.component';
import { statusEntry } from '../../core/domain/status-map';

type WatermarkText = 'ELECTRONIC COPY' | 'NOT YET VERIFIED';

/** The fields the template actually reads off a payment, real or demo alike — not the full `PaymentTransaction`, which the real path has no honest way to fill in completely (no `assessmentId`, no `proofFileName` on the wire). */
interface ReceiptPayment {
  id: string;
  amountCentavos: number;
  method: string;
  agency: string;
  transactionReference: string;
  status: string;
  submittedAt: string;
  orNumber: string | null;
  orDate: string | null;
  /** Set only when this real submission was rejected. Always null on the demo path — the old mock had no durable rejection record either. */
  rejectionReason: string | null;
  /** The day the citizen said they paid (owner ED-25); null when not recorded. */
  paidOn: string | null;
  /** The bank's own reference number on a bank transfer (owner ED-30); null when none. */
  bankReference: string | null;
}

/** What the "Amount" section needs — a subset of the old local `Assessment`, real or demo. */
interface ReceiptAmount {
  lineItems: ReadonlyArray<{ code: string; name: string; amountCentavos: number | null }>;
  balanceCentavos: number;
}

/**
 * The applicant's own generated receipt for a submitted payment — mirrors
 * permit-document.page.ts's approach (real data, restrained printable
 * layout), not a redirect back to the application page.
 *
 * The watermark is permanent, not a gate: an electronically reprinted
 * receipt is never a substitute for the stamped paper original no matter
 * how thoroughly the payment behind it has been verified, matching the
 * Admin Portal's own always-on `receiptWatermarkText` (document-preview.ts).
 * `gateCleared` is the fact that USED to double as "clear the watermark" —
 * a genuinely verified, non-rejected payment with a real OR number — kept
 * as its own check because the signature block and the footer's "this is
 * a system-generated Official Receipt" line still need to know that, even
 * though the watermark itself no longer does.
 */
@Component({
  selector: 'app-payment-receipt',
  imports: [RouterLink, BackLinkComponent, LguSeal],
  template: `
    @if (app(); as a) {
      <div class="page" style="max-width:900px;">
        <div class="no-print doc-toolbar">
          <app-back-link fallback="/payments" fallbackLabel="Payments" />
          @if (payment()) {
            <button class="btn btn-primary btn-sm" (click)="print()">Print / Download</button>
          }
        </div>

        @if (payment(); as tx) {
          <!-- .doc-scroll: on a phone the paper reflows, and anything still wider pans instead of being cut off (design review I1). -->
          <div class="doc-scroll">
          <article class="doc-generated-page">
            <div class="doc-generated-watermark" aria-hidden="true">{{ watermarkText() }}</div>

            <div class="doc-generated-header">
              <app-lgu-seal decorative />
              <div class="lines">
                <span>{{ header().line1 }}</span>
                <span>{{ header().line2 }}</span>
                @if (header().line3) {
                  <strong>{{ header().line3 }}</strong>
                }
                <span class="office-line">{{ header().officeLine }}</span>
              </div>
            </div>

            <div class="doc-generated-title">
              <h1>{{ isOfficial() ? 'Official Receipt' : 'Payment Acknowledgment' }}</h1>
              <p class="subtitle">{{ a.permitType }}</p>
            </div>

            <div class="doc-generated-numberblock">
              <div class="num-main">
                <span class="num-label">{{ isOfficial() ? 'OR no.' : 'Reference no.' }}</span>
                <span class="num-value" [class.doc-generated-placeholder]="!tx.orNumber">
                  {{ tx.orNumber ?? 'Not yet assigned' }}
                </span>
              </div>
              <div class="num-dates">
                <span>Application no.: <strong>{{ a.applicationNumber }}</strong></span>
                <span>Date submitted: <strong>{{ paperDate(tx.submittedAt) }}</strong></span>
                <span>Date verified: <strong>{{ tx.orDate ? paperDate(tx.orDate) : 'Pending' }}</strong></span>
              </div>
            </div>

            <section class="doc-generated-section">
              <h2>Payor</h2>
              <dl class="doc-generated-fields">
                <div>
                  <dt>Name</dt>
                  <dd>{{ applicantName() }}</dd>
                </div>
                <!-- A business's name only on a business application (design review I6). -->
                @if (businessName(a); as name) {
                  <div>
                    <dt>Business name</dt>
                    <dd>{{ name }}</dd>
                  </div>
                }
              </dl>
            </section>

            <section class="doc-generated-section">
              <h2>Property</h2>
              <!--
                The application's own project / property address (location),
                as on the printed permit; the business's address only when the
                application has none. It read the business's, so a Residential
                application printed "Not on file" four times (4 Nov 2026).
                See core/domain/property-address.ts.
              -->
              <dl class="doc-generated-fields">
                @for (row of propertyFields(); track row.label) {
                  <div [style.grid-column]="row.wide ? '1 / -1' : null">
                    <dt>{{ row.label }}</dt>
                    <dd>{{ row.value }}</dd>
                  </div>
                }
              </dl>
            </section>

            <section class="doc-generated-section">
              <h2>Project</h2>
              <dl class="doc-generated-fields">
                <div>
                  <dt>Application type</dt>
                  <dd>{{ a.applicationAction }}</dd>
                </div>
                <div>
                  <dt>Date applied</dt>
                  <dd>{{ a.dateSubmitted ? paperDate(a.dateSubmitted) : 'Pending' }}</dd>
                </div>
              </dl>
            </section>

            <section class="doc-generated-section">
              <h2>Payment Details</h2>
              <dl class="doc-generated-fields">
                <div>
                  <dt>Collecting agency</dt>
                  <dd>{{ agencyLabel(tx.agency) }}</dd>
                </div>
                <div>
                  <dt>Payment method</dt>
                  <dd>{{ methodLabel(tx.method) }}</dd>
                </div>
                <div>
                  <dt>Reference / proof</dt>
                  <dd>{{ tx.transactionReference }}</dd>
                </div>
                @if (tx.bankReference) {
                  <div>
                    <dt>Bank reference no.</dt>
                    <dd>{{ tx.bankReference }}</dd>
                  </div>
                }
                @if (tx.paidOn) {
                  <div>
                    <dt>Date paid</dt>
                    <dd>{{ paperDate(tx.paidOn) }}</dd>
                  </div>
                }
                <div>
                  <dt>Status</dt>
                  <dd>{{ tx.status }}</dd>
                </div>
                @if (tx.rejectionReason) {
                  <div>
                    <dt>Reason</dt>
                    <dd>{{ tx.rejectionReason }}</dd>
                  </div>
                }
              </dl>
            </section>

            <section class="doc-generated-section">
              <h2>Amount</h2>
              @if (amount(); as amt) {
                <table class="doc-generated-table">
                  <thead>
                    <tr><th>Fee</th><th class="num">Amount</th></tr>
                  </thead>
                  <tbody>
                    @for (line of amt.lineItems; track line.code) {
                      <tr>
                        <td>{{ line.name }}</td>
                        <td class="num">{{ line.amountCentavos !== null ? pesos(line.amountCentavos) : 'Pending' }}</td>
                      </tr>
                    }
                    <tr>
                      <td><strong>Amount paid</strong></td>
                      <td class="num"><strong>{{ pesos(tx.amountCentavos) }}</strong></td>
                    </tr>
                    <tr>
                      <td>{{ gateCleared() ? balanceLabel : balanceLabel + ' (once verified)' }}</td>
                      <td class="num">{{ pesos(amt.balanceCentavos) }}</td>
                    </tr>
                  </tbody>
                </table>
              } @else {
                <p class="doc-generated-note">Amount paid: {{ pesos(tx.amountCentavos) }}</p>
              }
            </section>

            <section class="doc-generated-section doc-generated-signature">
              <h2>Received By</h2>
              <!-- The Cashier, of the Municipal Treasurer's Office: the office that issues an Official Receipt (design review I2). -->
              @if (gateCleared()) {
                <div class="sig-space"></div>
              } @else {
                <div class="sig-pending">Pending Cashier verification</div>
              }
              <div class="sig-line"></div>
              <div class="sig-name">{{ treasurer.cashierLabel }}</div>
              <div class="sig-position">{{ treasurer.name }}</div>
            </section>

            <footer class="doc-generated-footer">
              @if (gateCleared() && tx.method === 'GCash') {
                <!-- A GCash payer gets no stamped paper receipt to call the original (whether the Treasurer issues one is a question for the LGU). -->
                <p>
                  This is an electronic copy of an Official Receipt recorded by the {{ issuer }}.
                  Paid online through GCash, ref {{ tx.transactionReference }}; OR no. {{ tx.orNumber }}
                  recorded by the {{ treasurer.cashierLabel }}.
                </p>
              } @else if (gateCleared()) {
                <p>
                  This is an electronic copy of an Official Receipt recorded by the {{ issuer }}.
                  The stamped paper receipt from the {{ treasurer.name }} is the original.
                </p>
              } @else {
                <p>
                  This is a system-generated <strong>preview</strong> produced by the eBPCO portal. It is not an
                  issued Official Receipt and has no legal effect. Only the {{ issuerName }}'s Treasurer's
                  Office issues an Official Receipt, upon verifying a payment it actually received.
                </p>
              }
              <p>Document Ref. {{ documentRef(tx, a.applicationNumber) }} &middot; Generated {{ generatedOn }} &middot; Page 1 of 1</p>
            </footer>
          </article>
          </div>
        } @else {
          <div class="card empty-state">No payment has been submitted for this application yet.</div>
        }
      </div>
    } @else {
      <div class="page">
        <div class="card empty-state">
          <p>We couldn't find that application.</p>
          <a routerLink="/payments" class="btn btn-primary">Back to Payments</a>
        </div>
      </div>
    }
  `,
})
export class PaymentReceiptPage {
  /** The LGU that issues this paper, from GET /lgu: "Municipality of San Jose, Batangas"; "Municipality" before it loads. */
  protected get issuer(): string { return lguTitleWithProvince(); }
  protected get issuerName(): string { return lguTitle(); }
  private readonly route = inject(ActivatedRoute);
  private readonly store = inject(ApplicationStore);
  private readonly businessStore = inject(BusinessStore);
  private readonly auth = inject(AuthService);
  private readonly api = inject(CitizenApiClient);

  // Printed papers use the long date, like permits (standards round, EV-21).
  protected readonly paperDate = paperDate;
  protected readonly methodLabel = paymentMethodLabel;
  protected readonly formatDateTime = formatDateTime;
  protected readonly pesos = pesos;
  /** The business's name on a business application; null (no row) on a private individual's. */
  protected readonly businessName = businessNameOnDocument;
  protected readonly treasurer = MUNICIPAL_TREASURER;
  protected readonly balanceLabel = BALANCE;
  protected readonly generatedOn = formatDateTime(new Date().toISOString());

  /**
   * `realChecked` separates "confirmed — nothing real here" from "the
   * request hasn't come back yet", same reasoning as `payment-flow.page.ts`'s
   * `realChecked` for the Order of Payment. Both real calls are fired
   * together; either can legitimately 404 on its own (an application with no
   * Order of Payment yet has no payments either) without the other failing.
   */
  private readonly realChecked = signal(false);
  private readonly realOrderOfPayment = signal<ApplicationSummary['payment']['orderOfPayment'] | null>(null);
  private readonly realPayments = signal<PaymentHistoryEntry[]>([]);

  constructor() {
    if (this.api.configured) {
      this.api.getApplication(this.id()).subscribe({
        next: (summary) => {
          this.realOrderOfPayment.set(summary.payment.orderOfPayment ?? null);
          this.realChecked.set(true);
        },
        error: () => { this.realChecked.set(true); },
      });
      this.api.getPayments(this.id()).subscribe({
        next: (payments) => this.realPayments.set(payments),
        // A local demo application id 404s against the real backend, or a
        // real one simply has none submitted yet — both leave this empty,
        // which is what "no payment yet" already means below.
        error: () => {},
      });
    }
  }

  private id(): string {
    return this.route.snapshot.paramMap.get('applicationId')!;
  }

  protected readonly app = computed(() => this.store.applicationById(this.id()));

  protected readonly amount = computed<ReceiptAmount | undefined>(() => {
    if (this.api.configured) {
      if (!this.realChecked()) return undefined;
      const real = this.realOrderOfPayment();
      if (!real) return undefined;
      return {
        // Only the fees that apply (QA TC-05): a ₱0.00 line read as a charge.
        lineItems: feeLinesOf(real),
        // Pay-in-full, not instalments — the real backend has no partial-payment
        // concept (PaymentService.checkSettles is a binary "does this amount
        // clear the Order", never a running balance). Paid means zero owed.
        // A payment still awaiting verification is shown as what the balance
        // WILL be once it is verified (labelled so) — showing the full total
        // under "Amount Paid ₱X" read as the payment not counting at all
        // (found live 2026-09-27). A rejected payment clears nothing.
        balanceCentavos: this.payment()?.status === 'Paid'
          ? 0
          : Math.max(0, real.totalCentavos - (this.payment()?.rejectionReason ? 0 : this.payment()?.amountCentavos ?? 0)),
      };
    }
    const a = this.store.assessmentFor(this.id());
    return a ? { lineItems: a.lineItems, balanceCentavos: a.balanceCentavos } : undefined;
  });

  protected readonly applicantName = computed(() => {
    const u = this.auth.currentUser();
    return u ? fullName(u) : 'Not on file';
  });
  protected readonly business = computed(() => {
    const a = this.app();
    return a ? this.businessStore.businessById(a.businessId) : undefined;
  });
  /** The Property rows: the address the applicant gave (`location`), else the business's (core/domain/property-address.ts). */
  protected readonly propertyFields = computed(() => propertyRows(this.app()?.location, this.business()));

  /**
   * The most recent payment on file. Real data prefers the latest real
   * submission (each is its own row server-side, oldest first — the last one
   * is the current state of the world); the demo fallback keeps its old
   * "one payment per assessment" assumption.
   */
  protected readonly payment = computed<ReceiptPayment | undefined>(() => {
    if (this.api.configured) {
      if (!this.realChecked()) return undefined;
      const payments = this.realPayments();
      const latest = payments[payments.length - 1];
      if (!latest) return undefined;
      return {
        id: latest.id,
        amountCentavos: latest.amountCentavos,
        method: latest.method,
        agency: MUNICIPAL_TREASURER.name,
        transactionReference: latest.referenceNumber,
        // What to SHOW (ED-34): the server's displayStatus, "Rejected" for a
        // rejected proof; an API from before it is told apart the same way.
        status: statusEntry('payment', latest.displayStatus ?? (latest.rejectionReason ? 'Rejected' : latest.status)).label,
        submittedAt: latest.submittedAt,
        orNumber: latest.officialReceiptNumber,
        orDate: latest.verifiedAt,
        rejectionReason: latest.rejectionReason,
        paidOn: latest.paidOn ?? null,
        bankReference: latest.bankReference ?? null,
      };
    }
    const demo = this.demoPayment();
    return demo && {
      id: demo.id,
      amountCentavos: demo.amountCentavos,
      method: demo.method,
      agency: demo.agency || TREASURY_AGENCY,
      transactionReference: demo.transactionReference,
      status: demo.status,
      submittedAt: demo.submittedAt,
      orNumber: demo.orNumber,
      orDate: demo.orDate,
      rejectionReason: demo.rejectionReason,
      paidOn: null,
      bankReference: null,
    };
  });

  /** This demo records one payment per assessment, so the latest is the one this receipt describes. */
  private demoPayment(): PaymentTransaction | undefined {
    const payments = this.store.paymentsFor(this.id());
    return payments[payments.length - 1];
  }

  protected readonly isOfficial = computed(() => !!this.payment()?.orNumber);

  /** The Municipal Treasurer's Office issues an Official Receipt, so it heads the receipt (it named the Building Official). */
  protected readonly header = computed(() => agencyHeaderFor(MUNICIPAL_TREASURER.name));

  /** The footer's reference: the OR number, else the Order of Payment's, else the application number. Never the payment's internal id. */
  protected documentRef(tx: ReceiptPayment, applicationNumber: string): string {
    return tx.orNumber ?? this.realOrderOfPayment()?.number ?? applicationNumber;
  }

  /**
   * Always present, never "SAMPLE": a verified receipt carried an "OFFICIAL
   * RECEIPT" title under a "SAMPLE — NOT AN OFFICIAL RECEIPT" banner (found
   * live 2026-09-27). A verified payment's receipt is an electronic COPY of a
   * real Official Receipt (the stamped paper is the original); before
   * verification it is not a receipt at all.
   */
  protected watermarkText(): WatermarkText {
    return this.gateCleared() ? 'ELECTRONIC COPY' : 'NOT YET VERIFIED';
  }

  /**
   * Earned the same way `watermarkText` used to gate itself: a genuinely
   * verified payment has a real OR number AND a real 'Paid' status, both
   * set only by `POST /staff/payments/:id/verify` — never true on the demo
   * path, where an OR number is assigned only by "Simulate Office Update",
   * never a real cashier.
   */
  protected readonly gateCleared = computed(() => {
    const tx = this.payment();
    return this.api.configured && !!tx && tx.status === 'Paid' && !!tx.orNumber && !tx.rejectionReason;
  });

  protected print(): void {
    window.print();
  }

  /**
   * What the receipt prints for a collecting agency.
   *
   * `tx.agency` is a stored CODE and must stay stable across an LGU renaming
   * its offices. What the citizen reads is the municipality's own name for it,
   * so the two are mapped here rather than conflated in the record.
   *
   * Takes a plain string because the receipt's own view model widens it; the
   * comparison is what matters, and anything that is not the treasury code is
   * passed through unchanged.
   */
  protected agencyLabel(agency: string): string {
    return agency === TREASURY_AGENCY ? MUNICIPAL_TREASURER.name : agency;
  }
}
