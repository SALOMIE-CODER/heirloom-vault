# Web dashboard architecture

## What it is

A static single-page application in `web/` that lets an owner create and
maintain a vault, and lets heirs read and claim, from a browser. No backend,
no database, no tracking. Everything talks directly to the Stellar testnet RPC.

**Testnet only. Unaudited. Not for real funds.**

## Stack

| Layer | Choice | Pinned version |
|---|---|---|
| Bundler | Vite 6 | `6.x` in `package.json` |
| Language | TypeScript 5 (strict) | `5.6.x` |
| Test runner | Vitest 2 | `2.1.x` |
| Stellar SDK | `@stellar/stellar-sdk` | `13.3.0` (supports protocol 30) |
| Freighter API | `@stellar/freighter-api` | `6.0.2` |
| Linter | ESLint 9 + typescript-eslint 8 | zero warnings required |

No UI framework. Plain TypeScript and the DOM.

## Module layout

```
web/src/
  rpc.ts          Raw JSON-RPC client. Every call goes through rpcFetch(),
                  which throws on HTTP errors and JSON-RPC error responses.
  contract.ts     Builds Soroban transactions, simulates them, decodes XDR
                  results, and submits/polls writes.
  errors.ts       Maps every contract error code to its name and a plain
                  sentence. Tested against lib.rs by errors.test.ts.
  format.ts       Time, amounts, basis points, countdowns. Tested in format.test.ts.
  ics.ts          Generates iCalendar (.ics) files for heartbeat reminders.
  validation.ts   Heirs editor rules (address format, bps sum, duplicates, etc).
  wallet.ts       Two signing modes: Freighter extension and throwaway keypair.
  ui.ts           DOM helpers (el, showLoading, showError, announce, etc).
  main.ts         Entry point: shell, navigation, page routing.
  views/
    read.ts       Read-only vault view (no wallet required).
    write.ts      Write actions: create, deposit, heartbeat, withdraw,
                  close, claim, bump.
    about.ts      About page, limitations, signing mode docs.
```

## Data flow for a read

1. User enters RPC URL, contract ID, vault ID and clicks "Load Vault".
2. `read.ts` calls `loadVaultView(rpcUrl, contractId, vaultId)` in `contract.ts`.
3. `contract.ts` builds four transactions (get_vault, status, time_left,
   claimable × n heirs) with a dummy source account and **simulates** each via
   `simulateTransaction`. No fee, no signing.
4. Each simulation result is XDR-decoded with the Stellar SDK's `scValToNative`.
5. The decoded `VaultView` is returned to `read.ts`, which renders it.
6. The read view also fetches the latest ledger close time (via `getLedgerCloseTime`
   in `rpc.ts`) to base the countdown on ledger time, not the browser clock.
7. A 1-second interval updates the countdown by extrapolating from the last
   known ledger time. A 30-second interval re-fetches from the network.

## Data flow for a write

1. User fills in action parameters and clicks the action button.
2. `write.ts` calls `buildXxx()` from `contract.ts` to get the argument list,
   then `prepareWrite()` which:
   a. Builds a transaction.
   b. Calls `simulateTransaction` to get the resource footprint and fee estimate.
   c. Calls `assembleTransaction` (Stellar SDK) to attach the footprint.
3. The UI shows the estimated fee in XLM (stroops ÷ 10,000,000) and any
   contract error by name (not bare number).
4. User confirms.
5. The transaction is signed (Freighter or throwaway key; see below).
6. `sendTransaction` submits the signed XDR.
7. `pollTransaction` calls `getTransaction` with exponential backoff until the
   result is `SUCCESS` or `FAILED`.
8. The UI shows the result: transaction hash, explorer link, raw response in an
   expandable "details" area.

## Signing modes

Both modes are testnet-only and are shown as such in the UI.

### Freighter wallet

Uses the `@stellar/freighter-api` package (dynamically imported to avoid
hard-bundling). The user must have the Freighter browser extension installed.
Freighter prompts the user for each transaction. It cannot be driven in CI;
the write path is tested with DOM tests and the throwaway mode.

### Throwaway key

A button "Use a throwaway testnet key" in the wallet bar:

1. Calls `Keypair.random()` to generate a fresh keypair.
2. Funds it via the testnet friendbot (`https://friendbot.stellar.org`).
3. Stores the `Keypair` object in a module-level variable (`_throwawayKeypair`)
   in `wallet.ts`.

**Key-handling rules (all enforced in `wallet.ts`):**

- The secret key is never stored in `localStorage`, `sessionStorage`, a URL
  parameter, or any log statement.
- Only the public key is shown in the UI.
- The key lives only for the lifetime of the browser tab. Closing the tab
  destroys it irrecoverably.
- `clearThrowawayKey()` is called by the "Disconnect" button.

## Countdown accuracy

The contract judges deadlines by **ledger time**, not the browser clock. The
dashboard:

1. Fetches the latest ledger close time on every vault load and on each
   30-second refresh, using the `getLedgers` RPC method.
2. Stores the ledger close time (`ledgerNow`) and the browser time at that
   moment (`browserNow`).
3. Extrapolates current ledger time as `ledgerNow + (Date.now()/1000 - browserNow)`.
4. Shows a warning when the difference between the browser clock and the last
   known ledger close time exceeds 60 seconds.

The About page states explicitly that the contract uses ledger time as the
authority.

## Storage TTL note

The contract's view functions (get_vault, status, time_left, claimable) also
extend storage TTL when sent as real transactions. The dashboard only simulates
them, so TTL is **not** extended by reads. The About page says so. Use the
**Bump** write action to extend TTL explicitly.

## Envelope capture and `envelope_source`

Every transaction in `web/evidence/browser-run.json` carries an `envelope_source` field:

- `page_traffic` — the signed XDR envelope was captured from the page's own network calls via Playwright route interception. The envelope is matched to the confirmed hash at record time (`hash(xdr) == reported_hash`), not only in the verifier.
- `fetched_from_network_by_hash` — the page-traffic envelope was not found (the transaction was submitted from Node, not through the browser page, or the route interceptor missed it). The envelope was fetched from the testnet `getTransaction` response using the confirmed hash. The verifier re-derives the hash from the XDR the same way regardless of source.

Transactions submitted from Node (heir claims and depositor2 deposit) are marked `fetched_from_network_by_hash` with an `envelope_note` explaining why. All other transactions (create, deposit by owner, heartbeat, create_vault_2, close_vault_2) are `page_traffic`.

## Limits and known gaps

- **Freighter not driven.** The browser-flow run (`e2e:browser:flow`) uses the throwaway key mode throughout. Freighter cannot be automated without a CI-controllable browser extension.
- **Claim signing for the browser flow.** The `claim` function requires the heir to be both source account and auth signer. The page's throwaway key lives in an ES module closure that cannot be replaced from outside the bundle. The `e2e:browser:flow` script therefore submits claim transactions from Node using the heir keypairs directly, then loads the settled vault in the read view to verify and screenshot the result. This is documented in `web/evidence/browser-run.json` via `envelope_source: "fetched_from_network_by_hash"` and `envelope_note`.
- The site uses no CDN fonts or scripts. All fonts are system fonts.
- The bundle is not code-split (the Stellar SDK is ~1 MB). Chunk-size warnings appear during build; they are informational only and do not fail CI.
- The site is a single HTML file with no server-side routing. GitHub Pages can serve it at the base path configured in `vite.config.ts`.
- Testnet only. The contract is not audited. Do not use with real funds.
