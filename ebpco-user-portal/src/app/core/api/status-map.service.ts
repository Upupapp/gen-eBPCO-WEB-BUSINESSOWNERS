import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CitizenApiClient } from './citizen-api.client';
import { parseStatusMap, useStatusMap } from '../domain/status-map';

/**
 * Loads the ONE status map from GET /public/status-map (standards round,
 * 6 Dec 2026) once at start-up. Until it answers, and whenever it fails (an
 * API from before the standards round answers 404), the bundled copy in
 * status-map.ts stays in use and nothing on screen breaks.
 *
 * Whether it answered is also how this portal knows the API is the new one:
 * only then does it send the fields an older API's `.strict()` shapes refuse
 * (`suffix`, `siteBarangay`/`siteStreet`, `bankReference`). See `newApi()`.
 */
@Injectable({ providedIn: 'root' })
export class StatusMapService {
  private readonly api = inject(CitizenApiClient);

  private readonly _fromServer = signal(false);
  /** True once the server's own map is in use. */
  readonly fromServer = this._fromServer.asReadonly();

  private loading: Promise<boolean> | null = null;

  /** Starts the one load (again after a failure); resolves to whether the server's map is in use. */
  load(): Promise<boolean> {
    if (this._fromServer()) return Promise.resolve(true);
    if (!this.loading) {
      this.loading = this.fetch().finally(() => {
        if (!this._fromServer()) this.loading = null;
      });
    }
    return this.loading;
  }

  /**
   * Whether the API takes the standards-round fields. Waits for the load
   * (a write is never decided on a guess) and retries one that failed, so a
   * network blip at start-up does not hold the new fields back all session.
   */
  newApi(): Promise<boolean> {
    return this.load();
  }

  private async fetch(): Promise<boolean> {
    if (!this.api.configured) return false;
    try {
      const map = parseStatusMap(await firstValueFrom(this.api.getStatusMap()));
      if (!map) return false;
      useStatusMap(map);
      this._fromServer.set(true);
      return true;
    } catch {
      // Keep the bundled copy (status-map.ts).
      return false;
    }
  }
}
