import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { vi } from 'vitest';
import { ApplicationWizardPage } from './application-wizard.page';
import { API_BASE_URL } from '../../core/api/api-config';
import { ApplicationDocumentResponse, ApplicationSummary } from '../../core/api/citizen-api.models';
import { DELIVERY_FEE_NOTE, DeliveryChoiceDraft, PermitDeliveryState } from '../../core/domain/permit-delivery';
import { clearLgu, installSampleLgu } from '../../core/lgu/lgu-settings.testing';

/** Just enough of the component's surface to drive it from a test — mirrors application-wizard.page.spec.ts's own cast pattern for reaching protected members. */
interface Testable {
  applyingAs: 'residential' | 'business' | null;
  businessId: string | null;
  projectAddress: string;
  scopeOfWork: string;
  prcNumber: string;
  isGeneric: boolean;
  permitType: string | null;
  applicationAction: string;
  relatedPermitNumber: string | null;
  attached: Record<string, { kind: string }>;
  understandRequirements: boolean;
  agreeTerms: boolean;
  draftId(): string | null;
  step(): number;
  uploadedDocumentIds(): Record<string, string>;
  toStep(next: 1 | 2 | 3 | 4): void;
  submit(): Promise<void>;
  saveAndExit(): Promise<void>;
  error(): string | null;
  deliveryChoice(): DeliveryChoiceDraft;
  deliveryProblem(): string | null;
}

/** `GET /applications/{id}/delivery` for a draft nobody chose delivery on (migration 070). */
const PICKUP: PermitDeliveryState = {
  receiveBy: 'pickup', delivery: null, canChange: true, canConfirmReceipt: false, feeNote: DELIVERY_FEE_NOTE,
};
function testable(instance: ApplicationWizardPage): Testable {
  return instance as unknown as Testable;
}

/**
 * Save-as-draft: the wizard autosaves as a citizen advances through it,
 * offers an explicit Save & Exit, and can resume a Draft from a
 * `?draft=<id>` link — My Applications' own "Continue" action, or the
 * wizard's own Save & Exit returning here later.
 *
 * Same reasoning as application-wizard.page.real-submit.spec.ts for staying
 * signed out: nothing exercised here reads auth state, and staying signed
 * out keeps BusinessStore/ApplicationStore's real-fetch effects inert.
 */
@Component({ template: '' })
class BlankPage {}

const BASE = 'https://api.example.gov.ph';

function summaryFor(overrides: Partial<ApplicationSummary> = {}): ApplicationSummary {
  return {
    id: 'draft-1',
    referenceNumber: 'E-BPCO-2026-00777',
    serviceDomain: 'Construction Permit',
    permitType: 'Fencing Permit',
    applicationAction: 'New',
    businessId: 'biz-1',
    businessName: 'Test Business',
    location: '123 Rizal Street',
    renewsPermitNumber: null,
    priorPermitClaim: null,
    lifecycleStatus: 'Draft',
    applicantStatus: 'Draft',
    requiresApplicantAction: false,
    dateSubmitted: null,
    updatedAt: '2026-09-17T00:00:00.000Z',
    openInstructionCount: 0,
    form: {},
    payment: { status: 'Not Yet Available' },
    ...overrides,
  };
}

async function waitForRequest(http: HttpTestingController) {
  for (let i = 0; i < 50; i++) {
    const found = http.match(() => true);
    if (found.length) return found[0];
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error('no request was issued');
}

/**
 * `fileReal()`'s own success path awaits a SECOND request (`refreshMine()`)
 * after the one under test, and flushing that one only starts its promise
 * chain unwinding — it does not finish within the same microtask a bare
 * `await flush(...)` observes. Polls the same way `waitForRequest` does,
 * for the same reason.
 */
async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 50; i++) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error('condition never became true');
}

// The site's barangay is one of the LGU's (standards round, ED-12), read from
// `GET /lgu/barangays`: the suite loads the sample municipality's list. At file
// scope, so every describe in the file has it.
beforeEach(() => installSampleLgu());
afterEach(() => clearLgu());

describe('ApplicationWizardPage — save as draft', () => {
  let http: HttpTestingController;

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  function configureFresh(): { page: Testable } {
    TestBed.configureTestingModule({
      imports: [ApplicationWizardPage],
      providers: [
        provideRouter([{ path: 'applications/:id', component: BlankPage }, { path: 'applications', component: BlankPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: BASE },
        // A real permit type: with none, the wizard now returns to Permit
        // Services (the generic "Business Permit" flow was retired 2026-10-19).
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ type: 'Fencing Permit' }) } } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ApplicationWizardPage);
    http.expectOne(`${BASE}/documents/me`).flush([]);
    http.expectOne((r) => r.url.startsWith(`${BASE}/requirements/`)).flush({ documents: [] });
    fixture.detectChanges();
    return { page: testable(fixture.componentInstance) };
  }

  it('autosaves a Draft on the first step advance, then PATCHes the same id on the next', async () => {
    const { page } = configureFresh();
    page.applyingAs = 'business';
    page.businessId = 'biz-1';
    page.projectAddress = '123 Rizal Street, Barangay Poblacion';
    page.scopeOfWork = 'New retail construction';

    page.toStep(2);

    const created = http.expectOne(`${BASE}/applications`);
    expect(created.request.method).toBe('POST');
    expect((created.request.body as { saveAsDraft?: boolean }).saveAsDraft).toBe(true);
    created.flush(summaryFor(), { status: 201, statusText: 'Created' });
    const createdRefresh = await waitForRequest(http);
    createdRefresh.flush({ data: [summaryFor()], nextCursor: null });
    await waitUntil(() => page.draftId() !== null);

    expect(page.draftId()).toBe('draft-1');

    page.toStep(3);
    const patched = await waitForRequest(http);
    expect(patched.request.method).toBe('PATCH');
    expect(patched.request.url).toBe(`${BASE}/applications/draft-1`);
    patched.flush(summaryFor());
  });

  it('Save & Exit saves immediately and returns to My Applications', async () => {
    const { page } = configureFresh();
    page.businessId = 'biz-1';
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const exited = page.saveAndExit();

    const created = http.expectOne(`${BASE}/applications`);
    expect((created.request.body as { saveAsDraft?: boolean }).saveAsDraft).toBe(true);
    created.flush(summaryFor(), { status: 201, statusText: 'Created' });
    // fileReal() unconditionally refreshes afterward.
    const refresh = await waitForRequest(http);
    refresh.flush({ data: [summaryFor()], nextCursor: null });

    await exited;
    expect(navigateSpy).toHaveBeenCalledWith(['/applications']);
  });

  it('resuming pre-fills every field from the server, not from local state', async () => {
    TestBed.configureTestingModule({
      imports: [ApplicationWizardPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: BASE },
        { provide: ActivatedRoute, useValue: {
            snapshot: { queryParamMap: convertToParamMap({ draft: 'draft-1' }) } } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ApplicationWizardPage);

    const appReq = http.expectOne(`${BASE}/applications/draft-1`);
    const docsReq = http.expectOne(`${BASE}/applications/draft-1/documents`);
    http.expectOne(`${BASE}/documents/me`).flush([]);

    appReq.flush(summaryFor({
      permitType: 'Fencing Permit', applicationAction: 'Renewal', renewsPermitNumber: 'BP-2020-000001',
      location: '45 Bonifacio Ave, Barangay Poblacion, San Jose, Batangas', form: { scopeOfWork: 'Replace boundary fence', prcNumber: '0012345' },
    }));
    const attachedDoc: ApplicationDocumentResponse = {
      id: 'doc-1', label: 'Lot Plan', fileName: 'lot-plan.pdf', contentType: 'application/pdf',
      byteSize: '2048', sha256: 'a'.repeat(64), uploadedAt: '2026-09-10T00:00:00.000Z', expiresOn: null,
      reviewStatus: null, reviewedAt: null, reviewReason: null, reviewRemark: null,
      supersedesDocumentId: null, supersededByDocumentId: null, scanCleared: true, quarantined: false,
      requirementCode: 'lot-plan',
    };
    docsReq.flush([attachedDoc]);

    const requirementsReq = await waitForRequest(http);
    expect(requirementsReq.request.url).toContain(`${BASE}/requirements/Fencing%20Permit`);
    requirementsReq.flush({
      documents: [{ code: 'lot-plan', label: 'Lot Plan', description: '', required: true }],
    });

    fixture.detectChanges();
    const page = testable(fixture.componentInstance);

    expect(page.draftId()).toBe('draft-1');
    expect(page.businessId).toBe('biz-1');
    // Saved before "Applying as" existed, naming a business: reopens as Business.
    expect(page.applyingAs).toBe('business');
    expect(page.isGeneric).toBe(false);
    expect(page.permitType).toBe('Fencing Permit');
    expect(page.applicationAction).toBe('Renewal');
    expect(page.relatedPermitNumber).toBe('BP-2020-000001');
    expect(page.projectAddress).toBe('45 Bonifacio Ave, Barangay Poblacion, San Jose, Batangas');
    expect(page.scopeOfWork).toBe('Replace boundary fence');
    expect(page.prcNumber).toBe('0012345');

    const slot = page.attached['lot-plan'];
    expect(slot?.kind).toBe('attached');
    expect(page.uploadedDocumentIds()['lot-plan']).toBe('doc-1');

    // Every step was already done, so Continue reopens it at Review & Submit.
    await waitUntil(() => page.step() === 4);
    // ...and reads back how the permit is to be received (migration 070).
    http.expectOne(`${BASE}/applications/draft-1/delivery`).flush(PICKUP);
    expect(page.deliveryChoice().receiveBy).toBe('pickup');
  });

  it('resuming opens on the first step not yet finished, not on step 1', async () => {
    TestBed.configureTestingModule({
      imports: [ApplicationWizardPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: BASE },
        { provide: ActivatedRoute, useValue: {
            snapshot: { queryParamMap: convertToParamMap({ draft: 'draft-1' }) } } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ApplicationWizardPage);
    const appReq = http.expectOne(`${BASE}/applications/draft-1`);
    const docsReq = http.expectOne(`${BASE}/applications/draft-1/documents`);
    http.expectOne(`${BASE}/documents/me`).flush([]);

    // The business and details are saved; no document is attached yet.
    appReq.flush(summaryFor({
      permitType: 'Fencing Permit', location: '45 Bonifacio Ave, Barangay Poblacion, San Jose, Batangas', form: { scopeOfWork: 'Replace boundary fence' },
    }));
    docsReq.flush([]);
    const requirementsReq = await waitForRequest(http);
    requirementsReq.flush({
      documents: [{ code: 'lot-plan', label: 'Lot Plan', description: '', required: true }],
    });
    fixture.detectChanges();
    const page = testable(fixture.componentInstance);

    await waitUntil(() => page.step() === 3);
    http.expectOne(`${BASE}/applications/draft-1/delivery`).flush(PICKUP);
  });

  it('a draft saved before the barangay select reopens on step 2 for the barangay, its street kept (standards round)', async () => {
    TestBed.configureTestingModule({
      imports: [ApplicationWizardPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: BASE },
        { provide: ActivatedRoute, useValue: {
            snapshot: { queryParamMap: convertToParamMap({ draft: 'draft-1' }) } } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ApplicationWizardPage);
    const appReq = http.expectOne(`${BASE}/applications/draft-1`);
    const docsReq = http.expectOne(`${BASE}/applications/draft-1/documents`);
    http.expectOne(`${BASE}/documents/me`).flush([]);

    // The business and details are saved; no document is attached yet.
    appReq.flush(summaryFor({
      permitType: 'Fencing Permit', location: '45 Bonifacio Ave', form: { scopeOfWork: 'Replace boundary fence' },
    }));
    docsReq.flush([]);
    const requirementsReq = await waitForRequest(http);
    requirementsReq.flush({
      documents: [{ code: 'lot-plan', label: 'Lot Plan', description: '', required: true }],
    });
    fixture.detectChanges();
    const page = testable(fixture.componentInstance);

    await waitUntil(() => page.step() === 2);
    expect((page as unknown as { siteBarangay: string | null }).siteBarangay).toBeFalsy();
    expect((page as unknown as { siteStreet: string }).siteStreet).toBe('45 Bonifacio Ave');
    for (const req of http.match(`${BASE}/applications/draft-1/delivery`)) req.flush(PICKUP);
  });

  it('resuming a Residential draft restores "Applying as" and the property owner, with no business', async () => {
    TestBed.configureTestingModule({
      imports: [ApplicationWizardPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: BASE },
        { provide: ActivatedRoute, useValue: {
            snapshot: { queryParamMap: convertToParamMap({ draft: 'draft-1' }) } } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ApplicationWizardPage);
    const appReq = http.expectOne(`${BASE}/applications/draft-1`);
    const docsReq = http.expectOne(`${BASE}/applications/draft-1/documents`);
    http.expectOne(`${BASE}/documents/me`).flush([]);

    appReq.flush(summaryFor({
      businessId: null, businessName: null, applyingAs: 'residential',
      permitType: 'Fencing Permit', location: '45 Bonifacio Ave, Barangay Poblacion, San Jose, Batangas',
      form: {
        scopeOfWork: 'Replace boundary fence', applyingAs: 'residential',
        propertyOwner: { isApplicant: false, name: 'Maria Santos', relationship: 'mother' },
      },
    }));
    docsReq.flush([]);
    (await waitForRequest(http)).flush({
      documents: [{ code: 'lot-plan', label: 'Lot Plan', description: '', required: true }],
    });
    fixture.detectChanges();
    const page = testable(fixture.componentInstance);

    expect(page.applyingAs).toBe('residential');
    expect(page.businessId).toBeNull();
    // A draft saved before 2026-10-28 may still name another owner; it resumes
    // all the same, and step 1 is done without a business or an owner answer.
    // The documents are what is left.
    await waitUntil(() => page.step() === 3);
    http.expectOne(`${BASE}/applications/draft-1/delivery`).flush(PICKUP);
  });

  it('finalizing an already-autosaved draft PATCHes then POSTs .../submit — never a second POST /applications', async () => {
    const { page } = configureFresh();
    page.applyingAs = 'business';
    page.businessId = 'biz-1';
    page.projectAddress = '123 Rizal Street, Barangay Poblacion';
    page.scopeOfWork = 'New retail construction';
    page.toStep(2);
    http.expectOne(`${BASE}/applications`).flush(summaryFor(), { status: 201, statusText: 'Created' });
    const createdRefresh = await waitForRequest(http);
    createdRefresh.flush({ data: [summaryFor()], nextCursor: null });
    await waitUntil(() => page.draftId() !== null);

    expect(page.draftId()).toBe('draft-1');
    page.understandRequirements = true;
    page.agreeTerms = true;

    const submitted = page.submit();

    const sync = await waitForRequest(http);
    expect(sync.request.method).toBe('PATCH');
    expect(sync.request.url).toBe(`${BASE}/applications/draft-1`);
    sync.flush(summaryFor());

    const finalize = await waitForRequest(http);
    expect(finalize.request.method).toBe('POST');
    expect(finalize.request.url).toBe(`${BASE}/applications/draft-1/submit`);
    finalize.flush(summaryFor({ lifecycleStatus: 'Submitted', applicantStatus: 'Submitted' }));

    const refresh = await waitForRequest(http);
    refresh.flush({ data: [summaryFor()], nextCursor: null });

    await submitted;
    http.expectNone(`${BASE}/applications`);
  });

  /**
   * Permit delivery (migration 070): the citizen chooses on Review & Submit,
   * and the choice is saved on the autosaved draft before it is filed.
   */
  describe('how the permit is received', () => {
    const ADDRESS = {
      recipientName: 'Juan Dela Cruz', recipientMobile: '0917 123 4567', addressLine: 'Purok 3, Rizal St.',
      barangay: 'Poblacion', city: 'Castilla', province: 'Sorsogon', postalCode: '4713', landmark: '',
    };

    async function draftAtReview(): Promise<Testable> {
      const { page } = configureFresh();
      page.applyingAs = 'business';
      page.businessId = 'biz-1';
      page.projectAddress = '123 Rizal Street, Barangay Poblacion';
      page.scopeOfWork = 'New retail construction';
      page.toStep(2);
      http.expectOne(`${BASE}/applications`).flush(summaryFor(), { status: 201, statusText: 'Created' });
      (await waitForRequest(http)).flush({ data: [summaryFor()], nextCursor: null });
      await waitUntil(() => page.draftId() !== null);
      page.understandRequirements = true;
      page.agreeTerms = true;
      return page;
    }

    it('is Pick up by default, and a pick-up sends nothing more', async () => {
      const page = await draftAtReview();
      expect(page.deliveryChoice().receiveBy).toBe('pickup');
      const submitted = page.submit();
      (await waitForRequest(http)).flush(summaryFor()); // PATCH
      const finalize = await waitForRequest(http);
      expect(finalize.request.url).toBe(`${BASE}/applications/draft-1/submit`);
      finalize.flush(summaryFor({ lifecycleStatus: 'Submitted', applicantStatus: 'Submitted' }));
      (await waitForRequest(http)).flush({ data: [summaryFor()], nextCursor: null });
      await submitted;
      http.expectNone(`${BASE}/applications/draft-1/delivery`);
    });

    it('a delivery is PUT on the draft after the last save and before it is filed', async () => {
      const page = await draftAtReview();
      page.deliveryChoice().receiveBy = 'delivery';
      Object.assign(page.deliveryChoice().address, ADDRESS);

      const submitted = page.submit();
      const sync = await waitForRequest(http);
      expect(sync.request.method).toBe('PATCH');
      sync.flush(summaryFor());

      const chosen = await waitForRequest(http);
      expect(chosen.request.method).toBe('PUT');
      expect(chosen.request.url).toBe(`${BASE}/applications/draft-1/delivery`);
      expect(chosen.request.body).toEqual({
        receiveBy: 'delivery',
        address: {
          recipientName: 'Juan Dela Cruz', recipientMobile: '09171234567', addressLine: 'Purok 3, Rizal St.',
          barangay: 'Poblacion', city: 'Castilla', province: 'Sorsogon', postalCode: '4713', landmark: null,
        },
      });
      chosen.flush({ ...PICKUP, receiveBy: 'delivery', delivery: { status: 'requested' } });

      const finalize = await waitForRequest(http);
      expect(finalize.request.url).toBe(`${BASE}/applications/draft-1/submit`);
      finalize.flush(summaryFor({ lifecycleStatus: 'Submitted', applicantStatus: 'Submitted' }));
      (await waitForRequest(http)).flush({ data: [summaryFor()], nextCursor: null });
      await submitted;
    });

    it('an address the courier cannot use stops the filing before anything is sent', async () => {
      const page = await draftAtReview();
      page.deliveryChoice().receiveBy = 'delivery';
      Object.assign(page.deliveryChoice().address, { ...ADDRESS, recipientMobile: '12345' });

      await page.submit();

      expect(page.deliveryProblem()).toBe('Give a mobile number the courier can call, like 0917 123 4567.');
      expect(page.error()).toContain('0917 123 4567');
      expect(http.match(() => true)).toEqual([]);
    });

    it('the server refusing the address stops the filing too, in its words', async () => {
      const page = await draftAtReview();
      page.deliveryChoice().receiveBy = 'delivery';
      Object.assign(page.deliveryChoice().address, ADDRESS);

      const submitted = page.submit();
      (await waitForRequest(http)).flush(summaryFor()); // PATCH
      (await waitForRequest(http)).flush(
        { title: 'A precondition is unmet', detail: 'A Philippine ZIP code is four digits.' },
        { status: 422, statusText: 'Unprocessable Entity' },
      );
      await submitted;

      expect(page.error()).toContain('A Philippine ZIP code is four digits.');
      http.expectNone(`${BASE}/applications/draft-1/submit`);
    });

    it('a resumed draft brings its delivery choice and address back', async () => {
      TestBed.configureTestingModule({
        imports: [ApplicationWizardPage],
        providers: [
          provideRouter([]),
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: API_BASE_URL, useValue: BASE },
          { provide: ActivatedRoute, useValue: {
              snapshot: { queryParamMap: convertToParamMap({ draft: 'draft-1' }) } } },
        ],
      });
      http = TestBed.inject(HttpTestingController);
      const fixture = TestBed.createComponent(ApplicationWizardPage);
      const appReq = http.expectOne(`${BASE}/applications/draft-1`);
      const docsReq = http.expectOne(`${BASE}/applications/draft-1/documents`);
      http.expectOne(`${BASE}/documents/me`).flush([]);
      appReq.flush(summaryFor({ permitType: 'Fencing Permit', location: '45 Bonifacio Ave, Barangay Poblacion, San Jose, Batangas', form: { scopeOfWork: 'Fence' } }));
      docsReq.flush([]);
      (await waitForRequest(http)).flush({ documents: [] });
      fixture.detectChanges();
      const page = testable(fixture.componentInstance);
      // Documents are still to attach; the choice comes back all the same.
      await waitUntil(() => page.step() === 3);

      http.expectOne(`${BASE}/applications/draft-1/delivery`).flush({
        ...PICKUP, receiveBy: 'delivery',
        delivery: {
          status: 'requested', recipientName: 'Juan Dela Cruz', recipientMobile: '09171234567', addressLine: 'Rizal St.',
          barangay: 'Poblacion', city: 'Castilla', province: 'Sorsogon', postalCode: null, landmark: 'Green gate',
        },
      });

      expect(page.deliveryChoice()).toEqual({
        receiveBy: 'delivery',
        address: {
          recipientName: 'Juan Dela Cruz', recipientMobile: '09171234567', addressLine: 'Rizal St.', barangay: 'Poblacion',
          city: 'Castilla', province: 'Sorsogon', postalCode: '', landmark: 'Green gate',
        },
      });
    });
  });
});
