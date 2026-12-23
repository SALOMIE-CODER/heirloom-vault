/**
 * Read view: load and display vault state using simulated RPC calls.
 * No wallet required — works with just a vault id.
 */

import {
  VaultView,
  loadVaultView,
  CONTRACT_ID,
  TESTNET_RPC_URL,
} from "../contract.js";
import {
  formatBalance,
  formatLocalDatetime,
  formatUtcDatetime,
  formatCountdown,
  bpsToPercent,
  formatInterval,
  secsUntilDeadline,
  stroopsToXlm,
} from "../format.js";
import { formatRpcError } from "../errors.js";
import {
  el,
  showLoading,
  showError,
  buildCopyButton,
  announce,
} from "../ui.js";
import { getLedgerCloseTime } from "../rpc.js";
import { generateHeartbeatIcs, downloadIcs } from "../ics.js";

const REFRESH_INTERVAL_MS = 30_000;

interface ReadState {
  rpcUrl: string;
  contractId: string;
  vaultId: string;
  vault: VaultView | null;
  ledgerNow: number; // Unix secs from last RPC fetch
  browserNow: number; // browser time at ledgerNow fetch
  loading: boolean;
  error: string | null;
  refreshTimer: ReturnType<typeof setInterval> | null;
  countdownTimer: ReturnType<typeof setInterval> | null;
}

let state: ReadState = {
  rpcUrl: TESTNET_RPC_URL,
  contractId: CONTRACT_ID,
  vaultId: "",
  vault: null,
  ledgerNow: 0,
  browserNow: 0,
  loading: false,
  error: null,
  refreshTimer: null,
  countdownTimer: null,
};

export function renderReadView(container: HTMLElement): void {
  // Clear any timers from previous render
  clearTimers();

  container.innerHTML = "";

  // Page title
  const h1 = el("h1", { text: "Read Vault State" });
  container.appendChild(h1);

  const intro = el("p", {
    className: "",
    text: "Look up any vault by id. No wallet required — all reads are simulated (free, no signing).",
  });
  container.appendChild(intro);

  // Config bar
  const config = buildConfigBar(container);
  container.appendChild(config);

  // Vault display area
  const vaultArea = el("div", { attrs: { id: "vault-area" } });
  container.appendChild(vaultArea);
}

function buildConfigBar(container: HTMLElement): HTMLElement {
  const bar = el("div", { className: "config-bar" });

  // RPC URL
  const rpcInput = document.createElement("input");
  rpcInput.type = "text";
  rpcInput.id = "config-rpc";
  rpcInput.value = state.rpcUrl;
  rpcInput.setAttribute("aria-label", "RPC URL");

  const rpcField = document.createElement("div");
  rpcField.className = "field";
  const rpcLabel = document.createElement("label");
  rpcLabel.htmlFor = "config-rpc";
  rpcLabel.textContent = "RPC URL";
  rpcField.appendChild(rpcLabel);
  rpcField.appendChild(rpcInput);
  bar.appendChild(rpcField);

  // Contract ID
  const contractInput = document.createElement("input");
  contractInput.type = "text";
  contractInput.id = "config-contract";
  contractInput.value = state.contractId;
  contractInput.setAttribute("aria-label", "Contract ID");

  const contractField = document.createElement("div");
  contractField.className = "field";
  const contractLabel = document.createElement("label");
  contractLabel.htmlFor = "config-contract";
  contractLabel.textContent = "Contract ID";
  contractField.appendChild(contractLabel);
  contractField.appendChild(contractInput);
  bar.appendChild(contractField);

  // Vault ID + load button
  const vaultIdInput = document.createElement("input");
  vaultIdInput.type = "text";
  vaultIdInput.id = "config-vault-id";
  vaultIdInput.value = state.vaultId;
  vaultIdInput.placeholder = "e.g. 0";
  vaultIdInput.setAttribute("aria-label", "Vault ID");

  const vaultField = document.createElement("div");
  vaultField.className = "field";
  const vaultLabel = document.createElement("label");
  vaultLabel.htmlFor = "config-vault-id";
  vaultLabel.textContent = "Vault ID";
  vaultField.appendChild(vaultLabel);
  vaultField.appendChild(vaultIdInput);

  const loadBtn = el("button", {
    className: "btn btn-primary",
    text: "Load Vault",
    attrs: { type: "button", id: "load-vault-btn" },
  });

  const networkNote = el("p", {
    text: "Network: Stellar testnet · Contract judges deadlines by ledger time.",
    attrs: {
      style: "font-size:0.8rem;color:var(--text-muted);margin-top:0.5rem;",
    },
  });

  bar.appendChild(vaultField);
  bar.appendChild(loadBtn);
  bar.appendChild(networkNote);

  loadBtn.addEventListener("click", () => {
    state.rpcUrl = rpcInput.value.trim() || TESTNET_RPC_URL;
    state.contractId = contractInput.value.trim() || CONTRACT_ID;
    state.vaultId = vaultIdInput.value.trim();
    loadVault(container);
  });

  // Allow Enter key in vault id field
  vaultIdInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") loadBtn.click();
  });

  return bar;
}

function clearTimers(): void {
  if (state.refreshTimer) clearInterval(state.refreshTimer);
  if (state.countdownTimer) clearInterval(state.countdownTimer);
  state.refreshTimer = null;
  state.countdownTimer = null;
}

async function loadVault(container: HTMLElement): Promise<void> {
  clearTimers();

  const vaultArea = container.querySelector("#vault-area") as HTMLElement;
  if (!vaultArea) return;

  if (!state.vaultId) {
    showError(vaultArea, "Enter a vault id.");
    return;
  }

  const vaultId = parseInt(state.vaultId, 10);
  if (isNaN(vaultId) || vaultId < 0) {
    showError(vaultArea, "Vault id must be a non-negative integer.");
    return;
  }

  showLoading(vaultArea, "Loading vault…");
  state.loading = true;
  state.error = null;

  try {
    // Fetch ledger time alongside vault data
    const [vault, ledgerTime] = await Promise.all([
      loadVaultView(state.rpcUrl, state.contractId, vaultId),
      getLedgerCloseTime(state.rpcUrl).catch(() => null),
    ]);

    state.vault = vault;
    if (ledgerTime) {
      state.ledgerNow = ledgerTime.closeTime;
      state.browserNow = Math.floor(Date.now() / 1000);
    }

    renderVaultCard(vaultArea, vault);
    scheduleRefresh(container, vaultId, vaultArea);
  } catch (err) {
    state.error = formatRpcError(err);
    showError(vaultArea, state.error);
  } finally {
    state.loading = false;
  }
}

function scheduleRefresh(
  _container: HTMLElement,
  vaultId: number,
  vaultArea: HTMLElement,
): void {
  clearTimers();

  // Live countdown — updates every second using browser clock extrapolation
  state.countdownTimer = setInterval(() => {
    updateCountdown(vaultArea);
  }, 1000);

  // Network refresh every 30 seconds
  state.refreshTimer = setInterval(async () => {
    if (state.loading) return;
    state.loading = true;
    try {
      const [vault, ledgerTime] = await Promise.all([
        loadVaultView(state.rpcUrl, state.contractId, vaultId),
        getLedgerCloseTime(state.rpcUrl).catch(() => null),
      ]);
      state.vault = vault;
      if (ledgerTime) {
        state.ledgerNow = ledgerTime.closeTime;
        state.browserNow = Math.floor(Date.now() / 1000);
      }
      renderVaultCard(vaultArea, vault);
    } catch (err) {
      // Don't replace the view on a background refresh failure; just note it
      const note = vaultArea.querySelector(".refresh-error");
      if (note) note.textContent = `Refresh failed: ${formatRpcError(err)}`;
    } finally {
      state.loading = false;
    }
  }, REFRESH_INTERVAL_MS);
}

function computeLedgerNow(): number {
  if (state.ledgerNow === 0) return Math.floor(Date.now() / 1000);
  const browserElapsed = Math.floor(Date.now() / 1000) - state.browserNow;
  return state.ledgerNow + browserElapsed;
}

function updateCountdown(vaultArea: HTMLElement): void {
  const vault = state.vault;
  if (!vault) return;
  if (vault.status === "Closed" || vault.status === "Settled") return;

  const ledgerNow = computeLedgerNow();
  const secsLeft = secsUntilDeadline(vault.deadline, ledgerNow);
  const countdownEl = vaultArea.querySelector(".countdown-value");
  if (countdownEl) {
    countdownEl.textContent = formatCountdown(secsLeft);
  }
}

function renderVaultCard(container: HTMLElement, vault: VaultView): void {
  container.innerHTML = "";

  const ledgerNow = computeLedgerNow();
  const secsLeft = secsUntilDeadline(vault.deadline, ledgerNow);

  // Refresh note
  const refreshError = el("p", {
    className: "refresh-error",
    attrs: { style: "font-size:0.8rem;color:var(--error);min-height:1em;" },
  });
  container.appendChild(refreshError);

  // Header
  const header = el("div", { className: "vault-header" });
  const vaultId = el("span", { className: "vault-id", text: `Vault #${vault.vaultId}` });
  const statusBadge = buildStatusBadge(vault.status);
  const refreshBtn = el("button", {
    className: "btn btn-ghost btn-sm",
    text: "↻ Refresh",
    attrs: { type: "button", "aria-label": "Refresh vault data" },
  });
  refreshBtn.addEventListener("click", () => {
    loadVault(container.parentElement ?? container);
  });
  header.appendChild(vaultId);
  header.appendChild(statusBadge);
  header.appendChild(refreshBtn);
  container.appendChild(header);

  // Status description
  const statusDesc = buildStatusDescription(vault);
  container.appendChild(statusDesc);

  // Countdown (if active)
  if (vault.status === "Active" || vault.status === "Matured") {
    const countdown = buildCountdownBlock(vault, secsLeft, ledgerNow);
    container.appendChild(countdown);
  }

  // Metadata grid
  const meta = el("div", { className: "vault-meta" });
  meta.appendChild(metaItem("Owner", vault.owner));
  meta.appendChild(metaItem("Token", vault.token));
  meta.appendChild(metaItem("Interval", formatInterval(vault.intervalSecs)));
  meta.appendChild(metaItem("Balance", formatBalance(vault.balance)));
  meta.appendChild(metaItem("Deadline (local)", formatLocalDatetime(vault.deadline)));
  meta.appendChild(metaItem("Deadline (UTC)", formatUtcDatetime(vault.deadline)));
  meta.appendChild(metaItem("Claims remaining", String(vault.claimsRemaining)));
  if (vault.maturedBalance > 0n) {
    meta.appendChild(metaItem("Matured balance", formatBalance(vault.maturedBalance)));
  }
  container.appendChild(meta);

  // Heirs table
  const heirsCard = el("div", { className: "card" });
  const heirsTitle = el("div", { className: "card-title", text: "Heirs" });
  heirsCard.appendChild(heirsTitle);

  if (vault.heirs.length === 0) {
    heirsCard.appendChild(el("p", { text: "No heirs listed.", attrs: { style: "color:var(--text-muted)" } }));
  } else {
    const table = document.createElement("table");
    table.className = "heirs-table";
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    for (const th of ["Address", "Share", "Claimable", "Claimed"]) {
      const cell = document.createElement("th");
      cell.textContent = th;
      headerRow.appendChild(cell);
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    vault.heirs.forEach((heir, i) => {
      const row = document.createElement("tr");

      const addrCell = document.createElement("td");
      addrCell.textContent = `${heir.address.slice(0, 8)}…${heir.address.slice(-6)}`;
      addrCell.title = heir.address;
      addrCell.appendChild(buildCopyButton(heir.address));

      const shareCell = document.createElement("td");
      shareCell.textContent = `${bpsToPercent(heir.bps)} (${heir.bps} bps)`;

      const claimableCell = document.createElement("td");
      const claimableAmt = vault.claimableAmounts[i] ?? 0n;
      claimableCell.textContent = claimableAmt > 0n
        ? stroopsToXlm(claimableAmt)
        : (vault.status === "Active" ? "not yet" : "0");

      const claimedCell = document.createElement("td");
      claimedCell.className = heir.claimed ? "claimed-yes" : "claimed-no";
      claimedCell.textContent = heir.claimed ? "✓ Yes" : "No";

      row.appendChild(addrCell);
      row.appendChild(shareCell);
      row.appendChild(claimableCell);
      row.appendChild(claimedCell);
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    heirsCard.appendChild(table);
  }
  container.appendChild(heirsCard);

  // Calendar reminder (owner view)
  if (vault.status === "Active") {
    const calCard = el("div", { className: "card" });
    calCard.appendChild(el("div", { className: "card-title", text: "Owner Actions" }));

    const calBtn = el("button", {
      className: "btn btn-secondary",
      text: "📅 Add reminder to my calendar",
      attrs: { type: "button" },
    });
    calBtn.addEventListener("click", () => {
      const ics = generateHeartbeatIcs({
        contractId: vault.owner, // show contract, not owner, in description
        vaultId: vault.vaultId,
        deadlineUnixSecs: vault.deadline,
      });
      downloadIcs(`vault-${vault.vaultId}-heartbeat.ics`, ics);
    });

    const calNote = el("p", {
      text: "Downloads a .ics calendar file with reminders 24h and 1h before the deadline. This is a convenience only — the contract does not send notifications.",
      attrs: { style: "font-size:0.85rem;color:var(--text-muted);margin-top:0.5rem;" },
    });

    calCard.appendChild(calBtn);
    calCard.appendChild(calNote);
    container.appendChild(calCard);
  }

  announce(`Vault ${vault.vaultId} loaded. Status: ${vault.status}.`);
}

function buildStatusBadge(status: VaultView["status"]): HTMLElement {
  const badge = el("span", {
    className: `status-badge status-${status.toLowerCase()}`,
    text: status,
    attrs: { "aria-label": `Status: ${status}` },
  });
  return badge;
}

function buildStatusDescription(vault: VaultView): HTMLElement {
  const descriptions: Record<VaultView["status"], string> = {
    Active:
      "The vault is live. The owner can deposit, withdraw, send a heartbeat, or close the vault. Heirs cannot claim yet.",
    Matured:
      "The deadline has passed. The owner can no longer heartbeat or withdraw. Each heir can now claim their proportional share.",
    Closed:
      "The owner closed the vault before maturity. All funds were returned to the owner. No further actions are possible.",
    Settled:
      "All heirs have claimed their shares. The vault is fully settled and the balance is zero.",
  };

  return el("p", {
    text: descriptions[vault.status],
    attrs: { style: "color:var(--text-muted);font-size:0.9rem;margin-bottom:1rem;" },
  });
}

function buildCountdownBlock(vault: VaultView, secsLeft: number, ledgerNow: number): HTMLElement {
  const wrapper = el("div", { className: "countdown-wrapper" });

  const leftCol = el("div");
  const label = el("div", {
    className: "countdown-label",
    text: vault.status === "Active" ? "Time until deadline" : "Deadline passed",
  });
  const value = el("div", {
    className: "countdown-value",
    text: formatCountdown(secsLeft),
  });
  leftCol.appendChild(label);
  leftCol.appendChild(value);

  const rightCol = el("div");
  const clockDiff = Math.abs(ledgerNow - Math.floor(Date.now() / 1000));
  const clockNote = el("div", {
    className: "ledger-clock-note",
    text:
      clockDiff > 60
        ? `⚠ Browser clock differs from ledger time by ${clockDiff}s. The contract uses ledger time.`
        : `Ledger time used. The contract judges deadlines by ledger time, not your browser clock.`,
  });
  rightCol.appendChild(clockNote);

  wrapper.appendChild(leftCol);
  wrapper.appendChild(rightCol);
  return wrapper;
}

function metaItem(label: string, value: string): HTMLElement {
  const item = el("div", { className: "vault-meta-item" });
  const labelEl = el("div", { className: "vault-meta-label", text: label });
  const valueEl = el("div", {
    className: "vault-meta-value",
    text: value,
    attrs: { title: value },
  });
  item.appendChild(labelEl);
  item.appendChild(valueEl);
  return item;
}

// Export for testing
export { state as _readState };
// Suppress unused import warning
