# aspnetcore-mvc-view-transitions-demo

A plain ASP.NET Core MVC app (a product list, a detail page and a checkout form) whose page changes animate with
one CSS rule and no JavaScript:

```css
@view-transition {
    navigation: auto;
}
```

The product image keeps one `view-transition-name` per product (`product-3`, set from Razor), so it glides
from its card on the list into the big image on the detail page. A Playwright script checks it in Chromium,
Firefox and WebKit.

Companion to the post "Animate page changes in ASP.NET Core MVC with one CSS rule, now in every major browser"
on gdhami.net.

## What it proves

`npm run check` (in `check/`) asserts each of these and exits 1 if one fails:

1. Browser support, read from the pinned `@mdn/browser-compat-data` 8.1.13 and `web-features` 3.50.0:
   `@view-transition` and its `navigation` descriptor are Chrome 126, Edge 126, Firefox 162, Safari 18.2,
   Safari on iOS 18.2, with no flag, prefix or partial support. `cross-document-view-transitions` is Baseline
   newly available since 2026-12-08 (the day Firefox 162 shipped). `view-transition-name` itself is older
   (Chrome 111, Firefox 144, Safari 18).
2. The app ships no JavaScript: none of the three pages has a `<script>` tag.
3. In each of Chromium 160, Firefox 162 and WebKit 27.2:
   - the first load of a page has no transition;
   - a click from the list to product 3 runs a view transition: `pageswap` on the list page and `pagereveal`
     on the detail page both carry a non-null `viewTransition`, and it finishes;
   - the transition has a `::view-transition-group(root)` and a `::view-transition-group(product-3)`, and the
     product group's keyframes go from the card (240x180, x = 650) to the detail image (640x480, x = 122);
   - held at 50% of its time, that group is about 561x421 in all three engines;
   - the back button animates, and the image glides back into its card;
   - a form post answered with a 302 (post-redirect-get) animates;
   - two images named `product-3` on the list page (a "Featured" card plus the grid, `/?featured=3`) cancel the
     whole transition: `pageswap` still reports one, `pagereveal` on the detail page has none;
   - with `reducedMotion: 'reduce'`, the `prefers-reduced-motion` media query turns it off on both sides;
   - with the `@view-transition` rules cut out of `site.css` (a test-only route), the same click has none;
   - the checkout page's own `<style>@view-transition { navigation: none; }</style>` stops the transition into
     it and the one when the form comes back with validation errors; with that style cut out (control), both
     animate, and the error round trip cross-fades the whole page.

## How the check knows a transition ran

`check/probe.js` is injected into every page with Playwright's `addInitScript`. It is not part of the app. It
writes each `pageswap` and `pagereveal` event to `sessionStorage` (which survives the navigation), with whether
`event.viewTransition` is null, the view-transition pseudo-elements found in `document.getAnimations()` once
`ready` resolves, and the keyframes of the product image's group.

For the mid-transition screenshots, the probe pauses every view-transition animation at half its duration
(Web Animations `pause()` and `currentTime`), the script takes the screenshot and then calls `play()`. The
default 250 ms duration is not changed.

## Run it

You need Docker and Node.js. The app runs in Microsoft's official SDK container, so no .NET SDK is needed on
the machine.

```
cd check
npm ci
npx playwright install chromium firefox webkit
npm run check
```

`npm run check` starts the app with

```
docker run -d --rm --name p88-vt-check -p 127.0.0.1:5088:8080 -e ASPNETCORE_URLS=http://+:8080 \
  -v <this folder>:/src -w /src mcr.microsoft.com/dotnet/sdk:10.0 \
  dotnet run -c Release --no-launch-profile --project src/ViewTransitionsShop
```

runs every check, and stops the container (also on failure and Ctrl+C). Another port: `PORT=5099 npm run check`.
An app you already started: `BASE_URL=http://127.0.0.1:5088 npm run check`.

Screenshots land in `check/output/` (`<engine>-mid-transition.png`, `<engine>-end.png`). Two of them are kept in
`docs/`.

Each browser is started with Playwright's `launch()`, which makes its own temporary profile folder and removes
it on `close()`; the script closes every browser in a `finally` block and on Ctrl+C.

## Versions it was run with (2026-12-13)

- `mcr.microsoft.com/dotnet/sdk:10.0`: SDK 10.0.405, ASP.NET Core and .NET runtime 10.0.16 (`dotnet --info`).
  The app targets `net10.0`, the LTS line. Nothing in it depends on the server version.
- Playwright 1.66.0: Chromium 160.0.8195.19 (the headless shell `launch()` uses by default), Firefox 162.0,
  WebKit 27.2.
- `@mdn/browser-compat-data` 8.1.13, `web-features` 3.50.0.
- Node.js 26.12.1, Docker 29.9.3, Windows 11 host.

## Things the post leaves out

- **Duplicate names are silent outside Chrome.** Chromium logs `Unexpected duplicate view-transition-name:
  product-3` to the console. Firefox and WebKit logged nothing to the page console in this run.
- **Playwright's Firefox screenshot doesn't show the transition.** With the animations held at 50% and the group
  measured at 561 px wide, `page.screenshot()` in Firefox returned the finished detail page (byte-identical to
  the screenshot after the transition). A separate try with the animations slowed down instead of paused gave
  the same picture. The Firefox proof is the numbers in the log. Chromium and WebKit screenshots show the image
  half-way (`docs/`).
- **WebKit's half-way frame looks washed out**: the old and new image cross-fade inside the group and the
  armchair looks pale at 50%. Chromium's looks solid. Cosmetic; the transition runs.
- **`page.goto()` animated in Firefox only.** A Playwright `goto()` from one detail page to another had a
  `viewTransition` in Firefox and none in Chromium or WebKit. The docs say navigations from the browser UI
  (address bar, bookmarks) don't animate for `push`/`replace`; this run doesn't tell you what real Firefox's
  address bar does.
- **Same origin only**, and no cross-origin redirect on the way (MDN, `@view-transition`). Not tested here.
- **Reloads don't animate** (MDN, Chrome docs). Not tested here.
- **Chrome skips a transition when the next page takes more than four seconds** (TimeoutError, Chrome docs).
  Not tested here.
- **`view-transition-name: match-element` doesn't work across documents**: MDN says it "can only be used for
  same-document view transitions", so an MPA needs real names, one per element, which is why Razor writes them.
- **Every named element on the old page is captured.** On the list, all six images carry a name, so each gets
  its own snapshot and fades out on its own (`::view-transition-old(product-1)` and so on); only `product-3`
  has a partner on the detail page and moves. On a very long list that's a lot of snapshots; this demo doesn't
  measure the cost.
- **`pageswap` in Safari** is marked partial in BCD: "Cross-origin navigation does not fire `pageswap`" (WebKit
  bug 306447). Same-origin navigation, which is all this demo does, fires it.
- **`blocking="render"` and `<link rel="expect">`** became Baseline the same day. This demo doesn't need them: the
  detail page is small and server-rendered, so the image is in the first frame.
- The `@view-transition` `types` descriptor (different animations per kind of navigation) is not used.
