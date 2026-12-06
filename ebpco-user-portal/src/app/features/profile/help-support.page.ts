import { Component, inject, signal } from '@angular/core';
import {
  INQUIRY_TURNAROUND,
  MUNICIPAL_ENGINEER,
  MUNICIPAL_TREASURER,
  municipalHallAddress,
  PLANNING_AND_DEVELOPMENT,
} from '../../core/domain/lgu-contact';
import { privacyPolicyText } from '../../core/domain/legal-copy';
import { ToastService } from '../../shared/ui/toast.service';

interface Faq {
  q: string;
  a: string;
}

@Component({
  selector: 'app-help-support',
  template: `
    <div class="page page-narrow">
      <div class="page-header">
        <div>
          <h1>Help &amp; Support</h1>
          <div class="subtitle">Frequently asked questions and contact information.</div>
        </div>
      </div>

      <div class="card">
        @for (item of faqs; track item.q) {
          <div style="border-bottom:1px solid var(--border-light); padding:10px 0;">
            <div style="cursor:pointer; font-weight:600;" (click)="toggle(item.q)">{{ item.q }}</div>
            @if (open() === item.q) {
              <p class="small muted" style="margin-top:6px;">{{ item.a }}</p>
            }
          </div>
        }
      </div>

      <!--
        F-7: every value in this card comes from LGU_CONTACT, which transcribes
        bundled LGU documents and names its source. Do not add a number, address
        or mailbox here that is not in a source document — this card previously
        carried "(056) 000-0000" and "support@ebpco.gov.ph", both invented, while
        the real details sat in assets/.
      -->
      <div class="card">
        <div class="card-title">Contact</div>
        <p class="small muted" style="margin-bottom:12px;">{{ hallAddress }}</p>

        <!-- Each office's numbers as labelled facts (they were "Mobile: … Email: …" run-on lines). -->
        @for (office of offices; track office.shortName) {
          <div style="border-top:1px solid var(--border-light); padding:12px 0;">
            <div style="font-weight:600; color:var(--gray-900);">{{ office.name }}</div>
            <div class="small muted" style="margin-bottom:10px;">{{ office.handles }}</div>
            <dl class="kv kv-2">
              @if (office.mobile) {
                <div><dt>Mobile</dt><dd>{{ office.mobile }}</dd></div>
              }
              <div>
                <dt>Email</dt>
                <dd><button type="button" class="link-button" (click)="copyEmail(office.email)">{{ office.email }}</button></dd>
              </div>
            </dl>
          </div>
        }

        <p class="small muted" style="margin-top:10px;">{{ turnaround }}</p>
        <button class="btn btn-primary btn-sm" (click)="copyEmail(engineer.email)">Email the {{ engineer.shortName }}</button>
      </div>
    </div>
  `,
})
export class HelpSupportPage {
  private readonly toast = inject(ToastService);
  readonly open = signal<string | null>(null);
  protected readonly offices = [MUNICIPAL_ENGINEER, PLANNING_AND_DEVELOPMENT];
  protected readonly engineer = MUNICIPAL_ENGINEER;
  // A getter, not a field: a field would snapshot the address at
  // construction, and the LGU document arrives after the first paint.
  protected get hallAddress(): string { return municipalHallAddress(); }
  protected readonly turnaround = INQUIRY_TURNAROUND;
  // A getter: two answers name the LGU's own offices, which arrive after the first paint.
  get faqs(): Faq[] {
    const treasurer = MUNICIPAL_TREASURER.name || "Municipal Treasurer's Office";
    const hall = municipalHallAddress();
    return [
      { q: 'How do I apply for a permit?', a: 'Go to Permit Services, choose the permit type for your project, review the required documents, then start the application wizard.' },
      { q: 'How long does processing take?', a: 'Processing time varies by permit type and depends on document completeness and evaluation by the reviewing offices (the Office of the Building Official, Zoning, or Fire Safety). Your application only goes through the offices its documents need.' },
      { q: 'Where do I get the FSEC or FSIC?', a: 'From the Bureau of Fire Protection, not from the Municipality. Apply online at BFP-FSIS (fsis.e-bfp.com) or at your local BFP fire station. Upload the FSEC with your Building Permit application, or the FSIC with your Certificate of Occupancy application, and our Fire Safety officer will verify it.' },
      { q: 'Can I edit my application after submission?', a: 'Once submitted, you cannot edit an application directly, but if the reviewing office marks it "Revision Required," you can resubmit the requested documents.' },
      { q: 'What payment methods are accepted?', a: `Onsite payment at the ${treasurer} (Cashier)${hall ? `, ${hall}` : ''}. Bank transfer is not available yet — the Municipality has not published a deposit account, so do not transfer permit fees to any account you have not confirmed with the Municipality directly.` },
      { q: 'Is my data secure?', a: `${privacyPolicyText()} Your data is never shared with another citizen's account. See the Privacy Policy for the full detail, including what the Municipality has not yet published.` },
    ];
  }

  toggle(q: string): void {
    this.open.set(this.open() === q ? null : q);
  }

  /**
   * `mailto:` used to sit here — it only does anything on a machine with a
   * desktop mail client set to handle that protocol, which most citizens
   * signed in through a browser (webmail, a phone) do not have. Clicking it
   * opened a blank browser tab and nothing else happened, which reads as
   * broken rather than as "nothing to open it with". Copying the address
   * works everywhere a citizen already has an email tab of their own open.
   */
  async copyEmail(email: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(email);
      this.toast.success(`${email} copied to your clipboard.`);
    } catch {
      this.toast.error(`Could not copy automatically — the address is ${email}.`);
    }
  }
}
