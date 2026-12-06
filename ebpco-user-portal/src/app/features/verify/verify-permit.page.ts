import { Component, computed, inject, signal } from '@angular/core';
import { LguSeal } from '../../shared/ui/lgu-seal';
import { lguTitleWithProvince } from '../../core/lgu/lgu-state';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CitizenApiClient } from '../../core/api/citizen-api.client';
import { PublicPermitRecord } from '../../core/api/citizen-api.models';
import { requirementsFor, REQUIREMENTS_CATALOG } from '../../core/domain/requirements-catalog';
import { PermitType } from '../../core/domain/permit.model';
import { MUNICIPAL_ENGINEER } from '../../core/domain/lgu-contact';
import { formatDate } from '../../core/utils/manila-date';

type LookupState = 'idle' | 'loading' | 'found' | 'not-found' | 'unavailable';

/**
 * Public, no-login verification page — the destination the QR block on every
 * generated permit points to. The token is the permit's own number.
 *
 * Asks the Municipality's server (`GET /public/permits/{number}`). It used to
 * look the number up in the VISITOR's own browser data, so a stranger scanning
 * a genuine permit was told "No record for this permit number" (found live
 * 2026-09-27).
 *
 * FAILS CLOSED, and never says "Valid": the system records no revocation or
 * suspension, so it cannot know a permit is still in force. It says only what
 * is true — the Municipality issued this number, on this date, for this
 * project — and sends the reader to the office for standing.
 */
@Component({
  selector: 'app-verify-permit',
  imports: [FormsModule, RouterLink, LguSeal],
  template: `
    <div class="auth-screen" style="background:var(--bg);">
      <div class="card auth-card" style="text-align:center;">
        <app-lgu-seal decorative class="auth-logo" />
        <h2 style="margin-bottom:4px;">Permit verification</h2>
        <p class="muted small" style="margin-bottom:20px;">
          {{ issuer }} — Electronic Building Permit and Certificate of Occupancy
        </p>

        <!--
          For a number typed off a paper permit (QA TC-28, 2026-10-03): /verify
          on its own said "No permit with this number is on record" with
          nowhere to type one.
        -->
        <form class="verify-form" (ngSubmit)="search()" role="search">
          <label for="verify-permit-number" class="small muted" style="display:block; text-align:left; margin-bottom:4px;">Permit number</label>
          <div style="display:flex; gap:8px;">
            <input id="verify-permit-number" class="input" name="permitNumber" [(ngModel)]="typed"
                   placeholder="e.g. BP-2026-000001" autocomplete="off" style="flex:1; min-width:0;" />
            <button type="submit" class="btn btn-primary" [disabled]="state() === 'loading'">Verify</button>
          </div>
        </form>

        @switch (state()) {
          @case ('idle') {
            <p class="small muted" style="margin-top:16px;">
              Type the permit number printed on the permit, or scan its QR code.
            </p>
          }
          @case ('loading') {
            <p class="muted">Checking the Municipality’s records…</p>
          }
          @case ('found') {
            @if (record(); as r) {
              <div class="badge badge-green" style="margin-bottom:16px; font-size:14px; padding:6px 16px;">
                On record — issued by the Municipality
              </div>
              <dl style="text-align:left; display:flex; flex-direction:column; gap:8px; margin:0;">
                <div style="display:flex; justify-content:space-between; gap:12px; border-bottom:1px solid var(--border-light); padding-bottom:6px;">
                  <dt class="small muted">Permit type</dt>
                  <dd style="margin:0; font-weight:700; font-size:14px; text-align:right;">{{ r.permitType }}</dd>
                </div>
                <div style="display:flex; justify-content:space-between; gap:12px; border-bottom:1px solid var(--border-light); padding-bottom:6px;">
                  <dt class="small muted">Permit no.</dt>
                  <dd style="margin:0; font-weight:700; font-size:14px;">{{ r.permitNumber }}</dd>
                </div>
                <div style="display:flex; justify-content:space-between; gap:12px; border-bottom:1px solid var(--border-light); padding-bottom:6px;">
                  <dt class="small muted">Project / establishment</dt>
                  <dd style="margin:0; font-weight:700; font-size:14px; text-align:right;">{{ r.businessName ?? '—' }}</dd>
                </div>
                <div style="display:flex; justify-content:space-between; gap:12px; border-bottom:1px solid var(--border-light); padding-bottom:6px;">
                  <dt class="small muted">Issue date</dt>
                  <dd style="margin:0; font-weight:700; font-size:14px;">{{ formatDate(r.issuedOn ?? r.issuedDate) }}</dd>
                </div>
                <div style="display:flex; justify-content:space-between; gap:12px; border-bottom:1px solid var(--border-light); padding-bottom:6px;">
                  <dt class="small muted">Issuing office</dt>
                  <dd style="margin:0; font-weight:700; font-size:14px; text-align:right;">{{ r.approvingOffice ?? issuingOffice() }}</dd>
                </div>
                @if (r.expiresOn) {
                  <div style="display:flex; justify-content:space-between; gap:12px; border-bottom:1px solid var(--border-light); padding-bottom:6px;">
                    <dt class="small muted">Expires (as printed)</dt>
                    <dd style="margin:0; font-weight:700; font-size:14px;">{{ formatDate(r.expiresOn) }}</dd>
                  </div>
                }
                @if (!r.issuedBeforeEbpco) {
                  <div style="display:flex; justify-content:space-between; gap:12px;">
                    <dt class="small muted">Released to the holder</dt>
                    <dd style="margin:0; font-weight:700; font-size:14px;">{{ r.released ? (r.releasedAt ? formatDate(r.releasedAt) : 'Yes') : 'Not yet' }}</dd>
                  </div>
                }
              </dl>
              @if (r.issuedBeforeEbpco) {
                <!--
                  A paper permit carried in from the Municipality's register
                  (migration 069): eBPCO never released it, so this says where
                  it was found instead of when it was released.
                -->
                <p class="verify-before-ebpco" style="margin:12px 0 0; font-weight:700; font-size:14px;">
                  Issued before eBPCO — found in the Municipality's register
                </p>
              }
            }
          }
          @case ('not-found') {
            <p class="muted" style="font-weight:600;">No permit with this number is on record.</p>
            <p class="small muted" style="margin-top:8px; text-align:left;">
              <strong>This does not by itself mean the permit is invalid.</strong> Check the number against the
              paper permit, and confirm with the office below — not every permit issued on paper before eBPCO is
              in this system yet.
            </p>
          }
          @case ('unavailable') {
            <p class="muted" style="font-weight:600;">The Municipality’s records could not be reached just now.</p>
            <p class="small muted" style="margin-top:8px; text-align:left;">Try again in a moment, or confirm with the office below.</p>
          }
        }

        <div class="callout callout-warning" style="margin-top:20px; text-align:left;">
          <strong class="callout-title">This confirms only that the permit was issued</strong>
          <p>
            It does not show whether the permit is still in force, or who holds it. For that, contact the
            {{ engineer.name }}: <strong>{{ engineer.mobile }}</strong> or <strong>{{ engineer.email }}</strong>.
          </p>
        </div>
      </div>
      <a routerLink="/landing" class="auth-home"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6" /></svg>Back to home</a>
    </div>
  `,
})
export class VerifyPermitPage {
  /** The LGU this portal serves, from GET /lgu; "Municipality" before it loads. */
  protected get issuer(): string { return lguTitleWithProvince(); }
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(CitizenApiClient);

  protected readonly formatDate = formatDate;
  protected readonly engineer = MUNICIPAL_ENGINEER;

  protected readonly state = signal<LookupState>('loading');
  protected readonly record = signal<PublicPermitRecord | null>(null);
  protected typed = '';
  private readonly location = inject(Location);

  /** From this portal's own catalogue of which office issues which permit type; generic when the type is unknown here. */
  protected readonly issuingOffice = computed(() => {
    const type = this.record()?.permitType;
    if (type && type in REQUIREMENTS_CATALOG) return requirementsFor(type as PermitType).reviewingOffice;
    return lguTitleWithProvince();
  });

  constructor() {
    const number = this.route.snapshot.paramMap.get('permitNumber')?.trim() ?? '';
    this.typed = number;
    if (number === '') {
      this.state.set('idle');
      return;
    }
    this.lookup(number);
  }

  /** The typed number: looked up, and put in the address so the result can be shared. */
  protected search(): void {
    const number = this.typed.trim().toUpperCase();
    if (number === '') return;
    this.typed = number;
    try {
      this.location.replaceState(`/verify/${encodeURIComponent(number)}`);
    } catch {
      // The address is a convenience; the lookup does not depend on it.
    }
    this.lookup(number);
  }

  private lookup(number: string): void {
    this.record.set(null);
    if (!this.api.configured) {
      this.state.set('unavailable');
      return;
    }
    this.state.set('loading');
    this.api.verifyPermit(number).subscribe({
      next: (r) => { this.record.set(r); this.state.set('found'); },
      error: (e: { status?: number }) => this.state.set(e?.status === 404 ? 'not-found' : 'unavailable'),
    });
  }
}
