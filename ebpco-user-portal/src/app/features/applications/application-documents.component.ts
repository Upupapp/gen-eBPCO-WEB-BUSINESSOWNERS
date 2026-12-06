import { Component, computed, input, output } from '@angular/core';
import { ApplicationDocumentResponse } from '../../core/api/citizen-api.models';
import {
  DocumentChain, DocumentValidity, canResubmit, documentValidity, groupDocumentChains,
  rejectionExplanation, reviewEntry, reviewLabel, securityState,
} from '../../core/api/document-chains';
import { formatDate } from '../../core/utils/manila-date';
import { plural } from '../../core/utils/format';
import { StatusPillComponent } from '../../shared/ui/status-pill.component';

/**
 * The application's documents, and the office's verdict on each.
 *
 * Takes the CONTRACT shape (`ApplicationDocumentResponse`) rather than the
 * in-memory store's, so the same component serves the demo today and
 * `GET /applications/{id}/documents` unchanged once an API host exists.
 *
 * It renders CHAINS, not rows — see document-chains.ts. The old table showed
 * label / status / uploaded, which for a rejection told a citizen that
 * something was wrong and nothing about what.
 */
@Component({
  selector: 'app-application-documents',
  imports: [StatusPillComponent],
  template: `
    @if (chains().length === 0) {
      <div class="empty-state empty-state--file">
        <span class="empty-state-title">No documents attached</span>
        <p>Documents you send with this application show here.</p>
      </div>
    } @else {
      <!-- One row per document: file icon, name over file name, status chip, actions on the right; notes under the name. -->
      <ul class="doc-list">
        @for (chain of chains(); track chain.current.id) {
          <li class="doc-row">
            <span class="doc-icon" aria-hidden="true"></span>
            <div class="doc-main">
              <div class="doc-name">{{ chain.current.label }}</div>
              <div class="doc-file" [title]="chain.current.fileName">{{ chain.current.fileName }}</div>
            </div>
            <!-- The portal's one status palette: "Not yet reviewed" is grey, never the green of done. -->
            <app-status-pill [status]="entry(chain.current.reviewStatus)" />
            <div class="doc-actions">
              <button class="btn btn-secondary btn-sm" type="button" data-action="preview" (click)="preview.emit(chain.current)">
                Preview
              </button>
              @if (canReplace(chain)) {
                <button class="btn btn-primary btn-sm" type="button" data-action="replace" (click)="replace.emit(chain.current)">
                  Replace
                </button>
              }
            </div>

            <div class="doc-extra">
            <!--
              The scanner is a DIFFERENT AXIS from the officer's verdict, so it
              is a separate line and only appears when there is something to
              say. A rejection is not a virus; a quarantine is not a verdict.
            -->
            @if (security(chain.current) === 'quarantined') {
              <p class="doc-note doc-note-danger">
                This file was held by the virus scanner and has not been reviewed. It is not a decision about your application.
              </p>
            } @else if (security(chain.current) === 'scanning') {
              <p class="doc-note">Being checked for viruses.</p>
            }

            @if (explain(chain.current); as why) {
              <p class="doc-note doc-note-danger"><strong>Why:</strong> {{ why }}</p>
            }

            <!--
              Validity is a THIRD axis, separate from the officer's verdict and
              from the scanner. An accepted document can still have expired
              since; an expiry is not a rejection, and saying so in the status
              badge would conflate a fact about the document with a decision
              about the application.
            -->
            @if (validity(chain.current); as v) {
              @switch (v.state) {
                @case ('expired') {
                  <p class="doc-note doc-note-danger">
                    <strong>This document expired on {{ formatDate(v.on) }}</strong>
                    ({{ plural(v.daysAgo, 'day') }} ago). The Municipality is
                    likely to ask for a current one.
                  </p>
                }
                @case ('expiring') {
                  <p class="doc-note">
                    Valid until {{ formatDate(v.on) }} —
                    {{ v.daysLeft === 0 ? 'the last day' : plural(v.daysLeft, 'day') + ' left' }}.
                  </p>
                }
                @case ('valid') {
                  <p class="doc-note muted">Valid until {{ formatDate(v.on) }}.</p>
                }
              }
            }

            <!--
              The pair. "What was wrong" and "what I sent instead" only make a
              rejection actionable together, so the superseded document stays
              visible WITH its reason rather than being replaced by the newer one.
            -->
            @if (chain.superseded.length) {
              <details class="doc-history">
                <summary>{{ plural(chain.superseded.length, 'earlier version') }}</summary>
                @for (old of chain.superseded; track old.id) {
                  <div class="doc-old">
                    <div class="small"><strong>{{ old.fileName }}</strong> — {{ label(old.reviewStatus) }}</div>
                    @if (explain(old); as why) {
                      <p class="doc-note doc-note-danger small"><strong>Why:</strong> {{ why }}</p>
                    }
                  </div>
                }
              </details>
            }
            </div>
          </li>
        }
      </ul>
    }
  `,
})
export class ApplicationDocumentsComponent {
  readonly documents = input.required<readonly ApplicationDocumentResponse[]>();
  /**
   * The office returned the application for revision. Its remarks may name a
   * document it did not flag ("the Valid ID is expired"), so while it is
   * returned any document not yet accepted can be replaced, as the server
   * allows; otherwise only the ones the office asked for.
   */
  readonly returned = input(false);
  /** The document the citizen wants to replace. */
  readonly replace = output<ApplicationDocumentResponse>();

  /**
   * The document the citizen wants to LOOK at (DOC-003).
   *
   * Emits the contract shape, which carries no bytes — the server's document
   * response describes a document, it is not the document. The page resolves
   * the id back to the file this build actually kept.
   */
  readonly preview = output<ApplicationDocumentResponse>();

  protected readonly chains = computed(() => groupDocumentChains(this.documents()));
  protected readonly label = reviewLabel;
  protected readonly entry = reviewEntry;
  protected readonly explain = rejectionExplanation;
  protected readonly security = securityState;
  protected readonly canReplace = (c: DocumentChain) =>
    canResubmit(c)
    || (this.returned() && c.current.supersededByDocumentId === null && c.current.reviewStatus !== 'Accepted');

  /**
   * What the document's own expiry date says today.
   *
   * The office has been sending `expiresOn` all along; nothing in this portal
   * ever compared it to anything. Returns null when there is no date, so the
   * template says nothing rather than inventing a validity the issuing office
   * never stated.
   */
  protected validity(doc: ApplicationDocumentResponse): DocumentValidity | null {
    const v = documentValidity(doc.expiresOn);
    return v.state === 'no-expiry' ? null : v;
  }

  /**
   * `null` reads "Not yet reviewed" and is grey in the shared tone map
   * (status-pill.component.ts). It must never take the green a citizen reads
   * as "this one is done"; the contract is explicit that null means nobody
   * has looked, not that nothing is wrong.
   */
  protected readonly formatDate = formatDate;
  protected readonly plural = plural;
}
