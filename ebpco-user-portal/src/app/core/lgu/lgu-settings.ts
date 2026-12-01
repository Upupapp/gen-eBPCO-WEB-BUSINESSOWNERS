import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { API_BASE_URL } from '../api/api-config';
import { setLguBarangays, setLguState } from './lgu-state';
import {
  DEFAULT_LGU_SETTINGS, LguSettingsResponse, normalise,
} from './lgu-settings.model';

export * from './lgu-settings.model';

/**
 * Who this portal is for, read from the API rather than compiled in.
 *
 * ── Why this exists ─────────────────────────────────────────────────────
 *
 * Until now the citizen portal was one municipality's: `public/logo.png` was
 * Castilla's seal, referenced literally in eleven components with alt text
 * reading "Municipality of Castilla seal", and the brand red lived as hex
 * literals in `styles.scss`. That is fine for one LGU and impossible for many,
 * because one Netlify deploy now answers every municipality's subdomain.
 *
 * The admin portal solved this already (`core/lgu/` there) and the API has
 * served the data all along — `GET /lgu` carries the name, tagline, colours,
 * seal, contact, offices, signatories, number formats and blank forms. This is
 * the citizen portal catching up to its own backend.
 *
 * ── Painted before the first screen, not after ──────────────────────────
 *
 * Loaded in an app initializer with a budget, so a citizen does not watch a red
 * portal turn blue a second after it opens. If the call is slow the portal
 * starts on the neutral default and re-skins when the answer lands — late is
 * better than blocking someone out of their own permit application.
 */
export type LguStatus = 'loading' | 'ready' | 'failed';

@Injectable({ providedIn: 'root' })
export class LguSettings {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  private readonly settings = signal<LguSettingsResponse>(DEFAULT_LGU_SETTINGS);
  readonly status = signal<LguStatus>('loading');

  readonly configured = computed(() => this.settings().configured);
  readonly systemName = computed(() => this.settings().systemName);
  readonly tagline = computed(() => this.settings().tagline);
  readonly colours = computed(() => this.settings().colours);
  readonly sealUrl = computed(() => this.settings().seal?.url ?? null);
  readonly photoUrl = computed(() => this.settings().photo?.url ?? null);
  readonly lgu = computed(() => this.settings().lgu);

  /** "Municipality of Castilla", or the system name when no LGU is set. */
  readonly officialName = computed(
    () => this.settings().lgu?.officialName ?? this.settings().systemName,
  );
  /** "Castilla, Sorsogon" — for an address line; empty when unconfigured. */
  readonly addressTail = computed(() => {
    const lgu = this.settings().lgu;
    return lgu === null ? '' : `${lgu.name}, ${lgu.province}`;
  });

  async load(): Promise<void> {
    if (this.base === null) {
      // No API configured is a deployment fault, and the portal already refuses
      // to send requests in that state. Staying on the neutral default is the
      // honest thing to show.
      this.status.set('failed');
      return;
    }
    try {
      const body = await firstValueFrom(this.http.get<unknown>(`${this.base}/lgu`));
      this.install(normalise(body));
      // A second call rather than a field on the first: the barangay list is
      // large and only the address forms need it, so it is not made part of the
      // branding payload every screen already waits on.
      void this.loadBarangays();
    } catch {
      // A branding call that fails must not stop someone applying for a permit.
      // The portal runs unbranded and says nothing about it.
      this.status.set('failed');
    }
  }

  private async loadBarangays(): Promise<void> {
    if (this.base === null) return;
    try {
      const body = await firstValueFrom(
        this.http.get<unknown>(`${this.base}/lgu/barangays`),
      );
      const list = Array.isArray(body)
        ? body.filter((entry): entry is string => typeof entry === 'string')
        : [];
      setLguBarangays(list);
    } catch {
      // The address dropdowns show no options, which is honest. Offering
      // another municipality's barangays would be worse than offering none.
    }
  }

  /** Applies a document without a round trip — used after load and in tests. */
  install(settings: LguSettingsResponse): void {
    this.settings.set(settings);
    // Also published at module level, so the plain domain constants in
    // core/domain (offices, legal copy, document helpers) can read the LGU
    // without an injector. See lgu-state.ts.
    setLguState(settings);
    this.status.set('ready');
    this.applyToPage(settings);
  }

  /**
   * Writes the LGU's colours over the stylesheet's defaults.
   *
   * `styles.scss` declares the whole palette as custom properties on `:root`,
   * which is what makes this a few lines rather than a rebuild. Setting them on
   * `documentElement` wins over `:root` because it is the same element with a
   * higher-specificity inline declaration.
   *
   * The ramp is derived with `color-mix` rather than asked for: an LGU supplies
   * three colours, not eleven, and a tint computed from their primary always
   * belongs to it in a way a separately-chosen one might not.
   */
  private applyToPage(settings: LguSettingsResponse): void {
    const root = globalThis.document?.documentElement;
    if (root === undefined) return;

    const { primary, deep, accent } = settings.colours;
    root.style.setProperty('--primary-500', primary);
    root.style.setProperty('--primary-600', deep);
    root.style.setProperty('--primary-700', deep);
    root.style.setProperty('--primary-100', `color-mix(in srgb, ${primary} 12%, #fff)`);
    root.style.setProperty('--primary-50', `color-mix(in srgb, ${primary} 6%, #fff)`);
    root.style.setProperty('--gold-500', accent);
    root.style.setProperty('--gold-600', `color-mix(in srgb, ${accent} 70%, #000)`);

    // The tab, too. A citizen with the portal open in one of fifteen tabs finds
    // it by its seal and its name, not by a generic icon.
    if (settings.lgu !== null) {
      globalThis.document.title = `${settings.systemName} — ${settings.lgu.officialName}`;
    }
    const seal = settings.seal?.url;
    if (seal !== undefined) {
      const icon = globalThis.document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
      if (icon !== null) icon.href = seal;
    }
  }
}
