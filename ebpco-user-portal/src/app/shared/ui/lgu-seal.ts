import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { LguSettings } from '../../core/lgu/lgu-settings';

/**
 * The municipality's seal, wherever a seal belongs.
 *
 * Replaces the hardcoded `logo.png` image, which appeared in twelve places and was
 * always one particular municipality's — a 603 KB Castilla seal, with alt text
 * in two of those places reading "Municipality of Castilla seal". On a portal
 * where one deploy answers every municipality's subdomain, that is not a small
 * cosmetic problem: it is the wrong LGU's crest on another LGU's permit.
 *
 * ── The fallback is deliberately not a seal ─────────────────────────────
 *
 * When no seal has been uploaded, this draws a neutral civic emblem in the
 * brand colour rather than falling back to the bundled image. A generic mark
 * reads as "no seal set"; a real municipality's seal on another municipality's
 * portal reads as that municipality — and nobody looking at it would know to
 * doubt it.
 *
 * ── Alt text follows the LGU ────────────────────────────────────────────
 *
 * Named after whichever municipality is actually configured, so a screen reader
 * says the same thing a sighted reader sees. Decorative uses — a seal beside a
 * heading that already names the LGU — pass `decorative` and are hidden from
 * the accessibility tree instead, because announcing it twice is worse than not
 * at all.
 */
@Component({
  selector: 'app-lgu-seal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (src(); as url) {
      <img [src]="url" [alt]="label()" [attr.aria-hidden]="decorative() ? 'true' : null" />
    } @else {
      <svg viewBox="0 0 48 48" role="img" [attr.aria-hidden]="decorative() ? 'true' : null"
           [attr.aria-label]="decorative() ? null : label()">
        <circle cx="24" cy="24" r="22" fill="var(--primary-500, #1f4e8c)" />
        <circle cx="24" cy="24" r="18" fill="none" stroke="var(--gold-500, #ffe096)" stroke-width="1.5" />
        <path d="M24 13 L33 20 V33 H15 V20 Z" fill="none"
              stroke="var(--gold-500, #ffe096)" stroke-width="2" stroke-linejoin="round" />
        <path d="M20 33 V25 H28 V33" fill="none"
              stroke="var(--gold-500, #ffe096)" stroke-width="2" stroke-linejoin="round" />
      </svg>
    }
  `,
  styles: `
    :host { display: inline-block; line-height: 0; }
    img, svg { width: 100%; height: 100%; object-fit: contain; display: block; }
  `,
})
export class LguSeal {
  private readonly lgu = inject(LguSettings);

  /** Hides it from screen readers, for a seal beside text that already names the LGU. */
  readonly decorative = input(false, { transform: booleanAttribute });

  readonly src = computed(() => this.lgu.sealUrl());
  readonly label = computed(() => {
    const lgu = this.lgu.lgu();
    return lgu === null ? `${this.lgu.systemName()} emblem` : `${lgu.officialName} seal`;
  });
}

/** `<app-lgu-seal decorative />` with no value means true, as `disabled` does. */
function booleanAttribute(value: unknown): boolean {
  return value !== false && value !== null && value !== undefined && value !== 'false';
}
