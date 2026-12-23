/**
 * About page: explains what the dashboard does and what it does not do.
 */

import { el } from "../ui.js";
import { CONTRACT_ID, TESTNET_RPC_URL } from "../contract.js";

export function renderAboutView(container: HTMLElement): void {
  container.innerHTML = "";

  const h1 = el("h1", { text: "About Heirloom Vault" });
  container.appendChild(h1);

  const intro = el("div", { className: "card about-section" });
  intro.innerHTML = `
    <h2>What it is</h2>
    <p>
      Heirloom Vault is a Soroban smart contract on the Stellar testnet that acts as a
      dead-man switch: an owner funds a vault and regularly sends a <em>heartbeat</em>
      transaction to prove they are still alive. If the owner misses the deadline, the
      vault matures and each listed heir can claim their proportional share.
    </p>
    <p>
      This dashboard is a static web page — no backend, no database, no tracking — that
      lets you read vault state and submit transactions directly to the Stellar testnet RPC.
    </p>
    <p>
      <strong>Contract:</strong> <code>${CONTRACT_ID}</code><br/>
      <strong>Network:</strong> Stellar testnet (passphrase: <code>Test SDF Network ; September 2015</code>)<br/>
      <strong>RPC:</strong> <code>${TESTNET_RPC_URL}</code>
    </p>
  `;
  container.appendChild(intro);

  const viewSim = el("div", { className: "card about-section" });
  viewSim.innerHTML = `
    <h2>Read vs. write</h2>
    <p>
      The dashboard reads vault state by <strong>simulating</strong> the contract's view
      functions (<code>get_vault</code>, <code>status</code>, <code>time_left</code>,
      <code>claimable</code>). Simulation is free — no fee, no signing required.
    </p>
    <p>
      The contract's view functions also extend the vault's storage TTL when sent as
      real transactions. When called only as simulations (as this dashboard does),
      they do <em>not</em> extend storage. Use the <strong>Bump</strong> action on the
      Write page to extend the TTL explicitly.
    </p>
  `;
  container.appendChild(viewSim);

  const ledgerTime = el("div", { className: "card about-section" });
  ledgerTime.innerHTML = `
    <h2>Ledger time vs. browser clock</h2>
    <p>
      The contract's deadline is compared against the <strong>ledger's close time</strong>,
      not your browser clock. These can differ by several seconds to minutes.
    </p>
    <p>
      The countdown on the Read page is based on the most recent ledger close time fetched
      from the RPC, then extrapolated using your local clock between refreshes.
      A note appears when your browser clock differs from the ledger time by more than a
      minute. The contract always uses ledger time as the authority.
    </p>
  `;
  container.appendChild(ledgerTime);

  const signing = el("div", { className: "card about-section" });
  signing.innerHTML = `
    <h2>Signing modes</h2>
    <p>
      Three modes are available, all testnet-only:
    </p>
    <ul style="margin-left:1.5rem;margin-bottom:0.75rem;">
      <li>
        <strong>Freighter wallet:</strong> uses the
        <a href="https://www.freighter.app/" target="_blank" rel="noopener noreferrer">Freighter</a>
        browser extension. The extension prompts you to approve each transaction.
        Freighter itself cannot be automated in CI; the Write tab UI is tested with
        DOM tests and the throwaway mode.
      </li>
      <li style="margin-top:0.5rem;">
        <strong>Throwaway key:</strong> generates a random keypair in the browser,
        funds it via friendbot, and signs locally. The secret key lives only in
        JavaScript memory — never in <code>localStorage</code>, <code>sessionStorage</code>,
        the URL, or any log. Only the public key is displayed. Closing the tab destroys
        the key irrecoverably. This mode exists for testing and demos.
      </li>
      <li style="margin-top:0.5rem;">
        <strong>Existing testnet key:</strong> paste a testnet secret key (S…) into the
        password field on the Write tab. The page validates it, stores the keypair in
        memory, clears the field immediately, and shows only the derived public key.
        Use "Disconnect and clear key" to remove it from memory and switch to a different
        key (for example, to act as owner then as an heir in the same tab).
        <br/>
        <strong style="color:var(--warning);">⚠ Testnet keys only. Never paste a key that holds real funds.</strong>
        The key is never stored outside JavaScript memory and is never sent to any server.
      </li>
    </ul>
  `;
  container.appendChild(signing);

  const writeFlow = el("div", { className: "card about-section" });
  writeFlow.innerHTML = `
    <h2>Write transaction flow</h2>
    <p>Every write action follows these steps:</p>
    <ol style="margin-left:1.5rem;margin-bottom:0.75rem;">
      <li>Build the transaction from your inputs.</li>
      <li>Simulate it against the testnet RPC — no fee charged at this step.</li>
      <li>Show the estimated resource fee in XLM (converted from stroops).</li>
      <li>If simulation fails, show the contract error by name (not just a number).</li>
      <li>Ask you to confirm before signing.</li>
      <li>Sign with your chosen mode.</li>
      <li>Submit to the testnet.</li>
      <li>Poll <code>getTransaction</code> until the ledger finalises the result.</li>
      <li>Show the transaction hash and a stellar.expert explorer link.</li>
    </ol>
  `;
  container.appendChild(writeFlow);

  const reminders = el("div", { className: "card about-section" });
  reminders.innerHTML = `
    <h2>Calendar reminders</h2>
    <p>
      The owner's view includes a "Add reminder to my calendar" button that downloads
      an <code>.ics</code> file with two events: 24 hours before and 1 hour before the
      current deadline. The events prompt you to send a heartbeat.
    </p>
    <p>
      <strong>This is a convenience only.</strong> The contract does not send notifications
      or emails. If you miss the deadline, the vault matures and there is no rescue.
    </p>
  `;
  container.appendChild(reminders);

  // "What this does not do" list
  const limits = el("div", { className: "card about-section" });
  const limTitle = el("h2", { text: "What this does not do" });
  limits.appendChild(limTitle);

  const limitsList = el("ul", { className: "what-not-list" });
  const notDoes = [
    "No notifications: the contract does not send emails, SMS, or push notifications when a deadline approaches or when a vault matures.",
    "No recovery: once the deadline passes, the vault is matured and final. There is no way to reverse maturity or return the funds to the owner.",
    "No escrow: the contract is not audited or insured. It has not undergone a security review.",
    "No mainnet: this contract is deployed on the Stellar testnet only. The testnet is periodically reset; deployed contracts may disappear.",
    "No wallet for Freighter in CI: Freighter browser extension interactions cannot be automated. CI tests use the throwaway key mode.",
    "No production intervals in the demo: the demo uses short intervals (seconds) for speed. Real use needs days or weeks.",
    "No multi-sig: each vault has a single owner address.",
    "No token variety: the token is set at vault creation and cannot be changed.",
    "No heir list updates: heirs and shares are fixed when the vault is created.",
    "No partial claims: each heir claims their full proportional share in one transaction.",
  ];

  for (const item of notDoes) {
    const li = el("li", { text: item });
    limitsList.appendChild(li);
  }
  limits.appendChild(limitsList);
  container.appendChild(limits);

  const techLimits = el("div", { className: "card about-section" });
  techLimits.innerHTML = `
    <h2>Limits and known constraints</h2>
    <ul style="margin-left:1.5rem;">
      <li>Up to 10 heirs per vault.</li>
      <li>Vault data persists for approximately 180 days after the last vault-touching call. After that, the Stellar ledger may evict the data. Use <strong>Bump</strong> to extend.</li>
      <li>Rounding: each heir receives <code>matured_balance × bps / 10000</code> (integer division, rounds down). The last heir to claim receives whatever remains, absorbing all rounding dust.</li>
      <li>The minimum interval is set at contract initialisation and cannot be changed.</li>
      <li>The contract source is at <code>contracts/heirloom-vault/src/lib.rs</code> in this repository.</li>
    </ul>
  `;
  container.appendChild(techLimits);

  const banner = el("div", {
    className: "card",
    attrs: { style: "background:var(--warning-bg);border-color:var(--warning);" },
  });
  banner.innerHTML = `
    <strong style="color:var(--warning);">⚠ Testnet only. Not audited. Not for real funds.</strong>
    <p style="margin-top:0.5rem;color:var(--warning);">
      This software is provided for demonstration and educational purposes only.
      Do not use it with real assets.
    </p>
  `;
  container.appendChild(banner);
}
