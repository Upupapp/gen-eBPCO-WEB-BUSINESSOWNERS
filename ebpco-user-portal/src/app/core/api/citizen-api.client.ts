import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { API_BASE_URL, ApiNotConfiguredError, RESUBMIT_MAX_FILE_BYTES } from './api-config';
import { keepSessionOn401 } from './keep-session';
import { problemFrom } from './problem';
import { ApplicationAction } from '../domain/permit.model';
import { ApplyingAs } from '../domain/application.model';
import {
  ApplicationDocumentResponse,
  ApplicationListResponse,
  ApplicationSummary,
  BusinessListResponse,
  BusinessSummary,
  ChangeStampResponse,
  DraftPatchRequest,
  EarlierPermitListResponse,
  ErasureReceipt,
  ExportContentResult,
  ExportRequestResult,
  ExportStatusResult,
  GcashCheckoutStart,
  GcashCheckoutView,
  GcashSimulateResult,
  LimitsResponse,
  PaymentMethodOption,
  DocumentHistoryEntry,
  InstructionLetter,
  PublicPermitRecord,
  NotificationFeedResponse,
  NotificationPreferencesResponse,
  PaymentHistoryEntry,
  PermitRequirementsResponse,
  PermitTypesResponse,
  RecordClaimListResponse,
  RecordClaimRequest,
  RecordClaimResult,
  RenewalCheckResponse,
  PermitResponse,
  RequirementsChecklistResponse,
  ResubmitRequest,
  ResubmitResult,
  SubmitApplicationRequest,
  SubmitBusinessRequest,
  SubmitPaymentRequest,
  SubmitPaymentResult,
  TimelineEntryResponse,
  UpdateBusinessRequest,
  UploadDocumentRequest,
  UploadDocumentResult,
} from './citizen-api.models';
import { MeResponse, ProfileRectification, RectificationResult } from './citizen-profile';
import { VerificationRequest, VerificationResult } from '../domain/account-verification';
import { DeliveryChoiceRequest, PermitDeliveryState } from '../domain/permit-delivery';

/**
 * Client for the citizen endpoints.
 *
 * All three require a citizen bearer token and all three answer **404 for an
 * application that is not the caller's — the same 404 as one that does not
 * exist.** That is deliberate: a reference number that resolved differently
 * would confirm that a neighbour has applied. **Do not "improve" the UI by
 * distinguishing them**; rendering "you do not have access" where the server
 * said "not found" leaks exactly what the server refused to.
 */
@Injectable({ providedIn: 'root' })
export class CitizenApiClient {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  /**
   * True when a base URL has been configured.
   *
   * `=== null`, not a truthiness check: '' is a real, configured value
   * meaning same-origin (see api-config.ts), and `!!''` is false in
   * JavaScript. A truthiness check here silently treated every same-origin
   * deployment as unconfigured — caught wiring this client to a live proxy
   * for the first time, where every call fell into the "unconfigured" branch
   * despite config.js having set EBPCO_API_BASE_URL = ''.
   */
  get configured(): boolean {
    return this.baseUrl !== null;
  }

  /**
   * `GET /applications/{id}/permit`
   *
   * 404 with a `detail` of "No permit has been issued for this application yet"
   * is a THIRD meaning of that status and is not an error to hide: an applicant
   * reading their own application is entitled to know it simply is not ready.
   */
  getPermit(applicationId: string): Observable<PermitResponse> {
    return this.get<PermitResponse>(`/applications/${encodeURIComponent(applicationId)}/permit`);
  }

  /** `GET /applications/{id}/instructions` — the open Letters of Instruction; an empty array when nothing is outstanding. */
  getInstructions(applicationId: string): Observable<InstructionLetter[]> {
    return this.get<InstructionLetter[]>(`/applications/${encodeURIComponent(applicationId)}/instructions`);
  }

  /**
   * `GET /applications/{id}/delivery` (migration 070) — pick up at the office
   * or delivery by courier, where a delivery stands, and what the citizen may
   * do now (`canChange`, `canConfirmReceipt`). 404 for an application not theirs.
   */
  getDelivery(applicationId: string): Observable<PermitDeliveryState> {
    return this.get<PermitDeliveryState>(`/applications/${encodeURIComponent(applicationId)}/delivery`);
  }

  /**
   * `PUT /applications/{id}/delivery` — pick up, or delivery to this address.
   * Works on a Draft (the wizard sets it before filing). 422 with a `detail`
   * for an address the courier cannot use; 409 once the permit has left the office.
   */
  setDelivery(applicationId: string, body: DeliveryChoiceRequest): Observable<PermitDeliveryState> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .put<PermitDeliveryState>(`${this.baseUrl}/applications/${encodeURIComponent(applicationId)}/delivery`, body)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `POST /applications/{id}/delivery/received` — "I received my permit":
   * closes the delivery and the application (`lifecycleStatus: 'Completed'`).
   * 409 when it has not been sent yet, or is already closed.
   */
  confirmPermitReceived(applicationId: string): Observable<PermitDeliveryState> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<PermitDeliveryState>(`${this.baseUrl}/applications/${encodeURIComponent(applicationId)}/delivery/received`, {})
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /** `GET /public/permits/{number}` — public, no sign-in; what the permit's QR code opens. */
  verifyPermit(permitNumber: string): Observable<PublicPermitRecord> {
    return this.get<PublicPermitRecord>(`/public/permits/${encodeURIComponent(permitNumber)}`);
  }

  /**
   * `GET /applications` — the citizen's own applications, newest-updated
   * first, server-scoped by the token (never a parameter this client could
   * get wrong). `{ data, nextCursor }`, not a bare array — `nextCursor` is
   * always null today (the server has no cursor paging yet, only `limit`).
   */
  listApplications(limit?: number): Observable<ApplicationListResponse> {
    const query = limit === undefined ? '' : `?limit=${encodeURIComponent(String(limit))}`;
    return this.get<ApplicationListResponse>(`/applications${query}`);
  }

  /**
   * `GET /applications/{id}` — one application. 404 for "not yours" and for
   * "does not exist" alike, same reasoning as `getPermit`.
   */
  getApplication(applicationId: string): Observable<ApplicationSummary> {
    return this.get<ApplicationSummary>(`/applications/${encodeURIComponent(applicationId)}`);
  }

  /**
   * `GET /applications/{id}/timeline` — a bare array, the application's own
   * history in the applicant's vocabulary (no internal office/from-status).
   */
  getTimeline(applicationId: string): Observable<TimelineEntryResponse[]> {
    return this.get<TimelineEntryResponse[]>(`/applications/${encodeURIComponent(applicationId)}/timeline`);
  }

  /**
   * `GET /applications/{id}/payments` — every real payment this citizen has
   * submitted against this application, oldest first. The direct answer to
   * "did my payment go through" — the aggregate `payment.status` on
   * `ApplicationSummary` has no per-attempt detail (OR number, who verified
   * it, why one was rejected) and no way to show a rejection distinctly from
   * "never submitted".
   */
  getPayments(applicationId: string): Observable<PaymentHistoryEntry[]> {
    return this.get<PaymentHistoryEntry[]>(`/applications/${encodeURIComponent(applicationId)}/payments`);
  }

  /**
   * `GET /documents/me` — every document this citizen has ever uploaded,
   * attached or not (broadened; used to return only unattached ones).
   */
  getMyDocuments(archived = false): Observable<DocumentHistoryEntry[]> {
    // `?archived=true` (ebpco-api 062): what the citizen archived, to restore.
    return this.get<DocumentHistoryEntry[]>(archived ? '/documents/me?archived=true' : '/documents/me');
  }

  /**
   * `GET /documents/{id}/content` — a short-lived signed download URL, not
   * the bytes. Reuse-from-library spends this to fetch what a document
   * actually contains before re-uploading it against a new application:
   * there is no "attach by reference" route, only "upload fresh bytes".
   */
  getDocumentContent(documentId: string): Observable<{ url: string }> {
    return this.get<{ url: string }>(`/documents/${encodeURIComponent(documentId)}/content`)
      .pipe(map((result) => ({ url: this.absolute(result.url) })));
  }

  /**
   * `DELETE /documents/{id}` — removes the citizen's own copy from My
   * Documents. Two different things happen server-side depending on
   * whether the document is attached to an application: unattached is a
   * real deletion; attached only stops it being offered here again — it
   * stays exactly as filed. See `DocumentService.deleteMine`'s own doc
   * comment (backend repo) for the full reasoning.
   */
  deleteDocument(documentId: string): Observable<void> {
    // Archives, never deletes (ebpco-api 062): every copy of the file leaves
    // My Documents and the reuse list, and `restoreDocument` brings it back.
    return this.delete<void>(`/documents/${encodeURIComponent(documentId)}`);
  }

  /** `POST /documents/{id}/restore` — an archived file back into My Documents. */
  restoreDocument(documentId: string): Observable<void> {
    return this.post<void>(`/documents/${encodeURIComponent(documentId)}/restore`, {}, crypto.randomUUID());
  }

  /**
   * A signed URL the server minted, made fetchable from THIS page.
   *
   * The server signs a PATH — `/documents/content?key=…&sig=…` — meant to be
   * redeemed on ITS origin (`signed-url.ts`, backend). Handed to `fetch`
   * as-is, the browser resolves it against this site's origin instead. Under
   * `ng serve` the dev proxy forwards `/documents` and `/me` to the API, so
   * it worked; on the deployed site that is Netlify, which answers every
   * unknown path with index.html — so previewing an uploaded document, or
   * downloading a data export, got an HTML page back. Resolved against the
   * same base every other call uses; an empty base (same-origin gateway)
   * resolves against the page, which is what it always did.
   */
  private absolute(url: string): string {
    return new URL(url, this.baseUrl || globalThis.location.origin).toString();
  }

  /**
   * `GET /applications/{id}/requirements` — the checklist snapshot taken at
   * FILING, not the live catalogue: a filed application cannot become
   * non-compliant because the LGU later changed what it asks for.
   */
  getRequirements(applicationId: string): Observable<RequirementsChecklistResponse> {
    return this.get<RequirementsChecklistResponse>(`/applications/${encodeURIComponent(applicationId)}/requirements`)
      .pipe(map((result) => (Array.isArray(result?.requirements)
        ? { ...result, requirements: result.requirements.map(withHardCopies) }
        : result)));
  }

  /**
   * `GET /requirements/{permitType}` — the live checklist BEFORE an
   * application exists, so a document picked up in the wizard can carry a
   * real `requirementCode` from the moment it's chosen, not just after
   * filing. Same underlying catalogue the Admin Portal's own "Permit
   * Release > Permit Types" editor publishes to.
   *
   * `applicationAction`, since migration 047: Building Permit's checklist
   * now varies by New/Renewal/Amendment and the server returns nothing for
   * it without one (every other permit type ignores the param and answers
   * the same either way — see `RequirementsService.forPermitType`'s own
   * doc comment on the server).
   */
  getRequirementsForPermitType(
    permitType: string, applicationAction?: ApplicationAction, applyingAs?: ApplyingAs,
  ): Observable<PermitRequirementsResponse> {
    // `applyingAs` (migration 068): a Business application's checklist also
    // carries the optional "Authority to sign for the business" row. Left
    // out, only the rows asked of everyone come back, as before.
    const query = [
      applicationAction === undefined ? null : `applicationAction=${encodeURIComponent(applicationAction)}`,
      applyingAs === undefined ? null : `applyingAs=${encodeURIComponent(applyingAs)}`,
    ].filter((part): part is string => part !== null).join('&');
    return this.get<PermitRequirementsResponse>(
      `/requirements/${encodeURIComponent(permitType)}${query === '' ? '' : `?${query}`}`,
    ).pipe(map((result) => (Array.isArray(result?.documents)
      ? { ...result, documents: result.documents.map(withHardCopies) }
      : result)));
  }

  /**
   * `GET /payment-methods` (ebpco-api 071) — the methods the LGU accepts
   * right now, a bare array. GCash is in it only while its provider is on.
   */
  getPaymentMethods(): Observable<PaymentMethodOption[]> {
    return this.get<PaymentMethodOption[]>('/payment-methods');
  }

  /**
   * `POST /applications/{id}/payments/gcash` — opens a GCash checkout for the
   * Order of Payment in force (201). No body and no Idempotency-Key: each
   * call opens a new checkout, and an unused one simply expires after 30
   * minutes. 422/409 carry the citizen's reason in `detail`.
   */
  startGcashPayment(applicationId: string): Observable<GcashCheckoutStart> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<GcashCheckoutStart>(`${this.baseUrl}/applications/${encodeURIComponent(applicationId)}/payments/gcash`, {})
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `GET /payments/gcash/checkouts/{id}?t=` — PUBLIC, checked against the
   * link's own secret `t`. 404 for a missing checkout or a wrong secret alike.
   */
  getGcashCheckout(checkoutId: string, token: string): Observable<GcashCheckoutView> {
    return this.get<GcashCheckoutView>(
      `/payments/gcash/checkouts/${encodeURIComponent(checkoutId)}?t=${encodeURIComponent(token)}`,
    );
  }

  /**
   * `POST /payments/gcash/checkouts/{id}/simulate?t=` — PUBLIC, test mode
   * only: what the gateway would report. 'paid' lodges the payment the same
   * way a citizen payment is (Pending Verification, for the Cashier); the
   * same outcome again returns the same result (`replayed`). 409 says why
   * not (expired, already settled, the Order of Payment changed).
   */
  simulateGcashCheckout(
    checkoutId: string, token: string, outcome: 'paid' | 'failed' | 'cancelled',
  ): Observable<GcashSimulateResult> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<GcashSimulateResult>(
        `${this.baseUrl}/payments/gcash/checkouts/${encodeURIComponent(checkoutId)}/simulate?t=${encodeURIComponent(token)}`,
        { outcome },
      )
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `GET /permit-types` (migration 068) — who may apply for each active
   * permit type. Every type is open to homes and businesses unless the
   * Municipality restricted it; see `PermitTypesStore`, which reads this.
   */
  getPermitTypes(): Observable<PermitTypesResponse> {
    return this.get<PermitTypesResponse>('/permit-types');
  }

  /**
   * `GET /applications/renewal-check` — see `RenewalCheckResponse`. The
   * wizard asks before leaving step 1, so a wrong permit number is caught
   * under its own field rather than at the final submit. `permitType` is
   * omitted by the generic flow, which learns the type FROM the permit.
   */
  checkRenewalPermit(query: {
    permitNumber: string; permitType: string | null; businessId: string | null;
  }): Observable<RenewalCheckResponse> {
    const params = new URLSearchParams({ permitNumber: query.permitNumber });
    if (query.permitType !== null) params.set('permitType', query.permitType);
    if (query.businessId !== null) params.set('businessId', query.businessId);
    return this.get<RenewalCheckResponse>(`/applications/renewal-check?${params.toString()}`);
  }

  /**
   * `GET /me/earlier-permits` (migration 069) — the permits the Municipality
   * issued this citizen on paper before eBPCO, once an officer matched them to
   * the account. Never among `GET /applications`, which are filings.
   */
  listEarlierPermits(): Observable<EarlierPermitListResponse> {
    return this.get<EarlierPermitListResponse>('/me/earlier-permits');
  }

  /** `GET /me/record-claims` — this citizen's "this earlier permit is mine" requests, newest first. */
  listRecordClaims(): Observable<RecordClaimListResponse> {
    return this.get<RecordClaimListResponse>('/me/record-claims');
  }

  /**
   * `POST /me/record-claims` — 201 `{ claim }`, the same answer whether or not
   * the number is in the register (it never tells anyone which permits the
   * Municipality holds). 409 when already claimed and waiting, 429 at ten
   * waiting, 400 without the date issued or the OR number. No
   * Idempotency-Key: a resend of a waiting claim is refused 409, not doubled.
   */
  claimEarlierPermit(body: RecordClaimRequest): Observable<RecordClaimResult> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<RecordClaimResult>(`${this.baseUrl}/me/record-claims`, body)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `GET /me` — the profile the Municipality actually holds.
   *
   * Every field is nullable and null means NOT RECORDED, not blank: nobody has
   * ever been asked for an address, so a null is the absence of a question, not
   * a citizen's answer.
   */
  getMe(): Observable<MeResponse> {
    return this.get<MeResponse>('/me');
  }

  /**
   * `GET /me/changes` — the live-update check, sent every second while the
   * portal is in view (`LiveRefresh`). Its 401 never ends the session
   * (`KEEP_SESSION_ON_401`): a background check is no reason to send the
   * citizen to the sign-in page; their own next request decides that.
   */
  getChanges(): Observable<ChangeStampResponse> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .get<ChangeStampResponse>(`${this.baseUrl}/me/changes`, { context: keepSessionOn401() })
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `PATCH /me` — the citizen's right to correct what the LGU holds.
   *
   * The body is a PARTIAL and the partiality is load-bearing: absent leaves a
   * field alone, `null` clears it. See buildRectification, which is where that
   * distinction is actually made.
   *
   * The schema is `.strict()`, so an unknown field is a 400 rather than being
   * silently dropped — which is the whole point. `email` is refused (400) and
   * not merely ignored: it is the sign-in identity, so changing it is a
   * transfer of who can reach the account rather than a correction, and it
   * needs its own request/confirm flow against the new address. Do NOT put an
   * email field on this screen.
   */
  patchMe(patch: ProfileRectification): Observable<RectificationResult> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .patch<RectificationResult>(`${this.baseUrl}/me`, patch)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `PUT /me/photo` — replaces the profile photo. `contentBase64` is the
   * whole file, base64-encoded, same convention `uploadDocument` uses.
   */
  uploadPhoto(fileName: string, contentBase64: string): Observable<{ contentType: string }> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .put<{ contentType: string }>(`${this.baseUrl}/me/photo`, { fileName, contentBase64 })
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `PUT /me/verification` (migration 067) — the valid ID the Municipality
   * checks before this account can submit applications. PUT: one ID is kept,
   * and sending again replaces it (or resends one that was not accepted).
   * Same base64 convention as `uploadPhoto`. 409 once the account is already
   * verified; 400 naming the photo when it is not a usable JPEG or PNG.
   */
  submitVerification(body: VerificationRequest): Observable<VerificationResult> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .put<VerificationResult>(`${this.baseUrl}/me/verification`, body)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /** `DELETE /me/photo` — a no-op, not an error, when there was never a photo. */
  removePhoto(): Observable<void> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .delete<void>(`${this.baseUrl}/me/photo`)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `GET /me/photo` — the bytes, as a `Blob`. Not an `<img [src]>` the
   * browser fetches on its own: this route takes a bearer token, which an
   * `<img>` tag cannot attach, so the caller fetches it through here and
   * turns the result into an object URL instead (`URL.createObjectURL`).
   */
  getPhotoBlob(): Observable<Blob> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .get(`${this.baseUrl}/me/photo`, { responseType: 'blob' })
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `GET /applications/{id}/documents`
   *
   * A BARE ARRAY, not an envelope. An empty array is a true answer — "your
   * application, nothing uploaded" — and is a different fact from 404.
   */
  listDocuments(applicationId: string): Observable<ApplicationDocumentResponse[]> {
    return this.get<ApplicationDocumentResponse[]>(
      `/applications/${encodeURIComponent(applicationId)}/documents`,
    );
  }

  /**
   * `POST /applications/{id}/documents/{documentId}/resubmit`
   *
   * `idempotencyKey` is REQUIRED and is taken as an argument rather than
   * generated here, because retrying must reuse the SAME key to replay the same
   * answer instead of creating a second document — and a caller that cannot
   * hold the key cannot retry safely.
   *
   * **The file is part of the fingerprint.** The same key carrying a different
   * replacement is refused 409, so never reuse a key across files: one key per
   * (document, file) attempt, reused only for retries of that attempt.
   */
  resubmitDocument(
    applicationId: string,
    documentId: string,
    body: ResubmitRequest,
    idempotencyKey: string,
  ): Observable<ResubmitResult> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    const url =
      `${this.baseUrl}/applications/${encodeURIComponent(applicationId)}` +
      `/documents/${encodeURIComponent(documentId)}/resubmit`;
    return this.http
      .post<ResubmitResult>(url, body, { headers: { 'Idempotency-Key': idempotencyKey } })
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `POST /applications` — file a new application.
   *
   * `Idempotency-Key` is REQUIRED (same reasoning as `resubmitDocument`):
   * taken as an argument, never generated here, so a retry replays the same
   * filing instead of creating a second one. Returns the filed application in
   * the same shape `GET /applications/{id}` would — the server's own
   * `submit()` reads it back through the applicant projection rather than
   * building a partial response, so this client does not have to either.
   */
  fileApplication(body: SubmitApplicationRequest, idempotencyKey: string): Observable<ApplicationSummary> {
    return this.post<ApplicationSummary>('/applications', body, idempotencyKey);
  }

  /**
   * `PATCH /applications/{id}` — keeps editing a Draft this citizen already
   * started. Refused once the application has actually been filed; see
   * `DraftPatchRequest`'s own doc comment.
   */
  updateDraft(applicationId: string, patch: DraftPatchRequest): Observable<ApplicationSummary> {
    return this.patch<ApplicationSummary>(`/applications/${encodeURIComponent(applicationId)}`, patch);
  }

  /**
   * `POST /applications/{id}/submit` — finalizes a Draft, the resume flow's
   * last step. `Idempotency-Key` required for the same reason
   * `fileApplication`'s is: a retry after a dropped connection must not be
   * read as a second attempt to submit.
   */
  submitDraft(applicationId: string, idempotencyKey: string): Observable<ApplicationSummary> {
    return this.post<ApplicationSummary>(
      `/applications/${encodeURIComponent(applicationId)}/submit`, {}, idempotencyKey,
    );
  }

  /**
   * `POST /applications/{id}/payments` — submit proof of payment against an
   * already-issued Order of Payment. `no-order-of-payment` (422) and
   * `already settled`-type refusals (409) are surfaced via the server's own
   * `detail`, not guessed here.
   */
  submitPayment(
    applicationId: string,
    body: SubmitPaymentRequest,
    idempotencyKey: string,
  ): Observable<SubmitPaymentResult> {
    return this.post<SubmitPaymentResult>(
      `/applications/${encodeURIComponent(applicationId)}/payments`,
      body,
      idempotencyKey,
    );
  }

  /**
   * `POST /applications/{id}/resubmit` — send an application the office
   * returned for changes back to it (`Revision Required -> Under
   * Evaluation`). Refused (422) while any returned document has no
   * replacement; the refusal's detail says so in the citizen's words.
   */
  sendBackToOffice(applicationId: string, idempotencyKey: string): Observable<{ status: string; version: number }> {
    return this.post<{ status: string; version: number }>(
      `/applications/${encodeURIComponent(applicationId)}/resubmit`,
      {},
      idempotencyKey,
    );
  }

  /**
   * `POST /applications/{id}/cancel` — withdraw an application.
   *
   * Only accepted before an Order of Payment exists (E-4) — the server
   * enforces this, not this client; a refusal here surfaces the server's own
   * explanation (`ApiError.citizenMessage`) rather than a client-guessed one.
   */
  cancelApplication(
    applicationId: string,
    body: { reason?: string },
    idempotencyKey: string,
  ): Observable<{ status: string; version: number }> {
    return this.post<{ status: string; version: number }>(
      `/applications/${encodeURIComponent(applicationId)}/cancel`,
      body,
      idempotencyKey,
    );
  }

  /**
   * `GET /limits` — public, no bearer token attached even when signed in
   * (see `citizen-auth.interceptor.ts`; harmless either way, since this
   * route ignores auth entirely). The real, live ceiling — see
   * `UploadLimitsService`, which is what actually calls this.
   */
  getLimits(): Observable<LimitsResponse> {
    return this.get<LimitsResponse>('/limits');
  }

  /**
   * `GET /public/status-map` (standards round, 6 Dec 2026): the one key ->
   * label -> colour map per status family, and the choice lists. Public. An
   * API from before the round answers 404; `StatusMapService` then keeps the
   * bundled copy.
   */
  getStatusMap(): Observable<unknown> {
    return this.get<unknown>('/public/status-map');
  }

  /**
   * `POST /documents` — upload a file, optionally attached to an
   * application/requirement directly. No Idempotency-Key: unlike the
   * applicant-write routes, this one is not in `applicant-write.controller
   * .ts` and does not require one.
   */
  uploadDocument(body: UploadDocumentRequest): Observable<UploadDocumentResult> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<UploadDocumentResult>(`${this.baseUrl}/documents`, body)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `POST /me/export` — RA 10173 §18. 202, not the file: an export reads
   * everything the applicant has, which is why this returns a request id to
   * poll rather than blocking on it. Pressing the button twice returns the
   * SAME request while one is queued, not a second one.
   */
  requestExport(): Observable<ExportRequestResult> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<ExportRequestResult>(`${this.baseUrl}/me/export`, {})
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /** `GET /me/export/{requestId}` — where a request has got to. Polled by the caller, not pushed. */
  getExportStatus(requestId: string): Observable<ExportStatusResult> {
    return this.get<ExportStatusResult>(`/me/export/${encodeURIComponent(requestId)}`);
  }

  /** `GET /me/export/{requestId}/content` — a short-lived signed URL, minted fresh on each call. */
  getExportContent(requestId: string): Observable<ExportContentResult> {
    return this.get<ExportContentResult>(`/me/export/${encodeURIComponent(requestId)}/content`)
      .pipe(map((result) => ({ ...result, url: this.absolute(result.url) })));
  }

  /**
   * `DELETE /me` — RA 10173 §16(e). Not idempotency-keyed: erasing an
   * already-erased account returns the same receipt, so a replay cannot
   * cause a second erasure.
   */
  eraseAccount(): Observable<ErasureReceipt> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .delete<ErasureReceipt>(`${this.baseUrl}/me`)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /**
   * `GET /businesses` — the citizen's own businesses, `{ data }` not a bare
   * array (matching the applications list's own envelope shape).
   */
  listBusinesses(): Observable<BusinessListResponse> {
    return this.get<BusinessListResponse>('/businesses');
  }

  /**
   * `POST /businesses` — register a business. No Idempotency-Key: not in
   * `applicant-write.controller.ts`. `updateBusiness`/`deactivateBusiness`/
   * `reactivateBusiness` below are the real routes for changing or retiring
   * one afterward.
   */
  registerBusiness(body: SubmitBusinessRequest): Observable<BusinessSummary> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<BusinessSummary>(`${this.baseUrl}/businesses`, body)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /** `PATCH /businesses/:id` — corrects the owner-editable fields only; see `UpdateBusinessRequest`'s own doc comment for what that excludes and why. */
  updateBusiness(businessId: string, body: UpdateBusinessRequest): Observable<BusinessSummary> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .patch<BusinessSummary>(`${this.baseUrl}/businesses/${encodeURIComponent(businessId)}`, body)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /** `POST /businesses/:id/deactivate` — marks Inactive; the server refuses a hard delete is not offered because one is never possible once a business has any application on file (`applications.business_id` is `on delete restrict`). */
  deactivateBusiness(businessId: string): Observable<BusinessSummary> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<BusinessSummary>(`${this.baseUrl}/businesses/${encodeURIComponent(businessId)}/deactivate`, {})
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /** `POST /businesses/:id/reactivate` — reverses `deactivateBusiness`. */
  reactivateBusiness(businessId: string): Observable<BusinessSummary> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<BusinessSummary>(`${this.baseUrl}/businesses/${encodeURIComponent(businessId)}/reactivate`, {})
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /** `GET /notification-preferences` — the real, currently-saved preferences (never a client-side default). */
  getNotificationPreferences(): Observable<NotificationPreferencesResponse> {
    return this.get<NotificationPreferencesResponse>('/notification-preferences');
  }

  /**
   * `PUT /notification-preferences` — replaces the whole set. Whole-object,
   * not partial, for the same reason the server's own route is a PUT: an
   * absent category would be ambiguous between "leave alone" and "unmute",
   * and the caller always holds the full set it just showed on screen.
   */
  replaceNotificationPreferences(body: NotificationPreferencesResponse): Observable<NotificationPreferencesResponse> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .put<NotificationPreferencesResponse>(`${this.baseUrl}/notification-preferences`, body)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  /** `GET /notifications` — the citizen's own feed, newest first. */
  getNotifications(limit?: number): Observable<NotificationFeedResponse> {
    const query = limit === undefined ? '' : `?limit=${encodeURIComponent(String(limit))}`;
    return this.get<NotificationFeedResponse>(`/notifications${query}`);
  }

  /**
   * `POST /notifications/{id}/read` — no Idempotency-Key: marking an
   * already-read notification read again is naturally idempotent, nothing
   * to replay-protect.
   */
  markNotificationRead(notificationId: string): Observable<{ read: boolean }> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<{ read: boolean }>(`${this.baseUrl}/notifications/${encodeURIComponent(notificationId)}/read`, {})
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  private get<T>(path: string): Observable<T> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http.get<T>(`${this.baseUrl}${path}`).pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  private delete<T>(path: string): Observable<T> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http.delete<T>(`${this.baseUrl}${path}`).pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  private post<T>(path: string, body: unknown, idempotencyKey: string): Observable<T> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .post<T>(`${this.baseUrl}${path}`, body, { headers: { 'Idempotency-Key': idempotencyKey } })
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  private patch<T>(path: string, body: unknown): Observable<T> {
    if (this.baseUrl === null) return throwError(() => new ApiNotConfiguredError());
    return this.http
      .patch<T>(`${this.baseUrl}${path}`, body)
      .pipe(catchError((e) => throwError(() => this.toApiError(e))));
  }

  private toApiError(e: unknown) {
    if (e instanceof HttpErrorResponse) return problemFrom(e.error, e.status);
    return e;
  }
}

/**
 * A requirement row with `hardCopies`/`hardCopyNote` (ebpco-api 071) as every
 * one carries them now. An older server sent neither, which reads as 071's
 * own default: online only, no note. Anything that is not a whole number of
 * copies reads the same way rather than printing a count nobody set.
 */
function withHardCopies<T extends object>(row: T): T & { hardCopies: number; hardCopyNote: string | null } {
  const raw = row as { hardCopies?: unknown; hardCopyNote?: unknown };
  const copies = typeof raw.hardCopies === 'number' && Number.isInteger(raw.hardCopies) && raw.hardCopies > 0
    ? raw.hardCopies
    : 0;
  const note = typeof raw.hardCopyNote === 'string' && raw.hardCopyNote.trim() !== '' ? raw.hardCopyNote.trim() : null;
  return { ...row, hardCopies: copies, hardCopyNote: note };
}

/**
 * One key per (document, file) attempt. Reuse it to RETRY the same upload;
 * never reuse it for a different file — the server refuses that 409.
 */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

/**
 * An OPTIMISTIC pre-check, so a citizen is told before spending an upload on a
 * file that cannot land.
 *
 * `limit` is passed in because it echoes the server's configurable
 * `BODY_LIMIT_BYTES`, which the backend has filed as needing to be raised for
 * production. **This is not the authority — the server's 413 is**, and the
 * client handles that regardless of what this returns.
 */
export function isOverResubmitLimit(file: { size: number }, limit: number): boolean {
  return file.size > limit;
}
