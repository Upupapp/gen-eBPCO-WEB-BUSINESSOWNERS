import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/session/auth.service';
import { TERMS_CONDITIONS_TEXT, privacyPolicyText } from '../../core/domain/legal-copy';
import { ToastService } from '../../shared/ui/toast.service';
import { MUNICIPAL_ENGINEER } from '../../core/domain/lgu-contact';
import { CitizenApiClient } from '../../core/api/citizen-api.client';
import { CitizenIdentityApi } from '../../core/api/citizen-identity.api';
import { CitizenProfile, buildRectification, heldValue, rectificationProblem } from '../../core/api/citizen-profile';
import { ApiError } from '../../core/api/problem';
import {
  ErasureReceipt, ExportStatusResult, NotificationCategory, NotificationPreferencesResponse,
} from '../../core/api/citizen-api.models';
import { firstValueFrom } from 'rxjs';
import { formatDate, formatDateTime } from '../../core/utils/manila-date';
import { MOBILE_HINT, formatMobile } from '../../core/utils/format';
import { NAME_SUFFIXES, fullName } from '../../core/domain/user.model';
import { StatusMapService } from '../../core/api/status-map.service';
import { LegalDocument, LegalModalComponent } from '../../shared/ui/legal-modal.component';
import { ConfirmModalComponent } from '../../shared/ui/confirm-modal.component';
import { lguBarangays } from '../../core/domain/ph-reference-data';
import { lguPlace } from '../../core/lgu/lgu-state';
import {
  AccountVerificationStatus, rejectedHeadline, verificationStatusEntry, verificationStatusLabel,
} from '../../core/domain/account-verification';
import { ValidIdDraft, ValidIdFieldsComponent } from '../../shared/ui/valid-id-fields.component';
import { colourBadgeClass } from '../../shared/ui/status-pill.component';

type Tab = 'profile' | 'password' | 'notifications' | 'privacy' | 'legal';

@Component({
  selector: 'app-profile',
  imports: [FormsModule, LegalModalComponent, ConfirmModalComponent, ValidIdFieldsComponent],
  templateUrl: './profile.page.html',
  styleUrl: './profile.page.scss',
})
export class ProfilePage {
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  protected readonly api = inject(CitizenApiClient);
  private readonly router = inject(Router);

  /** Named on screen because the office has no other way to learn a new address. */
  protected readonly engineer = MUNICIPAL_ENGINEER;
  protected readonly formatDateTime = formatDateTime;
  protected readonly heldValue = heldValue;

  readonly tab = signal<Tab>('profile');
  readonly passwordError = signal<string | null>(null);
  readonly termsText = TERMS_CONDITIONS_TEXT;
  get privacyText(): string { return privacyPolicyText(); }
  /**
   * The Legal tab's "Read full …" links open the same overlay the sign-up
   * form uses, rather than navigating to /terms or /privacy. Those pages'
   * "Back" goes to /landing unconditionally, so reading the full text from
   * here used to end on the public landing page instead of back on this tab.
   */
  readonly openLegalModal = signal<LegalDocument | null>(null);

  /** Fetches the real preferences the first time the tab is opened, not before — nothing else on this page needs them. */
  protected selectTab(next: Tab): void {
    this.tab.set(next);
    if (next === 'notifications' && this.preferences() === null) void this.loadPreferences();
  }

  private u = this.auth.currentUser()!;

  /**
   * What the office holds, in the SERVER's shape.
   *
   * Sourced from the local account today because `GET /me` has no host to call.
   * The shape is the server's so that the day it is connected, only where this
   * comes FROM changes — not what anything downstream does with it.
   */
  private heldProfile(): CitizenProfile {
    const u = this.auth.currentUser()!;
    return {
      firstName: u.firstName, middleName: u.middleName ?? null, lastName: u.lastName, suffix: u.suffix ?? null,
      mobileNumber: u.mobileNumber, street: u.street || null, barangay: u.barangay || null,
      city: u.city || null, province: u.province || null, postalCode: u.postalCode || null,
      dateOfBirth: u.dateOfBirth, sex: u.sex, civilStatus: u.civilStatus,
      nationality: u.nationality || null,
    };
  }

  firstName = this.u.firstName;
  middleName = this.u.middleName ?? '';
  lastName = this.u.lastName;
  /** '' for None (standards round, 6 Dec 2026). */
  suffix = this.u.suffix ?? '';
  /** Shown as "0917 123 4567"; any Philippine way of writing it is accepted and sent as 09XXXXXXXXX. */
  mobileNumber = this.u.mobileNumber ? formatMobile(this.u.mobileNumber) : '';
  protected readonly suffixOptions = withHeld(NAME_SUFFIXES, this.suffix);
  protected readonly statusMap = inject(StatusMapService);
  protected readonly mobileHint = MOBILE_HINT;
  protected readonly formatDate = formatDate;
  /** The name as the server writes it ("Juan S. Dela Cruz Jr."), never joined or re-cased here. */
  protected readonly displayName = fullName;
  street = this.u.street;
  barangay = this.u.barangay;
  city = this.u.city;
  province = this.u.province;
  postalCode = this.u.postalCode;

  /**
   * The address dropdowns' choices: sign-up's lists (register.page.ts), plus
   * whatever this account already holds when that is not on them. A recorded
   * value that a dropdown cannot show would render as blank — reading as
   * "nothing on file" and, on save, silently replacing it with the first thing
   * the citizen happens to pick. Keeping it as an option means the screen
   * shows the truth and changing it is a deliberate act.
   */
  // The LGU's own barangays, city and province (GET /lgu), the only ones the
  // API accepts. Getters, because the LGU arrives after the first paint.
  get barangayOptions(): readonly string[] { return withHeld(lguBarangays(), this.barangay); }
  get cityOptions(): readonly string[] { return withHeld(present(lguPlace().municipality), this.city); }
  get provinceOptions(): readonly string[] { return withHeld(present(lguPlace().province), this.province); }

  readonly initials = signal(this.computeInitials());

  /**
   * The image itself lives on `AuthService.photoUrl()` — fetched over
   * `GET /me/photo` (a bearer-token route no `<img src>` could reach on its
   * own) and shared with the app shell's own avatar, so both show the same
   * photo without either fetching it twice. This screen only owns the busy
   * flag for its own upload/remove buttons.
   */
  protected readonly photoBusy = signal(false);

  // ── Verify my email — POST /me/contacts/email/request and /confirm ────
  //
  // Sign-up tells a citizen who skips its code that they can verify "later
  // from your Profile", and until now nothing here could. Same steps as
  // sign-up's: a code to the account's own address, then the six digits.
  // The mobile app has the same, under Profile (2026-10-01).
  private readonly identity = inject(CitizenIdentityApi);
  readonly verifyOpen = signal(false);
  readonly verifySending = signal(false);
  readonly verifyConfirming = signal(false);
  readonly verifyCodeSent = signal(false);
  readonly verifyNotice = signal<string | null>(null);
  readonly verifyError = signal<string | null>(null);
  verifyCode = '';

  protected async sendEmailCode(): Promise<void> {
    this.verifySending.set(true);
    this.verifyNotice.set(null);
    this.verifyError.set(null);
    try {
      const result = await this.identity.requestMyEmailCode();
      if (result.kind === 'already-verified') {
        await this.emailVerified();
        return;
      }
      this.verifyCodeSent.set(result.kind === 'sent' || result.kind === 'too-soon');
      this.verifyNotice.set(result.kind === 'sent' ? 'A 6-digit code was sent. It expires in a few minutes.' : result.detail);
    } catch (error) {
      this.verifyError.set(error instanceof ApiError ? error.citizenMessage : 'We could not reach the Municipality’s system. Check your connection and try again.');
    } finally {
      this.verifySending.set(false);
    }
  }

  protected async confirmEmailCode(): Promise<void> {
    const code = this.verifyCode.trim();
    if (!/^\d{6}$/.test(code)) {
      this.verifyError.set('Enter the 6-digit code exactly as sent.');
      return;
    }
    this.verifyConfirming.set(true);
    this.verifyError.set(null);
    try {
      const result = await this.identity.confirmMyEmailCode(code);
      if (result.kind === 'confirmed') await this.emailVerified();
      else this.verifyError.set(result.detail);
    } catch (error) {
      this.verifyError.set(error instanceof ApiError ? error.citizenMessage : 'We could not reach the Municipality’s system. Check your connection and try again.');
    } finally {
      this.verifyConfirming.set(false);
    }
  }

  private async emailVerified(): Promise<void> {
    await this.auth.reloadProfile();
    this.verifyOpen.set(false);
    this.verifyCodeSent.set(false);
    this.verifyCode = '';
    this.toast.success('Your email address is verified.');
  }

  // ── Account verification — PUT /me/verification (migration 067) ────────
  //
  // The Municipality verifies an account from one valid ID before it can
  // submit applications. Sign-up sends it; this is where it is sent when that
  // did not happen, sent again after the office did not accept it, or
  // replaced while it waits. `AuthService.submitVerification` re-reads
  // `GET /me`, so the chip here and every banner change at once.
  protected readonly idDraft = new ValidIdDraft();
  protected readonly idSending = signal(false);
  protected readonly idError = signal<string | null>(null);
  /** While waiting for verification, the form stays behind "Send a different ID": nothing more is needed. */
  protected readonly replaceIdOpen = signal(false);
  protected readonly verificationStatusLabel = verificationStatusLabel;
  protected readonly rejectedHeadline = rejectedHeadline;

  protected verificationBadge(status: AccountVerificationStatus): string {
    return colourBadgeClass(verificationStatusEntry(status).colour);
  }

  protected async sendId(): Promise<void> {
    const problem = this.idDraft.problem();
    if (problem) {
      this.idError.set(problem);
      return;
    }
    this.idSending.set(true);
    this.idError.set(null);
    try {
      const result = await this.auth.submitVerification(await this.idDraft.toRequest());
      if (!result.ok) {
        this.idError.set(result.error);
        return;
      }
      this.idDraft.reset();
      this.replaceIdOpen.set(false);
      this.toast.success('Your ID was sent. You’ll be notified when the Municipality verifies your account.');
    } catch {
      this.idError.set('Your ID photo could not be read. Choose it again.');
    } finally {
      this.idSending.set(false);
    }
  }

  currentPassword = '';
  newPassword = '';
  confirmPassword = '';

  // ── Notification preferences — GET/PUT /notification-preferences ───────
  //
  // Real since that route existed. The panel used to bind eight checkboxes
  // to a freshly-built local object nothing ever stored (F-15) — and even
  // once a Save button was added, what it saved was still only an in-memory
  // signal, and three of the eight fields (`emailNotifications`/
  // `smsNotifications`/`pushNotifications`) named a CHANNEL the server has
  // never had a field for; the real six are CATEGORIES plus one shared
  // quiet-hours window.

  protected readonly categoryOrder: readonly NotificationCategory[] =
    ['applicationUpdates', 'payments', 'permitStatus', 'documentReminders', 'appointments', 'account'];

  protected readonly categoryLabels: Record<NotificationCategory, string> = {
    applicationUpdates: 'Application Updates',
    payments: 'Payments',
    permitStatus: 'Permit Status',
    documentReminders: 'Document Reminders',
    appointments: 'Appointments',
    account: 'Account',
  };

  protected readonly preferences = signal<NotificationPreferencesResponse | null>(null);
  protected readonly preferencesBusy = signal(false);
  protected readonly preferencesError = signal<string | null>(null);

  private async loadPreferences(): Promise<void> {
    this.preferencesBusy.set(true);
    this.preferencesError.set(null);
    try {
      this.preferences.set(await firstValueFrom(this.api.getNotificationPreferences()));
    } catch (error) {
      this.preferencesError.set(
        error instanceof ApiError ? error.citizenMessage : 'We could not reach the Municipality’s system. Please try again.',
      );
    } finally {
      this.preferencesBusy.set(false);
    }
  }

  protected toggleCategory(category: NotificationCategory): void {
    const current = this.preferences();
    if (!current) return;
    this.preferences.set({
      ...current,
      categories: { ...current.categories, [category]: !current.categories[category] },
    });
  }

  protected setQuietHours(patch: Partial<NotificationPreferencesResponse['quietHours']>): void {
    const current = this.preferences();
    if (!current) return;
    this.preferences.set({ ...current, quietHours: { ...current.quietHours, ...patch } });
  }

  protected async savePreferences(): Promise<void> {
    const current = this.preferences();
    if (!current) return;
    this.preferencesBusy.set(true);
    this.preferencesError.set(null);
    try {
      this.preferences.set(await firstValueFrom(this.api.replaceNotificationPreferences(current)));
      this.toast.success('Notification preferences saved.');
    } catch (error) {
      this.preferencesError.set(
        error instanceof ApiError ? error.citizenMessage : 'We could not reach the Municipality’s system. Please try again.',
      );
    } finally {
      this.preferencesBusy.set(false);
    }
  }

  private computeInitials(): string {
    return [this.firstName, this.lastName]
      .map((part) => part.trim().charAt(0).toUpperCase())
      .filter(Boolean)
      .join('');
  }

  /**
   * `PUT /me/photo`, immediately — not staged for `saveProfile()` to send
   * later. A photo is a self-contained upload, the same relationship
   * `uploadDocument` has to the applications wizard, not a field on the
   * rectification form: the office should learn a citizen changed their
   * photo the moment they chose one, not only if they happen to press
   * "Save Changes" on the rest of the form afterward.
   */
  async onPhotoSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.toast.error('Please choose an image file.');
      return;
    }

    this.photoBusy.set(true);
    try {
      const contentBase64 = await fileToBase64(file);
      await firstValueFrom(this.api.uploadPhoto(file.name, contentBase64));
      await this.auth.setHasPhoto(true);
      this.toast.success('Photo updated.');
    } catch (error) {
      this.toast.error(
        error instanceof ApiError ? error.citizenMessage : 'We could not reach the Municipality’s system. Please try again.',
      );
    } finally {
      this.photoBusy.set(false);
    }
  }

  async removePhoto(): Promise<void> {
    this.photoBusy.set(true);
    try {
      await firstValueFrom(this.api.removePhoto());
      await this.auth.setHasPhoto(false);
    } catch (error) {
      this.toast.error(
        error instanceof ApiError ? error.citizenMessage : 'We could not reach the Municipality’s system. Please try again.',
      );
    } finally {
      this.photoBusy.set(false);
    }
  }

  /**
   * Whether the Municipality can actually receive a correction yet.
   *
   * `PATCH /me` now EXISTS — the backend shipped it as the RA 10173 s.16(d)
   * right to rectification. What is still missing here is a host to send it to,
   * so the honest state is "built, not connected", not "impossible".
   */
  protected canReachTheOffice(): boolean {
    return this.api.configured;
  }

  /**
   * The office holds no address at all for this citizen.
   *
   * Null means NOT RECORDED, not blank. Nobody has ever been asked for these
   * fields — the column did not exist until migration 036 — so showing empty
   * boxes with no explanation would read as "you left this out". It is the
   * absence of a question, not the citizen's answer.
   */
  protected addressNeverRecorded(): boolean {
    const p = this.heldProfile();
    return !p.street && !p.barangay && !p.city && !p.province && !p.postalCode;
  }

  /** True once a save has un-verified the mobile number, as the server reported. */
  protected readonly saveError = signal<string | null>(null);

  saveProfile(): void {
    // Captured BEFORE the local optimistic update below, and deliberately
    // not merged into one step: `updateProfile()` mutates the signal
    // `heldProfile()` reads, so computing the diff afterward compared the
    // new values against themselves and always found nothing to send. Real
    // once `canReachTheOffice()` could ever be true — invisible before,
    // because until this connection work landed it never was. Caught live,
    // the first time a real PATCH was expected and none went out.
    const before = this.heldProfile();

    this.auth.updateProfile({
      firstName: this.firstName,
      middleName: this.middleName || null,
      lastName: this.lastName,
      suffix: this.suffix || null,
      mobileNumber: this.mobileNumber,
      street: this.street,
      barangay: this.barangay,
      city: this.city,
      province: this.province,
      postalCode: this.postalCode,
    });
    this.initials.set(this.computeInitials());

    // Only what actually CHANGED goes to the server, and an emptied optional
    // field goes as null rather than being omitted: absent leaves a field
    // alone, null clears it. A citizen who typed a middle name by mistake must
    // be able to remove it.
    const patch = buildRectification(before, {
      firstName: this.firstName, middleName: this.middleName, lastName: this.lastName,
      // An API before the standards round refuses `suffix`; the select is
      // only offered once the new API's status map answered.
      ...(this.statusMap.fromServer() ? { suffix: this.suffix } : {}),
      mobileNumber: this.mobileNumber, street: this.street, barangay: this.barangay,
      city: this.city, province: this.province, postalCode: this.postalCode,
    });

    const problem = rectificationProblem(patch);
    if (problem) {
      // Checked here so the citizen is told before a round trip. An address the
      // office cannot post to is worse than none, because it gets acted on.
      this.saveError.set(problem);
      return;
    }
    this.saveError.set(null);

    if (!this.canReachTheOffice()) {
      // Not "Profile updated." on its own. Within this app it IS updated - the
      // falsehood was never the verb, it was the implication that the office
      // now knows. That is the question worth asking of any profile screen:
      // does the citizen believe the office has the new address?
      this.toast.success('Saved on this device. The Municipality has not been told.');
      return;
    }

    if (Object.keys(patch).length === 0) {
      this.toast.success('Nothing to correct — those details are already on file.');
      return;
    }

    this.api.patchMe(patch).subscribe({
      // The server still reports `mobileVerificationCleared`; it is not
      // surfaced. The LGU does not verify mobile numbers, so telling a
      // citizen their new number is "unverified" would name a state nothing
      // ever confirms.
      next: (saved) => {
        // Show what the server SAVED: its normaliser trims names and
        // capitalises a part typed all lower or all caps, and writes the
        // display `name` (standards round). An older API sends no `name`.
        this.auth.updateProfile({
          firstName: saved.firstName ?? this.firstName,
          middleName: saved.middleName ?? null,
          lastName: saved.lastName ?? this.lastName,
          suffix: saved.suffix ?? null,
          name: saved.name ?? '',
          mobileNumber: saved.mobileNumber ?? this.mobileNumber,
        });
        this.firstName = saved.firstName ?? this.firstName;
        this.middleName = saved.middleName ?? '';
        this.lastName = saved.lastName ?? this.lastName;
        this.suffix = saved.suffix ?? '';
        if (saved.mobileNumber) this.mobileNumber = formatMobile(saved.mobileNumber);
        this.initials.set(this.computeInitials());
        this.toast.success('Sent to the Municipality.');
      },
      error: (e) =>
        this.saveError.set(
          e instanceof ApiError
            ? e.citizenMessage
            : 'We could not reach the Municipality’s system. Your details are unchanged.',
        ),
    });
  }

  protected readonly changingPassword = signal(false);

  /**
   * `POST /auth/password/change`, real since that route existed.
   *
   * No hardcoded length/character-class pre-check here, deliberately — one
   * used to say "8 characters, 1 letter, 1 number", which was never the real
   * rule (`password-policy.ts` requires 12+, with upper/lower/digit AND
   * punctuation) and had already drifted once. `register.page.ts` never
   * duplicated the policy either, for the same reason: a rule copied
   * client-side is a rule that goes stale the moment the server's changes
   * and nothing forces the copy to follow. The server's own 400 is what
   * actually enforces it, and its message is shown verbatim below.
   */
  async changePassword(): Promise<void> {
    if (!this.currentPassword || !this.newPassword) {
      this.passwordError.set('Enter your current password and a new one.');
      return;
    }
    if (this.newPassword !== this.confirmPassword) {
      this.passwordError.set('New passwords do not match.');
      return;
    }

    this.changingPassword.set(true);
    this.passwordError.set(null);
    try {
      const result = await this.auth.changePassword(this.currentPassword, this.newPassword);
      if (!result.ok) {
        this.passwordError.set(result.error);
        return;
      }
      // The server already ended every session on this account, this tab's
      // own included -- signing out locally just catches this tab up to
      // what the server already did, rather than leaving it acting on a
      // refresh token that no longer works.
      this.toast.success('Password changed. Sign in again with your new password.');
      await this.auth.logout();
      this.router.navigate(['/login']);
    } catch (error) {
      this.passwordError.set(
        error instanceof ApiError ? error.citizenMessage : 'We could not reach the Municipality’s system. Please try again.',
      );
    } finally {
      this.changingPassword.set(false);
    }
  }

  // ── RA 10173 §18 — data portability ─────────────────────────────────────

  protected readonly exportRequestId = signal<string | null>(null);
  protected readonly exportStatus = signal<ExportStatusResult | null>(null);
  protected readonly exportDownloadUrl = signal<string | null>(null);
  protected readonly exportBusy = signal(false);
  protected readonly exportError = signal<string | null>(null);

  protected async requestExport(): Promise<void> {
    this.exportBusy.set(true);
    this.exportError.set(null);
    try {
      const result = await firstValueFrom(this.api.requestExport());
      this.exportRequestId.set(result.requestId);
      await this.checkExportStatus();
    } catch (error) {
      this.exportError.set(error instanceof ApiError ? error.citizenMessage : 'We could not reach the Municipality’s system. Please try again.');
    } finally {
      this.exportBusy.set(false);
    }
  }

  /**
   * A manual "Check Status" button, not an auto-polling loop.
   *
   * `scheduler disabled by configuration` in this dev environment means the
   * background job that turns a queued request into a ready file may never
   * run here at all — a polling loop would spin forever with nothing to
   * show for it. A citizen pressing a real button, in production, against a
   * real scheduler, is the honest interaction this maps to.
   */
  protected async checkExportStatus(): Promise<void> {
    const id = this.exportRequestId();
    if (!id) return;
    this.exportBusy.set(true);
    try {
      const status = await firstValueFrom(this.api.getExportStatus(id));
      this.exportStatus.set(status);
      if (status.status === 'ready') {
        const content = await firstValueFrom(this.api.getExportContent(id));
        this.exportDownloadUrl.set(content.url);
      }
    } catch (error) {
      this.exportError.set(error instanceof ApiError ? error.citizenMessage : 'We could not reach the Municipality’s system. Please try again.');
    } finally {
      this.exportBusy.set(false);
    }
  }

  // ── RA 10173 §16(e) — right to erasure ──────────────────────────────────

  /** Plain field, not a signal — bound with [(ngModel)], same convention as firstName/lastName/etc. above. */
  deleteConfirmText = '';
  protected readonly deleteBusy = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly deleteReceipt = signal<ErasureReceipt | null>(null);
  /** Gates the actual call — see requestEraseAccount()'s own comment for why this exists on top of the typed word. */
  protected readonly showDeleteConfirm = signal(false);

  protected readonly deleteWarning =
    "This cannot be undone. Once your account is erased:\n"
    + '• You will not be able to sign back in — your email, mobile number, and password are permanently deleted.\n'
    + '• Any application still awaiting payment will be automatically cancelled, since you will not be able to finish it afterward.\n'
    + '• Any payment you have already made will NOT be refunded — payments, Official Receipts, and Orders of Payment are kept '
    + 'for treasury and audit records and are not reversed by deleting your account.\n'
    + '• Any permit already issued to you remains valid and on file — a permit stays proof a structure was lawfully authorised, '
    + 'even after your account is gone.\n\n'
    + 'If you still expect a refund, or have an application already assessed or paid for, contact the Municipality before deleting your account.';

  /**
   * Typing DELETE is the intent gate; this popup is the consequences gate —
   * a person who has typed the word may still not know a pending
   * application gets auto-cancelled or that a payment is not refunded, and
   * `window.confirm()` cannot say any of that (it cannot even be reached in
   * this portal's styled modal layer — see ConfirmModalComponent's own
   * comment). Nothing is called yet here; `eraseAccount()` below is the one
   * that actually reaches the API, only once this popup is answered "yes".
   */
  protected requestEraseAccount(): void {
    if (this.deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      this.deleteError.set('Type DELETE (in capital letters) to confirm.');
      return;
    }
    this.deleteError.set(null);
    this.showDeleteConfirm.set(true);
  }

  protected async eraseAccount(): Promise<void> {
    this.showDeleteConfirm.set(false);
    this.deleteBusy.set(true);
    this.deleteError.set(null);
    try {
      const receipt = await firstValueFrom(this.api.eraseAccount());
      this.deleteReceipt.set(receipt);
      this.toast.success('Your account has been erased, as far as the law allows.');
      // Nothing left to sign in as — the identity row itself is gone, not
      // merely deactivated. Sign out locally and leave; there is no page
      // left on this portal that a request with this token could reach.
      await this.auth.logout();
      this.router.navigate(['/landing']);
    } catch (error) {
      this.deleteError.set(error instanceof ApiError ? error.citizenMessage : 'We could not reach the Municipality’s system. Please try again.');
    } finally {
      this.deleteBusy.set(false);
    }
  }
}

/** A `File` as bare base64 — the data-URL prefix (`data:image/png;base64,`) stripped, since `PUT /me/photo` wants the bytes alone. */
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('could not read the file'));
    reader.readAsDataURL(file);
  });
}

/** `list`, with `held` prepended when it is set and not already there. */
function withHeld(list: readonly string[], held: string | null | undefined): readonly string[] {
  return held && !list.includes(held) ? [held, ...list] : list;
}

/** A one-item list, or none before the LGU loads. */
function present(value: string): readonly string[] {
  return value === '' ? [] : [value];
}
