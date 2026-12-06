import { NgTemplateOutlet } from '@angular/common';
import { LguSeal } from '../../shared/ui/lgu-seal';
import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/session/auth.service';
import { CitizenIdentityApi } from '../../core/api/citizen-identity.api';
import { CivilStatus, NAME_SUFFIXES, Sex } from '../../core/domain/user.model';
import { choiceList } from '../../core/domain/status-map';
import { StatusMapService } from '../../core/api/status-map.service';
import { collapseSpaces } from '../../core/api/citizen-profile';
import { MOBILE_HINT, MOBILE_PROBLEM, normaliseMobile } from '../../core/utils/format';
import { isRealDay, manilaToday } from '../../core/utils/manila-date';
import { lguBarangays, NATIONALITIES } from '../../core/domain/ph-reference-data';
import { lguPlace, lguZipCode } from '../../core/lgu/lgu-state';
import { firstPasswordRejectionMessage, passwordChecks } from '../../core/domain/password-policy';
import { MUNICIPAL_ENGINEER } from '../../core/domain/lgu-contact';
import { LegalDocument, LegalModalComponent } from '../../shared/ui/legal-modal.component';
import { ValidIdDraft, ValidIdFieldsComponent } from '../../shared/ui/valid-id-fields.component';
import { StepperComponent } from '../../shared/ui/stepper.component';

/**
 * Sign Up → Enter Required Information → Create Account: 1 Personal,
 * 2 Contact, 3 Valid ID, 4 Security. The "Applicant type" step (2026-10-21)
 * was dropped on 4 Nov 2026 (owner): it only pre-selected "Applying as", and
 * every application asks that itself, which is the answer that counts.
 */
type Step = 1 | 2 | 3 | 4;

@Component({
  selector: 'app-register',
  imports: [FormsModule, RouterLink, NgTemplateOutlet, LegalModalComponent, ValidIdFieldsComponent, StepperComponent, LguSeal],
  template: `
    <div class="auth-screen">
      <div class="card auth-card anim-pop-in">
        <div class="auth-head">
          <app-lgu-seal class="auth-logo" />
          <h2>Create Your Account</h2>
          <p class="muted small">Step {{ step() }} of 4</p>
        </div>
        <app-stepper [steps]="signUpSteps" [current]="step() - 1" label="Sign-up steps" />

        @if (step() === 1) {
          <div class="form-row">
            <div class="field"><label for="register-first-name-1">First name<span class="required">*</span></label><input id="register-first-name-1" class="input" [(ngModel)]="firstName" autocomplete="given-name" /></div>
            <div class="field"><label for="register-middle-name-2">Middle name</label><input id="register-middle-name-2" class="input" [(ngModel)]="middleName" autocomplete="additional-name" /></div>
          </div>
          <!-- Names go as typed (trimmed): the server capitalises a part typed all lower or all caps and keeps mixed case ("de la Cruz"); this form never re-cases. -->
          <div class="form-row">
            <div class="field"><label for="register-last-name-3">Last name<span class="required">*</span></label><input id="register-last-name-3" class="input" [(ngModel)]="lastName" autocomplete="family-name" /></div>
            <!-- Offered once the API's status map answered: an API before the standards round refuses a suffix. -->
            @if (statusMap.fromServer()) {
              <div class="field">
                <label for="register-suffix">Suffix</label>
                <select id="register-suffix" class="input" [(ngModel)]="suffix">
                  <option [ngValue]="null">None</option>
                  @for (s of suffixes; track s) { <option [ngValue]="s">{{ s }}</option> }
                </select>
              </div>
            }
          </div>
          <div class="form-row">
            <div class="field"><label for="register-date-of-birth-4">Date of birth<span class="required">*</span></label><input id="register-date-of-birth-4" class="input" type="date" [(ngModel)]="dateOfBirth" /></div>
            <div class="field">
              <label for="register-sex-5">Sex<span class="required">*</span></label>
              <select id="register-sex-5" class="input" [(ngModel)]="sex">
                <option [ngValue]="null" disabled>Select</option>
                <!-- The server's list (status map choices.sex, owner ED-16). -->
                @for (c of sexChoices(); track c.value) { <option [ngValue]="c.value">{{ c.label }}</option> }
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="register-civil-status-6">Civil status<span class="required">*</span></label>
              <select id="register-civil-status-6" class="input" [(ngModel)]="civilStatus">
                <option [ngValue]="null" disabled>Select</option>
                <!-- The server's list (status map choices.civilStatus: Live-in and Annulled, owner ED-16). -->
                @for (c of civilStatusChoices(); track c.value) { <option [ngValue]="c.value">{{ c.label }}</option> }
              </select>
            </div>
            <div class="field">
              <label for="register-nationality-7">Nationality<span class="required">*</span></label>
              <select id="register-nationality-7" class="input" [(ngModel)]="nationality">
                @for (n of nationalities; track n) {
                  <option [value]="n">{{ n }}</option>
                }
              </select>
              @if (nationality === 'Other') {
                <input class="input" style="margin-top:8px;" placeholder="Enter your nationality" [(ngModel)]="otherNationality" aria-label="Specify your nationality" />
              }
            </div>
          </div>
          @if (error()) { <div class="field error">{{ error() }}</div> }
          <button class="btn btn-primary btn-block" (click)="toContact()">Continue</button>
        }

        @if (step() === 2) {
          <div class="field">
            <label for="register-email-address-8">Email address<span class="required">*</span></label>
            <div style="display:flex; gap:8px; align-items:center;">
              <input id="register-email-address-8" class="input" type="email" style="flex:1"
                [ngModel]="email" (ngModelChange)="onEmailInput($event)" [disabled]="emailVerified()" />
              @if (emailVerified()) {
                <span class="badge badge-green" style="white-space:nowrap;">✓ Verified</span>
              } @else {
                <button type="button" class="btn btn-secondary btn-sm" style="white-space:nowrap;"
                  [disabled]="sendingCode() || !email"
                  (click)="sendVerificationCode()">
                  {{ sendingCode() ? 'Sending…' : (codeSent() ? 'Resend Code' : 'Verify Email') }}
                </button>
              }
            </div>
            @if (emailError()) { <div class="field error" style="margin-top:6px;">{{ emailError() }}</div> }

            @if (codeSent() && !emailVerified()) {
              <div style="margin-top:10px;">
                <label for="register-email-code">Enter the 6-digit code sent to your email<span class="required">*</span></label>
                <div style="display:flex; gap:8px; margin-top:4px;">
                  <input id="register-email-code" class="input" style="flex:1" inputmode="numeric" maxlength="6"
                    [(ngModel)]="verificationCode" placeholder="123456" />
                  <button type="button" class="btn btn-primary btn-sm" style="white-space:nowrap;"
                    [disabled]="confirmingCode() || verificationCode.length !== 6"
                    (click)="confirmVerificationCode()">
                    {{ confirmingCode() ? 'Checking…' : 'Confirm' }}
                  </button>
                </div>
                @if (codeError()) { <div class="field error" style="margin-top:6px;">{{ codeError() }}</div> }
                @if (codeNotice()) { <p class="small muted" style="margin-top:6px;">{{ codeNotice() }}</p> }
              </div>
            } @else if (skipVerification()) {
              <div class="field error" style="margin-top:6px;">{{ skipVerification() }}</div>
            } @else if (!emailVerified()) {
              <p class="small muted" style="margin-top:6px;">You need to verify your email before you can continue.</p>
            }
          </div>
          <div class="field">
            <label for="register-mobile-number-9">Mobile number<span class="required">*</span></label>
            <input id="register-mobile-number-9" class="input" type="tel" inputmode="tel" maxlength="20" autocomplete="tel"
              placeholder="0917 123 4567" [ngModel]="mobileNumber" (ngModelChange)="onMobileNumberInput($event)" />
            <p class="small muted" style="margin-top:4px;">{{ mobileHint }}</p>
            @if (mobileError()) { <div class="field error" style="margin-top:6px;">{{ mobileError() }}</div> }
          </div>
          <div class="field"><label for="register-house-number-street-10">House number / street<span class="required">*</span></label><input id="register-house-number-street-10" class="input" [(ngModel)]="street" /></div>
          <div class="form-row">
            <div class="field">
              <label for="register-barangay-11">Barangay<span class="required">*</span></label>
              <select id="register-barangay-11" class="input" [(ngModel)]="barangay">
                <option value="" disabled>Select</option>
                @for (b of barangays; track b) {
                  <option [value]="b">{{ b }}</option>
                }
              </select>
            </div>
            <div class="field">
              <label for="register-city-municipality-12">City / municipality<span class="required">*</span></label>
              <!-- The LGU's own (GET /lgu): the API takes no other city here. -->
              <select id="register-city-municipality-12" class="input" [ngModel]="city">
                @if (city) { <option [value]="city">{{ city }}</option> }
              </select>
            </div>
          </div>
          <div class="form-row">
            <!-- The LGU's own province; a city in no province has none to show. -->
            @if (province) {
              <div class="field">
                <label for="register-province-13">Province<span class="required">*</span></label>
                <select id="register-province-13" class="input" [ngModel]="province">
                  <option [value]="province">{{ province }}</option>
                </select>
              </div>
            }
            <div class="field">
              <label for="register-postal-code-14">ZIP code<span class="required">*</span></label>
              <input #postalInput id="register-postal-code-14" class="input" type="text" inputmode="numeric" maxlength="4"
                placeholder="0000" [ngModel]="postalCode" (ngModelChange)="onPostalCodeInput($event, postalInput)" />
            </div>
          </div>
          @if (error()) { <div class="field error">{{ error() }}</div> }
          <div style="display:flex; gap:10px;">
            <button class="btn btn-secondary" style="flex:1" (click)="step.set(1)">Back</button>
            <button class="btn btn-primary" style="flex:2" (click)="toValidId()">Continue</button>
          </div>
        }

        @if (step() === 3) {
          <p class="small muted" style="margin-top:0;">
            The Municipality checks your ID before you can submit applications. You can prepare applications while you wait.
          </p>
          <app-valid-id-fields [draft]="idDraft" prefix="register-id" />
          @if (error()) { <div class="field error">{{ error() }}</div> }
          <div style="display:flex; gap:10px;">
            <button class="btn btn-secondary" style="flex:1" (click)="step.set(2)">Back</button>
            <button class="btn btn-primary" style="flex:2" (click)="toSecurity()">Continue</button>
          </div>
        }

        @if (step() === 4) {
          <div class="field">
            <label for="register-password-15">Password<span class="required">*</span></label>
            <div class="password-field">
              <input id="register-password-15" class="input" [type]="showPassword() ? 'text' : 'password'" [(ngModel)]="password" />
              <button type="button" class="password-toggle" (click)="showPassword.set(!showPassword())" [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'">
                <ng-container *ngTemplateOutlet="eyeIcon; context: { open: showPassword() }" />
              </button>
            </div>
            <div class="hint">A longer phrase is easier to remember and harder to guess than a short one with symbols in it.</div>
            <ul class="password-checklist" aria-label="Password requirements">
              @for (check of passwordChecks; track check.label) {
                <li [class.met]="check.passed">
                  <span class="check-icon" aria-hidden="true">✓</span>
                  {{ check.label }}
                </li>
              }
            </ul>
            <div class="hint">We also check it isn't a password already known from a real data breach — that part happens when you submit, not here in the browser.</div>
          </div>
          <div class="field">
            <label for="register-confirm-password-16">Confirm password<span class="required">*</span></label>
            <div class="password-field">
              <input id="register-confirm-password-16" class="input" [type]="showConfirmPassword() ? 'text' : 'password'" [(ngModel)]="confirmPassword" />
              <button type="button" class="password-toggle" (click)="showConfirmPassword.set(!showConfirmPassword())" [attr.aria-label]="showConfirmPassword() ? 'Hide password' : 'Show password'">
                <ng-container *ngTemplateOutlet="eyeIcon; context: { open: showConfirmPassword() }" />
              </button>
            </div>
          </div>
          <!-- The words sit in one <span>: as loose flex items they came apart around the link. -->
          <label class="checkbox-row" style="margin-bottom:10px;">
            <input type="checkbox" [(ngModel)]="acceptedTerms" />
            <span>I agree to the <button type="button" class="link-button" (click)="openLegalModal.set('terms')">Terms &amp; Conditions</button></span>
          </label>
          <label class="checkbox-row" style="margin-bottom:16px;">
            <input type="checkbox" [(ngModel)]="acceptedPrivacy" />
            <span>I agree to the <button type="button" class="link-button" (click)="openLegalModal.set('privacy')">Privacy Policy</button></span>
          </label>
          @if (error()) { <div class="field error">{{ error() }}</div> }
          <div style="display:flex; gap:10px;">
            <button class="btn btn-secondary" style="flex:1" [disabled]="submitting()" (click)="step.set(3)">Back</button>
            <button class="btn btn-primary" style="flex:2" [disabled]="submitting()" (click)="submit()">
              {{ submitting() ? 'Creating Account' : 'Create Account' }}
            </button>
          </div>
        }

        @if (openLegalModal(); as doc) {
          <app-legal-modal [document]="doc" (close)="openLegalModal.set(null)" />
        }

        <hr class="divider" />
        <div style="text-align:center;" class="small muted">Already have an account? <a routerLink="/login">Sign in</a></div>
      </div>
      <a routerLink="/landing" class="auth-home"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6" /></svg>Back to home</a>
    </div>

    <ng-template #eyeIcon let-open="open">
      @if (open) {
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 12s3.6-7 9-7 9 7 9 7-3.6 7-9 7-9-7-9-7Z" stroke="currentColor" stroke-width="1.6" />
          <circle cx="12" cy="12" r="2.6" stroke="currentColor" stroke-width="1.6" />
        </svg>
      } @else {
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 12s3.6-7 9-7 9 7 9 7-3.6 7-9 7-9-7-9-7Z" stroke="currentColor" stroke-width="1.6" />
          <circle cx="12" cy="12" r="2.6" stroke="currentColor" stroke-width="1.6" />
          <path d="m3 3 18 18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      }
    </ng-template>
  `,
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly identity = inject(CitizenIdentityApi);
  private readonly router = inject(Router);

  readonly step = signal<Step>(1);
  /** The step bar's names, in order (step() is 1-based). */
  protected readonly signUpSteps = ['Personal', 'Contact', 'Valid ID', 'Security'] as const;
  readonly error = signal<string | null>(null);
  /** Field-level, shown directly under Email/Mobile Number rather than the shared step-level `error` banner or a floating toast — the same "typical warning" placement every other field-format check in this app already uses. */
  readonly emailError = signal<string | null>(null);
  readonly mobileError = signal<string | null>(null);

  readonly nationalities = NATIONALITIES;
  // A getter, not a field: the barangays arrive from the API after the
  // first paint, and a field would snapshot the empty list.
  protected get barangays(): readonly string[] { return lguBarangays(); }


  // Step 2
  firstName = '';
  middleName = '';
  lastName = '';
  /** Jr., Sr., II, III, IV or V; null for None. */
  suffix: string | null = null;
  protected readonly suffixes = NAME_SUFFIXES;
  protected readonly statusMap = inject(StatusMapService);
  protected readonly mobileHint = MOBILE_HINT;
  /** The server's lists, from the status map (bundled copy until it answers). */
  protected sexChoices() { return choiceList('sex'); }
  protected civilStatusChoices() { return choiceList('civilStatus'); }
  dateOfBirth = '';
  sex: Sex | null = null;
  civilStatus: CivilStatus | null = null;
  nationality = 'Filipino';
  /** Only sent when `nationality === 'Other'` — see the dropdown's own fallback field. */
  otherNationality = '';

  // Step 3
  email = '';
  mobileNumber = '';
  street = '';
  barangay = '';
  /**
   * The city and province are the LGU's own (GET /lgu), not choices: the API
   * checks both against the LGU this portal serves (the same name, case and
   * spacing aside) and refuses any other. Getters, because the LGU arrives
   * after the first paint.
   */
  get city(): string { return lguPlace().municipality; }
  get province(): string { return lguPlace().province; }
  /** The LGU's own ZIP code once it loads (its contact settings), still editable; '' when it set none. */
  postalCode = '';
  private readonly zipDefault = effect(() => {
    const zip = lguZipCode();
    if (zip !== '' && this.postalCode === '') this.postalCode = zip;
  });

  onEmailInput(value: string): void {
    this.email = value;
    this.emailError.set(null);
    // A verified/in-progress code belongs to the PREVIOUS email — editing
    // the field after Verify Email (or after confirming) must reset the
    // whole verification state, or a citizen could type in someone else's
    // already-confirmed address and register it as verified on the strength
    // of a code that was never sent to that address at all.
    if (this.emailVerified() || this.codeSent()) {
      this.emailVerified.set(false);
      this.codeSent.set(false);
      this.verificationCode = '';
      this.codeError.set(null);
      this.codeNotice.set(null);
      this.skipVerification.set(null);
    }
  }

  // ---- Email verification (Step 3, before an account exists) ------------
  // Sends and checks a real 6-digit code via /auth/register/email/request
  // and /auth/register/email/confirm — see RegistrationVerificationService
  // on the server. Confirming here does not itself create anything; the
  // server spends the confirmation once, the moment submit() below actually
  // calls register().

  readonly emailVerified = signal(false);
  readonly codeSent = signal(false);
  readonly sendingCode = signal(false);
  readonly confirmingCode = signal(false);
  readonly codeError = signal<string | null>(null);
  /** A non-error status line under the code field — "code resent", not a failure. */
  readonly codeNotice = signal<string | null>(null);
  /**
   * Set only when the LGU could not send a code at all (no mail provider,
   * or a real one that just failed) — explains why Continue works without a
   * confirmed code, rather than a citizen wondering why the requirement
   * they were just shown silently stopped applying. `null` the rest of the
   * time, including before Verify Email has ever been clicked.
   */
  readonly skipVerification = signal<string | null>(null);
  verificationCode = '';

  async sendVerificationCode(): Promise<void> {
    if (!RegisterPage.EMAIL_PATTERN.test(this.email.trim())) {
      this.emailError.set('Please enter a valid email address.');
      return;
    }
    this.emailError.set(null);
    this.codeError.set(null);
    this.codeNotice.set(null);
    this.sendingCode.set(true);
    try {
      const result = await this.identity.requestRegistrationEmailCode(normalisedEmail(this.email));
      if (result.kind === 'sent') {
        this.codeSent.set(true);
        this.skipVerification.set(null);
        this.codeNotice.set('A 6-digit code was sent. It expires in a few minutes.');
      } else if (result.kind === 'too-soon') {
        // A live code from moments ago is still good — keep that entry open
        // rather than treating this as a failure.
        this.codeSent.set(true);
        this.codeNotice.set(result.detail);
      } else {
        // 'not-sent' (no provider configured) or 'failed' (a real one that
        // just failed). Verification is required (see toValidId), so the
        // citizen is told to try again rather than offered a way around it.
        this.codeSent.set(false);
        this.skipVerification.set(
          `${result.detail} Please try Verify Email again in a moment. If it keeps failing, contact the ${MUNICIPAL_ENGINEER.name}.`,
        );
      }
    } catch {
      this.skipVerification.set(
        'Could not reach the Municipality’s system to send a code. '
          + 'Check your connection and click Verify Email again.',
      );
    } finally {
      this.sendingCode.set(false);
    }
  }

  async confirmVerificationCode(): Promise<void> {
    if (!/^\d{6}$/.test(this.verificationCode)) {
      this.codeError.set('Enter the 6-digit code exactly as sent.');
      return;
    }
    this.codeError.set(null);
    this.codeNotice.set(null);
    this.confirmingCode.set(true);
    try {
      const result = await this.identity.confirmRegistrationEmailCode(normalisedEmail(this.email), this.verificationCode);
      if (result.kind === 'confirmed') {
        this.emailVerified.set(true);
        this.codeSent.set(false);
        this.verificationCode = '';
      } else {
        this.codeError.set(result.detail);
      }
    } finally {
      this.confirmingCode.set(false);
    }
  }

  /**
   * Any Philippine way of writing a mobile is accepted (09XXXXXXXXX,
   * +639XXXXXXXXX, 639XXXXXXXXX, with spaces or dashes; standards round,
   * 6 Dec 2026): it is checked and sent as 09XXXXXXXXX on Continue, not
   * filtered keystroke by keystroke.
   */
  onMobileNumberInput(value: string): void {
    this.mobileNumber = value;
    this.mobileError.set(null);
  }

  /**
   * Digits only, capped at 4 — the PH postal-code format the server itself
   * enforces (`postal_code ~ '^[0-9]{4}$'`, migration 036_applicant_address.sql).
   * `.value` set directly on the element for the same reason
   * `onMobileNumberInput` does — see its own doc comment.
   */
  onPostalCodeInput(value: string, input: HTMLInputElement): void {
    this.postalCode = value.replace(/\D/g, '').slice(0, 4);
    input.value = this.postalCode;
  }

  // Step 4 — the valid ID, sent right after the account is created (see
  // sendIdAfterSignUp). Held here, not in the step's own fields, because a
  // step that is not on screen is not rendered.
  readonly idDraft = new ValidIdDraft();

  // Step 5
  password = '';
  confirmPassword = '';
  acceptedTerms = false;
  acceptedPrivacy = false;
  readonly showPassword = signal(false);
  readonly showConfirmPassword = signal(false);
  readonly openLegalModal = signal<LegalDocument | null>(null);

  /** The subset of the server's password policy a browser can actually evaluate live —
   *  see `core/domain/password-policy.ts` for what's excluded and why (the breach screen). */
  get passwordChecks(): { label: string; passed: boolean }[] {
    return passwordChecks(this.password, { email: this.email, firstName: this.firstName, lastName: this.lastName });
  }

  toContact(): void {
    // A name of only spaces is no name (ED-03).
    if (!collapseSpaces(this.firstName) || !collapseSpaces(this.lastName) || !this.dateOfBirth || !this.sex || !this.civilStatus || !this.nationality) {
      this.error.set('Please complete all required fields.');
      return;
    }
    // The server's own birth-date rule (standards round): a real day, not in
    // the future, 18 or over on the Manila day.
    if (!isRealDay(this.dateOfBirth) || this.dateOfBirth < '1900-01-01' || this.dateOfBirth > manilaToday()) {
      this.error.set('Enter your date of birth as a real day, not in the future.');
      return;
    }
    const age = ageOn(this.dateOfBirth, manilaToday());
    if (age < 18) {
      this.error.set('You must be at least 18 years old to register.');
      return;
    }
    if (this.nationality === 'Other' && !this.otherNationality.trim()) {
      this.error.set('Please specify your nationality.');
      return;
    }
    this.error.set(null);
    this.step.set(2);
  }


  /** Same shape the server itself enforces (`z.string().email()`, auth.controller.ts) — this
   *  is a UX shortcut so a typo is caught on this step instead of after Step 5's password
   *  fields, not the actual guarantee. The server re-validates regardless. */
  private static readonly EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  toValidId(): void {
    this.emailError.set(null);
    this.mobileError.set(null);
    // Named per field rather than one blanket message — a citizen looking at
    // six filled-in fields and a seventh they missed should be told which one,
    // not left to hunt for it themselves.
    const missing: [boolean, string][] = [
      [!this.email, 'Email address'],
      [!this.mobileNumber, 'Mobile number'],
      [!this.street, 'House number / street'],
      [!this.barangay, 'Barangay'],
      [!this.postalCode, 'ZIP code'],
    ];
    const firstMissing = missing.find(([isMissing]) => isMissing);
    if (firstMissing) {
      this.error.set(`${firstMissing[1]} is required.`);
      return;
    }
    // The city comes from the LGU's settings; without them there is nothing to register in.
    if (!this.city) {
      this.error.set("The Municipality's details have not loaded yet. Check your connection and try again.");
      return;
    }
    if (!RegisterPage.EMAIL_PATTERN.test(this.email.trim())) {
      this.emailError.set('Please enter a valid email address.');
      return;
    }
    if (normaliseMobile(this.mobileNumber) === null) {
      this.mobileError.set(MOBILE_PROBLEM);
      return;
    }
    if (!/^\d{4}$/.test(this.postalCode)) {
      this.error.set('A Philippine ZIP code is four digits.');
      return;
    }
    // Owner decision, 2026-09-27: every account starts with a confirmed email.
    // There is no longer an "continue unverified" path — not when the code was
    // never requested, and not when the Municipality's mail could not be sent
    // (the citizen is told to try again instead). The Municipality writes to
    // this address about permits and payments; an unconfirmed one is how a
    // typo silently cuts a citizen off from their own application.
    if (!this.emailVerified()) {
      this.emailError.set(
        this.codeSent()
          ? 'Enter the 6-digit code sent to your email and click Confirm, or use Resend Code if it did not arrive.'
          : 'Verify your email address first: click Verify Email and enter the 6-digit code we send you.',
      );
      return;
    }
    this.error.set(null);
    this.step.set(3);
  }

  /** The ID type, its number and a photo of the front are required; the back is optional. */
  toSecurity(): void {
    const problem = this.idDraft.problem();
    if (problem) {
      this.error.set(problem);
      return;
    }
    this.error.set(null);
    this.step.set(4);
  }

  readonly submitting = signal(false);

  async submit(): Promise<void> {
    const passwordRejection = firstPasswordRejectionMessage(this.password, {
      email: this.email, firstName: this.firstName, lastName: this.lastName,
    });
    if (passwordRejection) {
      this.error.set(passwordRejection);
      return;
    }
    if (this.password !== this.confirmPassword) {
      this.error.set('Passwords do not match.');
      return;
    }
    if (!this.acceptedTerms || !this.acceptedPrivacy) {
      this.error.set('You must agree to the Terms & Conditions and Privacy Policy.');
      return;
    }
    this.submitting.set(true);
    try {
      const result = await this.auth.register(
        {
          // Trimmed with spaces collapsed, never re-cased (standards round).
          firstName: collapseSpaces(this.firstName),
          middleName: collapseSpaces(this.middleName) || null,
          lastName: collapseSpaces(this.lastName),
          suffix: this.statusMap.fromServer() ? this.suffix : null,
          dateOfBirth: this.dateOfBirth,
          sex: this.sex!,
          civilStatus: this.civilStatus!,
          nationality: this.nationality === 'Other' ? this.otherNationality.trim() : this.nationality,
        },
        {
          email: normalisedEmail(this.email),
          // Stored as 09XXXXXXXXX on every path (standards round, ED-09).
          mobileNumber: normaliseMobile(this.mobileNumber)!,
          street: collapseSpaces(this.street),
          barangay: this.barangay,
          city: this.city,
          province: this.province,
          postalCode: this.postalCode,
        },
        { password: this.password },
      );
      if (!result.ok) {
        this.error.set(result.error);
        return;
      }
      await this.sendIdAfterSignUp();
      this.router.navigate(['/registration-success']);
    } finally {
      this.submitting.set(false);
    }
  }

  /**
   * Signs in with the email and password just chosen, then sends the valid
   * ID (`PUT /me/verification` needs a signed-in account). Neither failure
   * is shown as an error here: the account exists either way, and the
   * success page reads what actually happened from the session — signed in
   * with the ID waiting for verification, or told to sign in and upload it
   * under Profile. A sign-in that fails reads the same whatever the reason,
   * so nothing says whether this email was already registered.
   */
  private async sendIdAfterSignUp(): Promise<void> {
    try {
      const signedIn = await this.auth.login(normalisedEmail(this.email), this.password);
      if (!signedIn.ok) return;
      await this.auth.submitVerification(await this.idDraft.toRequest());
    } catch {
      // See above: the success page says what to do next.
    }
  }
}

/** Emails are stored lower-cased and trimmed (standards round, ED-11). */
function normalisedEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Whole years from a YYYY-MM-DD birth date to a YYYY-MM-DD day (both calendar days, no time zone). */
export function ageOn(dateOfBirth: string, today: string): number {
  const [by, bm, bd] = dateOfBirth.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}
