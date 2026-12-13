// Checks the post's claims in Chromium, Firefox and WebKit (Playwright 1.66.0).
//
//   node check.mjs                 starts the app in the official .NET 10 SDK container,
//                                  runs every check, stops the container
//   BASE_URL=http://... node check.mjs   uses an app that is already running
//
// Each browser is started with Playwright's launch(), which makes its own temporary
// profile folder and removes it on close(). close() runs in a finally block and on Ctrl+C.
import { chromium, firefox, webkit } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcd from '@mdn/browser-compat-data' with { type: 'json' };
import { features } from 'web-features';

const here = dirname(fileURLToPath(import.meta.url));
const demoRoot = resolve(here, '..');
const outDir = resolve(here, 'output');
mkdirSync(outDir, { recursive: true });

const PORT = process.env.PORT || '5088';
const CONTAINER = 'p88-vt-check';
const IMAGE = 'mcr.microsoft.com/dotnet/sdk:10.0';
let base = process.env.BASE_URL;
let startedContainer = false;

const probe = readFileSync(resolve(here, 'probe.js'), 'utf8');
const results = [];
const openBrowsers = new Set();

function info(text) {
  console.log(`INFO  ${text}`);
}

function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (detail) console.log(`      ${detail}`);
}

async function waitForApp(url) {
  for (let i = 0; i < 90; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`the app did not answer at ${url}`);
}

function startContainer() {
  execFileSync('docker', ['run', '-d', '--rm', '--name', CONTAINER,
    '-p', `127.0.0.1:${PORT}:8080`, '-e', 'ASPNETCORE_URLS=http://+:8080',
    '-v', `${demoRoot}:/src`, '-w', '/src', IMAGE,
    'dotnet', 'run', '-c', 'Release', '--no-launch-profile', '--project', 'src/ViewTransitionsShop'],
  { stdio: ['ignore', 'ignore', 'inherit'] });
  startedContainer = true;
}

function stopContainer() {
  if (!startedContainer) return;
  startedContainer = false;
  try { execFileSync('docker', ['stop', CONTAINER], { stdio: 'ignore' }); } catch { /* already gone */ }
}

async function closeAll() {
  for (const b of openBrowsers) { try { await b.close(); } catch { /* already closed */ } }
  openBrowsers.clear();
}

process.on('SIGINT', async () => {
  await closeAll();
  stopContainer();
  process.exit(130);
});

const log = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('__vtlog') || '[]'));
const last = (entries, event, url) => [...entries].reverse().find((e) => e.event === event && e.url === url);

// Waits until the pagereveal entry for `url` has settled: no transition, or its
// transition finished, or its ready promise rejected.
// `since` skips the entries logged before the action, for a page that reloads itself.
async function settled(page, url, since = 0) {
  await page.waitForFunction(([u, n]) => {
    const l = JSON.parse(sessionStorage.getItem('__vtlog') || '[]').slice(n);
    const e = [...l].reverse().find((x) => x.event === 'pagereveal' && x.url === u);
    return e && (!e.viewTransition || e.finished || e.ready === false);
  }, [url, since], { timeout: 15000 });
  return (await log(page)).slice(since);
}

async function newPage(browser, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  await context.addInitScript(probe);
  const page = await context.newPage();
  const consoleLines = [];
  page.on('console', (m) => consoleLines.push(`${m.type()}: ${m.text()}`));
  return { context, page, consoleLines };
}

const groupOf = (id) => `::view-transition-group(product-${id})`;

async function runEngine(name, type) {
  const browser = await type.launch();
  openBrowsers.add(browser);
  const version = browser.version();
  console.log(`\n== ${name} ${version}`);
  try {
    // 1. List to detail, by a click on a product card.
    {
      const { context, page } = await newPage(browser);
      await page.goto(`${base}/`);
      let l = await settled(page, '/');
      check(`${name}: the first load of the list has no transition`, last(l, 'pagereveal', '/').viewTransition === false);

      await page.click('ul.grid a[href="/Products/Details/3"]');
      await page.waitForURL('**/Products/Details/3');
      l = await settled(page, '/Products/Details/3');
      const swap = last(l, 'pageswap', '/');
      const reveal = last(l, 'pagereveal', '/Products/Details/3');
      check(`${name}: list -> detail, pageswap on the list page has a viewTransition`, swap?.viewTransition === true,
        JSON.stringify(swap));
      check(`${name}: list -> detail, pagereveal on the detail page has a viewTransition`, reveal?.viewTransition === true,
        `ready=${reveal?.ready} finished=${reveal?.finished}`);
      check(`${name}: the transition has a group for the page and one for the product image`,
        reveal?.pseudos?.includes('::view-transition-group(root)') && reveal?.pseudos?.includes(groupOf(3)),
        (reveal?.pseudos || []).filter((p) => p.startsWith('::view-transition-group')).join(' '));
      const g = reveal?.glide;
      check(`${name}: the product image group moves and grows (240x180 card -> 640x480 detail image)`,
        g && g.pseudo === groupOf(3) && g.from.width === '240px' && g.from.height === '180px'
          && g.to.width === '640px' && g.to.height === '480px' && g.from.transform !== g.to.transform,
        JSON.stringify(g));

      // 2. Back to the list with the browser's back button.
      await page.goBack();
      await page.waitForURL(`${base}/`);
      l = await settled(page, '/');
      const back = last(l, 'pagereveal', '/');
      check(`${name}: back (detail -> list) animates too, and the image glides back to its card`,
        back?.viewTransition === true && back?.pseudos?.includes(groupOf(3)),
        `viewTransition=${back?.viewTransition} glide=${JSON.stringify(back?.glide)}`);

      // 3. Same click again, with every animation held at its half-way point for a screenshot.
      await page.evaluate(() => sessionStorage.setItem('__pauseMid', '1'));
      await page.click('ul.grid a[href="/Products/Details/3"]');
      await page.waitForURL('**/Products/Details/3');
      await page.waitForFunction(() => window.__paused === true, null, { timeout: 15000 });
      const mid = await page.evaluate(() => window.__mid);
      const midWidth = parseFloat(mid?.width);
      check(`${name}: held at 50% of its time, the image is between the two sizes`,
        midWidth > 240 && midWidth < 640, `::view-transition-group(product-3) is ${mid?.width} x ${mid?.height}`);
      const midShot = await page.screenshot({ path: resolve(outDir, `${name}-mid-transition.png`) });
      await page.evaluate(() => document.getAnimations().forEach((a) => a.play()));
      await settled(page, '/Products/Details/3');
      const endShot = await page.screenshot({ path: resolve(outDir, `${name}-end.png`) });
      info(`${name}: screenshots saved: check/output/${name}-mid-transition.png and ${name}-end.png; `
        + `the mid one ${midShot.equals(endShot) ? 'is IDENTICAL to the end one (this screenshot does not show the transition layer)' : 'differs from the end one'}`);

      // 3b. A navigation that does not come from the page: page.goto(), like typing the address.
      await page.goto(`${base}/Products/Details/2`);
      l = await settled(page, '/Products/Details/2');
      info(`${name}: page.goto() to another detail page (address-bar style): pagereveal viewTransition=${last(l, 'pagereveal', '/Products/Details/2')?.viewTransition}`);
      await page.goto(`${base}/Products/Details/3`);
      await settled(page, '/Products/Details/3');

      // 4. A form post that redirects (post-redirect-get) back to the list.
      const statuses = [];
      page.on('response', (r) => statuses.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`));
      await page.click('form button[type="submit"]');
      await page.waitForURL(`${base}/`);
      l = await settled(page, '/');
      const postSwap = last(l, 'pageswap', '/Products/Details/3');
      const postReveal = last(l, 'pagereveal', '/');
      check(`${name}: the form post answered 302 and the browser followed it to the list`,
        statuses.includes('POST /Products/AddToBasket/3 302') && statuses.includes('GET / 200'),
        statuses.filter((s) => !s.includes('/img/') && !s.includes('/css/')).join(', '));
      check(`${name}: the post-redirect-get animates (pageswap and pagereveal both have a viewTransition)`,
        postSwap?.viewTransition === true && postReveal?.viewTransition === true,
        `pageswap=${postSwap?.viewTransition} pagereveal=${postReveal?.viewTransition} glide=${postReveal?.glide?.pseudo ?? null}`);
      await context.close();
    }

    // 5. A duplicate name on the list page: product 3 shown twice (featured card + grid).
    {
      const { context, page, consoleLines } = await newPage(browser);
      await page.goto(`${base}/?featured=3`);
      await settled(page, '/?featured=3');
      const dupes = await page.$$eval('img', (imgs) => imgs.map((i) => i.style.viewTransitionName).filter((n) => n === 'product-3').length);
      await page.click('ul.grid a[href="/Products/Details/3"]');
      await page.waitForURL('**/Products/Details/3');
      const l = await settled(page, '/Products/Details/3');
      const swap = last(l, 'pageswap', '/?featured=3');
      const reveal = last(l, 'pagereveal', '/Products/Details/3');
      const vtConsole = consoleLines.filter((c) => /transition|duplicate/i.test(c));
      check(`${name}: duplicate name (${dupes} images named product-3 on the list) -> no transition at all on the detail page`,
        dupes === 2 && reveal?.viewTransition === false,
        `pageswap=${JSON.stringify(swap)} pagereveal=${JSON.stringify(reveal)} console=${JSON.stringify(vtConsole)}`);
      await context.close();
    }

    // 6. Reduced motion: the media query turns the rule off.
    {
      const { context, page } = await newPage(browser, { reducedMotion: 'reduce' });
      await page.goto(`${base}/`);
      await settled(page, '/');
      await page.click('ul.grid a[href="/Products/Details/3"]');
      await page.waitForURL('**/Products/Details/3');
      const l = await settled(page, '/Products/Details/3');
      const swap = last(l, 'pageswap', '/');
      const reveal = last(l, 'pagereveal', '/Products/Details/3');
      check(`${name}: reducedMotion 'reduce' -> no transition`,
        reveal?.reducedMotion === true && swap?.viewTransition === false && reveal?.viewTransition === false,
        `prefers-reduced-motion matches=${reveal?.reducedMotion} pageswap=${swap?.viewTransition} pagereveal=${reveal?.viewTransition}`);
      await context.close();
    }

    // 7. Control: the same click with the @view-transition rules cut out of site.css.
    {
      const { context, page } = await newPage(browser);
      await context.route('**/css/site.css*', async (route) => {
        const response = await route.fetch();
        const css = (await response.text())
          .replace(/@view-transition\s*\{[^}]*\}/g, '')
          .replace(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\}/g, '');
        await route.fulfill({ response, body: css });
      });
      await page.goto(`${base}/`);
      await settled(page, '/');
      const cssHasRule = await page.evaluate(() => [...document.styleSheets].some((s) => [...s.cssRules].some((r) => r.cssText.includes('@view-transition'))));
      await page.click('ul.grid a[href="/Products/Details/3"]');
      await page.waitForURL('**/Products/Details/3');
      const l = await settled(page, '/Products/Details/3');
      const reveal = last(l, 'pagereveal', '/Products/Details/3');
      check(`${name}: control, without the rule the same click has no transition`,
        cssHasRule === false && reveal?.viewTransition === false,
        `rule in the page's CSS=${cssHasRule} pagereveal=${reveal?.viewTransition}`);
      await context.close();
    }

    // 8. A busy form page that opts out with its own <style>: @view-transition { navigation: none; }.
    //    Run twice: as the app serves it, and with that <style> cut out (control).
    for (const optedOut of [true, false]) {
      const { context, page } = await newPage(browser);
      if (!optedOut) {
        await context.route('**/Basket/Checkout', async (route) => {
          const response = await route.fetch();
          const html = (await response.text()).replace(/<style>\s*@view-transition[^<]*<\/style>/, '');
          await route.fulfill({ response, body: html });
        });
      }
      const label = optedOut ? 'checkout page with navigation: none' : 'control, the same page without its opt-out';
      await page.goto(`${base}/Products/Details/3`);
      await settled(page, '/Products/Details/3');
      await page.click('header a.checkout');
      await page.waitForURL('**/Basket/Checkout');
      let l = await settled(page, '/Basket/Checkout');
      const into = last(l, 'pagereveal', '/Basket/Checkout');

      const before = (await log(page)).length;
      await page.click('.checkout-form button[type="submit"]');
      await page.waitForSelector('text=The Name field is required.');
      l = await settled(page, '/Basket/Checkout', before);
      const again = last(l, 'pagereveal', '/Basket/Checkout');
      const expected = !optedOut;
      check(`${name}: ${label}: link into it ${expected ? 'animates' : 'does not animate'}, `
        + `and the post that comes back with validation errors ${expected ? 'animates' : 'does not animate'}`,
        into?.viewTransition === expected && again?.viewTransition === expected,
        `link -> checkout: pagereveal=${into?.viewTransition}; empty form posted, errors shown: pagereveal=${again?.viewTransition}`
          + (again?.pseudos ? ` groups=${again.pseudos.filter((p) => p.startsWith('::view-transition-group')).join(' ')}` : ''));
      await context.close();
    }
  } finally {
    await browser.close();
    openBrowsers.delete(browser);
  }
}

// Browser support, from the pinned @mdn/browser-compat-data and web-features packages.
function supportCheck(path, expected) {
  const compat = path.split('.').reduce((node, key) => node[key], bcd).__compat;
  const got = {};
  let clean = true;
  for (const browser of Object.keys(expected)) {
    const s = compat.support[browser];
    const one = Array.isArray(s) ? s[0] : s;
    got[browser] = one.version_added;
    if (Array.isArray(s) || one.flags || one.prefix || one.alternative_name || one.partial_implementation) clean = false;
  }
  const same = Object.entries(expected).every(([b, v]) => got[b] === v);
  check(`BCD ${bcd.__meta.version}: ${path} is ${Object.entries(expected).map(([b, v]) => `${b} ${v}`).join(', ')}`
    + ' (no flag, no prefix, not partial)', same && clean, JSON.stringify(got));
}

function supportChecks() {
  const all = { chrome: '126', edge: '126', firefox: '162', safari: '18.2', safari_ios: '18.2' };
  supportCheck('css.at-rules.view-transition', all);
  supportCheck('css.at-rules.view-transition.navigation', all);
  supportCheck('api.PageRevealEvent.viewTransition', all);
  supportCheck('api.Window.pagereveal_event', { chrome: '123', firefox: '162', safari: '18.2' });
  supportCheck('css.properties.view-transition-name', { chrome: '111', firefox: '144', safari: '18' });
  const xdoc = features['cross-document-view-transitions'].status;
  check(`web-features: cross-document-view-transitions is Baseline newly available since 2026-12-08`,
    xdoc.baseline === 'low' && xdoc.baseline_low_date === '2026-12-08', JSON.stringify({ baseline: xdoc.baseline, since: xdoc.baseline_low_date, support: xdoc.support }));
  const pageswap = bcd.api.Window.pageswap_event.__compat.support.safari;
  info(`BCD: api.Window.pageswap_event in Safari: ${JSON.stringify(pageswap)}`);
}

try {
  supportChecks();

  if (!base) {
    base = `http://127.0.0.1:${PORT}`;
    startContainer();
  }
  await waitForApp(`${base}/`);

  // The app ships no JavaScript: neither page has a script tag.
  for (const path of ['/', '/Products/Details/3', '/Basket/Checkout']) {
    const html = await (await fetch(`${base}${path}`)).text();
    check(`GET ${path} has no <script> tag`, !/<script/i.test(html));
  }

  for (const [name, type] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    try {
      await runEngine(name, type);
    } catch (err) {
      check(`${name}: ran without an error`, false, String(err).split('\n')[0]);
    }
  }
} finally {
  await closeAll();
  stopContainer();
}

const failed = results.filter((r) => !r.ok).length;
writeFileSync(resolve(outDir, 'summary.json'), JSON.stringify(results, null, 2));
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failed ? 1 : 0);
