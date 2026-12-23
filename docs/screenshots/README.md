# Screenshots

All PNGs in this directory are produced by `npm run e2e:browser:flow` from
the built site (`web/dist/`) against the live Stellar testnet. They are never
hand-edited.

The browser flow run (`web/scripts/browser-run-flow.js`) creates a new vault,
funds it, sends a heartbeat, waits for maturity, claims with all three heirs,
and captures each step. Screenshots marked "(full page)" use `fullPage: true`
so the whole card is visible.

## File list (from the most recent run)

| File | What it shows |
|---|---|
| `write-view-with-wallet.png` | Write view after clicking "Use a throwaway testnet key"; wallet bar shows the connected throwaway address |
| `create-form-validation-99pct.png` | Create Vault form with three heirs entered at 33 / 33 / 33 % — sum 99 %, validation error "must be exactly 100%" |
| `create-form-simulation-fee.png` | Create Vault form after simulation; fee-preview card showing estimated fee in XLM, confirm modal open |
| `active-vault-countdown-desktop-light.png` | Active vault loaded in Read view; live countdown timer showing "1m 10s" (or similar); desktop 1280 × 800, light |
| `active-vault-countdown-2-desktop-light.png` | Same vault 3.5 seconds later; countdown has decreased (e.g. "1m 6s"), proving it is live |
| `active-vault-countdown-desktop-dark.png` | Same active vault, dark colour scheme |
| `active-vault-countdown-phone-light.png` | Active vault, phone viewport (390 × 844), light |
| `matured-vault-desktop-light.png` | Vault after deadline passed: status badge "Matured", countdown at 0, Claim buttons visible |
| `settled-vault-desktop-light.png` | Vault after all three heirs claimed: status "Settled", each heir row shows "✓ Claimed" |
| `settled-vault-desktop-dark.png` | Same settled vault, dark colour scheme |
| `settled-vault-phone-light.png` | Settled vault, phone viewport |
| `error-state-deposit-zero.png` | Write view, Deposit tab: validation error "Enter an amount > 0." shown after submitting amount = 0 |
| `error-state-desktop-light.png` | Read view after loading a non-existent vault (ID 99999): error message shown by name |
| `error-state-phone-light.png` | Same error, phone viewport |
| `read-form-desktop-light.png` | Read view, empty state before loading a vault; desktop, light |
| `read-form-desktop-dark.png` | Read view empty, desktop, dark |
| `read-form-phone-light.png` | Read view empty, phone, light |
| `read-form-phone-dark.png` | Read view empty, phone, dark |
| `write-view-desktop-light.png` | Write view overview showing all action tabs (Create Vault, Deposit, Heartbeat …); no wallet connected |
| `about-page-desktop-light.png` | About page; desktop, light |
| `about-page-phone-light.png` | About page; phone, light |

## Deleted files

The two files `active-vault-countdown-desktop-light.png` and
`active-vault-countdown-2-desktop-light.png` that existed on the `part-4-final`
branch were byte-identical (same MD5) and both showed vault #2 as **Settled**
with no countdown. They were replaced in this run with real captures of an
active vault whose countdown was visibly decreasing.
