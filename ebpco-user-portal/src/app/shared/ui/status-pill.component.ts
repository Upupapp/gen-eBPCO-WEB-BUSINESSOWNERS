import { Component, Input } from '@angular/core';
import { COLOUR_CLASS, StatusColour, StatusEntry } from '../../core/domain/status-map';

/**
 * A status pill: the label and colour come from the ONE status map
 * (GET /public/status-map, standards round 6 Dec 2026; bundled copy when the
 * call fails), so this portal, the Admin Portal and the app say and colour a
 * status the same way. The pill shows the English status name; a short plain
 * phrase may sit beside it (owner ruling EV-24).
 *
 * The portal used to keep its own word -> tone map here, with seven tones;
 * "Payment Verification" was indigo on the portal and amber in the app.
 */

/** The badge class for a map colour (styles.scss). */
export function colourBadgeClass(colour: StatusColour): string {
  return COLOUR_CLASS[colour] ?? COLOUR_CLASS.grey;
}

/** The callout class for a map colour, so a "Next step" box takes its status pill's colour. */
export function colourCalloutClass(colour: StatusColour): string {
  switch (colour) {
    case 'blue': return 'callout-info';
    case 'amber': return 'callout-warning';
    case 'green': return 'callout-success';
    case 'red': return 'callout-danger';
    default: return 'callout-neutral';
  }
}

@Component({
  selector: 'app-status-pill',
  template: `<span class="badge badge-dot" [class]="cssClass">{{ status.label }}</span>@if (phrase) {<span class="status-phrase">{{ phrase }}</span>}`,
  styles: [`
    :host { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; }
    .status-phrase { font-size: 0.8125rem; color: var(--gray-600); }
  `],
})
export class StatusPillComponent {
  @Input({ required: true }) status!: StatusEntry;
  /** A short plain phrase beside the pill ("Waiting for your payment"); none by default. */
  @Input() phrase: string | null = null;

  get cssClass(): string {
    return colourBadgeClass(this.status?.colour ?? 'grey');
  }
}
