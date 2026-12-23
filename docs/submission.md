# Submission

## Project description (120 words)

Heirloom Vault is a Soroban smart contract on the Stellar testnet that acts as a programmable dead-man switch. The owner deposits a Stellar asset and names heirs with basis-point shares. While the owner calls `heartbeat` before each deadline, the funds stay locked. If the owner misses a deadline, the vault matures and each heir can claim their share — the contract transfers tokens directly, with the last claimer receiving any rounding remainder to ensure the full balance is distributed.

A companion single-page web dashboard (TypeScript/Vite, no backend) lets anyone read vault state without a wallet and lets the owner manage their vault through Freighter. All cryptographic evidence from a live testnet run is stored and verifiable offline.

## What makes it different (60 words)

The contract holds multiple vaults in a single deployment, shares are expressed in basis points with mathematically guaranteed full distribution, and every live-run transaction is stored with its signed XDR envelope, decoded fee, and claim amounts. An offline verifier re-derives all payout arithmetic from the stored data and proves tamper detection by failing on a one-byte mutation.

## How to run

```
# Install Playwright Chromium (once):
cd web && npx playwright install chromium

# Full offline checks (no network):
cd web && npm ci && npm run typecheck && npm run lint && npm run test

# Click-driven browser flow (creates vault, connects each key via "Use existing key",
# deposits by owner, deposits by depositor2, heartbeat, claims by heir2/heir1/heir3,
# creates and closes a second vault — all through the page):
cd web && npm run build && npm run e2e:browser:flow

# Verify the browser-run evidence (offline):
cd web && node scripts/verify-browser-run.js

# Demonstrate tamper detection:
cd web && node scripts/verify-browser-run.js --tamper-envelope
cd web && node scripts/verify-browser-run.js --tamper-payout

# Module-level UI run (not the page; supplementary):
cd web && npm run e2e:live
cd web && npm run verify:ui

# Contract demo (requires stellar CLI + network):
./scripts/demo.sh

# Offline contract evidence verification:
cargo test --package verify-evidence
```

## Contract

`CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7`

Explorer: <https://stellar.expert/explorer/testnet/contract/CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7>

WASM sha256: `454dc39dea9b42633034388b99ab22c85637758e5e78b1fe7f5fce551e6a0333`

## Five key transactions

| Step | Hash | Explorer |
|---|---|---|
| Deploy | `37655dc8b08be28a16b79bc29749839c854d3209b7409995dde971bc130b8df0` | [view](https://stellar.expert/explorer/testnet/tx/37655dc8b08be28a16b79bc29749839c854d3209b7409995dde971bc130b8df0) |
| Create vault | `25dcb74cfcc7169db45c5f07d47e2eb400ffbfdaa25acb451928685c6466cdfc` | [view](https://stellar.expert/explorer/testnet/tx/25dcb74cfcc7169db45c5f07d47e2eb400ffbfdaa25acb451928685c6466cdfc) |
| Heartbeat | `80724d3b826b8dd071fdf8ecb17b223d47a314ed77e854426340935295cae054` | [view](https://stellar.expert/explorer/testnet/tx/80724d3b826b8dd071fdf8ecb17b223d47a314ed77e854426340935295cae054) |
| Claim (heir2) | `038523d17d8506a87031454586294e5b1b1a44cb24450b103db60e568bf4f5b2` | [view](https://stellar.expert/explorer/testnet/tx/038523d17d8506a87031454586294e5b1b1a44cb24450b103db60e568bf4f5b2) |
| Close | `118b9990788aaefcd223b494889b4b354aea8f73c9eb9a8442c1821d4cdfa0c0` | [view](https://stellar.expert/explorer/testnet/tx/118b9990788aaefcd223b494889b4b354aea8f73c9eb9a8442c1821d4cdfa0c0) |

All hashes are from `evidence/run.json`. Each hash is re-derived from its stored signed XDR envelope by the offline verifier (`cargo test --package verify-evidence`).

## Evidence files

| File | Contents |
|---|---|
| `evidence/run.json` | Full contract demo run: 10 scenarios, all transaction hashes, envelopes, raw RPC responses, decoded fees and payouts |
| `evidence/ttl-probe.json` | TTL cost probe: four `EXTEND_TO_LEDGERS` values, simulate and ledger fees |
| `web/evidence/browser-run.json` | Click-driven browser-flow run: 9 transactions (create, deposit ×2, heartbeat, claim ×3, create_vault_2, close_vault_2), fees decoded from `resultXdr`, payouts decoded from `claim_made` events, live countdown captures, `.ics` file evidence |
| `web/evidence/ui-run.json` | Module-level UI run (not the page): 9 transactions; kept as supplementary evidence |
| `web/evidence/vault-reminder.ics` | Calendar reminder downloaded from the page during the browser-flow run |
| `docs/live-proof.md` | Human-readable summary of `evidence/run.json` |
| `docs/claims-audit.md` | Every factual claim in the README mapped to code, test, or evidence |

## Honest limits

- **Not audited.** No security review. The contract has not been reviewed by a third party.
- **Testnet only.** The deployed contract is on Stellar testnet, which is periodically reset. The contract will not survive a testnet reset.
- **Short demo intervals.** The demo uses 30–75 second vault intervals. A real deployment should use intervals of days or weeks to tolerate network outages and human error.
- **Freighter not driven.** The browser-flow run uses the throwaway key mode throughout. Freighter cannot be automated without a CI-controllable browser extension; it was not observed in this run.
- **No push notifications.** The contract does not send alerts. The `.ics` calendar reminder download is a convenience only.
- **Single token per vault.** Each vault holds one token. Multi-asset vaults are not supported.
