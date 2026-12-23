# Demo script — 2-minute screen recording

**Mode:** throwaway-key mode (no wallet extension required)  
**Target:** testnet, using the deployed contract `CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7`  
**Vault interval:** 75 seconds (vault 20 from the browser-flow run; matures during the recording)  
**Reference:** `web/evidence/browser-run.json` — the recorded browser-flow run this script is based on

Timings measured from `npm run e2e:browser:flow` (4–6 minutes total). Browser load times
depend on testnet latency; allow 5–10 s per vault load.

---

## Setup (before recording)

```
cd web && npm run build
npx serve dist -l 5173    # or: npm run dev
```

Open `http://localhost:5173/heirloom-vault/` in a browser.
Have `web/evidence/browser-run.json` open in a text editor for reference.

---

## Script

### 0:00 — Open the dashboard

> "Heirloom Vault is a dead-man switch on Stellar testnet. The banner makes
> clear: testnet only, unaudited, not for real funds."

The Read page is visible. Point to the warning banner.

### 0:10 — Read a settled vault

Enter contract `CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7` and
vault ID `1` (from `evidence/run.json` — the vault where all three heirs claimed).

> "I can read any vault's state without a wallet. Loading vault 1."

Click **Load Vault** (~5 s to load from testnet). The card appears:
- Status: **Settled**
- Balance: 0 stroops
- Matured balance: 1,003 stroops
- Three heirs, all marked ✓ in the Claimed column

> "Status is Settled. All three heirs claimed. Matured balance was 1,003
> stroops — not evenly divisible by 10,000 — so the last claimer received
> the floor plus the rounding remainder: 202 stroops. Total paid: 1,003."

### 0:30 — Read a matured vault

Enter vault ID `0` and click **Load Vault**.

> "Vault 0 matured but no heir has claimed yet. Status is Matured, three
> heirs shown with claimed=No."

Scroll to the countdown block. It shows 0 or negative seconds (past deadline).

### 0:50 — Write view: create form

Click **Write** in the navigation.

> "The write view has four operations: Create, Deposit, Heartbeat, and Close.
> The UI builds and simulates each transaction before asking you to sign."

Point to the Create form. Fill in:
- Token: (token contract from `evidence/run.json`)
- Interval: `75`
- Three heirs: use two throwaway addresses and three shares summing to 100%

> "Shares must sum to exactly 100%. I'm using an odd split across three heirs
> to show the rounding rule."

Click **Build & Simulate**. The UI shows the estimated fee in XLM.

> "Simulation runs against the live network, no fee charged yet. The dashboard
> shows the minimum resource fee."

### 1:10 — Error demonstration

Clear the vault ID and attempt to load.

> "If I leave the vault ID empty and click Load Vault, the form rejects it
> before making any network call."

Enter vault ID `99999` and click **Load Vault**.

> "Vault 99999 does not exist. The UI shows the error name from the contract —
> not a raw hex error code."

### 1:25 — Active vault / countdown

The browser-flow evidence (`web/evidence/browser-run.json`) contains vault 20, created
with a 75-second interval. Load it now.

Enter the UI run contract (same contract) and vault ID `20`.

> "Vault 20 was created during the browser-flow run with a 75-second interval.
> You can see the deadline, balance, and heirs."

If the vault is still active: point to the countdown display updating every second.
> "The countdown uses ledger time extrapolated from the last RPC fetch — not
> the browser clock. The small note below the timer says so."

If the vault has matured: show the Matured status and explain:
> "The 75-second interval means this vault matures quickly. For the demo we
> show a live countdown in the recorded screenshots. For a real deployment
> you would use days or weeks."

### 1:45 — Calendar download

Navigate to an active vault or use vault 2. Scroll to **Owner Actions**.

Click **Add reminder to my calendar**.

> "This downloads a standard .ics file with two reminders: 24 hours and 1 hour
> before the deadline. It is a convenience only — the contract does not send
> notifications."

### 2:00 — About page

Click **About**. Scroll to the limits section.

> "The About page lists what the contract cannot do: no notifications, no
> recovery if the heartbeat is missed, maturity is irreversible, and the
> short intervals here are for demonstration only."

---

## Notes

- The throwaway keypair generated during `e2e:browser:flow` is in memory only; closing the
  tab discards it. The public key shown in `web/evidence/browser-run.json` is safe to show
  on screen.
- Do not paste the vault ID before it appears on screen — load it live.
- Transaction hashes and addresses on screen should match `browser-run.json`.
- Freighter wallet was not used or observed in this run. The write path uses the throwaway key mode throughout.
- The `.ics` download step requires the vault to still be active. Script vault 20 from `browser-run.json` was created with a 75-second interval and matured within the run.
- The demo script above is based on `web/evidence/browser-run.json`. Timings are from that run.
