import { Component, computed, input } from '@angular/core';
import { PermitRelease } from '../../core/api/citizen-api.models';
import { MUNICIPAL_ENGINEER, municipalHallAddress } from '../../core/domain/lgu-contact';
import { formatDate } from '../../core/utils/manila-date';

/**
 * The permit number, and whether it can be collected.
 *
 * The backend's note on why this endpoint exists: *"Before this, a citizen who
 * filed, paid and was approved had no way to learn their permit number."* This
 * portal was the same — `permitReleaseStatus` has existed in the model, with
 * the same three values the contract uses, and was **rendered nowhere**.
 *
 * FOUR STATES, and `null` is one of them. The contract is explicit that
 * `release` is *"ALWAYS PRESENT, and null until an officer has prepared the
 * release. Null is a fact to render — not an absent key."* So null is not
 * "no data": it means nobody has arranged collection yet, which is a different
 * fact from an officer having looked and said Not Ready.
 *
 * None of the four may read as collectable except 'Ready for Release'.
 */
@Component({
  selector: 'app-permit-release',
  styles: [`
    :host { display: block; }
    .claim-rows { margin-top: 16px; }
    .claim-rows ul { margin: 0; padding-left: 18px; }
  `],
  template: `
    <div class="card">
      <div class="card-title">Your permit</div>

      <!-- Until the permit and the delivery are read, nothing true can be said
           yet: "No permit has been issued" flashed for a second on every issued
           permit while they loaded (demo recording, 3 Nov 2026). -->
      @if (loading()) {
        <p class="muted small" id="permit-checking">Checking your permit…</p>
      } @else {
        @if (permitNumber()) {
          <div class="permit-number">{{ permitNumber() }}</div>
          @if (issuedDate()) { <div class="small muted">Issued {{ issuedDate() }}</div> }
        } @else {
          <p class="muted small">No permit has been issued for this application yet.</p>
        }

        <div class="callout release-state" [class]="toneClass()">
          <strong class="callout-title">{{ headline() }}</strong>
          <p>{{ detail() }}</p>
        </div>

        <!-- A delivery (migration 070) has nothing to collect, so no Where/When/Bring. -->
        @if (!byCourier() && release(); as r) {
          @if (r.status === 'Ready for Release') {
            <dl class="kv claim-rows">
              <div class="kv-wide"><dt>Where</dt><dd>{{ r.claimLocation || ('The ' + engineer.name + ', ' + hallAddress) }}</dd></div>
              @if (r.officeHours) {
                <div class="kv-wide"><dt>When</dt><dd>{{ r.officeHours }}</dd></div>
              }
              <div class="kv-wide">
                <dt>Bring</dt>
                <dd>
                  @if ((r.bringWithYou ?? []).length > 0) {
                    <ul>
                      @for (item of r.bringWithYou; track item) { <li>{{ item }}</li> }
                    </ul>
                  } @else {
                    A valid ID{{ r.method === 'Authorized Representative' ? ' and a letter of authorisation' : '' }}
                  }
                </dd>
              </div>
            </dl>
          }
        }
      }
      <!-- The page's own facts and actions for an issued permit (validity, Preview permit). -->
      <ng-content />
    </div>
  `,
})
export class PermitReleaseComponent {
  readonly permitNumber = input<string | null>(null);
  readonly issuedDate = input<string | null>(null);
  /** The contract's `release`: null is a state, not a missing value. */
  readonly release = input<PermitRelease | null>(null);
  /**
   * The citizen asked for delivery by courier and it has not come back
   * (migration 070). The release record the office keeps then says where the
   * parcel went, not where to collect it: this card says "Delivery by
   * courier" (and "Delivered by courier" once it was) instead of
   * Where/When/Bring, and never "Ready to collect".
   * After a return the claim instructions apply again, so this is false.
   */
  readonly byCourier = input<boolean>(false);
  /** The permit, or how it reaches the citizen, is still being read. */
  readonly loading = input<boolean>(false);

  protected readonly engineer = MUNICIPAL_ENGINEER;
  // A getter, not a field: a field would snapshot the address at
  // construction, and the LGU document arrives after the first paint.
  protected get hallAddress(): string { return municipalHallAddress(); }

  protected readonly headline = computed(() => {
    const r = this.release();
    // "Delivered" only once it was; before that it is how it will come (the
    // past tense read as already delivered on a just-submitted application).
    if (this.byCourier()) return r?.status === 'Released' ? 'Delivered by courier' : 'Delivery by courier';
    if (!r) return 'Not yet ready to collect';
    switch (r.status) {
      case 'Ready for Release': return 'Ready to collect';
      case 'Released': return 'Collected';
      default: return 'Not yet ready to collect';
    }
  });

  protected readonly detail = computed(() => {
    const r = this.release();
    if (this.byCourier()) {
      if (r?.status === 'Released') return r.releasedAt ? `Delivered on ${formatDate(r.releasedAt)}.` : 'This permit has been delivered.';
      return 'Nothing to collect at the office: it comes to the address you gave.';
    }
    // null and 'Not Ready' both mean "not yet", but they are different facts:
    // null is nobody has arranged it, 'Not Ready' is an officer saying so.
    // Neither may read as collectable.
    if (!r) return 'The Municipality has not arranged collection for this permit yet.';
    switch (r.status) {
      case 'Ready for Release':
        return r.method === 'Authorized Representative'
          ? 'An authorised representative may collect this on your behalf.'
          : 'Collect this in person.';
      case 'Released':
        return r.releasedAt
          ? `Released on ${formatDate(r.releasedAt)}.`
          : 'This permit has been released.';
      default:
        return 'The office has not finished preparing this permit for collection.';
    }
  });

  /**
   * The state line's callout tone. `release-ready` marks the one collectable
   * state and nothing else: violet while it travels by courier, green when it
   * can be collected or has been, grey while it is not ready yet.
   */
  protected readonly toneClass = computed(() => {
    const status = this.release()?.status;
    if (this.byCourier()) return status === 'Released' ? 'release-waiting callout-success' : 'release-waiting callout-violet';
    if (status === 'Ready for Release') return 'release-ready callout-success';
    if (status === 'Released') return 'release-waiting callout-success';
    return 'release-waiting callout-neutral';
  });
}
