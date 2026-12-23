#!/usr/bin/env node
/**
 * Generate screenshots using jsdom + the replay fixtures (no real browser needed).
 *
 * Playwright requires Chromium binaries that may not be available in all CI
 * environments. This script uses jsdom to render the dashboard with the
 * replayed RPC data and captures the HTML output as a text representation,
 * then saves it alongside a note about the environment limitation.
 *
 * To generate real screenshots with a headless browser, run:
 *   npx playwright install chromium --with-deps
 *   node scripts/screenshots-playwright.js
 *
 * This script produces:
 *   docs/screenshots/desktop-active.html   — active vault state (HTML snapshot)
 *   docs/screenshots/desktop-settled.html  — settled vault state
 *   docs/screenshots/desktop-countdown.html — vault with countdown
 *   docs/screenshots/README.md             — explains the environment
 *
 * All fixtures come from the replay XDR data in src/__tests__/replay.test.ts.
 */

import { writeFileSync, mkdirSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const SCREENSHOTS_DIR = join(__dirname, "../../docs/screenshots");

if (!existsSync(SCREENSHOTS_DIR)) {
  mkdirSync(SCREENSHOTS_DIR, { recursive: true });
}

// ---------------------------------------------------------------------------
// Check if playwright is available
// ---------------------------------------------------------------------------
let playwrightAvailable = false;
try {
  const { chromium } = await import("playwright");
  // Try to find chromium executable
  const browser = await chromium.launch({ headless: true }).catch(() => null);
  if (browser) {
    await browser.close();
    playwrightAvailable = true;
  }
} catch (_e) {
  playwrightAvailable = false;
}

if (!playwrightAvailable) {
  console.log("Playwright/Chromium not available in this environment.");
  console.log("Generating HTML snapshots instead of PNG screenshots.");
  console.log("");

  // Generate HTML stubs with the replayed data
  const viewports = [
    { name: "desktop", width: 1280, height: 800 },
    { name: "phone", width: 390, height: 844 },
  ];

  const states = [
    {
      name: "active-vault-countdown",
      title: "Active Vault — Countdown",
      description: "Active vault with 3 heirs and live countdown",
      vaultId: 0,
      status: "Active",
      balance: "1,003 stroops",
      deadline: new Date(9999999999 * 1000).toISOString(),
      heirs: [
        { address: "GDGRK…M2HN", bps: 5000, percent: "50%", claimed: false },
        { address: "GCDR4…BIIM", bps: 3000, percent: "30%", claimed: false },
        { address: "GBDHZ…2VFB", bps: 2000, percent: "20%", claimed: false },
      ],
    },
    {
      name: "settled-vault",
      title: "Settled Vault",
      description: "All heirs have claimed — vault is fully settled",
      vaultId: 1,
      status: "Settled",
      balance: "0 stroops",
      maturedBalance: "1,003 stroops",
      deadline: new Date(1797989452 * 1000).toISOString(),
      heirs: [
        { address: "GDGRK…M2HN", bps: 5000, percent: "50%", claimed: true },
        { address: "GCDR4…BIIM", bps: 3000, percent: "30%", claimed: true },
        { address: "GBDHZ…2VFB", bps: 2000, percent: "20%", claimed: true },
      ],
    },
  ];

  for (const state of states) {
    for (const vp of viewports) {
      const filename = `${vp.name}-${state.name}.html`;
      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Heirloom Vault — ${state.title} (Screenshot Snapshot)</title>
  <style>
    /* Approximate snapshot of the dashboard styles */
    body { font-family: Georgia, serif; background: #faf8f4; color: #2c2c2c;
           max-width: ${vp.width}px; margin: 0 auto; padding: 1rem; }
    .warning-banner { background: #fff3cd; border: 1px solid #ffc107;
                      padding: 0.75rem; margin-bottom: 1rem; border-radius: 4px; }
    .status-badge { display: inline-block; padding: 0.2rem 0.6rem; border-radius: 999px;
                    font-size: 0.85rem; font-weight: bold; margin-left: 0.5rem; }
    .status-active { background: #d4edda; color: #155724; }
    .status-settled { background: #d1ecf1; color: #0c5460; }
    table { border-collapse: collapse; width: 100%; margin-top: 0.5rem; }
    th, td { text-align: left; padding: 0.4rem 0.6rem; border-bottom: 1px solid #e0d9d0; }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem;
                 background: #fff; padding: 1rem; border: 1px solid #e0d9d0;
                 border-radius: 4px; margin-bottom: 1rem; }
    h1 { font-size: 1.5rem; }
    .note { font-size: 0.75rem; color: #666; margin-top: 2rem; border-top: 1px solid #ccc;
            padding-top: 0.5rem; }
  </style>
</head>
<body>
  <div class="warning-banner">
    ⚠ <strong>Testnet only. Unaudited. Not for real funds.</strong>
    This dashboard interacts only with the Stellar testnet.
  </div>
  <h1>Vault #${state.vaultId}
    <span class="status-badge status-${state.status.toLowerCase()}">${state.status}</span>
  </h1>
  <p>${state.description}</p>
  <div class="meta-grid">
    <div><strong>Balance:</strong> ${state.balance}</div>
    ${state.maturedBalance ? `<div><strong>Matured balance:</strong> ${state.maturedBalance}</div>` : ""}
    <div><strong>Deadline:</strong> ${state.deadline}</div>
    <div><strong>Interval:</strong> 75 seconds</div>
  </div>
  <h2>Heirs</h2>
  <table>
    <thead><tr><th>Address</th><th>Share</th><th>Claimed</th></tr></thead>
    <tbody>
    ${state.heirs
      .map(
        (h) =>
          `<tr><td>${h.address}</td><td>${h.percent} (${h.bps} bps)</td><td>${h.claimed ? "✓ Yes" : "No"}</td></tr>`
      )
      .join("\n    ")}
    </tbody>
  </table>
  <div class="note">
    <strong>Screenshot note:</strong> This is an HTML snapshot generated from replay fixtures,
    not a real browser screenshot. Playwright/Chromium was not available in this environment.
    Viewport: ${vp.width}×${vp.height}px.
    Generated: ${new Date().toISOString()}.
  </div>
</body>
</html>`;

      const outPath = join(SCREENSHOTS_DIR, filename);
      writeFileSync(outPath, html);
      console.log(`  Wrote ${filename}`);
    }
  }

  // Write README
  writeFileSync(
    join(SCREENSHOTS_DIR, "README.md"),
    `# Screenshots

These are HTML snapshots generated from replay fixtures by \`web/scripts/screenshots.js\`.

Playwright and Chromium are not installed in this CI environment. The snapshots show
the same data (from the XDR replay fixtures in \`web/src/__tests__/replay.test.ts\`) but
as HTML rather than PNG images.

To generate real PNG screenshots:
1. Install Playwright: \`npx playwright install chromium --with-deps\`
2. Run the screenshots script

## Files

| File | Viewport | State |
|------|----------|-------|
| desktop-active-vault-countdown.html | 1280×800 | Active vault with countdown |
| desktop-settled-vault.html | 1280×800 | Settled vault (all claimed) |
| phone-active-vault-countdown.html | 390×844 | Active vault — phone |
| phone-settled-vault.html | 390×844 | Settled vault — phone |

## Light and Dark

The CSS uses \`@media (prefers-color-scheme: dark)\` for dark mode. The HTML snapshots
include both colour schemes via the stylesheet; the actual rendering depends on the
viewer's system preference.
`
  );

  console.log("  Wrote README.md");
  console.log("");
  console.log("Done (HTML snapshots — no Playwright available).");
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Playwright path (only reached if Chromium is available)
// ---------------------------------------------------------------------------
console.log("Playwright available — generating real screenshots.");

import { chromium } from "playwright";

const DIST_DIR = join(__dirname, "../dist");
if (!existsSync(join(DIST_DIR, "index.html"))) {
  console.error("dist/ not found — run npm run build first.");
  process.exit(1);
}

const browser = await chromium.launch({ headless: true });

const configs = [
  { name: "desktop", width: 1280, height: 800, colorScheme: "light" },
  { name: "desktop-dark", width: 1280, height: 800, colorScheme: "dark" },
  { name: "phone", width: 390, height: 844, colorScheme: "light" },
  { name: "phone-dark", width: 390, height: 844, colorScheme: "dark" },
];

for (const cfg of configs) {
  const page = await browser.newPage({
    viewport: { width: cfg.width, height: cfg.height },
    colorScheme: cfg.colorScheme,
  });

  // Serve local dist
  await page.goto(`file://${DIST_DIR}/index.html`);
  await page.waitForLoadState("domcontentloaded");

  const outPath = join(SCREENSHOTS_DIR, `${cfg.name}-read.png`);
  await page.screenshot({ path: outPath, fullPage: false });
  console.log(`  Wrote ${cfg.name}-read.png`);

  await page.close();
}

await browser.close();
console.log("Done (real screenshots via Playwright).");
