import { TestBed } from '@angular/core/testing';
import { clearLgu, installSampleLgu } from '../../core/lgu/lgu-settings.testing';
import { Router, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ProfilePage } from './profile.page';
import { AuthService } from '../../core/session/auth.service';
import { ToastService } from '../../shared/ui/toast.service';
import { CitizenIdentityApi } from '../../core/api/citizen-identity.api';
import { API_BASE_URL } from '../../core/api/api-config';
import { NotificationPreferencesResponse } from '../../core/api/citizen-api.models';
import { FakeCitizenIdentityApi } from '../../core/testing/fake-citizen-identity-api';
import { ValidIdDraft } from '../../shared/ui/valid-id-fields.component';

// The LGU's details arrive from `GET /lgu` now rather than being compiled in,
// so the suite loads a sample municipality the way the app loads a real one.
// At file scope, not inside one describe: several of these files hold more than
// one top-level describe, and a seed in the first leaves the rest unbranded.
beforeEach(() => installSampleLgu());
afterEach(() => clearLgu());


const BASE = 'https://api.example.gov.ph';

function configure(): void {
  TestBed.configureTestingModule({
    imports: [ProfilePage],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: CitizenIdentityApi, useClass: FakeCitizenIdentityApi },
    ],
  });
}

/** Same as `configure()`, plus a real `API_BASE_URL` so `CitizenApiClient` calls actually reach `HttpTestingController` instead of throwing `ApiNotConfiguredError`. */
function configureWithBackend(): void {
  TestBed.configureTestingModule({
    imports: [ProfilePage],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: CitizenIdentityApi, useClass: FakeCitizenIdentityApi },
      { provide: API_BASE_URL, useValue: BASE },
    ],
  });
}

async function signInAndCreate() {
  const auth = TestBed.inject(AuthService);
  await auth.login('juan.delacruz@example.com', 'Password1');
  const fixture = TestBed.createComponent(ProfilePage);
  fixture.detectChanges();
  return { fixture, auth };
}

/**
 * Guards F-15's ORIGINAL intent — the Notification Preferences panel must
 * actually persist a change, not merely look like it does — now against the
 * real `GET`/`PUT /notification-preferences` route this screen used to have
 * nothing behind at all.
 *
 * F-15 itself was about eight checkboxes bound to a freshly-built local
 * object nothing stored; every control HAD a binding, which is why a
 * dead-control scan reported the screen clean. "Bound" was never "persisted"
 * — and now that this really is a `PUT`, the test that matters is that the
 * PUT actually happens and carries what was on screen.
 */
describe('ProfilePage (preferences round-trip through the real backend)', () => {
  async function setup() {
    configureWithBackend();
    return signInAndCreate();
  }
  afterEach(() => TestBed.resetTestingModule());

  const SAMPLE: NotificationPreferencesResponse = {
    categories: {
      applicationUpdates: true, payments: true, permitStatus: true,
      documentReminders: true, appointments: true, account: false,
    },
    quietHours: { enabled: false, start: '22:00', end: '06:00' },
  };

  it('fetches the real preferences the first time the tab is opened, not a client default', async () => {
    const { fixture } = await setup();
    const http = TestBed.inject(HttpTestingController);
    const page = fixture.componentInstance as unknown as {
      selectTab(t: string): void;
      preferences: () => NotificationPreferencesResponse | null;
    };

    page.selectTab('notifications');
    const req = http.expectOne(`${BASE}/notification-preferences`);
    expect(req.request.method).toBe('GET');
    req.flush(SAMPLE);
    await fixture.whenStable();

    expect(page.preferences()).toEqual(SAMPLE);
    http.verify();
  });

  it('saving sends the SAME categories and quiet hours shown on screen', async () => {
    const { fixture } = await setup();
    const http = TestBed.inject(HttpTestingController);
    const page = fixture.componentInstance as unknown as {
      selectTab(t: string): void;
      toggleCategory(c: keyof NotificationPreferencesResponse['categories']): void;
      savePreferences(): Promise<void>;
    };

    page.selectTab('notifications');
    http.expectOne(`${BASE}/notification-preferences`).flush(SAMPLE);
    await fixture.whenStable();

    page.toggleCategory('account');
    const save = page.savePreferences();
    const put = http.expectOne(`${BASE}/notification-preferences`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({
      ...SAMPLE,
      categories: { ...SAMPLE.categories, account: true },
    });
    put.flush({ ...SAMPLE, categories: { ...SAMPLE.categories, account: true } });
    await save;
    http.verify();
  });

  it('offers a control to save them', async () => {
    const { fixture } = await setup();
    const http = TestBed.inject(HttpTestingController);
    const page = fixture.componentInstance as unknown as { selectTab(t: string): void };
    page.selectTab('notifications');
    http.expectOne(`${BASE}/notification-preferences`).flush(SAMPLE);
    await fixture.whenStable();
    fixture.detectChanges();

    const labels = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].map(
      (b) => b.textContent?.trim() ?? '',
    );
    expect(labels).toContain('Save Preferences');
    http.verify();
  });

  /**
   * The words beside the switches must match what ebpco-api does since 19 Nov
   * 2026 (notice-email.ts): six must-act notices are emailed whatever the
   * switches say, nothing else is emailed, and quiet hours hold only phone
   * notifications. The old lines ("Off means … does not send it", "A window
   * nothing is sent in") became untrue the day email started.
   */
  it('says which notices are always emailed, what the switches do, and that quiet hours are for the phone', async () => {
    const { fixture } = await setup();
    const http = TestBed.inject(HttpTestingController);
    const page = fixture.componentInstance as unknown as { selectTab(t: string): void };
    page.selectTab('notifications');
    http.expectOne(`${BASE}/notification-preferences`).flush(SAMPLE);
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const text = (selector: string) => root.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

    const email = text('.profile-prefs-email');
    expect(email).toContain('need you to act are always emailed');
    expect(email).toContain('whatever these switches say');
    for (const notice of ['an Order of Payment', 'a request to revise your application',
      'a reversed or refunded payment', 'a decision not to approve your application', 'a permit ready to claim']) {
      expect(email).toContain(notice);
    }
    expect(email).toContain('Other notices are not emailed.');

    expect(text('.profile-prefs-switches')).toContain('These switches are for notifications on your phone.');
    expect(text('.profile-quiet-hours-note')).toBe(
      'During quiet hours, notifications to your phone wait until the hours end. Emails can arrive at any hour.',
    );

    const whole = root.textContent ?? '';
    expect(whole).not.toContain('does not send it');
    expect(whole).not.toContain('A window nothing is sent in');
    http.verify();
  });
});

/**
 * Guards F-20's ORIGINAL intent — Change Password must never silently accept
 * a blank/weak new password — now against the REAL `POST
 * /auth/password/change` route (see `password-reset-tripwire.spec.ts` for
 * the test proving that route, not this client, is what decides whether a
 * candidate password is accepted).
 *
 * `FakeCitizenIdentityApi.changePassword()` always answers `{ kind: 'done'
 * }` — there is no server here to refuse a weak password with, so this file
 * only guards what belongs to the CLIENT: the two checks that must happen
 * before a round trip is even attempted, and that a real success actually
 * ends the session rather than merely closing a form.
 */
describe('ProfilePage (Change Password: client-side checks and a real success)', () => {
  async function setup() {
    configure();
    return signInAndCreate();
  }
  afterEach(() => TestBed.resetTestingModule());

  type PasswordPage = {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
    passwordError: () => string | null;
    changePassword(): Promise<void>;
  };

  it('refuses a blank current or new password before any round trip', async () => {
    const { fixture } = await setup();
    const page = fixture.componentInstance as unknown as PasswordPage;
    page.currentPassword = '';
    page.newPassword = 'A New Passphrase!2';
    page.confirmPassword = 'A New Passphrase!2';
    await page.changePassword();
    expect(page.passwordError()).toMatch(/enter your current password/i);
  });

  it('refuses when the new and confirm fields do not match', async () => {
    const { fixture } = await setup();
    const page = fixture.componentInstance as unknown as PasswordPage;
    page.currentPassword = 'Password1';
    page.newPassword = 'A New Passphrase!2';
    page.confirmPassword = 'Something Else Entirely!3';
    await page.changePassword();
    expect(page.passwordError()).toBe('New passwords do not match.');
  });

  it('on a real success, signs the citizen out and sends them to sign in again', async () => {
    const { fixture, auth } = await setup();
    const router = TestBed.inject(Router);
    const navigated: unknown[][] = [];
    router.navigate = (commands: unknown[]) => {
      navigated.push(commands);
      return Promise.resolve(true);
    };
    const page = fixture.componentInstance as unknown as PasswordPage;

    page.currentPassword = 'Password1';
    page.newPassword = 'A New Passphrase!2';
    page.confirmPassword = 'A New Passphrase!2';
    await page.changePassword();

    expect(page.passwordError()).toBeNull();
    expect(auth.isAuthenticated()).toBe(false);
    expect(navigated).toEqual([['/login']]);
  });
});

/**
 * F-25 — the profile save reaches nothing, and must not imply otherwise.
 *
 * No profile endpoint exists: not in CitizenApiClient, and not in the
 * backend's own citizen-endpoints contract. The mobile lane found the same
 * thing on their side and drew the distinction this follows — a mis-wired twin
 * gets fixed, a missing endpoint gets stated. Inventing a call here would have
 * been worse than the bug.
 *
 * The falsehood was never the verb. Within this app the profile IS updated.
 * What "Profile updated." implied was that the office now knows, and the field
 * where believing that costs most is the address: a citizen who moves, updates
 * it here and assumes their permit will be posted to the new one has been
 * misled by a screen rather than by a bug.
 *
 * Still true after real auth landed: `PATCH /me` exists on the backend now,
 * but this portal's `API_BASE_URL` in a unit test is not the live proxy, so
 * `CitizenApiClient.configured` is false here exactly as it always was —
 * the screen's "not connected" branch is still the one under test.
 */
describe('ProfilePage (F-25: a profile change reaches no office)', () => {
  beforeEach(async () => {
    TestBed.resetTestingModule();
    configure();
    await signInAndCreate();
  });
  afterEach(() => TestBed.resetTestingModule());

  it('says on screen — not only in a toast — that the Municipality has not been told', () => {
    const fixture = TestBed.createComponent(ProfilePage);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    // A toast is gone in four seconds. This is the sentence that decides
    // whether someone rings the office about a permit going to an old address.
    expect(text).toMatch(/has no way yet to send a profile change|does not tell the office|stay on this device/i);
  });

  it('gives the citizen a real way to actually update their record', () => {
    const fixture = TestBed.createComponent(ProfilePage);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    // Saying "we cannot do this" without saying who can is only half honest.
    expect(text).toMatch(/\d{4,}/); // a contact number is on screen
  });

  it('the confirmation does not claim the office received anything', () => {
    const fixture = TestBed.createComponent(ProfilePage);
    const page = fixture.componentInstance;
    fixture.detectChanges();

    const messages: string[] = [];
    const toast = TestBed.inject(ToastService);
    const realSuccess = toast.success.bind(toast);
    toast.success = (m: string) => { messages.push(m); realSuccess(m); };

    page.street = '77 New Street, Barangay Bagumbayan';
    page.saveProfile();

    expect(messages.length).toBe(1);
    expect(messages[0]).toMatch(/not been told|this device/i);
    // The exact wording may change; what must not come back is a bare claim of
    // success over a request that was never made.
    expect(messages[0]).not.toBe('Profile updated.');
    expect(messages[0]).not.toMatch(/successfully/i);
  });

  it('and the change really is kept locally — the notice is honest in both directions', () => {
    const fixture = TestBed.createComponent(ProfilePage);
    const page = fixture.componentInstance;
    fixture.detectChanges();
    page.street = '77 New Street, Barangay Bagumbayan';
    page.saveProfile();
    expect(TestBed.inject(AuthService).currentUser()?.street).toBe('77 New Street, Barangay Bagumbayan');
  });
});

/**
 * Verify my email (2026-10-01): sign-up tells a citizen who skips its code that
 * they can verify "later from your Profile". The Profile now can, the same way
 * the mobile app does: a code to the account's own address, then the six digits.
 */
describe('ProfilePage (verify my email)', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function setup(verified: boolean) {
    configure();
    const fake = TestBed.inject(CitizenIdentityApi) as unknown as FakeCitizenIdentityApi;
    if (!verified) fake.unverifyEmail();
    const { fixture } = await signInAndCreate();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const button = (el: HTMLElement, text: string) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(text)) as HTMLButtonElement | undefined;

  it('offers it only while the email is unconfirmed', async () => {
    expect(button((await setup(true)).el, 'Verify My Email')).toBeUndefined();
    TestBed.resetTestingModule();
    expect(button((await setup(false)).el, 'Verify My Email')).toBeTruthy();
  });

  it('sends a code, refuses a wrong one in the words the server uses, and confirms the right one', async () => {
    const { fixture, el } = await setup(false);
    const stable = async () => { await fixture.whenStable(); fixture.detectChanges(); };

    button(el, 'Verify My Email')!.click();
    fixture.detectChanges();
    button(el, 'Send Code')!.click();
    await stable();
    expect(el.textContent).toContain('A 6-digit code was sent');

    const input = el.querySelector('input[aria-label="6-digit code"]') as HTMLInputElement;
    input.value = '000000';
    input.dispatchEvent(new Event('input'));
    button(el, 'Confirm')!.click();
    await stable();
    expect(el.textContent).toContain('That code is not right.');

    input.value = '123456';
    input.dispatchEvent(new Event('input'));
    button(el, 'Confirm')!.click();
    await stable();
    await stable();
    expect(el.querySelector('.profile-email-status')?.textContent).toMatch(/\bVerified\b/);
    expect(button(el, 'Verify My Email')).toBeUndefined();
  });
});

/**
 * Account verification (migration 067, 2026-10-21): the Municipality verifies
 * an account from one valid ID before it can submit applications. Profile >
 * Account verification is where the ID is sent when sign-up could not send
 * it, and sent again when the office did not accept it.
 */
describe('ProfilePage (account verification)', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function setup(status: 'unsubmitted' | 'pending' | 'verified' | 'rejected', note: string | null = null) {
    configureWithBackend();
    const fake = TestBed.inject(CitizenIdentityApi) as unknown as FakeCitizenIdentityApi;
    fake.setVerification(status, note);
    const { fixture } = await signInAndCreate();
    return { fixture, fake, el: fixture.nativeElement as HTMLElement };
  }
  const section = (el: HTMLElement) => el.querySelector('#account-verification') as HTMLElement | null;

  async function waitForRequest(http: HttpTestingController) {
    for (let i = 0; i < 50; i++) {
      const found = http.match(() => true);
      if (found.length) return found[0];
      await new Promise((r) => setTimeout(r, 0));
    }
    throw new Error('no request was issued');
  }

  it('a verified account shows Verified, and no upload form', async () => {
    const { el } = await setup('verified');
    expect(section(el)?.textContent).toContain('Verified');
    expect(section(el)?.querySelector('input[type="file"]')).toBeNull();
  });

  it('an account with no ID yet shows "Not Submitted" (the status map) and the upload form', async () => {
    const { el } = await setup('unsubmitted');
    expect(section(el)?.textContent).toContain('Not Submitted');
    expect(section(el)?.querySelectorAll('input[type="file"]').length).toBe(2);
    expect(section(el)?.textContent).toContain('Send ID for Verification');
  });

  it('an ID that was not accepted shows the officer’s reason, word for word, and the form to upload again', async () => {
    const { el } = await setup('rejected', 'The photo is too blurry to read the ID number');
    expect(section(el)?.textContent).toContain('ID not accepted');
    expect(section(el)?.textContent).toContain('Your ID was not accepted: The photo is too blurry to read the ID number.');
    expect(section(el)?.querySelectorAll('input[type="file"]').length).toBe(2);
  });

  it('sends the ID as PUT /me/verification, then shows it waiting for verification', async () => {
    const { fixture, fake, el } = await setup('unsubmitted');
    const http = TestBed.inject(HttpTestingController);
    const page = fixture.componentInstance as unknown as {
      idDraft: ValidIdDraft;
      sendId(): Promise<void>;
    };
    page.idDraft.idType.set("Driver's License");
    page.idDraft.idNumber.set(' N01-23-456789 ');
    await page.idDraft.choose('front', new File([new Uint8Array([255, 216, 255, 1])], 'front.jpg', { type: 'image/jpeg' }));

    const sending = page.sendId();
    const put = await waitForRequest(http);
    expect(put.request.method).toBe('PUT');
    expect(put.request.url).toBe(`${BASE}/me/verification`);
    expect(put.request.body).toEqual({
      idType: "Driver's License",
      idNumber: 'N01-23-456789',
      front: { fileName: 'front.jpg', contentBase64: btoa(String.fromCharCode(255, 216, 255, 1)) },
      back: null,
    });
    // What the server now holds, which the page re-reads through GET /me.
    fake.setVerification('pending');
    put.flush({
      registeredAs: 'business',
      verification: { status: 'pending', submittedAt: '2026-10-21T01:00:00.000Z', decidedAt: null, note: null, idType: "Driver's License" },
    });
    await sending;
    await fixture.whenStable();
    fixture.detectChanges();

    expect(section(el)?.textContent).toContain('Pending');
    expect(section(el)?.querySelector('input[type="file"]')).toBeNull();
    http.verify();
  });

  it('does not send anything until the ID type, number and front photo are given', async () => {
    const { fixture } = await setup('unsubmitted');
    const http = TestBed.inject(HttpTestingController);
    const page = fixture.componentInstance as unknown as { sendId(): Promise<void>; idError(): string | null };
    await page.sendId();
    expect(page.idError()).toContain('type of ID');
    http.expectNone(`${BASE}/me/verification`);
  });
});
