import { TestBed } from '@angular/core/testing';
import { clearLgu, installSampleLgu } from '../../core/lgu/lgu-settings.testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { PaymentFlowPage } from './payment-flow.page';
import { CitizenApiClient } from '../../core/api/citizen-api.client';
import { ApplicationSummary, GcashCheckoutStart, PaymentMethodOption } from '../../core/api/citizen-api.models';
import { ApiError } from '../../core/api/problem';
import { ApplicationStore } from '../../core/stores/application.store';
import { manilaToday } from '../../core/utils/manila-date';

// The LGU's details arrive from `GET /lgu` now rather than being compiled in,
// so the suite loads a sample municipality the way the app loads a real one.
// At file scope, not inside one describe: several of these files hold more than
// one top-level describe, and a seed in the first leaves the rest unbranded.
beforeEach(() => installSampleLgu());
afterEach(() => clearLgu());


/**
 * The payment page lists the methods the LGU accepts right now (`GET
 * /payment-methods`, ebpco-api 071), Onsite alone when that cannot be read,
 * and never Bank Transfer while the Municipality has published no deposit
 * account (DEFAULT_BANK_INFO is null). GCash opens its checkout: the server
 * names the amount and returns the portal's own checkout page to go to.
 */
const GCASH: PaymentMethodOption = {
  method: 'GCash', label: 'GCash', instructions: 'Pay online with GCash. You are sent to the GCash checkout.', mode: 'test',
};
const ONSITE: PaymentMethodOption = { method: 'Onsite', label: 'Onsite', instructions: 'Pay at the Municipal Hall.' };
const BANK: PaymentMethodOption = { method: 'Bank Transfer', label: 'Bank Transfer', instructions: 'Deposit.' };

const ORDER: NonNullable<ApplicationSummary['payment']['orderOfPayment']> = {
  number: 'OP-2026-000045', assessedAt: '2026-11-04T00:00:00.000Z', dueDate: null, feeScheduleVersion: 'v1',
  fees: { filing: 500000, processing: 182050, architectural: 0, structural: 0, electrical: 0, others: 0 },
  totalCentavos: 682050,
};

function start(checkoutUrl: string): GcashCheckoutStart {
  return {
    checkoutId: 'chk-1', reference: 'GC-TEST-AB12CD34EF', amount: 6820.5, amountCentavos: 682050,
    expiresAt: '2026-11-04T08:30:00.000Z', mode: 'test', checkoutUrl,
  };
}

function render(options: {
  methods: () => Observable<PaymentMethodOption[]>;
  startGcash?: () => Observable<GcashCheckoutStart>;
}) {
  const startGcashPayment = vi.fn(options.startGcash ?? (() => of(start(`${window.location.origin}/pay/gcash/chk-1?t=secret`))));
  const submitPaymentReal = vi.fn(async () => ({ ok: true as const, settles: true }));
  TestBed.configureTestingModule({
    imports: [PaymentFlowPage],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ applicationId: 'app-1' }) } } },
      { provide: ApplicationStore, useValue: {
          applicationById: (id: string) => ({ id, applicationNumber: 'BP-2026-000123', permitType: 'Building Permit', paymentStatus: 'Not Yet Available' }),
          assessmentFor: () => undefined,
          submitPaymentReal,
        } },
      { provide: CitizenApiClient, useValue: {
          configured: true,
          getPaymentMethods: options.methods,
          getApplication: () => of({ payment: { status: 'Not Yet Available', orderOfPayment: ORDER } }),
          startGcashPayment,
        } },
    ],
  });
  const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  const fixture = TestBed.createComponent(PaymentFlowPage);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const page = fixture.componentInstance as unknown as { leaveTo(url: string): void; method(): string; error(): string | null };
  const radios = () => Array.from(el.querySelectorAll<HTMLInputElement>('input[name="payment-flow-method"]'));
  const cards = () => Array.from(el.querySelectorAll<HTMLElement>('.choice-card')).map((c) => [
    c.querySelector('strong')?.textContent?.trim(),
    c.querySelector('.choice-card-blurb')?.textContent?.trim(),
    c.querySelector('.badge')?.textContent?.trim() ?? null,
  ]);
  const button = (text: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
  const choose = (method: string) => {
    radios().find((r) => r.value === method)!.click();
    fixture.detectChanges();
  };
  return { fixture, el, page, radios, cards, button, choose, navigateByUrl, startGcashPayment, submitPaymentReal };
}

async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 0));
    await fixture.whenStable();
  }
  fixture.detectChanges();
}

describe('PaymentFlowPage — payment methods, and GCash', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('offers what the server lists, with GCash in test mode, but no Bank Transfer while no account is published', () => {
    const { radios, cards, page } = render({ methods: () => of([BANK, GCASH, ONSITE]) });
    expect(radios().map((r) => r.value)).toEqual(['GCash', 'Onsite']);
    expect(cards()).toEqual([
      // The radio card every method uses; GCash in test mode carries the "Test mode" chip.
      // Test mode is said by the chip and the checkout callout, once each (design review I15).
      ['GCash', 'Pay online.', 'Test mode'],
      // Paid at the Treasurer's Office, as the Order of Payment says (design review I2).
      ['Onsite Payment', "Pay at the Treasurer's Office, then tell us here.", null],
    ]);
    // Onsite stays the starting choice, as before.
    expect(page.method()).toBe('Onsite');
  });

  it('GCash: "Pay with GCash" opens the checkout the server returns, on this site', async () => {
    const { fixture, el, choose, button, navigateByUrl, startGcashPayment } = render({ methods: () => of([GCASH, ONSITE]) });
    choose('GCash');
    expect(el.textContent).toContain('You go to the GCash test checkout to pay ₱6,820.50; the Cashier then verifies it');
    expect(el.textContent).not.toContain('no real money is charged');
    expect(button('I Have Paid')).toBeUndefined();

    button('Pay with GCash')!.click();
    await settle(fixture);

    expect(startGcashPayment).toHaveBeenCalledWith('app-1');
    expect(navigateByUrl).toHaveBeenCalledWith('/pay/gcash/chk-1?t=secret');
  });

  it('GCash: a checkout on another origin is opened with a full page load', async () => {
    const elsewhere = 'https://citizen.castilla.example/pay/gcash/chk-1?t=secret';
    const { fixture, page, choose, button, navigateByUrl } = render({
      methods: () => of([GCASH, ONSITE]),
      startGcash: () => of(start(elsewhere)),
    });
    const leaveTo = vi.spyOn(page, 'leaveTo').mockImplementation(() => {});
    choose('GCash');
    button('Pay with GCash')!.click();
    await settle(fixture);

    expect(leaveTo).toHaveBeenCalledWith(elsewhere);
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it("GCash: shows the server's reason when it will not open a checkout", async () => {
    const detail = 'A payment for this application is already waiting for the Cashier to verify it.';
    const { fixture, el, choose, button, navigateByUrl } = render({
      methods: () => of([GCASH, ONSITE]),
      startGcash: () => throwError(() => new ApiError(422, { title: 'A precondition is unmet', status: 422, detail }, false)),
    });
    choose('GCash');
    button('Pay with GCash')!.click();
    await settle(fixture);

    expect(el.textContent).toContain(detail);
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('falls back to Onsite alone when the methods cannot be read', () => {
    const { el, radios, button } = render({ methods: () => throwError(() => new Error('offline')) });
    expect(radios()).toEqual([]);
    expect(el.textContent).toContain("Pay at the Municipal Treasurer's Office (Cashier), San Jose Town Hall, Poblacion, San Jose, Batangas. Bring your Order of Payment.");
    expect(el.textContent).not.toContain('Office of the Municipal Engineer');
    expect(button('I Have Paid')).toBeDefined();
    expect(button('Pay with GCash')).toBeUndefined();
  });

  it('offers GCash alone, straight away, when it is the only method open', () => {
    const { el, radios, button } = render({ methods: () => of([GCASH]) });
    expect(radios()).toEqual([]);
    expect(el.textContent).not.toContain("Pay at the Municipal Treasurer's Office");
    expect(button('Pay with GCash')).toBeDefined();
  });

  it("shows the fees, Total amount due and Balance as one table, the balance never red", () => {
    const { el } = render({ methods: () => of([GCASH, ONSITE]) });
    const table = el.querySelector('app-assessment-table table')!;
    expect(Array.from(table.querySelectorAll('tbody tr')).map((r) => Array.from(r.querySelectorAll('td')).map((td) => td.textContent?.trim()).join(' ')))
      .toEqual(['Filing Fee ₱5,000.00', 'Processing Fee ₱1,820.50']);
    expect(Array.from(table.querySelectorAll('tfoot td:first-child')).map((c) => c.textContent?.trim()))
      .toEqual(['Total amount due', 'Balance']);
    expect(table.querySelectorAll('tbody td.num, tfoot td.num').length).toBe(4);
    expect(el.innerHTML).not.toContain('danger-text');
  });

  it('onsite: "I Have Paid" asks once, and sends the OR number when the citizen gives one', async () => {
    const { fixture, el, button, submitPaymentReal } = render({ methods: () => of([ONSITE]) });
    button('I Have Paid')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain("Have you paid ₱6,820.50 at the Municipal Treasurer's Office?");
    const or = el.querySelector<HTMLInputElement>('#payment-flow-or-number')!;
    or.value = ' 1234567 ';
    or.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button('Yes, I Have Paid')!.click();
    await settle(fixture);
    expect(submitPaymentReal).toHaveBeenCalledWith('app-1', expect.objectContaining({
      method: 'Onsite', referenceNumber: 'OR 1234567', amountCentavos: 682050,
    }));
  });

  it('onsite: sends the date paid the citizen picked, today in Manila unless changed (standards round, ED-25)', async () => {
    const { fixture, el, button, submitPaymentReal } = render({ methods: () => of([ONSITE]) });
    button('I Have Paid')!.click();
    fixture.detectChanges();
    const date = el.querySelector<HTMLInputElement>('#payment-flow-paid-on')!;
    expect(date.max).toBe(manilaToday());
    expect(el.querySelector('label[for="payment-flow-or-number"]')?.textContent).toContain('OR no.');
    date.value = '2026-11-02';
    date.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button('Yes, I Have Paid')!.click();
    await settle(fixture);
    expect(submitPaymentReal).toHaveBeenCalledWith('app-1', expect.objectContaining({ method: 'Onsite', paidOn: '2026-11-02' }));
    // No bank reference on an onsite payment: the older API refuses unknown fields.
    expect((submitPaymentReal.mock.calls[0] as unknown[])[1]).not.toHaveProperty('bankReference');
  });

  it('refuses a date paid after today, and sends nothing', async () => {
    const { fixture, page, button, submitPaymentReal } = render({ methods: () => of([ONSITE]) });
    button('I Have Paid')!.click();
    fixture.detectChanges();
    (page as unknown as { paidOn: { set(v: string): void } }).paidOn.set('2099-01-01');
    fixture.detectChanges();
    button('Yes, I Have Paid')!.click();
    await settle(fixture);
    expect(submitPaymentReal).not.toHaveBeenCalled();
    expect(page.error()).toMatch(/cannot be after today/);
  });
});
