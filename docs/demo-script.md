# Demo script — 2-minute screen recording

**Mode:** throwaway-key mode (no wallet extension required)  
**Target:** testnet, using the deployed contract from `evidence/run.json`  
**Interval:** 30 seconds so the vault matures during the recording  

This script is based on the `e2e:live` run. Use the same vault ID and
addresses that appear in `web/evidence/ui-run.json`.

---

## Setup (before recording)

1. `cd web && npm run build` — build the dashboard.
2. `npx serve dist` or `npm run dev` — start a local server.
3. Open the URL in a browser. Have `web/evidence/ui-run.json` open in a
   text editor for reference.

---

## Script

### 0:00 — Open the dashboard

> "This is Heirloom Vault, a dead-man switch on the Stellar testnet. The banner
> at the top makes clear: testnet only, unaudited, not for real funds."

The Read page is visible. Point to the warning banner.

### 0:10 — Read a settled vault

Enter the vault ID from the first vault in `ui-run.json` (the one that was
created, deposited into, and had all three heirs claim).

> "I can read any vault's state without a wallet. Let me load the vault
> from last run."

Click **Load Vault**. The card appears showing:
- Status: Settled
- Balance: 0 stroops
- Matured balance: 1,001 stroops
- Three heirs, all marked "✓ Yes" in the Claimed column.

> "Status is Settled. All three heirs claimed. The matured balance was 1,001
> stroops — not evenly divisible — so the last claimer received the rounding
> remainder."

### 0:30 — Switch to Write, connect throwaway key

Click **Write** in the navigation.

Click **Use a throwaway testnet key**.

> "I'm generating a one-time keypair in the browser. The secret key never
> leaves memory. The friendbot is funding it now."

Wait for the public key to appear. Point to it.

> "Only the public key is shown. Closing this tab destroys the key."

### 0:50 — Create a new vault

Click **Create Vault**.

Fill in the form:
- Token: the token contract address from `evidence/run.json`
- Interval: `30` seconds
- Add three heirs with shares 33.33 / 33.33 / 33.34 (sum = 100.00%)

> "The heirs editor validates shares in real time. The sum must be exactly
> 100%. I'm using three heirs with an odd split to show rounding."

Click **Build & Simulate**.

> "The dashboard simulates the transaction first — no fee yet, no signing —
> and shows the estimated fee in XLM."

Point to the fee estimate.

Click **Confirm & Sign**, then **Submit**.

> "Signed with the throwaway key. Polling the network now."

Wait for confirmation. Point to the transaction hash and explorer link.

> "Confirmed. Here is the transaction hash and an explorer link."

### 1:15 — Deposit and heartbeat

Switch to **Deposit**. Enter vault ID and amount (e.g. 1001 stroops).

> "Depositing 1,001 stroops — again, an odd number to force a rounding
> remainder on claims."

Simulate, confirm, submit. Wait for confirmation.

Switch to **Heartbeat**. Enter vault ID.

> "Sending a heartbeat to reset the deadline."

Simulate, confirm, submit. Wait for confirmation.

### 1:35 — Wait for maturity

Go back to the Read page and reload the vault.

> "The countdown is running. This vault has a 30-second interval, so it will
> mature soon. The countdown is based on ledger time, not the browser clock —
> the note below the timer says so."

Wait about 35 seconds (or use a vault that is already past its deadline from
the evidence run).

Reload the vault again.

> "Status changed to Matured. The deadline passed."

### 1:50 — Calendar reminder

(If you loaded an active vault before it matured, show this step.)

Scroll to the Owner Actions card and click **Add reminder to my calendar**.

> "This downloads an .ics file with reminders 24 hours and 1 hour before the
> deadline — a convenience, not a notification from the contract."

Open the .ics file briefly to show the two events.

### 2:00 — About page

Click **About** in the navigation. Scroll to the "What this does not do" list.

> "The About page lists what the contract cannot do: no notifications, no
> recovery if the heartbeat is missed, maturity is final, and the 30-second
> interval here is for demonstration only — a real deployment should use
> days."

---

## Notes for the recording

- Keep the tab's DevTools closed to avoid showing internal state.
- The throwaway key public key is safe to show; the secret is never displayed.
- Do not paste the vault ID before it appears on screen — let it load live.
- The evidenced vault IDs and transaction hashes in `web/evidence/ui-run.json`
  match what should appear on screen.
