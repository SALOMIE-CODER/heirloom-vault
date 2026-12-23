# Screenshots

All PNGs in this directory are produced by `npm run e2e:browser:flow` from
the built site (`web/dist/`) against the live Stellar testnet. They are never
hand-edited.

The browser flow run (`web/scripts/browser-run-flow.js`) creates a new vault
(vault #22), funds it, captures a live countdown with a non-zero balance,
downloads a calendar reminder, waits for maturity, claims with all three heirs
in non-trivial order, then creates and closes a second vault (vault #23).
Screenshots use `fullPage: true`.

## File list (from the most recent run)

| File | What it shows |
|---|---|
| `write-view-with-wallet.png` | Write view after clicking "Use a throwaway testnet key"; wallet bar shows the connected throwaway address |
| `create-form-validation-99pct.png` | Create Vault form with three heirs entered at 33 / 33 / 33 % — sum 99 %, validation error "must be exactly 100%" |
| `create-form-simulation-fee.png` | Create Vault form after simulation; fee-preview card showing estimated fee in XLM, confirm modal open |
| `active-vault-countdown-desktop-light.png` | Active vault #22 loaded in Read view after a 5,000,000-stroops deposit; live countdown showing "1m 5s"; desktop 1280 × 800, light |
| `active-vault-countdown-2-desktop-light.png` | Same vault 3.5 seconds later; countdown decreased to "1m 1s", proving it is live |
| `active-vault-countdown-desktop-dark.png` | Same active vault, dark colour scheme |
| `active-vault-countdown-phone-light.png` | Active vault, phone viewport (390 × 844), light |
| `matured-vault-desktop-light.png` | Vault #22 after the 75-second deadline passed: status badge "Matured", claim buttons visible |
| `settled-vault-desktop-light.png` | Vault #22 after all three heirs claimed: status "Settled" |
| `settled-vault-desktop-dark.png` | Same settled vault, dark colour scheme |
| `settled-vault-phone-light.png` | Settled vault, phone viewport |
| `closed-vault-desktop-light.png` | Vault #23 after the owner closed it via the Close tab: status "Closed" |
| `error-state-deposit-zero.png` | Write view, Deposit tab: validation error shown after entering amount 0 |
| `error-state-desktop-light.png` | Read view after loading a non-existent vault (ID 99999): error message shown by name |
| `error-state-phone-light.png` | Same error, phone viewport |
| `read-form-desktop-light.png` | Read view, empty state before loading a vault; desktop, light |
| `read-form-desktop-dark.png` | Read view empty, desktop, dark |
| `read-form-phone-light.png` | Read view empty, phone, light |
| `read-form-phone-dark.png` | Read view empty, phone, dark |
| `write-view-desktop-light.png` | Write view overview showing all action tabs; desktop, light |
| `about-page-desktop-light.png` | About page; desktop, light |
| `about-page-phone-light.png` | About page; phone, light |

## Deleted files

The two files `active-vault-countdown-desktop-light.png` and
`active-vault-countdown-2-desktop-light.png` that existed on the `part-4-final`
branch were byte-identical (same MD5) and both showed vault #2 as **Settled**
with no countdown. They were replaced in the part-4b run, and replaced again in
part-4c with captures from vault #22 that show a non-zero balance (5,000,000 stroops)
alongside the live countdown.
