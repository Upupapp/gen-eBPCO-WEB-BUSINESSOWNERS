#!/usr/bin/env node
/**
 * Accessibility gate: axe-core against the REAL rendered DOM of the built app.
 *
 * The other four gates read source. This one is the only check that sees what a
 * browser actually produces, and it is the one that would have caught the
 * portal's worst accessibility defect on its own: 50 form controls, 49 visible
 * <label> elements, and ZERO `for` attributes - a screen reader announced "edit
 * text, blank" for the whole registration form. The screen looked correct, so no
 * amount of reading found it; axe found it in seconds.
 *
 * TWO THINGS THIS SCRIPT DOES DELIBERATELY.
 *
 * It SETTLES ANIMATIONS before scanning. axe samples computed colour, so an
 * element mid-fade reads as a contrast failure. Scanning this app un-settled
 * reported 13 contrast violations of which only 6 were real - the landing CTA
 * came back at 1.08:1 while being perfectly legible. A gate that cries wolf gets
 * switched off, so the stylesheet injected below forces every animation and
 * transition to its end state first.
 *
 * It FAILS CLOSED when the browser is missing. A gate that silently skips reads
 * exactly like a gate that passed. If Chromium is not installed this exits
 * non-zero and tells you the one command to fix it.
 *
 * Run: npm run check:a11y   (needs `npm run build` first - it scans dist/)
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const ROOT = 'dist/ebpco-user-portal/browser';
const PORT = 4399;

if (!existsSync(ROOT)) {
  console.error(`✘ a11y check: ${ROOT} does not exist — run \`npm run build\` first.`);
  process.exit(2);
}

let chromium, webkit, AxeBuilder;
try {
  ({ chromium, webkit } = await import('playwright'));
  AxeBuilder = (await import('@axe-core/playwright')).default;
} catch (e) {
  console.error('✘ a11y check: playwright / @axe-core/playwright not installed.');
  console.error('   npm install    then    npx playwright install chromium webkit');
  process.exit(2);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
                '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png',
                '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.pdf': 'application/pdf' };

const server = createServer(async (req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let file = join(ROOT, normalize(url).replace(/^(\.\.[/\\])+/, ''));
  // SPA fallback, mirroring netlify.toml's /* -> /index.html
  if (!existsSync(file) || !extname(file)) file = join(ROOT, 'index.html');
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${PORT}`;

const SETTLE = `*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;
                transition-duration:0s!important;animation-fill-mode:forwards!important}`;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/**
 * Three profiles, not one (FE tasks 18 and 19).
 *
 * The gate used to scan Chromium at 1280x900 only. The drawer, the 44px touch
 * targets and the scrollable table cards exist ONLY below 1024px, so it never
 * saw the state most citizens will be in. And every iOS defect found in this
 * portal - focus zoom under 16px, native <select> ignoring author height, the
 * short landscape viewport - was invisible to Chromium by construction.
 *
 * 390x844 is an iPhone 14/15 in portrait, the commonest phone viewport here.
 */
const PROFILES = [
  { name: 'Chromium 1280x900', engine: 'chromium', viewport: { width: 1280, height: 900 } },
  { name: 'Chromium 390x844',  engine: 'chromium', viewport: { width: 390, height: 844 } },
  { name: 'WebKit 390x844',    engine: 'webkit',   viewport: { width: 390, height: 844 } },
];

let failures = 0, scanned = 0;

for (const profile of PROFILES) {
  const isMobile = profile.viewport.width < 1024;
  console.log(`\n▸ ${profile.name}`);

  let browser;
  try {
    browser = profile.engine === 'webkit'
      ? await webkit.launch()
      : await chromium.launch({ args: ['--no-sandbox'] });
  } catch (e) {
    console.error(`✘ a11y check: ${profile.engine} is not installed for Playwright.`);
    console.error(`   npx playwright install ${profile.engine}`);
    await new Promise((r) => server.close(r));
    process.exit(2);
  }

  const page = await (await browser.newContext({ viewport: profile.viewport })).newPage();

  async function scan(label) {
    await page.addStyleTag({ content: SETTLE });
    await page.waitForTimeout(500);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    scanned++;
    if (violations.length) {
      failures += violations.length;
      console.error(`\n  ✘ ${label}`);
      for (const v of violations) {
        console.error(`      [${v.impact}] ${v.id} x${v.nodes.length} — ${v.help}`);
        console.error(`        ${v.nodes[0]?.html?.replace(/\s+/g, ' ').slice(0, 110)}`);
      }
    } else {
      console.log(`  ✔ ${label}`);
    }
  }

  /**
   * Below 1024px the nav links live behind the off-canvas drawer. Clicking a
   * link without opening it first does not merely fail - Playwright would wait
   * on a hidden element and time out, and the whole mobile pass would read as
   * a broken gate rather than an untested one.
   */
  async function openDrawerIfNeeded() {
    if (!isMobile) return;
    const toggle = page.locator('.ds-nav-toggle');
    if (await toggle.isVisible() && (await toggle.getAttribute('aria-expanded')) !== 'true') {
      await toggle.click();
      await page.waitForTimeout(350);
    }
  }

  for (const [path, label] of [['/landing', 'landing'], ['/login', 'login'], ['/register', 'register'],
                               ['/verify/ZLC-2026-0231', 'verify'], ['/how-it-works', 'how-it-works'],
                               ['/privacy', 'privacy'], ['/terms', 'terms'], ['/not-found', '404']]) {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await scan(label);
  }

  // Signed-in screens. The session is in-memory, so every hop after sign-in must
  // be an in-app click - a page load logs straight back out.
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await page.locator('input').first().fill('juan.delacruz@example.com');
  await page.locator('input[type=password]').first().fill('Password1');
  await page.locator('button:has-text("Sign In")').first().click();
  await page.waitForURL('**/dashboard', { timeout: 15000 });
  await scan('dashboard');

  // The open drawer is a screen state of its own, and one the desktop pass
  // cannot reach: it is the whole navigation, over a dimmed page, with focus
  // and contrast rules of its own.
  if (isMobile) {
    await openDrawerIfNeeded();
    await scan('navigation drawer (open)');
  }

  for (const [link, label] of [['Permit Services', 'permit catalogue'], ['My Applications', 'my applications'],
                               ['My Documents', 'my documents'], ['Payments', 'payments'],
                               ['Notifications', 'notifications'], ['Profile', 'profile'],
                               ['Help & Support', 'help & support']]) {
    await openDrawerIfNeeded();
    await page.locator(`a:has-text("${link}")`).first().click();
    await page.waitForTimeout(600);
    await scan(label);

    // The document preview (DOC-003) is a modal over My Documents — a screen
    // state with its own dialog semantics and focus behaviour, reachable from
    // nowhere else in this sweep.
    if (label === 'my documents') {
      const previewBtn = page.locator('button:has-text("Preview")').first();
      if (await previewBtn.count() > 0) {
        await previewBtn.click();
        await page.waitForTimeout(500);
        await scan('document preview (dialog)');
        await page.locator('button[aria-label="Close preview"]').first().click();
        await page.waitForTimeout(300);
      }
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Screens BEHIND a journey. F-28 is why these are here: twenty-two unnamed
  // file pickers sat in the wizard and this sweep reported the portal clean,
  // because it never went to /permits/apply. A screen a sweep does not visit is
  // UNMEASURED, not clean — and the wizard is where a citizen does the most
  // consequential work in the whole portal.
  //
  // These deliberately FAIL rather than skip when a control cannot be found.
  // A silently skipped screen reads exactly like a clean one, which is the
  // defect this whole section exists to correct.
  // ─────────────────────────────────────────────────────────────────────────
  async function must(label, fn) {
    try {
      await fn();
    } catch (e) {
      failures++;
      console.error(`\n  ✘ ${label} — could not be reached: ${String(e).split('\n')[0]}`);
      console.error('      An unreachable screen is UNMEASURED, not clean.');
      return false;
    }
    return true;
  }

  // Register a business — a long form, and the screen the original F-20 defect
  // lived on.
  await openDrawerIfNeeded();
  if (await must('businesses', async () => {
    await page.locator('a:has-text("My Businesses"), a:has-text("Businesses")').first().click();
    await page.waitForTimeout(600);
  })) {
    await scan('my businesses');
    if (await must('register business', async () => {
      await page.locator('a:has-text("Register")').first().click();
      await page.waitForURL(/businesses\/register/, { timeout: 15000 });
      await page.waitForTimeout(500);
    })) await scan('register business');
  }

  // The application wizard, step by step. Each step is its own screen.
  if (await must('wizard step 1', async () => {
    await openDrawerIfNeeded();
    await page.locator('a:has-text("Permit Services")').first().click();
    await page.waitForTimeout(600);
    await page.locator('a:has-text("Start Application")').first().click();
    await page.waitForURL(/permits\/apply/, { timeout: 15000 });
    await page.waitForTimeout(500);
  })) {
    await scan('wizard step 1 (business & type)');

    if (await must('wizard step 2', async () => {
      await page.locator('#application-wizard-business-1').selectOption({ index: 1 });
      await page.locator('button:has-text("Continue")').first().click();
      await page.waitForTimeout(400);
    })) await scan('wizard step 2 (project details)');

    if (await must('wizard step 3', async () => {
      await page.locator('#application-wizard-site-barangay').selectOption('Poblacion');
      await page.locator('#application-wizard-project-business-address-3').fill('12 Rizal Street');
      await page.locator('#application-wizard-scope-of-work-4').fill('Two-storey residential.');
      await page.locator('button:has-text("Continue")').first().click();
      await page.waitForTimeout(400);
    })) await scan('wizard step 3 (documents — F-28 lived here)');

    if (await must('wizard step 4', async () => {
      const inputs = page.locator('input[type=file]');
      const n = await inputs.count();
      if (n === 0) throw new Error('no document slots rendered');
      for (let i = 0; i < n; i++) {
        await inputs.nth(i).setInputFiles({
          name: `a11y-${i}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4'),
        });
      }
      await page.locator('button:has-text("Continue")').first().click();
      await page.waitForTimeout(400);
    })) await scan('wizard step 4 (review & declarations)');
  }

  // An application in flight, its permit document, and the payment screens.
  if (await must('application details', async () => {
    await openDrawerIfNeeded();
    await page.locator('a:has-text("My Applications")').first().click();
    await page.waitForTimeout(600);
    await page.locator('tbody a, .card a').first().click();
    await page.waitForURL(/applications\//, { timeout: 15000 });
    await page.waitForTimeout(500);
  })) await scan('application details');

  if (await must('payment receipt', async () => {
    await openDrawerIfNeeded();
    await page.locator('a:has-text("Payments")').first().click();
    await page.waitForTimeout(600);
    const receipt = page.locator('a:has-text("View Receipt")').first();
    if (await receipt.count() === 0) throw new Error('no settled payment to show a receipt for');
    await receipt.click();
    await page.waitForURL(/receipt/, { timeout: 15000 });
    await page.waitForTimeout(500);
  })) await scan('payment receipt');

  await browser.close();
}

await new Promise((r) => server.close(r));

if (failures) {
  console.error(`\n✘ accessibility check FAILED — ${failures} violation type(s) across ${scanned} screens\n`);
  process.exit(1);
}
console.log(`\n✔ no WCAG 2.0/2.1 A or AA violations across ${scanned} screens ` +
            `(${PROFILES.length} profiles: ${PROFILES.map((p) => p.name).join(', ')})`);
