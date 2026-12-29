# Breakwater — shared workstation rules

Multiple AI agent sessions work on this game on this PC at the same time.

## Browser use (strict)
- Never launch the user's real/default browser or attach to an existing non-headless browser window. The user's browser is off-limits; it causes visible windows and PC lag.
- For in-game visual checks spawn a dedicated headless instance instead:
  `"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new --remote-debugging-port=<own port> --user-data-dir=%TEMP%\bwcdp-<port>`
- Keep at most ONE such headless instance alive per session; close it (`Browser.close`) when the capture batch ends.
- Do not kill `msedge.exe` processes you did not start. Other sessions run their own headless instances; only kill processes whose command line contains `bwcdp` AND `headless` AND your own profile directory.

## Ports (already in use by other sessions — do not hijack)
- Dev servers seen: 5173, 5188, 5199, 5211, 5288. CDP ports seen: 9333.
- Pick a port for a headless browser only after checking it answers nothing on `/json/version`; if a live `/json/list` doesn't contain YOUR tab URL, it belongs to another session — move on.

## File edits
- Editing files under `src/` triggers Vite HMR/full reloads in every browser session pointed at a dev server, which destroys their in-flight probes. Batch edits, save quickly, and prefer serving a static build (tools/shots/dist) on your own port for long capture runs.

## Performance
- The PC struggles with more than one WebGL-heavy browser at a time. Reuse a static dev-mode build (`NODE_ENV=development npx vite build --mode development --outDir tools/shots/dist --emptyOutDir`) served by `tools/shots/serve.mjs` instead of spinning extra dev servers.
