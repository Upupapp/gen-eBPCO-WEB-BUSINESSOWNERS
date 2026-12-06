import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withInMemoryScrolling } from '@angular/router';

import { routes } from './app.routes';
import { citizenAuthInterceptor } from './core/api/citizen-auth.interceptor';
import { AuthService } from './core/session/auth.service';
import { LguSettings } from './core/lgu/lgu-settings';
import { UploadLimitsService } from './core/api/upload-limits.service';
import { StatusMapService } from './core/api/status-map.service';
import { NavigationHistory } from './core/utils/navigation-history';
import { LiveRefresh } from './core/utils/live-refresh';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // A new screen opens at its top, not at however far down the last one was
    // scrolled; Back returns to where the citizen was. A link with a fragment
    // (Profile's #account-verification, from the verification banners) opens
    // at that section instead.
    provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' })),
    // API_BASE_URL is read at runtime from public/config.js (see
    // api-config.ts) — '' in local dev and production alike, meaning
    // same-origin, forwarded by proxy.conf.json in dev and by the host
    // platform's redirect rules in production. Null only when config.js
    // never ran at all, which CitizenApiClient/CitizenIdentityApi refuse to
    // silently paper over.
    provideHttpClient(withInterceptors([citizenAuthInterceptor])),
    // Blocks the router's first navigation until a surviving token (if any)
    // has been checked against the server — see AuthService.restore()'s own
    // doc comment for why this can't just happen lazily in the guard.
    provideAppInitializer(() => inject(AuthService).restore()),
    // Which municipality this is, and what it looks like. Fire-and-forget on
    // purpose: a slow branding call must not stand between a citizen and their
    // permit application. The portal opens on the neutral default and re-skins
    // when the answer lands — a brief unbranded moment is a far smaller cost
    // than a blocked first navigation.
    provideAppInitializer(() => void inject(LguSettings).load()),
    // Fire-and-forget, unlike the initializer above: a few seconds on the
    // old 750,000-byte default costs nothing (the server's own 413 still
    // governs regardless) — see UploadLimitsService's doc comment.
    provideAppInitializer(() => void inject(UploadLimitsService).refresh()),
    // The one status map (standards round): bundled copy until the server's arrives.
    provideAppInitializer(() => void inject(StatusMapService).load()),
    // From the first navigation on, so a Back link knows the screen before.
    provideAppInitializer(() => {
      inject(NavigationHistory);
    }),
    // Statuses and notifications stay current while the portal is open: on
    // every page opened (QA TC-20), and within a second of any change while
    // the tab is in view (live updates, 15 Nov 2026).
    provideAppInitializer(() => {
      inject(LiveRefresh).start();
    }),
  ],
};
