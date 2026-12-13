// Injected by check.mjs into every page with Playwright's addInitScript.
// The app itself ships no JavaScript; this file only watches what the browser does.
// It writes one entry per pageswap / pagereveal event into sessionStorage, which
// survives the navigation, so check.mjs can read both sides of a page change.
(() => {
  const KEY = '__vtlog';
  const read = () => JSON.parse(sessionStorage.getItem(KEY) || '[]');
  const write = (log) => sessionStorage.setItem(KEY, JSON.stringify(log));
  const push = (entry) => {
    const log = read();
    log.push(entry);
    write(log);
    return log.length - 1;
  };
  const patch = (i, extra) => {
    const log = read();
    Object.assign(log[i], extra);
    write(log);
  };
  const here = () => location.pathname + location.search;
  const vtAnimations = () =>
    document.getAnimations().filter((a) => a.effect && typeof a.effect.pseudoElement === 'string'
      && a.effect.pseudoElement.startsWith('::view-transition'));

  addEventListener('pageswap', (e) => {
    push({
      event: 'pageswap',
      url: here(),
      viewTransition: e.viewTransition !== null && e.viewTransition !== undefined,
      navigationType: e.activation ? e.activation.navigationType : null,
    });
  });

  addEventListener('pagereveal', (e) => {
    const vt = e.viewTransition;
    const i = push({
      event: 'pagereveal',
      url: here(),
      viewTransition: vt !== null && vt !== undefined,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
    if (!vt) return;

    vt.ready.then(
      () => {
        const anims = vtAnimations();
        const pseudos = [...new Set(anims.map((a) => a.effect.pseudoElement))];
        const group = anims.find((a) => /^::view-transition-group\(product-/.test(a.effect.pseudoElement));
        let glide = null;
        if (group) {
          const kf = group.effect.getKeyframes();
          const pick = (k) => ({ transform: k.transform ?? null, width: k.width ?? null, height: k.height ?? null });
          glide = {
            pseudo: group.effect.pseudoElement,
            keyframes: kf.length,
            from: pick(kf[0]),
            to: pick(kf[kf.length - 1]),
            duration: group.effect.getComputedTiming().duration,
          };
        }
        patch(i, { ready: true, pseudos, glide });

        // For the screenshot: hold every view-transition animation at its half-way point.
        if (sessionStorage.getItem('__pauseMid') === '1') {
          sessionStorage.removeItem('__pauseMid');
          for (const a of anims) {
            a.pause();
            a.currentTime = a.effect.getComputedTiming().duration / 2;
          }
          const g = glide ? getComputedStyle(document.documentElement, glide.pseudo) : null;
          window.__mid = g ? { width: g.width, height: g.height } : null;
          window.__paused = true;
        }
      },
      (err) => patch(i, { ready: false, readyError: err ? `${err.name}: ${err.message}` : String(err) }),
    );
    vt.finished.then(() => patch(i, { finished: true }));
  });
})();
