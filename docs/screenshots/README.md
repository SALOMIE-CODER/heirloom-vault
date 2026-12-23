# Screenshots

These are HTML snapshots generated from replay fixtures by `web/scripts/screenshots.js`.

Playwright and Chromium are not installed in this CI environment. The snapshots show
the same data (from the XDR replay fixtures in `web/src/__tests__/replay.test.ts`) but
as HTML rather than PNG images.

To generate real PNG screenshots:
1. Install Playwright: `npx playwright install chromium --with-deps`
2. Run the screenshots script

## Files

| File | Viewport | State |
|------|----------|-------|
| desktop-active-vault-countdown.html | 1280×800 | Active vault with countdown |
| desktop-settled-vault.html | 1280×800 | Settled vault (all claimed) |
| phone-active-vault-countdown.html | 390×844 | Active vault — phone |
| phone-settled-vault.html | 390×844 | Settled vault — phone |

## Light and Dark

The CSS uses `@media (prefers-color-scheme: dark)` for dark mode. The HTML snapshots
include both colour schemes via the stylesheet; the actual rendering depends on the
viewer's system preference.
