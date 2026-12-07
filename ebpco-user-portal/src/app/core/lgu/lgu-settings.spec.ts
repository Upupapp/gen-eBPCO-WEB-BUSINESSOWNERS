import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { vi } from 'vitest';
import { API_BASE_URL } from '../api/api-config';
import { LguSettings } from './lgu-settings';
import { SAMPLE_LGU } from './lgu-settings.testing';

const BASE = 'https://api.example.gov.ph';

describe('LguSettings — seal and photo', () => {
  let lgu: LguSettings;
  let http: HttpTestingController;
  let made = 0;

  beforeEach(() => {
    made = 0;
    vi.stubGlobal('URL', Object.assign(class extends URL {}, {
      createObjectURL: () => `blob:seal-${++made}`,
      revokeObjectURL: () => undefined,
    }));
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: API_BASE_URL, useValue: BASE }],
    });
    lgu = TestBed.inject(LguSettings);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.unstubAllGlobals();
  });

  it('fetches the API path from the API host and shows it as a blob: URL (the CSP allows no other image host)', async () => {
    lgu.install({ ...SAMPLE_LGU, seal: { url: '/lgu/seal?v=3f2a' } });
    expect(lgu.sealUrl()).toBeNull();

    const request = http.expectOne(`${BASE}/lgu/seal?v=3f2a`);
    expect(request.request.responseType).toBe('blob');
    request.flush(new Blob(['png']));
    await Promise.resolve();
    await Promise.resolve();

    expect(lgu.sealUrl()).toBe('blob:seal-1');
    expect(lgu.photoUrl()).toBeNull();
  });

  it('fetches a version once, and shows no seal (not a broken image) when the fetch fails', async () => {
    lgu.install({ ...SAMPLE_LGU, seal: { url: '/lgu/seal?v=1' } });
    lgu.install({ ...SAMPLE_LGU, seal: { url: '/lgu/seal?v=1' } });
    http.expectOne(`${BASE}/lgu/seal?v=1`).flush('gone', { status: 404, statusText: 'Not Found' });
    await Promise.resolve();
    await Promise.resolve();

    expect(lgu.sealUrl()).toBeNull();
  });

  it('asks for nothing when the LGU has no seal or photo', () => {
    lgu.install(SAMPLE_LGU);
    http.expectNone(() => true);
    expect(lgu.sealUrl()).toBeNull();
  });
});
