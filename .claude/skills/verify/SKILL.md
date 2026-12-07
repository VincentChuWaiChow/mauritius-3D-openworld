---
name: verify
description: Build, serve and drive this repo's pages (explorer, classic, map) in headless Chromium to verify a change at runtime.
---

# Verify a change in this repo

## Serve the production build
```bash
npm run build
node_modules/.bin/vite preview --port 4180 --strictPort --host 127.0.0.1 &
# pages: /mauritius-3D-openworld/ (explorer), classic.html, map.html
```
Use a port other than 4173, which the browser checks below use.

## Drive a page
Playwright is pre-installed globally: run scripts with `NODE_PATH=$(npm root -g)`.
WebGL needs `chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})`.

Readiness hooks the pages set:
- explorer: `window.__MU_TEST__()` (state) and `#loading` hidden;
- map: `document.documentElement.dataset.ready==='true'`, and `dataset.painted` ('on'/'off') after the Painted style toggle.

For touch, phone and pinch, use a CDP session with `Input.dispatchTouchEvent`. Playwright's
mouse API never sends multi-touch.

## Existing browser checks (CDP scripts)
`scripts/browser-checks/check-*-browser.mjs` expect Chrome with `--remote-debugging-port`
(`CHROME_DEBUG_URL`, default :9238) and the preview at `APP_URL` (default :4173).
Start Chrome with `/opt/pw-browsers/chromium-*/chrome-linux64/chrome --headless=new
--no-sandbox --remote-debugging-port=9238 --use-angle=swiftshader --enable-unsafe-swiftshader`.

## Gotchas
- Rebuilding `dist/` while a preview serves it changes hashed file names under running
  checks. Build into another `--outDir` and serve it on another port instead.
- CDP rounds mouse coordinates to whole pixels; zoom about a fractional point drifts.
- `npm run data:verify-live` needs the network and `NODE_USE_ENV_PROXY=1` behind a proxy.
  `overpass-api.de` reset connections here, and the `maps.mail.ru` mirror returns
  intermittent 504s. The script retries network errors, 429 and 5xx up to 3 times.
