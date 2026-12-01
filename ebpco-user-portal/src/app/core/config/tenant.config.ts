import { InjectionToken } from '@angular/core';

/** The header the API reads to decide which municipality a request is for. */
export const TENANT_HEADER = 'x-ebpco-tenant';

/**
 * Which municipality this citizen is applying to.
 *
 * Set by `public/config.js` from the address bar before the bundle loads. One
 * deploy serves every municipality, so nothing about the tenant can be
 * compiled in.
 *
 * It is a hint, not a credential. The API uses it for two things that are safe
 * to get wrong -- which branding to paint before sign-in, and which schema to
 * look an account up in -- and from sign-in onwards the access token carries
 * its own tenant claim, with a disagreeing header refused. Pointing this at
 * another municipality does not read that municipality's data; it fails to
 * find the account.
 *
 * Empty on localhost, on a preview URL, and on any single-tenant deployment.
 * Empty never means "pick one".
 */
export const TENANT_SLUG = new InjectionToken<string>('EBPCO_TENANT', {
  providedIn: 'root',
  factory: () => {
    const configured = (globalThis as { EBPCO_TENANT?: unknown }).EBPCO_TENANT;
    return typeof configured === 'string' ? configured : '';
  },
});
