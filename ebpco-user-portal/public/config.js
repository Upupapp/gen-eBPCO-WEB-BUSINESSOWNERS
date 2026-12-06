/**
 * Runtime configuration for the eBPCO Citizen Portal.
 *
 * GENERATED at build time by scripts/write-runtime-config.mjs, from
 * EBPCO_API_BASE_URL in the build environment — do not hand-edit this file;
 * edit that variable (in Netlify's UI, or wherever this build actually
 * runs) and rebuild instead. Empty means the variable was not set, which is
 * a real, honestly-degraded state (see the script's own doc comment), not a
 * mistake.
 *
 * Loaded from index.html BEFORE the application bundle, so
 * `API_BASE_URL`'s factory (core/api/api-config.ts) sees this value when it
 * first resolves. `CitizenApiClient` treats '' as "not configured" and
 * refuses to send a request rather than guessing — see the
 * ApiNotConfiguredError doc comment in api-config.ts.
 */
globalThis.EBPCO_API_BASE_URL = "";

/**
 * Which municipality this citizen is applying to, worked out from the address
 * bar.
 *
 * One deploy serves every municipality — the same `dist/` answers
 * sanjose.ebpco.ph and riverside.ebpco.ph — so this is the only place the tenant
 * can come from. It reaches the API as a header, which the API treats as a
 * hint for two safe things: which branding to paint before sign-in, and which
 * schema to look an account up in. From sign-in onwards the access token
 * carries its own tenant claim and a disagreeing header is refused.
 *
 * Empty on localhost, on a preview URL, and on a single-tenant deployment. The
 * portal then sends no header and the API behaves as it always did.
 */
(function () {
  var ROOT = "";
  var slug = '';
  try {
    var host = String(globalThis.location && globalThis.location.hostname || '').toLowerCase();
    if (ROOT !== '' && host !== ROOT && host.length > ROOT.length + 1
        && host.slice(-(ROOT.length + 1)) === '.' + ROOT) {
      var label = host.slice(0, host.length - ROOT.length - 1);
      // Exactly one label: "a.b.ebpco.ph" names no municipality.
      if (label.indexOf('.') === -1 && /^[a-z][a-z0-9-]{1,38}[a-z0-9]$/.test(label)) {
        slug = label;
      }
    }
  } catch (error) {
    slug = '';
  }
  globalThis.EBPCO_TENANT = slug;
})();
