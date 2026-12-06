import { Component } from '@angular/core';
import { LguSeal } from '../../shared/ui/lgu-seal';
import { RouterLink } from '@angular/router';
import { StatusPillComponent } from '../../shared/ui/status-pill.component';
import { StatusEntry, statusEntry } from '../../core/domain/status-map';

interface ProcessStep {
  label: string;
  title: string;
  description: string;
}

// Six steps, drawn straight from the same ApplicantStatus vocabulary
// every application-tracking screen in this portal already uses
// (core/domain/status.model.ts) — this page never invents its own stage
// names, it just explains the ones an applicant will actually see.
const STEPS: ProcessStep[] = [
  {
    label: 'Draft',
    title: 'Register & start your application',
    description: 'Create your account with a photo of a valid ID, which the Municipality checks before you can submit. Choose the permit type you need, for your home or other private property, or for a business you registered. You can save your application as a draft and finish it later.',
  },
  {
    label: 'Submitted',
    title: 'Submit your application',
    description: 'Upload the required documents for your permit type and submit. Your application is logged and queued for review.',
  },
  {
    label: 'Under Review',
    title: 'Document & technical evaluation',
    description: 'Your documents are checked for completeness, then evaluated by the offices your permit needs — Zoning, Fire Safety, and/or the Office of the Building Official. A stage with nothing on your checklist to check is skipped: a Fencing Permit, for example, does not wait on Fire Safety. The Fire Safety stage checks the FSEC or FSIC you got from the BFP (fsis.e-bfp.com); it does not issue one.',
  },
  {
    label: 'Payment Verification',
    title: 'Assessment & payment',
    description: 'Once evaluation passes, you’ll receive an Order of Payment. Pay by bank transfer or onsite, then your payment is verified by the collecting office.',
  },
  {
    label: 'Approved',
    title: 'Approval & permit generation',
    description: 'With evaluation and payment complete, your application is approved and your permit or clearance is generated.',
  },
  {
    label: 'Ready for Release',
    title: 'Release',
    description: 'Your permit is ready for release. Pick it up at the issuing office, or have it delivered by courier at your own expense (you pay the courier when it arrives). You choose when you apply, and can change it until the permit is sent.',
  },
];

@Component({
  selector: 'app-how-it-works',
  imports: [RouterLink, StatusPillComponent, LguSeal],
  template: `
    <div style="min-height:100vh; display:flex; flex-direction:column;">
      <header style="display:flex; align-items:center; justify-content:space-between; padding:18px 32px; background:#fff; border-bottom:1px solid var(--border-light);">
        <a routerLink="/landing" style="display:flex; align-items:center; gap:10px; text-decoration:none; color:inherit;">
          <app-lgu-seal style="width:34px; height:34px;" />
          <strong style="font-size:16px;">eBPCO Citizen Portal</strong>
        </a>
        <div style="display:flex; gap:10px;">
          <a routerLink="/login" class="btn btn-secondary">Sign In</a>
          <a routerLink="/register" class="btn btn-primary">Register</a>
        </div>
      </header>
      <div class="accent-bar"></div>

      <section class="page" style="max-width:840px; flex:1;">
        <div class="anim-fade-rise" style="text-align:center; margin-bottom:32px;">
          <h1 style="margin-bottom:8px;">How eBPCO Works</h1>
          <p class="muted" style="font-size:16px;">
            From registration to permit release — here's what to expect at every step.
          </p>
        </div>

        <!-- A stack: its gap alone spaces the cards (the gap plus .card + .card made it 32px). -->
        <div class="stack">
          @for (step of steps; track step.label; let i = $index) {
            <div class="card anim-fade-rise" style="display:flex; gap:16px; align-items:flex-start;" [style.animation-delay]="i * 0.08 + 's'">
              <div class="hiw-step-number anim-flip-in" [style.animation-delay]="i * 0.08 + 0.1 + 's'">{{ i + 1 }}</div>
              <div style="flex:1;">
                <!-- The status a citizen will see at this step, in its own colour (they were all gold). -->
                <div style="margin-bottom:6px;"><app-status-pill [status]="pill(step.label)" /></div>
                <h3 style="margin-bottom:4px;">{{ step.title }}</h3>
                <p class="muted small" style="margin:0;">{{ step.description }}</p>
              </div>
            </div>
          }
        </div>

        <div class="callout callout-info" style="margin-top:24px;">
          <p>
            <strong>If revision is needed:</strong> your application may be sent back with remarks at the
            Document/Under Review stage — just address the requested items and resubmit. No need to start over.
          </p>
        </div>

        <div style="display:flex; gap:12px; justify-content:center; margin-top:32px; flex-wrap:wrap;">
          <a routerLink="/register" class="btn btn-primary">Get Started</a>
          <a routerLink="/login" class="btn btn-secondary">I Already Have an Account</a>
        </div>
      </section>
    </div>
  `,
})
export class HowItWorksPage {
  /** The step's status as the ONE status map labels and colours it (citizen statuses). */
  protected pill(label: string): StatusEntry {
    return statusEntry('applicantStatus', label);
  }
  readonly steps = STEPS;
}
