import { Component, computed, inject, signal } from '@angular/core';
import { LguSeal } from '../../shared/ui/lgu-seal';
import { lguTitleWithProvince } from '../../core/lgu/lgu-state';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApplicationStore } from '../../core/stores/application.store';
import { BusinessStore } from '../../core/stores/business.store';
import { propertyLine } from '../../core/domain/property-address';
import { AuthService } from '../../core/session/auth.service';
import { CitizenApiClient } from '../../core/api/citizen-api.client';
import { ApplicationSummary } from '../../core/api/citizen-api.models';
import { agencyHeaderFor, issuingOfficeFor } from '../../core/domain/generated-document.helpers';
import { fullName } from '../../core/domain/user.model';
import { businessNameOnDocument } from '../../core/domain/application.model';
import { pesos } from '../../core/domain/assessment.model';
import { TOTAL_AMOUNT_DUE } from '../../core/domain/assessment-view';
import { MUNICIPAL_TREASURER } from '../../core/domain/lgu-contact';
import { formatDateTime, paperDate } from '../../core/utils/manila-date';
import { BackLinkComponent } from '../../shared/ui/back-link.component';

type Order = NonNullable<ApplicationSummary['payment']['orderOfPayment']>;

const FEE_LINES: ReadonlyArray<{ code: keyof Order['fees']; name: string }> = [
  { code: 'filing', name: 'Filing Fee' },
  { code: 'processing', name: 'Processing Fee' },
  { code: 'architectural', name: 'Architectural Fee' },
  { code: 'structural', name: 'Structural Fee' },
  { code: 'electrical', name: 'Electrical Fee' },
  { code: 'others', name: 'Other Fees' },
];

/**
 * The applicant's printable copy of their Order of Payment (QA finding TC-26,
 * 2026-10-03): Onsite Payment says "bring a copy of your Order of Payment",
 * and nothing offered one to print. Built from the Order the office issued
 * (`GET /applications/:id`'s `payment.orderOfPayment`): its number, issue and
 * due dates, and only the fees that apply.
 */
@Component({
  selector: 'app-order-of-payment',
  imports: [RouterLink, BackLinkComponent, LguSeal],
  template: `
    @if (app(); as a) {
      <div class="page" style="max-width:900px;">
        <div class="no-print doc-toolbar">
          <app-back-link fallback="/payments" fallbackLabel="Payments" />
          @if (order()) {
            <button class="btn btn-primary btn-sm" (click)="print()">Print / Download</button>
          }
        </div>

        @if (order(); as o) {
          <!-- .doc-scroll: on a phone the paper reflows, and anything still wider pans instead of being cut off (design review I1). -->
          <div class="doc-scroll">
          <article class="doc-generated-page">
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
              <h1>Order of Payment</h1>
              <p class="subtitle">{{ a.permitType }}</p>
            </div>

            <div class="doc-generated-numberblock">
              <div class="num-main">
                <span class="num-label">Order No.</span>
                <span class="num-value">{{ o.number }}</span>
              </div>
              <div class="num-dates">
                <span>Application no.: <strong>{{ a.applicationNumber }}</strong></span>
                <span>Date issued: <strong>{{ paperDate(o.assessedAt) }}</strong></span>
                <span>Pay on or before: <strong>{{ o.dueDate ? paperDate(o.dueDate) : 'Not set by the office' }}</strong></span>
              </div>
            </div>

            <section class="doc-generated-section">
              <h2>Payor</h2>
              <dl class="doc-generated-fields">
                <div><dt>Name</dt><dd>{{ applicantName() }}</dd></div>
                <!-- A business's name only on a business application: the occupancy is the one statement of use (design review I6). -->
                @if (businessName(a); as name) {
                  <div><dt>Business name</dt><dd>{{ name }}</dd></div>
                }
                <div><dt>Application type</dt><dd>{{ a.applicationAction }}</dd></div>
                <!-- The application's own project / property address; the business's only when it has none (core/domain/property-address.ts). -->
                <div>
                  <dt>Property</dt>
                  <dd>{{ propertyText() }}</dd>
                </div>
              </dl>
            </section>

            <section class="doc-generated-section">
              <h2>Fees</h2>
              <table class="doc-generated-table">
                <thead><tr><th>Fee</th><th class="num">Amount</th></tr></thead>
                <tbody>
                  @for (line of lines(); track line.code) {
                    <tr><td>{{ line.name }}</td><td class="num">{{ pesos(line.amountCentavos) }}</td></tr>
                  }
                  <tr><td><strong>{{ totalLabel }}</strong></td><td class="num"><strong>{{ pesos(o.totalCentavos) }}</strong></td></tr>
                </tbody>
              </table>
              <p class="doc-generated-note">
                Fee schedule {{ o.feeScheduleVersion }}. Pay the full amount at the {{ treasurer.name }}
                ({{ treasurer.cashierLabel }}), {{ treasurer.place }}, and keep the Official Receipt it gives you.
              </p>
            </section>

            <footer class="doc-generated-footer">
              <p>
                A copy of the Order of Payment issued through eBPCO by the {{ issuer }}.
                Present it at the {{ treasurer.name }} when you pay.
              </p>
              <p>Document Ref. {{ o.number }} &middot; Generated {{ generatedOn }} &middot; Page 1 of 1</p>
            </footer>
          </article>
          </div>
        } @else if (checked()) {
          <div class="card empty-state">No Order of Payment has been issued for this application yet.</div>
        } @else {
          <div class="card empty-state empty-state--loading">Loading the Order of Payment…</div>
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
export class OrderOfPaymentPage {
  /** The LGU that issues this paper, from GET /lgu; "Municipality" before it loads. */
  protected get issuer(): string { return lguTitleWithProvince(); }
  private readonly route = inject(ActivatedRoute);
  private readonly store = inject(ApplicationStore);
  private readonly businessStore = inject(BusinessStore);
  private readonly auth = inject(AuthService);
  private readonly api = inject(CitizenApiClient);

  // Printed papers use the long date, like permits (standards round, EV-21).
  protected readonly paperDate = paperDate;
  protected readonly pesos = pesos;
  /** The business's name on a business application; null (no row) on a private individual's. */
  protected readonly businessName = businessNameOnDocument;
  protected readonly treasurer = MUNICIPAL_TREASURER;
  protected readonly totalLabel = TOTAL_AMOUNT_DUE;
  protected readonly generatedOn = formatDateTime(new Date().toISOString());

  private readonly fetched = signal<Order | null>(null);
  protected readonly checked = signal(false);

  constructor() {
    if (this.api.configured) {
      this.api.getApplication(this.id()).subscribe({
        next: (summary) => { this.fetched.set(summary.payment.orderOfPayment ?? null); this.checked.set(true); },
        error: () => this.checked.set(true),
      });
    } else {
      this.checked.set(true);
    }
  }

  private id(): string {
    return this.route.snapshot.paramMap.get('applicationId')!;
  }

  protected readonly app = computed(() => this.store.applicationById(this.id()));
  protected readonly order = computed<Order | null>(() => this.fetched() ?? this.store.orderOfPaymentFor(this.id()) ?? null);

  /** Only the fees that apply: a ₱0.00 line beside the real ones read as a charge (QA TC-05). */
  protected readonly lines = computed(() => {
    const o = this.order();
    if (!o) return [];
    return FEE_LINES
      .map((line) => ({ code: line.code, name: line.name, amountCentavos: o.fees[line.code] }))
      .filter((line) => line.amountCentavos > 0);
  });

  protected readonly applicantName = computed(() => {
    const u = this.auth.currentUser();
    return u ? fullName(u) : 'Not on file';
  });
  protected readonly business = computed(() => {
    const a = this.app();
    return a ? this.businessStore.businessById(a.businessId) : undefined;
  });
  /** The address the applicant gave (`location`), else the business's: a Residential application names no business. */
  protected readonly propertyText = computed(() => propertyLine(this.app()?.location, this.business()));

  /** The office that assessed the fees (the permit type's issuing office, OFFICES); the Treasurer collects them. */
  protected readonly header = computed(() => agencyHeaderFor(issuingOfficeFor(this.app()?.permitType)));

  protected print(): void {
    window.print();
  }
}
