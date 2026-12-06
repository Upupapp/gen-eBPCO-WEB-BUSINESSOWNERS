import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { PaymentReceiptPage } from './payment-receipt.page';
import { clearLgu, installSampleLgu } from '../../core/lgu/lgu-settings.testing';
import { ApplicationStore } from '../../core/stores/application.store';
import { AuthService } from '../../core/session/auth.service';
import { CitizenIdentityApi } from '../../core/api/citizen-identity.api';
import { FakeCitizenIdentityApi } from '../../core/testing/fake-citizen-identity-api';

/**
 * Guards task 8: an application could be "Paid" with NO payment record.
 *
 * `advanceForDemo` marked the assessment Paid and the application
 * paymentStatus 'Paid' while creating no PaymentTransaction — so Payments
 * showed "Paid" and the receipt for the same application said "No payment has
 * been submitted for this application yet." Two screens, two answers, one fact.
 */
describe('Payment state is one fact (task 8)', () => {
  let store: ApplicationStore;
  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CitizenIdentityApi, useClass: FakeCitizenIdentityApi },
      ],
    });
    await TestBed.inject(AuthService).login('juan.delacruz@example.com', 'Password1');
    store = TestBed.inject(ApplicationStore);
  });
  afterEach(() => TestBed.resetTestingModule());

  const advanceTo = (id: string, status: string) => {
    for (let i = 0; i < 20; i++) {
      if (store.applicationById(id)?.lifecycleStatus === status) return;
      store.advanceForDemo(id);
    }
  };

  it('an application marked Paid always has a payment record behind it', () => {
    advanceTo('app-seed-1', 'Payment Verified');
    const app = store.applicationById('app-seed-1')!;
    expect(app.paymentStatus).toBe('Paid');
    // The assertion that used to fail silently: the money side of the same fact.
    expect(store.paymentsFor('app-seed-1').length).toBeGreaterThan(0);
  });

  it('the recorded payment is verified and matches the assessed total', () => {
    advanceTo('app-seed-1', 'Payment Verified');
    const assessment = store.assessmentFor('app-seed-1')!;
    const tx = store.paymentsFor('app-seed-1').at(-1)!;
    expect(tx.status).toBe('Verified');
    expect(tx.amountCentavos).toBe(assessment.totalCentavos);
  });

  it('carries no OR number — only a cashier assigns one', () => {
    advanceTo('app-seed-1', 'Payment Verified');
    // This is what keeps the receipt watermarked. An OR number here would clear
    // a document that no Treasurer's Office ever issued.
    expect(store.paymentsFor('app-seed-1').at(-1)!.orNumber).toBeNull();
  });

  it('does not invent a second payment when the citizen already paid', () => {
    store.advanceForDemo('app-seed-1');                       // -> Assessed
    store.submitPayment('app-seed-1', 'Onsite', 'REF-1');     // citizen pays
    const before = store.paymentsFor('app-seed-1').length;
    advanceTo('app-seed-1', 'Payment Verified');              // office verifies
    expect(store.paymentsFor('app-seed-1').length).toBe(before);
    expect(store.paymentsFor('app-seed-1').at(-1)!.status).toBe('Verified');
  });
});

/**
 * Guards task 11: the receipt's cleared state must be EARNED, not inherited
 * from missing data.
 *
 * `watermarkText()` used to return null when there was no payment — the same
 * value that meant "genuine, no watermark" — so `gateCleared` was true
 * precisely when the data was absent. The watermark is now a fixed constant
 * (see payment-receipt.page.ts's own doc comment: "permanent, not a gate"),
 * so that specific failure mode no longer exists -- nothing can clear it.
 * What still matters, and is still asserted here, is `gateCleared` itself:
 * it still drives "Official Receipt" vs "Payment Acknowledgment" and the
 * signature block, and it is dead through the rendered page (the document
 * sits inside @if (payment(); as tx)), which is why a render-level test
 * cannot fail on it.
 */
describe('PaymentReceiptPage (task 11: cleared is earned, not inherited)', () => {
  function gate(hasPayment: boolean) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [PaymentReceiptPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CitizenIdentityApi, useClass: FakeCitizenIdentityApi },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ applicationId: 'app-x' }) } } },
        { provide: ApplicationStore, useValue: {
            applicationById: () => ({ id: 'app-x', permitType: 'Zoning / Locational Clearance',
                                      applicationNumber: 'ZLC-1', businessId: 'biz-1', businessName: 'T' }),
            assessmentFor: () => undefined,
            paymentsFor: () => (hasPayment
              ? [{ id: 'p1', applicationId: 'app-x', status: 'Verified', orNumber: null,
                   amountCentavos: 1000, method: 'Onsite', submittedAt: '', verifiedAt: '' }]
              : []),
          } },
      ],
    });
    const fixture = TestBed.createComponent(PaymentReceiptPage);
    fixture.detectChanges();
    return fixture.componentInstance as unknown as { gateCleared(): boolean; watermarkText(): string };
  }
  afterEach(() => TestBed.resetTestingModule());

  it('is NOT cleared when there is no payment at all', () => {
    const page = gate(false);
    expect(page.gateCleared()).toBe(false);
    // Never "SAMPLE" (that sat under an "OFFICIAL RECEIPT" title once a
    // payment was verified, found live 2026-09-27): an unverified payment's
    // page is marked NOT YET VERIFIED.
    expect(page.watermarkText()).toBe('NOT YET VERIFIED');
  });

  it('is not cleared for a payment with no OR number — only a cashier assigns one', () => {
    expect(gate(true).gateCleared()).toBe(false);
  });
});

/**
 * The receipt's Property block is the application's own project / property
 * address (`location`), not the business's: a Residential application names
 * no business, so it printed "Not on file" for Barangay, City, Street and
 * Province (4 Nov 2026). The business's address only when there is no location.
 */
describe('PaymentReceiptPage — Property is where the project is', () => {
  // The demo businesses are in the loaded LGU's own municipality (GET /lgu): the sample LGU.
  beforeEach(() => installSampleLgu());
  afterEach(() => clearLgu());

  function render(app: Record<string, unknown>) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [PaymentReceiptPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CitizenIdentityApi, useClass: FakeCitizenIdentityApi },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ applicationId: 'app-x' }) } } },
        { provide: ApplicationStore, useValue: {
            applicationById: () => ({ id: 'app-x', permitType: 'Building Permit', applicationNumber: 'BP-1', ...app }),
            assessmentFor: () => undefined,
            paymentsFor: () => [{ id: 'p1', applicationId: 'app-x', status: 'Verified', orNumber: null,
              amountCentavos: 1000, method: 'Onsite', submittedAt: '', verifiedAt: '' }],
          } },
      ],
    });
    const fixture = TestBed.createComponent(PaymentReceiptPage);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }
  /** One section's rows as [label, value]. */
  function rows(el: HTMLElement, heading: string) {
    const section = Array.from(el.querySelectorAll('.doc-generated-section'))
      .find((s) => s.querySelector('h2')?.textContent?.trim() === heading);
    return Array.from(section?.querySelectorAll('.doc-generated-fields > div') ?? [])
      .map((row) => [row.querySelector('dt')?.textContent?.trim(), row.querySelector('dd')?.textContent?.trim()]);
  }
  afterEach(() => TestBed.resetTestingModule());

  it("a private individual's application: the address the applicant gave, once", () => {
    const el = render({ businessId: null, businessName: null, applyingAs: 'residential', location: '12 Rizal St., Poblacion, San Jose' });
    expect(rows(el, 'Property')).toEqual([['Location', '12 Rizal St., Poblacion, San Jose']]);
    // No "Business / Project: Residential" beside the occupancy (design review I6).
    expect(rows(el, 'Payor').map(([label]) => label)).toEqual(['Name']);
  });

  it("no location on the application: the business's whole address on one line, and its name", () => {
    // biz-1 is the seeded Dela Cruz Hardware & Construction Supply.
    const el = render({ businessId: 'biz-1', businessName: 'Dela Cruz Hardware', applyingAs: 'business', location: null });
    expect(rows(el, 'Property')).toEqual([['Location', '123 Rizal Street, Poblacion, San Jose, Batangas']]);
    expect(rows(el, 'Payor')).toContainEqual(['Business name', 'Dela Cruz Hardware']);
  });

  it("names the Municipal Treasurer's Office as issuer and collecting agency, and never prints an internal id", () => {
    const el = render({ businessId: null, businessName: null, applyingAs: 'residential', location: 'Poblacion' });
    expect(el.querySelector('.doc-generated-header .office-line')?.textContent?.trim()).toBe("Municipal Treasurer's Office");
    expect(rows(el, 'Payment Details')).toContainEqual(['Collecting agency', "Municipal Treasurer's Office"]);
    expect(el.querySelector('.sig-name')?.textContent?.trim()).toBe('Cashier');
    expect(el.querySelector('.sig-position')?.textContent?.trim()).toBe("Municipal Treasurer's Office");
    const footer = el.querySelector('.doc-generated-footer')?.textContent ?? '';
    expect(footer).toContain('Document Ref. BP-1');
    expect(footer).not.toContain('p1');
    expect(el.textContent).not.toContain('OBO/LGU');
  });

  it('prints the long paper date, like the permit (standards round, EV-21); screens keep "Nov 4, 2026"', () => {
    // 8 PM UTC on 3 November is 4 AM on 4 November in Manila.
    const el = render({ businessId: null, businessName: null, applyingAs: 'residential', location: 'Poblacion',
      applicationAction: 'New', dateSubmitted: '2026-11-03T20:00:00.000Z' });
    const applied = Array.from(el.querySelectorAll('.doc-generated-fields > div'))
      .find((row) => row.querySelector('dt')?.textContent?.trim() === 'Date applied');
    expect(applied?.querySelector('dd')?.textContent?.trim()).toBe('November 4, 2026');
  });
});
