import { Component, Injector, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { blankFormFor } from '../../core/domain/permit-form-assets';
import { DraftProgress, resumeStep } from '../../core/domain/draft-resume';
import {
  ApplicationAction, FILEABLE_PERMIT_TYPES, PermitType, RETIRED_PERMIT_TYPES, isValidPermitType,
} from '../../core/domain/permit.model';
import { ONLINE_ONLY_NOTE, RequirementDocument, hardCopiesText, requirementFromApi } from '../../core/domain/requirements-catalog';
import {
  OCCUPANCY_FIELD_LABEL, OCCUPANCY_GROUPS, OCCUPANCY_HINT, OCCUPANCY_OTHER_MAX, OCCUPANCY_OTHER_MIN, OccupancyGroup, asksOccupancy,
  occupancyForm, occupancyFromForm, occupancyLabel, occupancyProblem,
} from '../../core/domain/occupancy';
import {
  ApplyingAs,
  PRIVATE_INDIVIDUAL,
  actionNeedsExistingPermit,
  actionReferenceIsComplete,
  existingPermitPrompt,
} from '../../core/domain/application.model';
import { submitBlockedMessage } from '../../core/domain/account-verification';
import { BOTH_APPLICANT_KINDS, applicantKindNotOpenMessage, applicantKindsFrom, usualUseNote } from '../../core/domain/applicant-kinds';
import { PermitTypesStore } from '../../core/stores/permit-types.store';
import { EarlierRecordsStore } from '../../core/stores/earlier-records.store';
import { AuthService } from '../../core/session/auth.service';
import { SavedDocument, SavedDocumentFileType } from '../../core/domain/document.model';
import { EarlierPermit, PermitRequirementsResponse, SubmitApplicationRequest } from '../../core/api/citizen-api.models';
import { formatDate } from '../../core/utils/manila-date';
import { fileSize } from '../../core/utils/format';
import { BusinessStore } from '../../core/stores/business.store';
import { ApplicationStore } from '../../core/stores/application.store';
import { DocumentLibraryStore } from '../../core/stores/document-library.store';
import { ToastService } from '../../shared/ui/toast.service';
import { CitizenApiClient } from '../../core/api/citizen-api.client';
import { DocumentHistoryEntry } from '../../core/api/citizen-api.models';
import { UploadLimitsService } from '../../core/api/upload-limits.service';
import { toBase64 } from '../../core/api/document-resubmission.service';
import { ApiError, duplicateOf } from '../../core/api/problem';
import { StatusMapService } from '../../core/api/status-map.service';
import { collapseSpaces } from '../../core/api/citizen-profile';
import { lguBarangays } from '../../core/domain/ph-reference-data';
import { lguAddressTail } from '../../core/lgu/lgu-state';
import { siteFromLocation, siteLocation } from '../../core/domain/property-address';
import { LegalDocument, LegalModalComponent } from '../../shared/ui/legal-modal.component';
import { DocumentPreviewComponent } from '../../shared/ui/document-preview.component';
import { VerificationBannerComponent } from '../../shared/ui/verification-banner.component';
import { DeliveryChoiceComponent } from '../../shared/ui/delivery-choice.component';
import { StepperComponent } from '../../shared/ui/stepper.component';
import {
  DELIVERY_FEE_NOTE, DeliveryChoiceDraft, ReceiveBy, addressFromDelivery, addressFromProfile, deliveryAddressProblem,
  deliveryChoiceRequest,
} from '../../core/domain/permit-delivery';

type Step = 1 | 2 | 3 | 4;

/** The step-1 fields that carry their own error message (design review I14). */
type WizardField = 'applyingAs' | 'occupancy' | 'occupancyOther' | 'business';

/** The control each field's error focuses; Applying as focuses its first open radio instead. */
const WIZARD_FIELD_IDS: Record<Exclude<WizardField, 'applyingAs'>, string> = {
  occupancy: 'application-wizard-occupancy',
  occupancyOther: 'application-wizard-occupancy-other',
  business: 'application-wizard-business-1',
};

interface AttachedDoc {
  /**
   * The File itself, not just its name.
   *
   * `onFileSelected` used to read `file.name` and let the File go out of scope
   * on the next line, so by the time `submit()` ran there was nothing left to
   * upload — the wizard showed every attachment in place, the review step
   * counted them, and the submission carried no documents at all. That is
   * precisely how the mobile app filed zero-document applications for its
   * entire life without anyone noticing.
   */
  file: File;
  fileName: string;
  fileType: SavedDocumentFileType;
}

/**
 * A document carried over from a permit the citizen already holds.
 *
 * Deliberately NOT an AttachedDoc with a null file. A reused document is a
 * REFERENCE to something the Municipality already has, not bytes we are
 * uploading — and the honest shape says so. Modelling it as an upload with a
 * missing file would be the "a filename is not a document" defect inverted:
 * claiming to carry something we do not, on the one path where the office
 * already has the real thing.
 *
 * `certifiedOn` is what the admin note is built from. See
 * docs/RULING-2026-09-03-renewal-reuse.md — an expiry date cannot say when a
 * document was certified, and the officer needs the certification date to make
 * the judgement the ruling leaves to them.
 */
interface ReusedDoc {
  documentId: string;
  fileName: string;
  fileType: SavedDocumentFileType;
  certifiedOn: string | null;
}

/**
 * A document already attached to THIS (still-Draft) application from an
 * earlier autosave, surviving a reload with no in-browser File to show.
 *
 * Deliberately not the 'reused' kind: that one means "carried over from a
 * DIFFERENT, previously-issued permit" and renders text saying so. This
 * document was uploaded and attached within this same application; it is
 * simply not resident in memory any more.
 */
interface AlreadyAttachedDoc {
  documentId: string;
  fileName: string;
  fileType: SavedDocumentFileType;
}

type Slot =
  | ({ kind: 'upload'; supersedesDocumentId?: string | null } & AttachedDoc)
  | ({ kind: 'reused' } & ReusedDoc)
  | ({ kind: 'attached' } & AlreadyAttachedDoc);

/** What the "view what I attached" popup needs. Built straight from an 'upload' slot's own File, or fetched fresh for a 'reused' one — see previewAttached(). */
interface WizardPreview {
  file: File;
  fileName: string;
  fileType: SavedDocumentFileType;
  label: string;
}

function fileTypeFromName(name: string): SavedDocumentFileType {
  const ext = name.split('.').pop()?.toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'pdf') return ext as SavedDocumentFileType;
  return 'pdf';
}

/**
 * ONE generic, catalog-driven wizard used for the Generic New Application
 * flow AND all 19 domain-specific permit types (master command Section 7.4).
 * Rather than hand-building 19 near-identical multi-step wizards (as
 * ebpco-mobile does, ~9 files each), this single component reads its
 * document checklist from `GET /requirements/{permitType}` — the LGU's own
 * live, staff-published catalogue, `loadRealDocuments` below — falling
 * back to the static requirements-catalog.ts only where nothing has been
 * published for that type yet. Same document/feature coverage either way,
 * far less duplicated code to maintain than 19 separate wizards.
 */
@Component({
  selector: 'app-application-wizard',
  imports: [
    FormsModule, RouterLink, LegalModalComponent, DocumentPreviewComponent,
    VerificationBannerComponent, DeliveryChoiceComponent, StepperComponent,
  ],
  // The blank form on a document row that is a form, set apart like the
  // mobile app's: a tinted box with room around it, the form's own name, and
  // View and Download.
  styles: [`
    /* Save & Exit with its status line: right-aligned beside the title; one left-aligned row on a phone (design review I17). */
    .wizard-save { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
    .wizard-save .hint { margin: 0; }
    @media (max-width: 640px) {
      .wizard-save { flex-direction: row; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
    }
    .applying-as-error { margin: -4px 0 12px; }
    /* The citizen's permits issued before eBPCO, one click to fill the number (migration 069). */
    .earlier-picks { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
    .blank-form-link {
      display: flex; flex-direction: column; gap: 2px;
      margin: 10px 0 2px; padding: 10px 12px;
      background: var(--gray-50); border: 1px solid var(--border-light); border-radius: var(--radius-md);
    }
    .blank-form-link strong { color: var(--gray-900); }
    .blank-form-link a { font-weight: 600; }
    .review-head {
      display: flex; justify-content: space-between; align-items: center;
      margin: 20px 0 12px; padding-bottom: 8px; border-bottom: 1px solid var(--border-light);
    }
    .review-title { font-size: 12px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--gray-500); }
    /* An "Applying as" choice the Municipality does not accept for this permit type (migration 068). */
    .choice-cards .choice-card.choice-card--closed { cursor: not-allowed; opacity: .65; background: var(--gray-50); }
    .choice-cards .choice-card.choice-card--closed:hover { border-color: var(--border-medium); }

    /* Documents step: one card per document (see the template's own comment). */
    .docs-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .docs-head p { margin: 4px 0 0; }
    .docs-progress { min-width: 190px; font-size: 13px; color: var(--gray-600); text-align: right; }
    .docs-progress strong { color: var(--gray-900); }
    .docs-progress-bar { height: 6px; margin-top: 6px; border-radius: 99px; background: var(--gray-100); overflow: hidden; }
    .docs-progress-bar span { display: block; height: 100%; border-radius: 99px; background: var(--success-500); transition: width .25s ease; }
    .req-group { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 22px 0 0; }
    .req-online-note { margin: 4px 0 0; color: var(--gray-700); }
    .req-copies { margin-top: 6px; }
    .req-list { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .req {
      display: flex; gap: 14px; padding: 16px;
      border: 1px solid var(--border-light); border-radius: var(--radius-lg); background: var(--surface);
      transition: border-color .15s ease, background .15s ease;
    }
    .req--done { border-color: #cfeedd; background: #fbfefc; }
    .req-status {
      flex: none; width: 28px; height: 28px; border-radius: 50%;
      display: grid; place-items: center;
      font-size: 13px; font-weight: 700; color: var(--gray-500);
      border: 2px solid var(--gray-200); background: var(--surface);
    }
    .req--done .req-status { color: #fff; background: var(--success-500); border-color: var(--success-500); }
    .req-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
    .req-title strong { font-size: 15px; line-height: 1.35; color: var(--gray-900); }
    .req-desc { font-size: 13px; line-height: 1.45; color: var(--gray-500); }
    .req-file-input { position: absolute; width: 1px; height: 1px; opacity: 0; overflow: hidden; pointer-events: none; }
    .req-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
    .req-action { display: inline-flex; align-items: center; gap: 7px; }
    /* Secondary, never solid or tinted red: a Building Permit lists twenty-two of these. */
    .req-busy { display: flex; align-items: center; gap: 8px; margin-top: 4px; font-size: 13px; color: var(--gray-600); }
    .req-spinner {
      width: 14px; height: 14px; border-radius: 50%;
      border: 2px solid var(--gray-200); border-top-color: var(--primary-500);
      animation: req-spin .8s linear infinite;
    }
    @keyframes req-spin { to { transform: rotate(360deg); } }
    .req-file {
      display: flex; align-items: center; gap: 12px; margin-top: 4px; padding: 10px 12px;
      border: 1px solid var(--border-light); border-radius: var(--radius-md); background: var(--surface);
    }
    .req-file-icon { flex: none; color: var(--primary-500); }
    .req-file-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
    .req-file-name {
      all: unset; cursor: pointer; max-width: 100%;
      font-size: 14px; font-weight: 600; color: var(--gray-900);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .req-file-name:hover:not(:disabled) { color: var(--primary-600); text-decoration: underline; }
    .req-file-name:focus-visible { outline: 2px solid var(--primary-500); outline-offset: 2px; border-radius: 4px; }
    .req-file-note { font-size: 12px; color: var(--gray-500); }
    .req-file-actions { flex: none; display: flex; gap: 4px; }
    .reuse-panel {
      margin-top: 2px; max-height: 264px; overflow: auto;
      border: 1px solid var(--border-medium); border-radius: var(--radius-md);
      background: var(--surface); box-shadow: var(--shadow-md);
    }
    .reuse-panel-head { padding: 9px 12px; font-size: 12px; color: var(--gray-500); border-bottom: 1px solid var(--border-light); }
    .reuse-option {
      all: unset; box-sizing: border-box; width: 100%; cursor: pointer;
      display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 10px 12px;
    }
    .reuse-option + .reuse-option { border-top: 1px solid var(--border-light); }
    .reuse-option:hover, .reuse-option:focus-visible { background: var(--primary-50); }
    .reuse-option-name { min-width: 0; font-size: 14px; font-weight: 600; color: var(--gray-900); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .reuse-option-meta { flex: none; font-size: 12px; color: var(--gray-500); }
    @media (max-width: 560px) {
      .req { gap: 10px; padding: 14px; }
      .docs-progress { text-align: left; width: 100%; }
      .req-file { flex-wrap: wrap; }
      .req-file-actions { width: 100%; justify-content: flex-end; }
      .reuse-option { flex-direction: column; align-items: flex-start; gap: 2px; }
      .reuse-option-name { white-space: normal; overflow-wrap: anywhere; }
    }
  `],
  template: `
    <div class="page page-narrow">
      <div class="page-header">
        <div>
          <!-- "<Application type> <permit type> application" (LGU, 4 Nov 2026; design review I17: it read "New" on a renewal). -->
          <h1>{{ applicationAction }} {{ !isGeneric && permitType ? permitType : 'Permit' }} Application</h1>
          <div class="subtitle">{{ isGeneric ? 'Generic application flow' : reviewingOffice() }}</div>
        </div>
        @if (api.configured && step() < 4) {
          <div class="wizard-save">
            <button type="button" class="btn btn-secondary" [disabled]="saveStatus() === 'saving'" (click)="saveAndExit()">
              Save &amp; Exit
            </button>
            <div class="hint">
              @switch (saveStatus()) {
                @case ('saving') { Saving… }
                @case ('saved') { Saved }
                @case ('error') { Could not save — try again }
                @default { Your progress is saved automatically as you go }
              }
            </div>
          </div>
        }
      </div>

      <!-- Account verification (migration 067): prepare and save freely; Submit waits for it. -->
      <app-verification-banner />

      <app-stepper [steps]="wizardSteps" [current]="step() - 1" label="Application steps" />

      @if (step() === 1) {
        <div class="card">
          <!--
            Asked on every application (owner request, 2026-10-21), so one
            account files both. Sign-up no longer asks (4 Nov 2026); it opens
            on Business from a business's own page, on Residential for a
            citizen with no business, and with nothing chosen otherwise.
            Every permit type is open to both unless the Municipality
            restricted it (migration 068): a kind it does not accept is
            disabled with the reason, and the only open one is chosen.
          -->
          <fieldset class="choice-cards choice-cards--row"
            [attr.aria-describedby]="fieldError('applyingAs') ? 'application-wizard-applying-as-error' : null">
            <legend>Applying as<span class="required">*</span></legend>
            <label class="choice-card" [class.selected]="applyingAs === 'residential'"
              [class.choice-card--closed]="!isKindOpen('residential')">
              <input type="radio" name="application-wizard-applying-as" value="residential"
                [disabled]="!isKindOpen('residential')"
                [(ngModel)]="applyingAs" (ngModelChange)="onApplyingAsChange()" />
              <span class="choice-card-text">
                <!-- Who applies, not the building's use, which the occupancy below states (design review I6). The stored value stays 'residential'. -->
                <strong>{{ privateIndividual }}</strong>
                <span>{{ isKindOpen('residential') ? "For yourself or your family's property. No business needed." : kindNotOpenMessage('residential') }}</span>
              </span>
            </label>
            <label class="choice-card" [class.selected]="applyingAs === 'business'"
              [class.choice-card--closed]="!isKindOpen('business')">
              <input type="radio" name="application-wizard-applying-as" value="business"
                [disabled]="!isKindOpen('business')"
                [(ngModel)]="applyingAs" (ngModelChange)="onApplyingAsChange()" />
              <span class="choice-card-text">
                <strong>Business</strong>
                <span>{{ isKindOpen('business') ? 'For a business or commercial establishment you registered.' : kindNotOpenMessage('business') }}</span>
              </span>
            </label>
          </fieldset>
          @if (fieldError('applyingAs'); as message) {
            <div id="application-wizard-applying-as-error" class="field-error applying-as-error">{{ message }}</div>
          }
          <!-- Who usually applies, for the few types where that helps (guidance only, never a restriction). -->
          @if (usualUse(); as note) {
            <p class="small muted" style="margin:-4px 0 12px;">{{ note }}</p>
          }

          <!--
            The use or character of occupancy (LGU, 4 Nov 2026: "no option for
            residential, institutional"): the National Building Code's Groups
            A to J, asked of a Building Permit and a Certificate of Occupancy
            only, and required to file one (ebpco-api 071).
          -->
          @if (asksOccupancy()) {
            <div class="field">
              <label for="application-wizard-occupancy">{{ occupancyFieldLabel }}<span class="required">*</span></label>
              <!--
                Its message sits under it, in place of the hint, and the control
                points at it (design review I14: it was a banner 140px below,
                off-screen from the field on a phone).
              -->
              <select id="application-wizard-occupancy" class="input"
                [attr.aria-describedby]="fieldError('occupancy') ? 'application-wizard-occupancy-error' : 'application-wizard-occupancy-hint'"
                [class.invalid]="occupancyInvalid('group')" [attr.aria-invalid]="occupancyInvalid('group')"
                [(ngModel)]="occupancyGroup" (ngModelChange)="error.set(null)">
                <option [ngValue]="null" disabled>Select the building's use</option>
                @for (o of occupancyGroups; track o.value) { <option [ngValue]="o.value">{{ o.label }}</option> }
              </select>
              @if (fieldError('occupancy'); as message) {
                <div id="application-wizard-occupancy-error" class="field-error">{{ message }}</div>
              } @else {
                <div id="application-wizard-occupancy-hint" class="hint">{{ occupancyHint }}</div>
              }
            </div>
            @if (occupancyGroup === 'other') {
              <div class="field">
                <label for="application-wizard-occupancy-other">Specify the use<span class="required">*</span></label>
                <input id="application-wizard-occupancy-other" class="input"
                  [attr.aria-describedby]="fieldError('occupancyOther') ? 'application-wizard-occupancy-other-error' : 'application-wizard-occupancy-other-hint'"
                  [class.invalid]="occupancyInvalid('other')" [attr.aria-invalid]="occupancyInvalid('other')"
                  [(ngModel)]="occupancyOther" (ngModelChange)="error.set(null)" [attr.maxlength]="occupancyOtherMax"
                  placeholder="e.g. Chapel, water refilling station" autocomplete="off" />
                @if (fieldError('occupancyOther'); as message) {
                  <div id="application-wizard-occupancy-other-error" class="field-error">{{ message }}</div>
                } @else {
                  <div id="application-wizard-occupancy-other-hint" class="hint">{{ occupancyOtherMin }} to {{ occupancyOtherMax }} characters.</div>
                }
              </div>
            }
          }

          @if (applyingAs === 'business') {
          <div class="field">
            <label for="application-wizard-business-1">Business<span class="required">*</span></label>
            <select id="application-wizard-business-1" class="input" [(ngModel)]="businessId" (ngModelChange)="invalidatePermitCheck()"
              [class.invalid]="!!fieldError('business')" [attr.aria-invalid]="!!fieldError('business')"
              [attr.aria-describedby]="fieldError('business') ? 'application-wizard-business-error' : null">
              <option [ngValue]="null" disabled>Select a business</option>
              @for (b of activeBusinesses(); track b.id) { <option [value]="b.id">{{ b.name }}</option> }
            </select>
            @if (fieldError('business'); as message) {
              <div id="application-wizard-business-error" class="field-error">{{ message }}</div>
            }
            @if (activeBusinesses().length === 0) {
              @if (!businesses.usingReal()) {
                <!--
                  myBusinesses() reads an empty list the instant this page
                  mounts — BusinessStore's real list starts as "not fetched"
                  and only becomes the source of truth once its own
                  refreshMine() HTTP call resolves, a beat later. Without this
                  branch, a citizen who already has an active business saw
                  "No businesses yet — register one first" flash on screen
                  before the real list ever arrived (found live 2026-09-25).
                -->
                <div class="hint">Loading your businesses…</div>
              } @else if (businesses.myBusinesses().length === 0) {
                <div class="hint">
                  No businesses yet. <a routerLink="/businesses/register">Register a business</a>, or apply as a
                  private individual if this is for your home or your family's property.
                </div>
              } @else {
                <div class="hint">None of your businesses are active — reactivate one to apply for a permit.</div>
              }
            } @else {
              <div class="hint">Not listed? <a routerLink="/businesses/register">Register a business</a>.</div>
            }
          </div>
          }
          <div class="field">
            <label for="application-wizard-application-type-2">Application type<span class="required">*</span></label>
            <select id="application-wizard-application-type-2" class="input" [(ngModel)]="applicationAction" (ngModelChange)="onApplicationActionChange()">
              <option value="New">New</option>
              <option value="Renewal">Renewal</option>
              <option value="Amendment">Amendment</option>
            </select>
          </div>
          @if (needsExistingPermit()) {
            <div class="field">
              <label for="application-wizard-related-permit">
                {{ paperPermit ? 'Paper permit number' : existingPermitPrompt(applicationAction) }}<span class="required">*</span>
              </label>
              @if (!paperPermit) {
                <!--
                  Typed, then checked by the server (GET /applications/renewal-check)
                  before Continue lets the citizen past: the number must be a permit
                  eBPCO issued to them, for the business selected above, of this
                  permit type. The permits already on file are offered as
                  suggestions, but a suggestion is never the check.
                -->
                <input
                  id="application-wizard-related-permit" class="input"
                  [class.invalid]="!!permitNumberError()"
                  [attr.aria-invalid]="!!permitNumberError()"
                  aria-describedby="application-wizard-related-permit-message"
                  [attr.list]="matchingRenewablePermits().length > 0 ? 'application-wizard-permit-suggestions' : null"
                  [(ngModel)]="permitNumberInput"
                  (ngModelChange)="invalidatePermitCheck()"
                  placeholder="e.g. BP-2025-000042, as printed on the permit"
                  autocomplete="off"
                />
                @if (matchingRenewablePermits().length > 0) {
                  <datalist id="application-wizard-permit-suggestions">
                    @for (p of matchingRenewablePermits(); track p.permitNumber) {
                      <option [value]="p.permitNumber">{{ p.permitType }}{{ p.businessName ? ' · ' + p.businessName : '' }}</option>
                    }
                  </datalist>
                }
                @if (permitNumberError(); as message) {
                  <div id="application-wizard-related-permit-message" class="hint" role="alert" style="color: var(--danger-text);">
                    {{ message }}
                  </div>
                } @else if (verifiedPermit(); as permit) {
                  <div id="application-wizard-related-permit-message" class="hint" style="color: var(--success-text);">
                    ✓ Permit found{{ verifiedPermitSummary(permit) }}
                  </div>
                } @else {
                  <div id="application-wizard-related-permit-message" class="hint">
                    Checked against the permits eBPCO issued to you{{ applyingAs === 'business' ? ' for the selected business' : '' }} before you can continue.
                  </div>
                }
                @if (earlierPicks().length > 0) {
                  <!--
                    The permits the Municipality issued this citizen before eBPCO,
                    matched to the account by an officer (GET /me/earlier-permits),
                    of this permit type. A pick only fills the number; Continue
                    still has the server check it, like a typed one.
                  -->
                  <div class="earlier-picks" role="group" aria-labelledby="application-wizard-earlier-picks-label">
                    <span id="application-wizard-earlier-picks-label" class="small muted">Your permits issued before eBPCO:</span>
                    @for (p of earlierPicks(); track p.id) {
                      <button type="button" class="btn btn-sm earlier-pick"
                        [class.btn-primary]="isEarlierPicked(p)" [class.btn-secondary]="!isEarlierPicked(p)"
                        [attr.aria-pressed]="isEarlierPicked(p)"
                        [title]="earlierPickTitle(p)"
                        (click)="pickEarlierPermit(p)">{{ p.permitNumber }}</button>
                    }
                  </div>
                }
              }
              <label class="checkbox-row" style="margin-top:10px;">
                <input type="checkbox" [(ngModel)]="paperPermit" (ngModelChange)="onPaperPermitChange()" />
                <span>
                  My permit was issued on paper before eBPCO
                  <span class="hint" style="display:block; margin-top:2px;">Only when it is not on your account. You will need to upload a copy of it.</span>
                </span>
              </label>
              @if (paperPermit) {
                <!--
                  A permit the Municipality issued before eBPCO existed has no
                  generated_permits row to check against. Self-reported, never
                  verified by the system, and judged by staff from the attached
                  proof (requirement code prior-permit-proof).
                -->
                @if (isGeneric && !permitType) {
                  <label for="application-wizard-claim-permit-type" style="margin-top:10px; display:block;">
                    Permit type<span class="required">*</span>
                  </label>
                  <select id="application-wizard-claim-permit-type" class="input" [(ngModel)]="permitType" (ngModelChange)="onClaimPermitTypeChosen()">
                    <option [ngValue]="null" disabled>Select a permit type</option>
                    @for (t of allPermitTypes; track t) { <option [value]="t">{{ t }}</option> }
                  </select>
                } @else {
                  <input
                    id="application-wizard-prior-permit-claim" class="input" style="margin-top:10px;"
                    aria-label="Paper permit number"
                    [(ngModel)]="priorPermitClaim"
                    placeholder="e.g. BP-1998-000042, as printed on the permit"
                  />
                  @if (priorPermitProofRequirement(); as proofReq) {
                    <div style="margin-top:10px;">
                      <label [for]="'claim-proof-' + proofReq.id" style="display:block; margin-bottom:6px;">
                        Upload a photo or scan of the permit<span class="required">*</span>
                      </label>
                      @if (uploadingRequirementId() === proofReq.id) {
                        <span class="badge">Sending…</span>
                      } @else if (attached[proofReq.id]; as slot) {
                        <button
                          type="button" class="badge badge-green"
                          style="border:none; cursor:pointer; font:inherit; margin-right:8px; white-space:normal; text-align:left;"
                          [disabled]="previewingId() === proofReq.id"
                          [attr.aria-label]="'View ' + slot.fileName"
                          (click)="previewAttached(proofReq)"
                        >
                          {{ previewingId() === proofReq.id ? 'Opening…' : slot.fileName }}
                        </button>
                        <button class="btn btn-ghost btn-sm" (click)="removeAttachment(proofReq)">Remove</button>
                      } @else {
                        <input
                          [id]="'claim-proof-' + proofReq.id"
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png"
                          [attr.aria-label]="'Attach ' + proofReq.label"
                          (change)="onFileSelected($event, proofReq)"
                        />
                      }
                      <div class="hint">eBPCO cannot verify this permit automatically — the office confirms it from this photo/scan.</div>
                    </div>
                  }
                }
              }
            </div>
          }
          <!-- Only an error that belongs to no field; a field's own sits under it (design review I14). -->
          @if (error() && !fieldErrorShown()) { <div class="field error">{{ error() }}</div> }
          <button class="btn btn-primary" [disabled]="checkingPermit()" (click)="toStep(2)">
            {{ checkingPermit() ? 'Checking permit…' : 'Continue' }}
          </button>
        </div>
      }

      @if (step() === 2) {
        <div class="card">
          <div class="card-title">Project / application details</div>
          <!-- The site: one of this LGU's barangays from the list, plus the street or purok (standards round, ED-12). -->
          <div class="form-row">
            <div class="field">
              <label for="application-wizard-site-barangay">Barangay of the property<span class="required">*</span></label>
              <select id="application-wizard-site-barangay" class="input" [(ngModel)]="siteBarangay">
                <option value="" disabled>Select</option>
                @for (b of barangays; track b) { <option [value]="b">{{ b }}</option> }
              </select>
              @if (siteTail()) { <div class="hint">{{ siteTail() }}</div> }
            </div>
            <div class="field">
              <label for="application-wizard-project-business-address-3">Street, house no. or purok</label>
              <input id="application-wizard-project-business-address-3" class="input" maxlength="300" [(ngModel)]="siteStreet" placeholder="e.g. 12 Rizal Street, Purok 3" />
            </div>
          </div>
          <div class="field"><label for="application-wizard-scope-of-work-4">Scope of work / purpose<span class="required">*</span></label><textarea id="application-wizard-scope-of-work-4" class="input" rows="3" [(ngModel)]="scopeOfWork" placeholder="Briefly describe the work or purpose of this application"></textarea></div>
          <div class="form-row">
            <div class="field"><label for="application-wizard-professional-in-charge-5">Professional in charge (if any)</label><input id="application-wizard-professional-in-charge-5" class="input" [(ngModel)]="professionalName" placeholder="Engineer / Architect name" /></div>
            <div class="field"><label for="application-wizard-prc-license-no-6">PRC license no.</label><input id="application-wizard-prc-license-no-6" class="input" [(ngModel)]="prcNumber" inputmode="numeric" maxlength="7" placeholder="7 digits, e.g. 0012345" /><div class="hint">The 7-digit number on the professional's PRC ID.</div></div>
          </div>
          @if (error()) { <div class="field error">{{ error() }}</div> }
          <div style="display:flex; gap:10px;">
            <button class="btn btn-secondary" (click)="step.set(1)">Back</button>
            <button class="btn btn-primary" (click)="toStep(3)">Continue</button>
          </div>
        </div>
      }

      @if (step() === 3) {
        <div class="card">
          <!--
            One card per document, each in one of three plain states: nothing
            yet (Upload file, or Choose from My Documents), sending, or a file
            attached (its name opens it; Replace and Remove beside it). Replaces
            the browser's own "Choose File / No file chosen" control and an
            "or reuse" dropdown whose placeholder was cut off mid-word, which
            together read as two competing ways to do one thing (2026-10-01).
          -->
          <div class="docs-head">
            <div>
              <div class="card-title">Documents</div>
              <p class="small muted">Upload a PDF, JPG or PNG for each one, or use a file already in My Documents.</p>
              <!-- Said once here, as the requirements window does; a document needing paper carries its own chip (design review I13). -->
              <p class="small req-online-note">{{ onlineOnlyNote }}</p>
            </div>
            @if (requiredCount() > 0) {
              <div class="docs-progress">
                <span><strong>{{ requiredAttachedCount() }} of {{ requiredCount() }}</strong> required attached</span>
                <div class="docs-progress-bar" role="progressbar" aria-label="Required documents attached"
                     [attr.aria-valuenow]="requiredAttachedCount()" aria-valuemin="0" [attr.aria-valuemax]="requiredCount()">
                  <span [style.width.%]="(requiredAttachedCount() / requiredCount()) * 100"></span>
                </div>
              </div>
            }
          </div>
          @if (needsExistingPermit()) {
            <!--
              Municipal ruling, 3 Sep 2026 (docs/RULING-2026-09-03-renewal-reuse.md).
              The previous copy told a renewing citizen the Municipality had not
              published a shorter list. That was honest when written and is now
              wrong: there is no shorter list and there was never going to be
              one. Nothing is omitted; what changes is that documents already on
              file are carried over. Neutral styling, not a warning: being asked
              for the full list is the normal case, not a problem.
            -->
            <div class="callout callout-neutral" style="margin:12px 0 0;">
              <strong class="callout-title">Your documents are already attached.</strong>
              <p>
                {{ reusedCount() }} of your
                {{ applicationAction === 'Renewal' ? 'existing permit' : 'permit' }}'s documents have
                been carried over, so you do not need to upload them again. You can replace any of
                them with a newer copy if something has changed.
              </p>
            </div>
          }
          @for (group of documentGroups(); track group.required) {
          <!--
            "If applicable", not "Optional" (LGU, 4 Nov 2026): needed when the
            project includes that work. The group's name is the portal's
            category chip (.tag; .tag-strong for Required), as the requirements
            window shows it.
          -->
          <div class="req-group">
            <span class="tag req-group-title" [class.tag-strong]="group.required">{{ group.required ? 'Required' : 'If applicable' }}</span>
            <span class="small muted">
              {{ group.required ? 'Needed before you can submit.' : 'Attach only if your project includes this work.' }}
            </span>
          </div>
          <ol class="req-list">
            @for (d of group.documents; track d.id; let i = $index) {
              <li class="req" [class.req--done]="!!attached[d.id]">
                <div class="req-status" aria-hidden="true">
                  @if (attached[d.id]) {
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                  } @else {
                    {{ i + 1 }}
                  }
                </div>
                <div class="req-body">
                  <div class="req-title"><strong>{{ d.label }}</strong></div>
                  @if (d.description) { <div class="req-desc">{{ d.description }}</div> }
                  <!--
                    Paper copies (ebpco-api 071): a "Hard copies: n" chip only on a
                    document that needs them (the BFP's), with the LGU's note under
                    it word for word; "online only" is said once above the list.
                  -->
                  @if (hardCopiesText(d.hardCopies); as copies) {
                    <div class="req-copies">
                      <span class="badge badge-amber">{{ copies }}</span>
                      @if (d.hardCopyNote) { <div class="doc-sub">{{ d.hardCopyNote }}</div> }
                    </div>
                  }
                  <!-- A document that IS a form to sign on paper: the blank one, to print, sign and upload here. -->
                  @if (blankFormFor(d.id, d.label); as form) {
                    <div class="blank-form-link">
                      <span class="small muted">Blank form to print and sign</span>
                      <strong class="small">{{ form.label }}</strong>
                      @if (form.isReferenceTemplate) { <span class="small muted">Castilla has not published its own; this one shows what will be asked.</span> }
                      <span class="small">
                        <a [href]="form.fileName" target="_blank" rel="noopener">View</a>
                        &middot;
                        <a [href]="form.fileName" [attr.download]="form.downloadName">Download</a>
                      </span>
                    </div>
                  }

                  <!--
                    The one file control for this document, opened by Upload
                    file or Replace below. #fileInput is handed to Remove and
                    to reuse so they can clear it: a file input keeps the last
                    pick on its own, and would otherwise still hold a file
                    that is no longer attached. Named from the requirement, so
                    each of the (up to twenty-two) pickers says which one it is.
                  -->
                  <input
                    #fileInput
                    type="file"
                    class="req-file-input"
                    tabindex="-1"
                    accept=".pdf,.jpg,.jpeg,.png"
                    [attr.aria-label]="(attached[d.id]?.kind === 'reused' ? 'Replace ' : 'Attach ') + d.label"
                    (change)="onFileSelected($event, d)"
                  />

                  @if (uploadingRequirementId() === d.id) {
                    <div class="req-busy" role="status"><span class="req-spinner" aria-hidden="true"></span> Sending to the Municipality…</div>
                  } @else if (attached[d.id]; as slot) {
                    <div class="req-file">
                      <svg class="req-file-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
                      <div class="req-file-text">
                        <button
                          type="button" class="req-file-name"
                          [disabled]="previewingId() === d.id"
                          [attr.aria-label]="'View ' + slot.fileName"
                          [title]="slot.fileName"
                          (click)="previewAttached(d)"
                        >{{ previewingId() === d.id ? 'Opening…' : slot.fileName }}</button>
                        <!--
                          A reused document says so, and says WHEN IT WAS CERTIFIED,
                          because that is the fact the officer needs to make the
                          judgement the Municipal ruling leaves to them.

                          Deliberately NEUTRAL: no amber, no warning icon, and nothing
                          about age even when the document is long past its validity.
                          The ruling is explicit that an expired reused document is
                          accepted and that the officer decides — and a warning we add
                          for kindness becomes a refusal the citizen believes. See
                          docs/RULING-2026-09-03-renewal-reuse.md.
                        -->
                        <span class="req-file-note">
                          @if (slot.kind === 'reused') {
                            Reused from your previous permit@if (slot.certifiedOn) {, certified {{ formatDate(slot.certifiedOn) }}}.
                          } @else if (slot.kind === 'attached') {
                            Saved from where you left off.
                          } @else if (api.configured && !uploadedDocumentIds()[d.id]) {
                            Not sent yet
                          } @else {
                            Attached. Click the name to view it.
                          }
                        </span>
                      </div>
                      <div class="req-file-actions">
                        <button type="button" class="btn btn-secondary btn-sm" (click)="fileInput.click()">Replace</button>
                        <button type="button" class="btn btn-ghost btn-sm" (click)="removeAttachment(d, fileInput)">Remove</button>
                      </div>
                    </div>
                  } @else {
                    <div class="req-actions">
                      <button type="button" class="btn btn-secondary btn-sm req-action req-upload" (click)="fileInput.click()">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></svg>
                        Upload File
                      </button>
                      @if (reusable().length > 0) {
                        <button
                          type="button" class="btn btn-secondary btn-sm req-action"
                          [attr.aria-expanded]="reuseOpenFor() === d.id"
                          [attr.aria-controls]="'reuse-' + d.id"
                          (click)="toggleReuse(d.id)"
                        >
                          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                          Choose from My Documents
                        </button>
                      }
                    </div>
                    @if (reuseOpenFor() === d.id) {
                      <div class="reuse-panel" [id]="'reuse-' + d.id" role="group" [attr.aria-label]="'Your documents, for ' + d.label">
                        <div class="reuse-panel-head">Pick the file to attach as “{{ d.label }}”</div>
                        @for (saved of reusable(); track saved.id) {
                          <!--
                            The upload date is shown because it is the only thing
                            this portal knows about a saved document's age. The
                            library carries no expiry date, so the portal cannot say
                            whether a document is still valid — but it can stop a
                            citizen reusing a two-year-old clearance without ever
                            seeing how old it was.
                          -->
                          <button type="button" class="reuse-option" (click)="pickReuse(d, saved, fileInput)">
                            <span class="reuse-option-name">{{ saved.fileName }}</span>
                            <span class="reuse-option-meta">Uploaded {{ formatDate(saved.uploadedAt) }}</span>
                          </button>
                        }
                      </div>
                    }
                  }
                </div>
              </li>
            }
          </ol>
          }
          @if (error()) { <div class="field error" style="margin-top:10px;">{{ error() }}</div> }
          <div style="display:flex; gap:10px; margin-top:16px;">
            <button class="btn btn-secondary" (click)="step.set(2)">Back</button>
            <button class="btn btn-primary" (click)="toStep(4)">Continue</button>
          </div>
        </div>
      }

      @if (step() === 4) {
        <div class="card">
          <div class="card-title">Review &amp; declaration</div>
          <!-- Each section says what it holds and offers its own Edit (it was a pair of indented tables, one with Edit). -->
          <div class="review-head">
            <span class="review-title">Application</span>
            <button type="button" class="link-button" (click)="step.set(1)">Edit</button>
          </div>
          <dl class="kv">
            <div><dt>Applying as</dt><dd>{{ applyingAs === 'residential' ? privateIndividual : 'Business' }}</dd></div>
            @if (applyingAs === 'business') {
              <div><dt>Business</dt><dd>{{ selectedBusinessName() }}</dd></div>
            }
            <div><dt>Permit type</dt><dd>{{ isGeneric ? 'New Business Permit (Generic)' : permitType }}</dd></div>
            @if (asksOccupancy() && occupancyGroup !== null) {
              <div><dt>{{ occupancyFieldLabel }}</dt><dd>{{ occupancyText() }}</dd></div>
            }
            <div><dt>Application type</dt><dd>{{ applicationAction }}</dd></div>
            @if (needsExistingPermit() && relatedPermitNumber) {
              <div><dt>{{ existingPermitPrompt(applicationAction) }}</dt><dd>{{ relatedPermitNumber }}</dd></div>
            }
            @if (needsExistingPermit() && priorPermitClaim) {
              <div>
                <dt>{{ existingPermitPrompt(applicationAction) }}</dt>
                <dd>{{ priorPermitClaim }} <span class="small muted" style="font-weight:400;">(not on file in eBPCO — unverified)</span></dd>
              </div>
            }
            <!--
              Required documents only, as the Documents step counts them: an
              if-applicable one never holds the application back, so counting
              it read "10 of 22 attached" on a complete application (4 Nov 2026).
            -->
            <div>
              <dt>Documents attached</dt>
              <dd>
                <span class="review-docs-count">
                  {{ requiredCount() > 0 ? requiredAttachedCount() + ' of ' + requiredCount() + ' required attached' : 'None required' }}
                </span>
                @if (optionalAttachedCount() > 0) {
                  <span class="small muted review-docs-extra" style="display:block; font-weight:400;">
                    and {{ optionalAttachedCount() }} if applicable
                  </span>
                }
              </dd>
            </div>
          </dl>
          <!--
            What the citizen typed in Details, to check before submitting (QA
            TC-22, 2026-10-03): the review used to leave all of it out.
          -->
          <div class="review-head">
            <span class="review-title">Project details</span>
            <button type="button" class="link-button" (click)="step.set(2)">Edit</button>
          </div>
          <dl class="kv">
            <div class="kv-wide"><dt>Project / property address</dt><dd>{{ siteLine() || '—' }}</dd></div>
            <div class="kv-wide"><dt>Scope of work / purpose</dt><dd style="white-space:pre-line;">{{ scopeOfWork || '—' }}</dd></div>
            <div><dt>Professional in charge</dt><dd>{{ professionalName.trim() || '—' }}</dd></div>
            <div><dt>PRC license no.</dt><dd>{{ prcNumber.trim() || '—' }}</dd></div>
          </dl>
          <!--
            Pick up at the office, or delivery by courier (server migration
            070, owner request 2026-11-03). Saved on the draft just before it
            is filed; changeable on the application page until the permit is
            handed to the courier.
          -->
          <section id="wizard-receive-by" style="margin-top:18px;">
            <app-delivery-choice
              [value]="deliveryChoice()"
              [feeNote]="feeNote()"
              [problem]="deliveryProblem()"
              (edited)="deliveryProblem.set(null)"
            />
          </section>
          <hr class="divider" />
          <!-- The words sit in one <span>: as loose flex items they came apart around the links. -->
          <label class="checkbox-row" style="margin-bottom:10px;">
            <input type="checkbox" [(ngModel)]="understandRequirements" />
            <span>I understand the application requirements and certify the information provided is true and correct.</span>
          </label>
          <!--
            Same overlay the sign-up form uses (legal-modal.component.ts) —
            a citizen asked to agree to terms mid-application must be able to
            read them without leaving the form, and this used to be plain text.
          -->
          <label class="checkbox-row" style="margin-bottom:16px;">
            <input type="checkbox" [(ngModel)]="agreeTerms" />
            <span>
              I agree to the
              <button type="button" class="link-button" (click)="openLegalModal.set('terms')">Terms &amp; Conditions</button>
              and have read the
              <button type="button" class="link-button" (click)="openLegalModal.set('privacy')">Privacy Notice</button>
            </span>
          </label>
          @if (openLegalModal(); as doc) {
            <app-legal-modal [document]="doc" (close)="openLegalModal.set(null)" />
          }
          @if (error()) { <div class="field error">{{ error() }}</div> }
          <!--
            An account the Municipality has not verified cannot submit yet
            (migration 067): it is told why instead of being sent to a refusal,
            and Save as Draft keeps everything to submit once it is verified.
            The server refuses the filing regardless.
          -->
          @if (submitBlocked(); as why) {
            <div class="callout callout-warning" style="margin:0 0 16px;">
              <p>{{ why }}</p>
              <p><a routerLink="/profile" fragment="account-verification">Go to Account verification</a></p>
            </div>
          }
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button class="btn btn-secondary" [disabled]="submitting()" (click)="step.set(3)">Back</button>
            @if (submitBlocked() && api.configured) {
              <button class="btn btn-secondary" [disabled]="saveStatus() === 'saving'" (click)="saveAndExit()">Save as Draft</button>
            }
            <button class="btn btn-primary" [disabled]="submitting() || uploadingRequirementId() !== null || submitBlocked() !== null" (click)="submit()">
              {{ submitting() ? 'Submitting…' : 'Submit Application' }}
            </button>
          </div>
        </div>
      }

      @if (preview(); as p) {
        <app-document-preview
          [file]="p.file"
          [fileName]="p.fileName"
          [fileType]="p.fileType"
          [label]="p.label"
          (close)="preview.set(null)"
        />
      }
    </div>
  `,
})
export class ApplicationWizardPage {
  /** The blank form a document row asks the citizen to sign and upload, if it is one. */
  protected readonly blankFormFor = blankFormFor;
  /** The step bar's names, in order (step() is 1-based). */
  protected readonly wizardSteps = ['Applicant & type', 'Details', 'Documents', 'Review & submit'] as const;
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  protected readonly businesses = inject(BusinessStore);
  /**
   * Step 1's own choices, not `businesses.myBusinesses()` directly — an
   * inactive business has nothing behind it to apply on, and letting it
   * stay pickable here is how an application ended up filed against one.
   * Businesses list/dashboard/permit-catalog all show or count every
   * business regardless of status on purpose (managing or reactivating one
   * is a different act from applying for a NEW permit with it); this is the
   * one place that specifically means "choose a business to file against".
   */
  protected activeBusinesses() {
    return this.businesses.myBusinesses().filter((b) => b.status === 'Active');
  }
  private readonly applicationStore = inject(ApplicationStore);
  private readonly documentLibrary = inject(DocumentLibraryStore);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  protected readonly api = inject(CitizenApiClient);
  private readonly uploadLimits = inject(UploadLimitsService);
  private readonly permitTypes = inject(PermitTypesStore);
  private readonly earlierRecords = inject(EarlierRecordsStore);
  readonly submitting = signal(false);
  /** Which legal document the Review step's overlay is showing, if any. */
  readonly openLegalModal = signal<LegalDocument | null>(null);

  /**
   * Real, server-assigned document ids for this wizard's uploads, keyed by
   * requirement id — populated as each file finishes a real `POST
   * /documents`, whether it was freshly picked (`onFileSelected`) or reused
   * from the real library (`reuseExisting`, which re-uploads the reused
   * document's own bytes — there is no "attach by reference" route).
   * `submitReal()` reads this map, not `attached`, to build `documentIds` —
   * the two are allowed to disagree, and when they do, the citizen is told
   * so rather than it being papered over.
   */
  protected readonly uploadedDocumentIds = signal<Record<string, string>>({});
  protected readonly uploadingRequirementId = signal<string | null>(null);

  /** What's showing in the "view what I attached" popup, or null. See previewAttached(). */
  protected readonly preview = signal<WizardPreview | null>(null);
  /** Which requirement's reused document is currently being fetched for preview (an 'upload' slot already holds its File, so this only ever applies to 'reused'). */
  protected readonly previewingId = signal<string | null>(null);

  protected readonly realDocuments = signal<DocumentHistoryEntry[]>([]);

  readonly step = signal<Step>(1);
  readonly error = signal<string | null>(null);
  /**
   * Which step-1 field the current `error` belongs to (design review I14).
   * Its message then shows under that field, the control points at it with
   * aria-describedby, and the step banner stays for errors no field holds
   * (the server's). Kept apart from `error` so every `error.set(...)` stays as
   * it was: a field shows the message only while `error` still is it.
   */
  private readonly fieldErrorState = signal<{ field: WizardField; message: string } | null>(null);
  protected readonly privateIndividual = PRIVATE_INDIVIDUAL;
  private readonly domDocument = inject(DOCUMENT);

  /** The real server id, once this application exists there as a Draft — set by the first autosave, or by resumeDraft(). */
  protected readonly draftId = signal<string | null>(null);
  /** Drives the small status line beside Save & Exit. 'idle' before the first autosave has any reason to fire. */
  protected readonly saveStatus = signal<'idle' | 'saving' | 'saved' | 'error'>('idle');
  /**
   * Document ids already confirmed attached to this draft server-side, so a
   * later autosave sends only what is actually new. Resending an id already
   * attached would fail `updateDraft`'s own ownership check — it looks for
   * an UNATTACHED document uploaded by this citizen, and an id already
   * attached to this same application no longer matches that.
   */
  private readonly attachedToServer = new Set<string>();

  isGeneric = true;
  permitType: PermitType | null = null;
  documents: RequirementDocument[] = [];
  /**
   * True once `documents` above holds the real, live checklist (from
   * `GET /requirements/{permitType}`) rather than the static
   * requirements-catalog.ts fallback — `uploadReal()` checks this before
   * sending a document's `id` as `requirementCode`: a static-catalog id
   * sent as one is a real, honest server refusal (see that method's own
   * comment). Starts false on every (re)assignment of `documents` and
   * flips true only inside `loadRealDocuments`'s own success callback.
   */
  usingRealRequirementCodes = false;

  /**
   * Upgrades `documents`/`usingRealRequirementCodes` in place once the
   * real checklist answers — same "start with what's known locally, swap
   * in the real thing the moment it arrives" shape as `realDocuments`
   * above. Left quietly on the static catalog (no error surfaced) when
   * the LGU hasn't published a checklist for this permit type yet, or the
   * call fails: the static catalog is a genuine, disclosed fallback, not
   * an error state.
   */
  private loadRealDocuments(permitType: PermitType | 'generic', applicationAction: ApplicationAction): Promise<void> {
    const key = permitType === 'generic' ? 'Business Permit' : permitType;
    // Settles once the checklist has answered (or failed), for the one
    // caller that has to wait for it: resumeDraft(), deciding which step to open on.
    let settle!: () => void;
    const settled = new Promise<void>((resolve) => { settle = resolve; });
    // Only the latest ask may replace the checklist: switching "Applying as"
    // back and forth sends one per switch, and an earlier answer arriving
    // last would show the other kind's documents.
    const request = ++this.checklistRequest;
    // `applyingAs` (migration 068): a Business application's checklist also
    // has the optional "Authority to sign for the business" row.
    this.api.getRequirementsForPermitType(key, applicationAction, this.applyingAs ?? undefined).subscribe({
      next: (result) => {
        // Who may apply for this type comes back with the checklist; absent
        // (an older server) leaves it open to both.
        if (permitType !== 'generic' && result.applicantKinds !== undefined) {
          this.permitTypes.remember(permitType, applicantKindsFrom(result.applicantKinds));
        }
        if (request !== this.checklistRequest) return;
        const switched = this.preselectOnlyOpenKind();
        if (result.documents.length > 0) this.useRealDocuments(result.documents);
        // "Applying as" just moved to the only kind this type is open to, so
        // the checklist above was for the other one: ask again.
        if (switched && !this.isGeneric && this.permitType) {
          void this.loadRealDocuments(this.permitType, this.applicationAction);
        }
      },
      error: () => settle(),
      complete: () => settle(),
    });
    return settled;
  }

  /** Counts `loadRealDocuments` calls, so only the latest answer is used. */
  private checklistRequest = 0;

  private useRealDocuments(documents: PermitRequirementsResponse['documents']): void {
    const previousDocs = this.documents;
    const nextDocs: RequirementDocument[] = documents.map(requirementFromApi);
    // Re-key anything already attached/reused under the static
    // catalog's id, by label, so swapping in the real ids doesn't drop
    // a file the citizen already picked. Both catalogs were seeded
    // from the same source, so labels line up even where ids might
    // not once a staff member republishes this permit type's checklist.
    const reattached: Record<string, Slot> = {};
    for (const [oldId, slot] of Object.entries(this.attached)) {
      const oldDoc = previousDocs.find((d) => d.id === oldId);
      const match = oldDoc ? nextDocs.find((d) => d.label === oldDoc.label) : undefined;
      // A document asked only of one kind of applicant (the business's
      // signing authority) goes when the other kind is chosen, rather than
      // being filed with an application that does not ask for it.
      if (!match && oldDoc?.applicantKind !== undefined) {
        delete this.slotHashes[oldId];
        this.uploadedDocumentIds.update(({ [oldId]: _drop, ...rest }) => rest);
        continue;
      }
      reattached[match ? match.id : oldId] = slot;
    }
    this.attached = reattached;
    this.documents = nextDocs;
    this.usingRealRequirementCodes = true;
  }

  /**
   * Who this application is for (owner request, 2026-10-21): asked on every
   * application, so one account files both. Null until chosen — see the
   * constructor for what it opens on. Sent as `form.applyingAs`.
   */
  applyingAs: ApplyingAs | null = null;

  /**
   * The use or character of occupancy (LGU, 4 Nov 2026; ebpco-api 071),
   * asked of a Building Permit and a Certificate of Occupancy only
   * (`asksOccupancy()`). Sent as `form.occupancyGroup`, with
   * `form.occupancyOther` for "Others (specify)"; see `occupancyForm`.
   */
  occupancyGroup: OccupancyGroup | null = null;
  occupancyOther = '';
  protected readonly occupancyGroups = OCCUPANCY_GROUPS;
  protected readonly occupancyFieldLabel = OCCUPANCY_FIELD_LABEL;
  protected readonly occupancyHint = OCCUPANCY_HINT;
  protected readonly occupancyOtherMax = OCCUPANCY_OTHER_MAX;
  protected readonly occupancyOtherMin = OCCUPANCY_OTHER_MIN;
  protected readonly hardCopiesText = hardCopiesText;
  protected readonly onlineOnlyNote = ONLINE_ONLY_NOTE;

  /** Whether this application asks the use or character of occupancy: a Building Permit or a Certificate of Occupancy. */
  /** The message under `field`, while the step's error is that field's; null otherwise. */
  protected fieldError(field: WizardField): string | null {
    const state = this.fieldErrorState();
    const message = this.error();
    return state !== null && state.field === field && message === state.message ? message : null;
  }

  /** The step's error is shown under a field (so not in the banner). */
  protected fieldErrorShown(): boolean {
    const state = this.fieldErrorState();
    return state !== null && this.error() === state.message;
  }

  /** Refuses Continue for one field: its message under it, and focus on it, so a phone user sees both. */
  private failField(field: WizardField, message: string): void {
    this.error.set(message);
    this.fieldErrorState.set({ field, message });
    setTimeout(() => {
      const target = field === 'applyingAs'
        ? this.domDocument.querySelector<HTMLElement>('input[name="application-wizard-applying-as"]:not([disabled])')
        : this.domDocument.getElementById(WIZARD_FIELD_IDS[field]);
      target?.focus();
    });
  }

  protected asksOccupancy(): boolean {
    return !this.isGeneric && asksOccupancy(this.permitType);
  }

  /**
   * Whether the step's error is about this occupancy control: the group not
   * chosen, or the use for "Others" not specified. Marks that control invalid
   * (red border, aria-invalid), as the permit-number field is.
   */
  protected occupancyInvalid(part: 'group' | 'other'): boolean {
    const message = this.error();
    if (message === null || !this.asksOccupancy()) return false;
    if (occupancyProblem(this.occupancyGroup, this.occupancyOther) !== message) return false;
    return part === 'group' ? this.occupancyGroup === null : this.occupancyGroup === 'other';
  }

  /** The choice as the review shows it. */
  protected occupancyText(): string {
    return this.occupancyGroup === null ? '' : occupancyLabel(this.occupancyGroup, this.occupancyOther);
  }

  /**
   * The business, for a Business application only. Kept while the citizen
   * switches to Residential and back, but never sent for a Residential one
   * (`filingBusinessId()`): the server refuses a residential application
   * that names a business.
   */
  businessId: string | null = null;
  applicationAction: ApplicationAction = 'New';
  relatedPermitNumber: string | null = null;
  /**
   * The unverified alternative to `relatedPermitNumber` — a permit the
   * citizen says the Municipality issued before eBPCO existed, so it has no
   * `generated_permits` row to select from `matchingRenewablePermits()`
   * below. See `SubmissionService.resolveRenewal`'s own doc comment on the
   * backend for why this is a separate field rather than a looser
   * `relatedPermitNumber`.
   */
  priorPermitClaim: string | null = null;
  /**
   * What the citizen typed into the permit number field. Deliberately NOT
   * `relatedPermitNumber`: that one holds only a number the server has
   * confirmed (see `verifyPermitThenContinue()`), so nothing unchecked can
   * reach a draft or a filing. Every edit clears the confirmation.
   */
  permitNumberInput = '';
  /** The explicit paper-permit path — see the template's own comment. */
  paperPermit = false;
  /** Shown under the permit number field: why the server refused it, or a missing-number prompt. */
  protected readonly permitNumberError = signal<string | null>(null);
  /** What the last successful check matched, shown back to the citizen as confirmation. */
  protected readonly verifiedPermit = signal<
    { permitNumber: string; permitType?: string; businessName?: string | null; issuedDate?: string; issuedOn?: string } | null
  >(null);
  protected readonly checkingPermit = signal(false);
  // Not the FSEC / FSIC: the BFP issues those through BFP-FSIS (RETIRED_PERMIT_TYPES).
  protected readonly allPermitTypes = FILEABLE_PERMIT_TYPES;

  protected readonly existingPermitPrompt = existingPermitPrompt;
  protected readonly actionReferenceIsComplete = actionReferenceIsComplete;
  protected readonly renewablePermits = computed(() => this.applicationStore.renewablePermits());
  /**
   * `renewablePermits()` narrowed to what THIS application could actually be
   * about: the same business (a permit belongs to one business, never a
   * shared pool across all of a citizen's businesses), and — once a type is
   * known — the same permit type, since a Fencing Permit must never appear
   * while renewing a Building Permit. Not a `computed()`: it reads plain
   * `businessId`/`permitType` properties, not signals, so Angular's default
   * change detection is what keeps it live — see the constructor's own
   * pattern. This is what makes the switch between "select a permit" and
   * "claim one" fully automatic: the moment a business (and, once relevant,
   * a permit type) is chosen, this re-evaluates with no click required.
   */
  protected matchingRenewablePermits() {
    const businessId = this.filingBusinessId();
    return this.renewablePermits().filter((p) =>
      (businessId === null || p.businessId === businessId)
      && (this.isGeneric || p.permitType === this.permitType));
  }

  /** The business this application is filed under: none for a Residential one, whatever was picked before switching. */
  protected filingBusinessId(): string | null {
    return this.applyingAs === 'residential' ? null : this.businessId;
  }

  /**
   * The citizen's permits issued before eBPCO (migration 069) that this
   * Renewal/Amendment could be about: the same permit type once one is known.
   * Not narrowed by business: `GET /me/earlier-permits` does not say which
   * business a permit was for, so the server's check on Continue says so.
   */
  protected earlierPicks(): EarlierPermit[] {
    return this.earlierRecords.permits().filter((p) => this.isGeneric || p.permitType === this.permitType);
  }

  protected isEarlierPicked(p: EarlierPermit): boolean {
    return this.permitNumberInput.trim().toUpperCase() === p.permitNumber.toUpperCase();
  }

  protected earlierPickTitle(p: EarlierPermit): string {
    return [p.permitType, p.businessName, `issued ${formatDate(p.dateIssued)}`]
      .filter((part): part is string => !!part).join(' · ');
  }

  /** Fills the number exactly as the register writes it; checked on Continue like a typed one. */
  protected pickEarlierPermit(p: EarlierPermit): void {
    this.permitNumberInput = p.permitNumber;
    this.invalidatePermitCheck();
  }

  /**
   * Switching between Residential and Business changes what a typed permit
   * number must match, and the checklist: a Business application also has
   * the optional "Authority to sign for the business" (migration 068).
   */
  protected onApplyingAsChange(): void {
    this.error.set(null);
    this.invalidatePermitCheck();
    if (!this.isGeneric && this.permitType) void this.loadRealDocuments(this.permitType, this.applicationAction);
  }

  /**
   * Who may apply for the chosen type (migration 068): both unless the
   * Municipality restricted it. From the store, which the checklist answer
   * also updates, so a signal read the template follows.
   */
  protected applicantKinds(): readonly ApplyingAs[] {
    return this.isGeneric || !this.permitType ? BOTH_APPLICANT_KINDS : this.permitTypes.kindsFor(this.permitType);
  }

  protected isKindOpen(kind: ApplyingAs): boolean {
    return this.applicantKinds().includes(kind);
  }

  protected kindNotOpenMessage(kind: ApplyingAs): string {
    return this.permitType ? applicantKindNotOpenMessage(this.permitType, kind) : '';
  }

  /** Who usually applies for the chosen type, where that is worth saying (Sign, Fencing, Interior Design, Certificate of Occupancy). */
  protected usualUse(): string | null {
    if (this.isGeneric) return null;
    const open = (['residential', 'business'] as const).filter((kind) => this.isKindOpen(kind));
    return usualUseNote(this.permitType, open);
  }

  /**
   * When the type is open to only one kind, that kind is chosen for the
   * citizen (whatever they signed up as, or a draft held). True when this
   * changed the choice; the caller then asks for that kind's checklist.
   */
  private preselectOnlyOpenKind(): boolean {
    const kinds = this.applicantKinds();
    if (kinds.length !== 1 || this.applyingAs === kinds[0]) return false;
    this.applyingAs = kinds[0];
    this.error.set(null);
    this.invalidatePermitCheck();
    return true;
  }
  /** Anything that changes what the typed number must match makes the last check stale. */
  protected invalidatePermitCheck(): void {
    if (this.paperPermit) return;
    this.relatedPermitNumber = null;
    this.verifiedPermit.set(null);
    this.permitNumberError.set(null);
  }
  /** Leaving one path clears the other's reference: an application names at most one. */
  protected onPaperPermitChange(): void {
    this.permitNumberError.set(null);
    if (this.paperPermit) {
      this.relatedPermitNumber = null;
      this.verifiedPermit.set(null);
    } else {
      this.priorPermitClaim = null;
    }
  }
  protected verifiedPermitSummary(permit: { permitType?: string; businessName?: string | null; issuedDate?: string; issuedOn?: string }): string {
    const issued = permit.issuedOn ?? permit.issuedDate;
    const parts = [
      permit.permitType,
      permit.businessName ?? undefined,
      issued ? `issued ${formatDate(issued)}` : undefined,
    ].filter((part): part is string => !!part);
    return parts.length === 0 ? '.' : `: ${parts.join(' · ')}`;
  }
  /**
   * Asks the server whether the typed number may be renewed/amended here,
   * and continues to step 2 only if it may. The server is the only judge —
   * the suggestions list is a convenience, and without a configured API
   * there is nothing that could honestly confirm a number, so the local
   * record of issued permits stands in only for the demo build.
   */
  private async verifyPermitThenContinue(typed: string): Promise<void> {
    this.checkingPermit.set(true);
    this.permitNumberError.set(null);
    try {
      if (!this.api.configured) {
        const local = this.matchingRenewablePermits().find((p) => p.permitNumber.toUpperCase() === typed);
        if (!local) {
          this.permitNumberError.set(
            `Permit number "${typed}" does not exist under your account${this.filingBusinessId() ? ' for the selected business' : ''}.`,
          );
          return;
        }
        this.acceptVerifiedPermit({ permitNumber: local.permitNumber, permitType: local.permitType, businessName: local.businessName });
      } else {
        const result = await firstValueFrom(this.api.checkRenewalPermit({
          permitNumber: typed,
          permitType: this.isGeneric ? null : this.permitType,
          businessId: this.filingBusinessId(),
        }));
        if (!result.valid) {
          this.permitNumberError.set(result.message);
          return;
        }
        this.acceptVerifiedPermit(result.permit);
      }
    } catch (e) {
      this.permitNumberError.set(
        e instanceof ApiError ? e.citizenMessage : 'The permit number could not be checked. Try again.',
      );
      return;
    } finally {
      this.checkingPermit.set(false);
    }
    this.toStep(2);
  }
  private acceptVerifiedPermit(permit: {
    permitNumber: string; permitType?: string; businessName?: string | null; issuedDate?: string; issuedOn?: string;
  }): void {
    this.relatedPermitNumber = permit.permitNumber;
    this.permitNumberInput = permit.permitNumber;
    this.verifiedPermit.set(permit);
    // A renewal is of the SAME permit type as the permit it acts on — the
    // same rule carryOverDocuments() applies, applied here so the generic
    // flow's checklist is the right one from step 2 on.
    if (this.isGeneric && permit.permitType && permit.permitType !== 'Business Permit'
      && isValidPermitType(permit.permitType)) {
      this.isGeneric = false;
      this.permitType = permit.permitType;
      this.documents = this.applicationStore.requiredDocumentsFor(permit.permitType, this.applicationAction);
      this.usingRealRequirementCodes = false;
      this.loadRealDocuments(permit.permitType, this.applicationAction);
    }
  }
  protected needsExistingPermit(): boolean {
    return actionNeedsExistingPermit(this.applicationAction);
  }
  /**
   * Reloads the document checklist for the newly chosen action — Building
   * Permit's varies by action (migration 047), and `prior-permit-proof`
   * (053) only exists on the Renewal/Amendment entries, so without this the
   * claim path's own proof-upload field could never find its requirement.
   * Also clears both permit references when switching back to New, which
   * asserts a relationship the citizen never claimed otherwise.
   */
  protected onApplicationActionChange(): void {
    if (this.applicationAction === 'New') {
      this.relatedPermitNumber = null;
      this.priorPermitClaim = null;
      this.permitNumberInput = '';
      this.paperPermit = false;
    }
    this.invalidatePermitCheck();
    if (!this.isGeneric && this.permitType) {
      this.documents = this.applicationStore.requiredDocumentsFor(this.permitType, this.applicationAction);
      this.usingRealRequirementCodes = false;
      this.loadRealDocuments(this.permitType, this.applicationAction);
    }
  }
  /** The generic flow has no permit type until either a matched permit or this picker supplies one. */
  protected onClaimPermitTypeChosen(): void {
    if (!this.permitType) return;
    this.isGeneric = false;
    this.documents = this.applicationStore.requiredDocumentsFor(this.permitType, this.applicationAction);
    this.usingRealRequirementCodes = false;
    this.loadRealDocuments(this.permitType, this.applicationAction);
  }
  /** The claim path's own upload target, once the checklist for this type/action actually carries it (see `onApplicationActionChange`/`onClaimPermitTypeChosen`). */
  protected priorPermitProofRequirement(): RequirementDocument | undefined {
    return this.documents.find((d) => d.id === 'prior-permit-proof');
  }
  /**
   * `d.required` is the catalog's own answer — a pure function of permit
   * type and action, blind to whether THIS citizen has anything to select
   * above. `prior-permit-proof` is deliberately `required: false` there
   * (053) for exactly that reason; this is where its real requiredness,
   * specific to the claim path, is enforced instead.
   */
  protected isRequired(d: RequirementDocument): boolean {
    return d.required || (d.id === 'prior-permit-proof' && !!this.priorPermitClaim);
  }
  /** The site's barangay, one of the LGU's (standards round, ED-12); '' until chosen. */
  siteBarangay = '';
  /** The street, house number or purok; optional. */
  siteStreet = '';
  // A getter, not a field: the LGU's barangays arrive from the API after the
  // first paint, and a field would snapshot the empty list.
  protected get barangays(): readonly string[] { return lguBarangays(); }
  /** The LGU's own municipality and province under the select; empty before an LGU is set. */
  protected siteTail(): string { return lguAddressTail(); }
  private readonly statusMap = inject(StatusMapService);

  /** The one-line site on screen: "12 Rizal Street, Brgy. Poblacion, San Jose, Batangas" (the LGU's own). */
  protected siteLine(): string {
    return siteLocation(collapseSpaces(this.siteStreet), this.siteBarangay, 'screen');
  }

  /**
   * The one-line site as a saved application holds it. Kept as a property so
   * older callers (and tests) that read or set one line still work: setting
   * it splits a saved location into the barangay and street (siteFromLocation).
   */
  get projectAddress(): string {
    return siteLocation(collapseSpaces(this.siteStreet), this.siteBarangay);
  }
  set projectAddress(location: string) {
    const site = siteFromLocation(location);
    this.siteBarangay = site.barangay ?? '';
    this.siteStreet = site.street;
  }
  scopeOfWork = '';
  professionalName = '';
  prcNumber = '';
  attached: Record<string, Slot> = {};

  /**
   * Carry the previous permit's documents over, pre-selected.
   *
   * Reuse is the DEFAULT state of a renewal or amendment, not an opt-in — the
   * Municipality ruled that nothing is omitted and that what changes is who
   * supplies the documents. So this runs the moment a permit is chosen, and the
   * citizen arrives at step 3 with the list already satisfied.
   */
  protected carryOverDocuments(): void {
    if (!actionNeedsExistingPermit(this.applicationAction) || !this.relatedPermitNumber) return;
    const source = this.applicationStore
      .renewablePermits()
      .find((p) => p.permitNumber === this.relatedPermitNumber);
    if (!source) return;

    // A renewal or amendment is of the SAME permit type as the permit it acts
    // on — you cannot renew a Zoning clearance through the generic form. The
    // chosen permit therefore decides the form, and this is also what makes the
    // requirement ids line up so the carry-over below can match anything at all.
    if (source.permitType !== 'Business Permit') {
      this.isGeneric = false;
      this.permitType = source.permitType as PermitType;
      this.documents = this.applicationStore.requiredDocumentsFor(source.permitType, this.applicationAction);
      this.usingRealRequirementCodes = false;
      this.loadRealDocuments(source.permitType, this.applicationAction);
    }

    const previous = this.applicationStore.documentsFor(source.applicationId);
    const next: Record<string, Slot> = {};
    for (const d of this.documents) {
      const match = previous.find((p) => p.requirementId === d.id);
      if (!match) continue;
      next[d.id] = {
        kind: 'reused',
        documentId: match.id,
        fileName: match.fileName,
        fileType: match.fileType,
        // The issue date ONLY. Falling back to uploadedAt was wrong: an upload
        // date is not a certification date, and "uploaded 9 months ago" is not
        // the statement "certified on <date>". A null here means NOT RECORDED,
        // which is honest — the officer is told nothing rather than told
        // something invented. (backend #0391: nothing in the estate records a
        // certification date yet, and who supplies it is an open owner question.)
        certifiedOn: match.issueDate ?? null,
      };
    }
    // A citizen who has already replaced something keeps their choice.
    this.attached = { ...next, ...this.attached };
  }

  /** How many of this application's documents came from the previous permit. */
  protected reusedCount(): number {
    return Object.values(this.attached).filter((a) => a.kind === 'reused').length;
  }

  understandRequirements = false;
  agreeTerms = false;

  /**
   * How the citizen will receive the permit (server migration 070): Pick up
   * by default; Delivery prefilled from their profile. The object is edited
   * in place by the Review step's form; the signal holds it so a resumed
   * draft's saved choice, read back later, reaches the screen.
   */
  protected readonly deliveryChoice = signal<DeliveryChoiceDraft>({
    receiveBy: 'pickup', address: addressFromProfile(this.auth.currentUser()),
  });
  /** The server's wording once read (a resumed draft); its own copy of it until then. */
  protected readonly feeNote = signal(DELIVERY_FEE_NOTE);
  protected readonly deliveryProblem = signal<string | null>(null);
  /** What the server holds for this draft, so a pick-up never sent anywhere is not sent now. */
  private deliveryOnServer: ReceiveBy = 'pickup';

  constructor() {
    // Each step starts at its top: the wizard opens from a scrolled catalog,
    // and a step shorter than the last one otherwise opens part-way down,
    // its title and step bar off the screen.
    effect(() => {
      this.step();
      untracked(() => afterNextRender(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }), { injector: this.injector }));
    });
    const draftParam = this.route.snapshot.queryParamMap.get('draft');
    const typeParam = this.route.snapshot.queryParamMap.get('type');
    const businessParam = this.route.snapshot.queryParamMap.get('businessId');
    if (businessParam) this.businessId = businessParam;
    // "Renew" on a permit issued before eBPCO (My Applications, migration
    // 069) opens a Renewal of that permit's type with its number filled in,
    // before the checklist below is asked for. Continue still has the server
    // check the number, exactly like a typed one. A resumed draft keeps its own.
    const actionParam = this.route.snapshot.queryParamMap.get('action');
    if (!draftParam && (actionParam === 'Renewal' || actionParam === 'Amendment')) {
      this.applicationAction = actionParam;
      this.permitNumberInput = this.route.snapshot.queryParamMap.get('permitNumber')?.trim() ?? '';
    }
    // "Applying as" starts from what the citizen already has (owner, 4 Nov
    // 2026: sign-up no longer asks). From a business's own "Apply for Permit"
    // it is Business. Otherwise it waits for the citizen's business list: no
    // active business means Residential; with businesses nothing is chosen, so
    // they choose. A choice already made is never overwritten, and a resumed
    // draft replaces this with its own.
    this.applyingAs = businessParam ? 'business' : null;
    if (!businessParam && !draftParam) {
      const startingChoice = effect(() => {
        if (!this.businesses.usingReal()) return;
        const noBusiness = this.activeBusinesses().length === 0;
        untracked(() => {
          if (this.applyingAs === null && noBusiness) {
            this.applyingAs = 'residential';
            this.onApplyingAsChange(); // the checklist as a Residential application, as a click would ask
          }
          startingChoice.destroy();
        });
      }, { injector: this.injector });
    }
    if (draftParam && this.api.configured) {
      // Resume replaces every field below once it answers -- see its own
      // doc comment. Still need SOME starting checklist in the meantime so
      // the template has something to render before that arrives.
      this.isGeneric = true;
      this.documents = this.applicationStore.requiredDocumentsFor('generic', this.applicationAction);
      void this.resumeDraft(draftParam);
    } else if (typeParam && typeParam !== 'generic' && isValidPermitType(typeParam) && !RETIRED_PERMIT_TYPES.has(typeParam)) {
      this.isGeneric = false;
      this.permitType = typeParam;
      // Already known from Permit Services: a type open to one kind only
      // opens on it, so the checklist below is asked for that kind.
      this.preselectOnlyOpenKind();
      this.documents = this.applicationStore.requiredDocumentsFor(typeParam, this.applicationAction);
      this.loadRealDocuments(typeParam, this.applicationAction);
    } else {
      this.isGeneric = true;
      this.documents = this.applicationStore.requiredDocumentsFor('generic', this.applicationAction);
      // No permit type chosen: back to Permit Services to choose one. This
      // used to open the generic "Business Permit" application, which eBPCO
      // does not issue; the server refuses it since ebpco-api 065 (2026-10-19).
      void this.router.navigate(['/permits'], {
        queryParams: businessParam ? { businessId: businessParam } : {}, replaceUrl: true,
      }).catch(() => false);
    }
    if (this.api.configured) {
      this.api.getMyDocuments().subscribe({
        next: (docs) => this.realDocuments.set(docs),
        error: () => {},
      });
    }
  }

  /**
   * Resume a Draft this citizen already started — `?draft=<id>` from either
   * "Continue" on My Applications or the wizard's own Save & Exit.
   *
   * `GET /applications/{id}` and `GET /applications/{id}/documents` are the
   * server's own record of what was saved, read back the same way a fresh
   * GET always would be — nothing here is reconstructed from local state,
   * because there is none: a reload is exactly the case this exists for.
   *
   * Opens where the citizen stopped: the first step not yet finished, or
   * Review & Submit once everything is (`resumeStep`). Decided only after the
   * live checklist has answered, since that is what says which documents are
   * still missing. Every field stays pre-filled and editable through Back.
   */
  private async resumeDraft(id: string): Promise<void> {
    const result = await this.applicationStore.fetchForResume(id);
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    const { application, documents } = result;
    this.draftId.set(id);
    this.businessId = application.businessId;
    // As saved (form.applyingAs); a draft saved before "Applying as" existed
    // named a business, so it reopens as Business. One saved before anything
    // was chosen reopens with nothing chosen, rather than the server's
    // "no business, so Residential" reading of it.
    const filedAs = application.form?.['applyingAs'];
    this.applyingAs = filedAs === 'residential' || filedAs === 'business' ? filedAs
      : application.businessId !== null ? 'business'
      : null;
    this.applicationAction = (application.applicationAction as ApplicationAction) ?? 'New';
    this.relatedPermitNumber = application.renewsPermitNumber;
    this.priorPermitClaim = application.priorPermitClaim;
    // A saved renewsPermitNumber was already accepted by the server.
    this.permitNumberInput = application.renewsPermitNumber ?? '';
    this.paperPermit = application.renewsPermitNumber === null && application.priorPermitClaim !== null;
    this.verifiedPermit.set(application.renewsPermitNumber ? { permitNumber: application.renewsPermitNumber } : null);
    this.projectAddress = application.location ?? '';
    const form = application.form ?? {};
    this.scopeOfWork = typeof form['scopeOfWork'] === 'string' ? form['scopeOfWork'] : '';
    this.professionalName = typeof form['professionalName'] === 'string' ? form['professionalName'] : '';
    this.prcNumber = typeof form['prcNumber'] === 'string' ? form['prcNumber'] : '';
    // As saved; a draft saved before it was asked (ebpco-api 071) reopens with nothing chosen, on step 1.
    const occupancy = occupancyFromForm(form);
    this.occupancyGroup = occupancy.group;
    this.occupancyOther = occupancy.other;

    // 'Business Permit' is the one value the generic flow's own submit
    // always sends and the claim picker's PermitType list never offers
    // (PublishedPermitType's own doc comment) — so it unambiguously means
    // the generic flow, never a specific chosen type.
    if (application.permitType !== 'Business Permit' && isValidPermitType(application.permitType)) {
      this.isGeneric = false;
      this.permitType = application.permitType;
    } else {
      this.isGeneric = true;
      this.permitType = null;
    }
    this.documents = this.applicationStore.requiredDocumentsFor(
      this.isGeneric ? 'generic' : this.permitType!, this.applicationAction,
    );
    this.usingRealRequirementCodes = false;
    const checklist = this.loadRealDocuments(this.isGeneric ? 'generic' : this.permitType!, this.applicationAction);

    // Every already-attached document came back with the requirement code
    // it answers (C-6) — re-hydrated as 'attached' rather than 'upload':
    // there is no in-browser File to reconstruct after a reload, and unlike
    // a carried-over renewal document (Slot's 'reused' kind) this is not a
    // reuse of something from a DIFFERENT permit, so it gets its own kind
    // rather than borrowing that label and its "reused from your previous
    // permit" text.
    const attached: Record<string, Slot> = {};
    const ids: Record<string, string> = {};
    for (const doc of documents) {
      if (!doc.requirementCode) continue;
      attached[doc.requirementCode] = {
        kind: 'attached', documentId: doc.id, fileName: doc.fileName, fileType: fileTypeFromName(doc.fileName),
      };
      if (doc.sha256) this.slotHashes[doc.requirementCode] = doc.sha256;
      ids[doc.requirementCode] = doc.id;
      this.attachedToServer.add(doc.id);
    }
    this.attached = attached;
    this.uploadedDocumentIds.set(ids);
    this.saveStatus.set('saved');

    await checklist;
    let step = resumeStep(this.draftProgress());
    if (step >= 3) {
      // What toStep(3) would have done on the way: a renewal's documents
      // carried over from the permit it renews. Then asked again, since that
      // can be what completes the list.
      this.carryOverDocuments();
      step = resumeStep(this.draftProgress());
    }
    this.step.set(step);
    this.loadDelivery(id);
  }

  /**
   * A resumed draft's own choice of how to receive the permit, read back
   * (`GET /applications/{id}/delivery`). Nothing is lost if it cannot be
   * read: the choice stays Pick up, as every application was before.
   */
  private loadDelivery(id: string): void {
    this.api.getDelivery(id).subscribe({
      next: (state) => {
        if (state.feeNote) this.feeNote.set(state.feeNote);
        this.deliveryOnServer = state.receiveBy === 'delivery' ? 'delivery' : 'pickup';
        if (state.receiveBy === 'delivery' && state.delivery) {
          this.deliveryChoice.set({ receiveBy: 'delivery', address: addressFromDelivery(state.delivery) });
        }
      },
      error: () => {},
    });
  }

  /**
   * Saves the choice on the application (`PUT /applications/{id}/delivery`).
   * Nothing is sent for a pick-up the server already holds — every
   * application starts as one.
   */
  private async saveDeliveryChoice(applicationId: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const choice = this.deliveryChoice();
    if (choice.receiveBy === 'pickup' && this.deliveryOnServer === 'pickup') return { ok: true };
    try {
      const state = await firstValueFrom(this.api.setDelivery(applicationId, deliveryChoiceRequest(choice)));
      this.deliveryOnServer = state.receiveBy === 'delivery' ? 'delivery' : 'pickup';
      if (state.feeNote) this.feeNote.set(state.feeNote);
      return { ok: true };
    } catch (e) {
      const error = e instanceof ApiError
        ? e.citizenMessage
        : 'We could not reach the Municipality’s system. Check your connection and try again.';
      return { ok: false, error };
    }
  }

  /** Why the delivery address cannot be used, shown under it; null for a pick-up or a usable address. */
  private checkDeliveryAddress(): string | null {
    const choice = this.deliveryChoice();
    const problem = choice.receiveBy === 'delivery' ? deliveryAddressProblem(choice.address) : null;
    this.deliveryProblem.set(problem);
    return problem;
  }

  /** What is already done, by the same tests toStep() applies on the way forward. */
  private draftProgress(): DraftProgress {
    const business = this.businessId ? this.businesses.businessById(this.businessId) : undefined;
    const proof = this.priorPermitClaim ? this.priorPermitProofRequirement() : undefined;
    return {
      // An unknown business (the list not loaded yet) does not hold the
      // citizen back; one known to be inactive does, as toStep(2) would.
      // Residential needs no business: the applicant applies for their own property.
      applicantDone: (this.applyingAs === 'business'
          ? this.businessId !== null && (business === undefined || business.status === 'Active')
          : this.applyingAs === 'residential')
        && (!this.asksOccupancy() || occupancyProblem(this.occupancyGroup, this.occupancyOther) === null)
        && actionReferenceIsComplete(this.applicationAction, this.relatedPermitNumber, this.priorPermitClaim)
        && (!proof || !!this.attached[proof.id]),
      detailsDone: !!this.siteBarangay && !!this.scopeOfWork.trim(),
      documentsDone: this.documents.every((d) => !this.isRequired(d) || !!this.attached[d.id]),
    };
  }

  reviewingOffice(): string {
    if (this.isGeneric || !this.permitType) return '';
    return this.applicationStore.requiredDocumentsFor(this.permitType) ? '' : '';
  }

  selectedBusinessName(): string {
    return this.businesses.myBusinesses().find((b) => b.id === this.businessId)?.name ?? '';
  }

  /**
   * Why this account cannot submit yet (migration 067), or null when it can.
   * Read from the session: null as well when signed out or when the server
   * sent no verification state, leaving the server's own answer to decide.
   */
  protected submitBlocked(): string | null {
    return submitBlockedMessage(this.auth.currentUser()?.verification);
  }

  /** Required documents first, then optional ones, each under its own heading; an empty group is left out. */
  protected documentGroups(): { required: boolean; documents: RequirementDocument[] }[] {
    return [true, false]
      .map((required) => ({ required, documents: this.documents.filter((d) => this.isRequired(d) === required) }))
      .filter((group) => group.documents.length > 0);
  }

  /** The progress line over the documents: required ones only, since optional ones never hold an application back. */
  protected requiredCount(): number {
    return this.documents.filter((d) => this.isRequired(d)).length;
  }

  protected requiredAttachedCount(): number {
    return this.documents.filter((d) => this.isRequired(d) && !!this.attached[d.id]).length;
  }

  /** If-applicable documents attached: a muted aside on the review, never part of the main count. */
  protected optionalAttachedCount(): number {
    return this.documents.filter((d) => !this.isRequired(d) && !!this.attached[d.id]).length;
  }

  /** Which document's "Choose from My Documents" list is open, if any — one at a time. */
  protected readonly reuseOpenFor = signal<string | null>(null);

  protected toggleReuse(requirementId: string): void {
    this.reuseOpenFor.update((open) => (open === requirementId ? null : requirementId));
  }

  protected async pickReuse(
    d: RequirementDocument, item: DocumentHistoryEntry | SavedDocument, fileInput?: HTMLInputElement,
  ): Promise<void> {
    this.reuseOpenFor.set(null);
    await this.reuseExisting(d, item, fileInput);
  }

  /**
   * The content fingerprint of what each requirement has attached, so one
   * file cannot stand as two different documents (QA TC-21, 2026-10-03: the
   * land title uploaded again as the Survey Plan was accepted and counted).
   * From the file itself for an upload, from the server for a resumed draft.
   */
  private readonly slotHashes: Record<string, string> = {};

  /** The requirement already holding a file with this fingerprint, other than `exceptId`. */
  private holderOf(hash: string | null, exceptId: string): RequirementDocument | undefined {
    if (hash === null) return undefined;
    const holderId = Object.entries(this.slotHashes).find(([id, h]) => id !== exceptId && h === hash)?.[0];
    return holderId === undefined ? undefined : this.documents.find((doc) => doc.id === holderId);
  }

  private sameFileMessage(fileName: string, holder: RequirementDocument, d: RequirementDocument): string {
    return `"${fileName}" is already attached as "${holder.label}". Attach the right file for "${d.label}".`;
  }

  /** Keeps the "N missing" message true as files come and go (QA TC-31): it stayed at 14 with all 14 attached. */
  private refreshMissingError(): void {
    const current = this.error();
    if (current === null || !current.startsWith('Please attach all required documents')) return;
    const missing = this.documents.filter((doc) => this.isRequired(doc) && !this.attached[doc.id]).length;
    this.error.set(missing === 0 ? null : `Please attach all required documents (${missing} missing).`);
  }

  async onFileSelected(event: Event, d: RequirementDocument): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const hash = await sha256Of(file);
    const holder = this.holderOf(hash, d.id);
    if (holder !== undefined) {
      this.error.set(this.sameFileMessage(file.name, holder, d));
      input.value = '';
      return;
    }
    if (hash !== null) this.slotHashes[d.id] = hash;
    // Replacing a REUSED document does not inherit its certification date.
    // The natural implementation copies the record and swaps the file, and the
    // admin note would then read "certified <old date>" over a document
    // uploaded today — misinforming the officer in exactly the direction the
    // ruling protects. A replacement is a fresh document with NO certification
    // date, and it keeps a pointer to what it superseded so the chain stays
    // visible. (citizen-mobile #0387 named this rule; our two lanes converged
    // on everything else independently.)
    const previous = this.attached[d.id];
    const supersedes = previous?.kind === 'reused' ? previous.documentId : null;
    this.attached = {
      ...this.attached,
      [d.id]: {
        kind: 'upload',
        file,
        fileName: file.name,
        fileType: fileTypeFromName(file.name),
        supersedesDocumentId: supersedes,
      },
    };
    this.documentLibrary.add({ file, fileName: file.name, fileType: fileTypeFromName(file.name), category: 'supportingDocument', sizeBytes: file.size });
    // A real id for THIS attachment, invalidated the moment a different file
    // replaces it — hence the delete before every fresh attempt below.
    this.uploadedDocumentIds.update(({ [d.id]: _drop, ...rest }) => rest);
    this.refreshMissingError();
    if (this.api.configured) await this.uploadReal(d, file);
  }

  /**
   * `POST /documents` for real, unattached (no `applicationId` yet — the
   * application does not exist until `submitReal()` files it, and this
   * upload has to survive the citizen changing their mind about which
   * requirement it answers before then).
   *
   * Checked against `UploadLimitsService`'s LIVE ceiling, not the wizard's
   * own guess — the same real number `DocumentResubmissionService` uses.
   */
  private async uploadReal(d: RequirementDocument, file: File, reuseOf: string | null = null): Promise<void> {
    if (file.size > this.uploadLimits.maxFileBytes()) {
      this.error.set(
        `"${file.name}" is ${fileSize(file.size)}. The Municipality's system accepts up to about ` +
        `${fileSize(this.uploadLimits.maxFileBytes())}.`,
      );
      return;
    }
    this.uploadingRequirementId.set(d.id);
    try {
      const contentBase64 = await toBase64(file);
      // `d.id` is only a real, server-recognised requirement code once
      // `usingRealRequirementCodes` is true (see `loadRealDocuments`) — the
      // static requirements-catalog.ts fallback's own ids (e.g. 'land-title')
      // are NOT the same scheme a staff member's republished checklist can
      // end up using, and sending one that doesn't match is a real, honest
      // server refusal ("This permit type has no requirement called...").
      // Omitted (not a guessed code) whenever the real checklist hasn't
      // loaded yet, exactly as before this fetch existed.
      const requirementCode = this.usingRealRequirementCodes ? d.id : null;
      const result = await firstValueFrom(
        this.api.uploadDocument({ fileName: file.name, label: d.label, requirementCode, contentBase64, reuseOf }),
      );
      this.uploadedDocumentIds.update((map) => ({ ...map, [d.id]: result.documentId }));
    } catch (error) {
      // The same file they already have in My Documents: the server refuses a
      // second upload of it. Here the citizen's intent is plain (attach THIS
      // file to THIS requirement), so use their copy and say so, rather than
      // an error they would have to act on.
      const existing = duplicateOf(error);
      const heldBy = existing === null ? undefined
        : Object.entries(this.uploadedDocumentIds()).find(([id, docId]) => id !== d.id && docId === existing.id)?.[0];
      if (heldBy !== undefined) {
        const holder = this.documents.find((doc) => doc.id === heldBy);
        this.uploadingRequirementId.set(null);
        this.removeAttachment(d);
        this.error.set(this.sameFileMessage(file.name, holder ?? d, d));
        return;
      }
      if (existing !== null && reuseOf === null) {
        this.uploadingRequirementId.set(null);
        await this.uploadReal(d, file, existing.id);
        this.toast.show(
          `You already had "${existing.fileName}" in My Documents, so that copy was used. `
          + 'Next time, choose it under "or reuse" instead of uploading it again.',
        );
        return;
      }
      this.error.set(
        error instanceof ApiError
          ? error.citizenMessage
          : `"${file.name}" could not be sent to the Municipality. It is still attached here — try again, or remove it.`,
      );
    } finally {
      this.uploadingRequirementId.set(null);
    }
  }

  /**
   * Documents already on file that can actually be reused.
   *
   * Real path: `GET /documents/me` (broadened — see `citizen-api.client.ts`),
   * every document this citizen has ever uploaded, attached or not. Used to
   * be sourced from `DocumentLibraryStore` filtered on `file !== null` —
   * which worked only within the tab that did the upload (a `File` object
   * cannot survive a reload), so a document from an earlier session, or a
   * PREVIOUS permit, could never actually be reused. Real documents have no
   * in-browser `File` until `reuseExisting` fetches one — see there.
   *
   * Demo path unchanged: filtered on `file !== null` because the library also
   * holds seeded example rows that never had bytes behind them, and attaching
   * one would put a filename on the application with no document under it.
   */
  protected readonly formatDate = formatDate;

  protected readonly reusable = computed(() =>
    this.api.configured
      ? this.realDocuments()
      : this.documentLibrary.myDocuments().filter((d) => d.file !== null),
  );

  /**
   * Attach a document the citizen already uploaded.
   *
   * Real path: there is no "attach by reference" route — `POST /documents`
   * always creates a new row from fresh bytes — so reuse means fetching the
   * existing document's real content via its signed URL
   * (`GET /documents/{id}/content`, the same route the office's own download
   * link redeems) and re-uploading those bytes against this application.
   * This doubles server-side storage per reuse but needs no new backend
   * surface, and is what makes `uploadedDocumentIds` end up with a real id
   * for a reused document exactly the same way a fresh pick does.
   *
   * Demo path unchanged: the wizard wrote to the local library and never
   * once read it back, so every document a citizen had ever uploaded was
   * listed under My Documents and could never be used again.
   */
  protected async reuseExisting(
    d: RequirementDocument, item: DocumentHistoryEntry | SavedDocument | null, fileInput?: HTMLInputElement,
  ): Promise<void> {
    if (!item) return;
    // Reusing replaces whatever the native control last picked; clear it so the
    // row does not show one filename beside an attachment that is another.
    if (fileInput) fileInput.value = '';

    if (this.api.configured) {
      const real = item as DocumentHistoryEntry;
      this.uploadingRequirementId.set(d.id);
      try {
        const { url } = await firstValueFrom(this.api.getDocumentContent(real.id));
        const response = await fetch(url);
        if (!response.ok) throw new Error(`fetch failed: ${response.status}`);
        const blob = await response.blob();
        const file = new File([blob], real.fileName, { type: blob.type || real.contentType });
        const hash = await sha256Of(file);
        const holder = this.holderOf(hash, d.id);
        if (holder !== undefined) {
          this.error.set(this.sameFileMessage(real.fileName, holder, d));
          return;
        }
        if (hash !== null) this.slotHashes[d.id] = hash;
        this.attached = {
          ...this.attached,
          [d.id]: { kind: 'upload', file, fileName: real.fileName, fileType: fileTypeFromName(real.fileName) },
        };
        this.uploadedDocumentIds.update(({ [d.id]: _drop, ...rest }) => rest);
        this.refreshMissingError();
        await this.uploadReal(d, file, real.id);
      } catch {
        this.error.set(`Could not reuse "${real.fileName}". Try again, or upload a new file.`);
      } finally {
        this.uploadingRequirementId.set(null);
      }
      return;
    }

    const saved = item as SavedDocument;
    if (!saved.file) return;
    this.attached = {
      ...this.attached,
      [d.id]: { kind: 'upload', file: saved.file, fileName: saved.fileName, fileType: saved.fileType },
    };
    this.uploadedDocumentIds.update(({ [d.id]: _drop, ...rest }) => rest);
  }

  removeAttachment(d: RequirementDocument, fileInput?: HTMLInputElement): void {
    const { [d.id]: _removed, ...rest } = this.attached;
    this.attached = rest;
    delete this.slotHashes[d.id];
    this.uploadedDocumentIds.update(({ [d.id]: _drop, ...ids }) => ids);
    this.refreshMissingError();
    // The native control remembers the last pick independently of our state;
    // clear it so the row does not keep naming a file that is no longer attached.
    if (fileInput) fileInput.value = '';
  }

  /**
   * Shows what's actually attached to this requirement, in-page.
   *
   * An 'upload' slot already holds the real File in memory (AttachedDoc's
   * own doc comment on why) — no network trip needed, straight into the
   * preview. A 'reused' slot is deliberately just a reference to a real
   * document on the server (ReusedDoc's own doc comment), so its bytes are
   * fetched fresh, the same fetch-then-blob: URL pattern
   * my-documents.page.ts's viewReal() uses and for the same reason: a
   * direct GET /documents/{id}/content response is ALWAYS
   * Content-Disposition: attachment (documents.controller.ts, backend
   * repo — a deliberate XSS guard), which navigating to it directly would
   * always download rather than show.
   */
  async previewAttached(d: RequirementDocument): Promise<void> {
    const slot = this.attached[d.id];
    if (!slot) return;

    if (slot.kind === 'upload') {
      this.preview.set({ file: slot.file, fileName: slot.fileName, fileType: slot.fileType, label: d.label });
      return;
    }

    // 'reused' and 'attached' both hold only a reference — the real bytes
    // are fetched fresh, same as my-documents.page.ts's viewReal().
    this.previewingId.set(d.id);
    try {
      const { url } = await firstValueFrom(this.api.getDocumentContent(slot.documentId));
      const response = await fetch(url);
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      this.preview.set({
        file: new File([blob], slot.fileName),
        fileName: slot.fileName,
        fileType: slot.fileType,
        label: d.label,
      });
    } catch {
      this.toast.error('Could not open this document. Try again.');
    } finally {
      this.previewingId.set(null);
    }
  }

  toStep(next: Step): void {
    // Residential or Business, chosen on every application (owner request,
    // 2026-10-21). Only a Business application needs a business.
    if (next === 2 && this.applyingAs === null) {
      this.failField('applyingAs', 'Please choose whether you are applying as a private individual or as a business.');
      return;
    }
    // Not accepted for this type (migration 068); the server refuses it at filing too.
    if (next === 2 && this.applyingAs !== null && !this.isKindOpen(this.applyingAs)) {
      this.failField('applyingAs', this.kindNotOpenMessage(this.applyingAs));
      return;
    }
    // The use or character of occupancy, asked right after "Applying as" of a
    // Building Permit or Certificate of Occupancy: the server refuses to file
    // one without it (ebpco-api 071), in these same words.
    if (next === 2 && this.asksOccupancy()) {
      const problem = occupancyProblem(this.occupancyGroup, this.occupancyOther);
      if (problem !== null) {
        this.failField(this.occupancyGroup === null ? 'occupancy' : 'occupancyOther', problem);
        return;
      }
    }
    if (next === 2 && this.applyingAs === 'business' && !this.businessId) {
      this.failField('business', 'Please select a business.');
      return;
    }
    // The dropdown already excludes an inactive business — this only
    // catches ?businessId=<id> naming one directly (e.g. a stale link),
    // since a resumed draft or a hand-typed URL never goes through the
    // dropdown at all.
    if (next === 2 && this.applyingAs === 'business' && this.businessId
      && this.businesses.businessById(this.businessId)?.status !== 'Active') {
      this.failField('business', 'This business is inactive. Reactivate it before applying for a permit.');
      return;
    }
    // A Renewal or Amendment that names no permit is not a lesser application,
    // it is an unanswerable one: the office is told an existing permit is
    // involved and never told which. Blocked here AND refused by the store.
    //
    // A typed number is not a reference until the server has confirmed it:
    // `relatedPermitNumber` stays null until then, and the check itself is
    // what continues to step 2 (verifyPermitThenContinue).
    const verb = this.applicationAction === 'Renewal' ? 'renewed' : 'amended';
    if (next === 2 && this.needsExistingPermit() && !this.paperPermit
      && this.relatedPermitNumber === null && this.priorPermitClaim === null) {
      const typed = this.permitNumberInput.trim().toUpperCase();
      if (!typed) {
        this.error.set(null);
        this.permitNumberError.set(`Please enter the permit number being ${verb}.`);
        return;
      }
      this.error.set(null);
      void this.verifyPermitThenContinue(typed);
      return;
    }
    if (
      next === 2
      && !actionReferenceIsComplete(this.applicationAction, this.relatedPermitNumber, this.priorPermitClaim)
    ) {
      this.error.set(
        this.paperPermit && this.isGeneric && !this.permitType
          ? 'Please select which permit type this is.'
          : `Please enter the permit number being ${verb}.`,
      );
      return;
    }
    // Caught here rather than left for Step 4's blanket "required documents"
    // check — the upload sits right next to the claim field in Step 1 now,
    // so the citizen should hear about it before clicking through two more
    // steps to be told something they filled in three screens ago is missing.
    if (next === 2 && this.priorPermitClaim) {
      const proof = this.priorPermitProofRequirement();
      if (proof && !this.attached[proof.id]) {
        this.error.set('Please attach a photo or scan of the permit.');
        return;
      }
    }
    if (next === 3 && (!this.siteBarangay || !this.scopeOfWork.trim())) {
      this.error.set('Please choose the barangay of the property and describe the scope of work.');
      return;
    }
    // A PRC licence number is seven digits (QA TC-32, 2026-10-03: "abc" was
    // accepted and shown to staff). Optional, so only checked when given.
    if (next === 3 && this.prcNumber.trim() !== '' && !/^\d{7}$/.test(this.prcNumber.trim())) {
      this.error.set("A PRC license number is the 7 digits on the professional's PRC ID, for example 0012345.");
      return;
    }
    if (next === 4) {
      const missing = this.documents.filter((d) => this.isRequired(d) && !this.attached[d.id]);
      if (missing.length > 0) {
        this.error.set(`Please attach all required documents (${missing.length} missing).`);
        return;
      }
    }
    this.error.set(null);
    // Reuse is the DEFAULT state of a renewal or amendment, so the documents are
    // already carried over by the time the citizen reaches step 3 rather than
    // being something they have to ask for.
    if (next >= 3) this.carryOverDocuments();
    // Fire-and-forget, on navigation only — never on keystroke. By the time
    // `next` is 2 or more, Step 1's own checks above already established the
    // real minimum a Draft row needs (who it is for — a business, or the
    // property owner — and a complete reference if this is a
    // Renewal/Amendment), so there is always something worth saving from
    // here on.
    if (next >= 2) void this.autoSave();
    this.step.set(next);
  }

  /** What both autosave and the final filing send — the one place their shapes are kept from drifting apart. */
  private buildRequest(): Omit<SubmitApplicationRequest, 'documentIds' | 'saveAsDraft'> {
    return {
      permitType: this.isGeneric ? 'Business Permit' : this.permitType!,
      applicationAction: this.applicationAction,
      renewsPermitNumber: this.relatedPermitNumber,
      // Trimmed, and null rather than '' when emptied (ED-32): the server keys
      // the number itself, so spacing and case no longer matter.
      priorPermitClaim: this.priorPermitClaim?.trim() || null,
      // Always null for Residential, even if a business was picked before
      // switching: the server refuses a residential application naming one.
      businessId: this.filingBusinessId(),
      // The one-line site the server would build ("street, Barangay X,
      // Municipality, Province"), which is all an API before the standards round
      // takes; the new API (its status map answered) also gets the barangay
      // and street, and builds the line itself from them.
      location: this.projectAddress || null,
      ...(this.statusMap.fromServer() && this.siteBarangay
        ? { siteBarangay: this.siteBarangay, siteStreet: collapseSpaces(this.siteStreet) || null }
        : {}),
      form: {
        scopeOfWork: this.scopeOfWork.trim(),
        // Trimmed, spaces collapsed, never re-cased (standards round, ED-06).
        professionalName: collapseSpaces(this.professionalName) || null,
        prcNumber: this.prcNumber.trim() || null,
        // Migration 067. Left out until chosen/answered rather than sent as
        // null: the server reads an absent applyingAs from the business.
        ...(this.applyingAs !== null ? { applyingAs: this.applyingAs } : {}),
        // ebpco-api 071, for the two types that ask it. Left out until chosen.
        ...(this.asksOccupancy() ? occupancyForm(this.occupancyGroup, this.occupancyOther) : {}),
      },
    };
  }

  /** Document ids uploaded but not yet confirmed attached to the draft server-side — see attachedToServer's own comment. */
  private newlyUploadedIds(): string[] {
    return Object.values(this.uploadedDocumentIds()).filter((id) => !this.attachedToServer.has(id));
  }

  /**
   * Saves progress for real — the first call per application files a Draft
   * (`POST /applications` with `saveAsDraft: true`) and captures its id;
   * every call after that is a `PATCH` against that same id. Demo mode has
   * its own local, unrelated draft mechanism (`ApplicationStore.createDraft`)
   * and is untouched here.
   */
  private async autoSave(): Promise<void> {
    if (!this.api.configured) return;
    this.saveStatus.set('saving');
    const request = this.buildRequest();
    const newIds = this.newlyUploadedIds();
    const id = this.draftId();

    if (id === null) {
      const result = await this.applicationStore.fileReal({ ...request, saveAsDraft: true, documentIds: newIds });
      if (!result.ok) { this.saveStatus.set('error'); return; }
      this.draftId.set(result.id);
    } else {
      const result = await this.applicationStore.updateDraftReal(
        id, { ...request, ...(newIds.length > 0 ? { documentIds: newIds } : {}) },
      );
      if (!result.ok) { this.saveStatus.set('error'); return; }
    }
    for (const docId of newIds) this.attachedToServer.add(docId);
    this.saveStatus.set('saved');
  }

  /** The explicit "Save & Exit" button — the same save, just awaited and immediate rather than fired on step navigation. */
  protected async saveAndExit(): Promise<void> {
    await this.autoSave();
    // Save as Draft on Review (an account not verified yet) keeps the
    // delivery choice too, so Continue brings it back. An address the
    // courier could not use is not saved, and the citizen is told so.
    const id = this.draftId();
    if (this.step() === 4 && id !== null) {
      const problem = this.checkDeliveryAddress();
      if (problem !== null) {
        this.toast.show(`Saved as a draft. Your delivery address was not saved: ${problem}`);
      } else {
        const saved = await this.saveDeliveryChoice(id);
        if (!saved.ok) this.toast.show(`Saved as a draft. How you receive the permit was not saved: ${saved.error}`);
      }
    }
    this.router.navigate(['/applications']);
  }

  async submit(): Promise<void> {
    // Not verified yet (migration 067): say why, and keep the draft saved,
    // rather than sending a filing the server refuses. The server's own 422
    // (shown as is by submitReal) stays the backstop for anything this misses.
    const blocked = this.submitBlocked();
    if (blocked !== null) {
      this.error.set(blocked);
      void this.autoSave();
      return;
    }
    if (!this.understandRequirements || !this.agreeTerms) {
      this.error.set('Please check both declarations to continue.');
      return;
    }
    // The server's own address rules, checked before anything is sent.
    const deliveryProblem = this.checkDeliveryAddress();
    if (deliveryProblem !== null) {
      this.error.set(`Delivery address: ${deliveryProblem}`);
      return;
    }

    if (this.api.configured) {
      await this.submitReal();
      return;
    }

    // Demo only. A Residential application names no business.
    const business = this.applyingAs === 'residential'
      ? undefined
      : this.businesses.myBusinesses().find((b) => b.id === this.businessId);
    const record = this.applicationStore.createDraft({
      businessId: business?.id ?? '',
      businessName: business?.name ?? '',
      applyingAs: this.applyingAs ?? 'business',
      permitType: this.isGeneric ? 'Business Permit' : this.permitType!,
      applicationAction: this.applicationAction,
      relatedPermitNumber: this.relatedPermitNumber,
      priorPermitClaim: this.priorPermitClaim,
    });
    for (const d of this.documents) {
      const a = this.attached[d.id];
      if (!a) continue;
      if (a.kind === 'upload') {
        // Hands over the FILE. This one loop is the only place attachments
        // leave the wizard, so it is the single point a future upload has to
        // hook — the same reason the mobile fix went through the draft codecs
        // rather than editing nineteen wizards.
        this.applicationStore.attachDocument(
          record.id, d.id, d.label, a.file, a.fileType, a.supersedesDocumentId ?? null,
        );
      } else if (a.kind === 'reused') {
        // A reused document is a REFERENCE to one the office already holds. It
        // is flagged as reused and carries the date it was certified, because
        // the ruling leaves the judgement to the officer and that is the fact
        // they need in front of them.
        this.applicationStore.reuseDocument(record.id, d.id, d.label, a);
      }
      // 'attached' never occurs here: it is only ever produced by
      // resumeDraft(), which requires `api.configured` and so never runs
      // this demo-only path.
    }
    this.applicationStore.submit(record.id);
    // F-14: not "submitted successfully". Nothing was sent to the Municipality,
    // and this is the screen where believing otherwise costs the most — a citizen
    // could let construction proceed thinking a permit application is in progress.
    this.toast.success('Saved to this demo. NOT sent to the Municipality.');
    this.router.navigate(['/applications', record.id]);
  }

  /**
   * Files for real, against `POST /applications`.
   *
   * `businessId` goes out as the selected business — a real server UUID.
   * Businesses ARE wired to the backend now (`BusinessStore.myBusinesses()`
   * reads from `GET /businesses` the moment a citizen is signed in against a
   * configured API), so the dropdown at step 1 already offers only real
   * businesses with real ids by the time this runs; sending it was refused
   * only back when that dropdown could still be showing local-demo ids. A
   * business linked at filing is how staff's own Businesses page ever
   * learns which applications belong to it — sending null here silently
   * broke that join for every real filing, even one made against a real,
   * just-registered business. Null is right only for a Residential
   * application (migration 067), which names no business at all — see
   * `filingBusinessId()`.
   *
   * `documentIds` carries exactly the requirements whose upload actually
   * completed (`uploadedDocumentIds` — real server ids, not merely
   * "attached in the UI"). A REUSED document (from a previous permit, or
   * from the library before this stage wired real upload) has no real id
   * and is never in that map, so it is correctly left out here too — the
   * toast below is what tells the citizen that plainly, by name, rather
   * than letting "Application filed" imply everything they saw attached
   * actually went.
   */
  private async submitReal(): Promise<void> {
    if (this.uploadingRequirementId() !== null) {
      this.error.set('Please wait for the current file to finish sending.');
      return;
    }
    this.submitting.set(true);
    try {
      const ids = this.uploadedDocumentIds();
      const request = this.buildRequest();
      const draftId = this.draftId();

      let applicationId: string;
      if (draftId !== null) {
        // The normal path: every step advance already autosaved this
        // application into existence as a Draft. One last sync catches
        // anything changed since (a document picked on this very step,
        // Review's own two checkboxes are declarations, not saved fields),
        // then the Draft is finalized through the transition engine —
        // `POST /applications` is not called again, which would file a
        // SECOND application.
        const newIds = this.newlyUploadedIds();
        const synced = await this.applicationStore.updateDraftReal(
          draftId, { ...request, ...(newIds.length > 0 ? { documentIds: newIds } : {}) },
        );
        if (!synced.ok) { this.error.set(synced.error); return; }
        // How the permit is received, on the draft before it is filed: a
        // refused address stops here, with nothing filed yet.
        const chosen = await this.saveDeliveryChoice(draftId);
        if (!chosen.ok) {
          if (this.deliveryChoice().receiveBy === 'delivery') this.deliveryProblem.set(chosen.error);
          this.error.set(`How you receive the permit was not saved: ${chosen.error}`);
          return;
        }
        const finalized = await this.applicationStore.submitDraftReal(draftId);
        if (!finalized.ok) { this.refused(finalized.error); return; }
        applicationId = draftId;
      } else {
        // Autosave never landed (offline for a moment, or a transient
        // error) — fall back to filing directly, exactly as before this
        // feature existed, rather than blocking the citizen on a retry.
        const result = await this.applicationStore.fileReal({ ...request, documentIds: Object.values(ids) });
        if (!result.ok) { this.refused(result.error); return; }
        applicationId = result.id;
        // Filed already, so a choice that does not save is said, not blocking:
        // it can still be set on the application page.
        const chosen = await this.saveDeliveryChoice(applicationId);
        if (!chosen.ok) {
          this.toast.error(`How you receive the permit was not saved: ${chosen.error} You can set it on the application page.`);
        }
      }

      const notSent = this.documents.filter((d) => this.attached[d.id] && !ids[d.id]).map((d) => d.label);
      this.toast.success(
        notSent.length > 0
          ? `Application filed. These documents were NOT sent — reuse-from-file isn’t connected yet: ${notSent.join(', ')}.`
          : 'Application filed, with your attached documents.',
      );
      this.router.navigate(['/applications', applicationId]);
    } finally {
      this.submitting.set(false);
    }
  }

  /**
   * A filing the server refused, shown in its own words — for an account not
   * verified yet (422, migration 067) that is a full sentence saying what to
   * do. The session's copy of the account is then re-read, so the
   * verification banner shows what the server knows even if this tab did not.
   */
  private refused(message: string): void {
    this.error.set(message);
    if (this.auth.isAuthenticated()) void this.auth.reloadProfile().catch(() => undefined);
  }
}

/**
 * A file's SHA-256, lowercase hex -- the same fingerprint the server keeps
 * (`documents.sha256`). Null where the browser offers no Web Crypto (an old
 * browser, or a plain-HTTP origin), in which case the same-file check falls
 * back to the server's own duplicate answer.
 */
async function sha256Of(file: Blob): Promise<string | null> {
  try {
    if (typeof crypto === 'undefined' || crypto.subtle === undefined) return null;
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}
