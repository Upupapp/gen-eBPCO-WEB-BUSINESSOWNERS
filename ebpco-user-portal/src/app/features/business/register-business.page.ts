import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { BusinessStore } from '../../core/stores/business.store';
import { BUSINESS_CATEGORIES, BusinessCategory } from '../../core/domain/business.model';
import { lguBarangays } from '../../core/domain/ph-reference-data';
import { lguPlace } from '../../core/lgu/lgu-state';
import { ToastService } from '../../shared/ui/toast.service';
import { CitizenApiClient } from '../../core/api/citizen-api.client';
import { registrationDateProblem, registrationNumberProblem } from '../../core/domain/registration-number';
import { manilaToday } from '../../core/utils/manila-date';

@Component({
  selector: 'app-register-business',
  imports: [FormsModule, RouterLink],
  template: `
    <div class="page page-narrow">
      <div class="page-header">
        <div>
          <h1>Register a Business</h1>
          <div class="subtitle">Add a new business to your account.</div>
        </div>
      </div>

      <div class="card">
        <div class="field"><label for="register-business-business-name-1">Business name<span class="required">*</span></label><input id="register-business-business-name-1" class="input" [(ngModel)]="name" /></div>
        <div class="field">
          <label for="register-business-business-category-2">Business category<span class="required">*</span></label>
          <select id="register-business-business-category-2" class="input" [(ngModel)]="category">
            @for (c of categories; track c) { <option [value]="c">{{ c }}</option> }
          </select>
        </div>
        <div class="field"><label for="register-business-house-number-street-3">House number / street<span class="required">*</span></label><input id="register-business-house-number-street-3" class="input" [(ngModel)]="street" /></div>
        <div class="form-row">
          <div class="field">
            <label for="register-business-barangay-4">Barangay<span class="required">*</span></label>
            <select id="register-business-barangay-4" class="input" [(ngModel)]="barangay">
              <option value="" disabled>Select</option>
              @for (b of barangays; track b) { <option [value]="b">{{ b }}</option> }
            </select>
          </div>
          <div class="field">
            <label for="register-business-city-municipality-5">City / municipality<span class="required">*</span></label>
            <select id="register-business-city-municipality-5" class="input" [ngModel]="city">
              @if (city) { <option [value]="city">{{ city }}</option> }
            </select>
          </div>
        </div>
        @if (province) {
          <div class="field">
            <label for="register-business-province-6">Province<span class="required">*</span></label>
            <select id="register-business-province-6" class="input" [ngModel]="province">
              <option [value]="province">{{ province }}</option>
            </select>
          </div>
        }
        @if (api.configured) {
          <div class="form-row">
            <div class="field">
              <label for="register-business-registration-number-7">DTI / SEC / CDA registration no.<span class="required">*</span></label>
              <input id="register-business-registration-number-7" class="input" [(ngModel)]="registrationNumber"
                     placeholder="As printed on the certificate" autocomplete="off" />
            </div>
            <div class="field">
              <label for="register-business-date-registered-8">Date registered<span class="required">*</span></label>
              <input id="register-business-date-registered-8" class="input" type="date" [(ngModel)]="dateRegistered" [max]="today" />
            </div>
          </div>
        }

        @if (error()) { <div class="field error">{{ error() }}</div> }

        <div style="display:flex; gap:10px; margin-top:8px;">
          <a routerLink="/businesses" class="btn btn-secondary" style="flex:1">Cancel</a>
          <button class="btn btn-primary" style="flex:2" [disabled]="submitting()" (click)="submit()">
            {{ submitting() ? 'Registering…' : 'Register Business' }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class RegisterBusinessPage {
  private readonly store = inject(BusinessStore);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly api = inject(CitizenApiClient);

  readonly categories = BUSINESS_CATEGORIES;
  // A getter, not a field: the barangays arrive from the API after the
  // first paint, and a field would snapshot the empty list.
  protected get barangays(): readonly string[] { return lguBarangays(); }
  readonly error = signal<string | null>(null);
  readonly submitting = signal(false);

  name = '';
  category: BusinessCategory = 'Retail';
  street = '';
  barangay = '';
  /** eBPCO only serves businesses within this LGU, so both fields are the
   *  LGU's own (GET /lgu) rather than choices: the API stores every business
   *  with its LGU's city and province whatever is sent. Getters, because the
   *  LGU arrives after the first paint. */
  get city(): string { return lguPlace().municipality; }
  get province(): string { return lguPlace().province; }
  /** Required only for a real submission — see class doc and the server's `businessShape`. */
  registrationNumber = '';
  dateRegistered = '';
  protected readonly today = manilaToday();

  async submit(): Promise<void> {
    if (!this.name || !this.street || !this.barangay) {
      this.error.set('Please complete all required fields.');
      return;
    }

    if (this.api.configured) {
      await this.submitReal();
      return;
    }

    const business = this.store.register({
      name: this.name,
      category: this.category,
      street: this.street,
      barangay: this.barangay,
      city: this.city,
      province: this.province,
    });
    // F-14: "registered" reads as registered WITH THE MUNICIPALITY. It is not.
    this.toast.success(`${business.name} saved to this demo, not registered with the Municipality.`);
    this.router.navigate(['/businesses', business.id]);
  }

  private async submitReal(): Promise<void> {
    if (!this.registrationNumber || !this.dateRegistered) {
      this.error.set('Please complete all required fields.');
      return;
    }
    // The same checks the server makes (QA TC-24, 2026-10-03: "x" was
    // accepted as a registration number). A registration cannot be dated in
    // the future either (found live 2026-09-25).
    const problem = registrationNumberProblem(this.registrationNumber) ?? registrationDateProblem(this.dateRegistered);
    if (problem) {
      this.error.set(problem);
      return;
    }
    this.submitting.set(true);
    try {
      const result = await this.store.registerReal({
        name: this.name,
        category: this.category,
        street: this.street,
        barangay: this.barangay,
        city: this.city,
        province: this.province,
        registrationNumber: this.registrationNumber.trim(),
        dateRegistered: this.dateRegistered,
      });
      if (!result.ok) {
        this.error.set(result.error);
        return;
      }
      this.toast.success(`${this.name.replace(/\s+/g, ' ').trim()} registered with the Municipality.`);
      // A same-name warning is shown, never a refusal (standards round, ED-08).
      for (const warning of result.warnings) this.toast.show(warning, 'info');
      this.router.navigate(['/businesses', result.id]);
    } finally {
      this.submitting.set(false);
    }
  }
}

