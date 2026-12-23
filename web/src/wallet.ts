/**
 * Signing modes: Freighter wallet, throwaway keypair, and existing testnet key.
 *
 * Key-handling rules (all modes):
 * - Secret key lives only in module-level memory (a closure), never in
 *   localStorage, sessionStorage, cookies, the URL, logs, error messages,
 *   the DOM after connect, or network requests other than local signing.
 * - Only the public key is shown in the UI.
 * - Closing the tab destroys the key irrecoverably.
 * - The input field is cleared immediately after the key is accepted.
 * - Disconnect clears the key from memory and clears any residual input.
 *
 * "Existing testnet key" mode:
 * - The user pastes a known testnet secret key (S…) into a password-type
 *   field. The page validates the key, stores the Keypair in memory, clears
 *   the field, and shows only the derived public key.
 * - Intended for switching between owner and heir roles in one browser tab
 *   without installing a wallet extension.
 * - Testnet only. Never paste a key that holds real funds.
 */

import { Keypair, TransactionBuilder, Networks } from "@stellar/stellar-sdk";
import { FRIENDBOT_URL, NETWORK_PASSPHRASE } from "./contract.js";

export type SignMode = "freighter" | "throwaway" | "existing" | "none";

export interface WalletState {
  mode: SignMode;
  publicKey: string | null;
}

// ---------------------------------------------------------------------------
// Shared keypair slot — holds whichever key is currently active
// (throwaway or existing). One slot; one active key at a time.
// ---------------------------------------------------------------------------

let _activeKeypair: Keypair | null = null;

/** Return the public key of the active keypair, or null. */
export function getActivePublicKey(): string | null {
  return _activeKeypair?.publicKey() ?? null;
}

// ---------------------------------------------------------------------------
// Throwaway key
// ---------------------------------------------------------------------------

/** Generate a new throwaway keypair and fund it via friendbot. */
export async function createThrowawayKey(): Promise<string> {
  _activeKeypair = Keypair.random();
  const pub = _activeKeypair.publicKey();

  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(pub)}`);
  if (!res.ok) {
    _activeKeypair = null;
    throw new Error(`Friendbot funding failed: HTTP ${res.status}`);
  }

  return pub;
}

// ---------------------------------------------------------------------------
// Existing testnet key
// ---------------------------------------------------------------------------

/**
 * Load an existing testnet secret key.
 * Validates that it is a well-formed Stellar secret key, stores the Keypair
 * in memory, and returns the derived public key. The caller must clear the
 * input field immediately after this returns.
 *
 * Throws a plain string error if the key is invalid. The error message never
 * contains or echoes the input value.
 */
export function loadExistingKey(rawInput: string): string {
  // Trim but do not echo the value in any error message
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error("Enter a secret key.");
  }
  if (!trimmed.startsWith("S") || trimmed.length !== 56) {
    throw new Error("Not a valid testnet secret key. It must start with S and be 56 characters.");
  }
  let kp: Keypair;
  try {
    kp = Keypair.fromSecret(trimmed);
  } catch {
    throw new Error("Not a valid secret key — could not decode it.");
  }
  _activeKeypair = kp;
  return kp.publicKey();
}

// ---------------------------------------------------------------------------
// Disconnect / clear
// ---------------------------------------------------------------------------

/** Clear the active keypair from memory. */
export function clearActiveKey(): void {
  _activeKeypair = null;
}

// ---------------------------------------------------------------------------
// Signing
// ---------------------------------------------------------------------------

/** Sign a transaction XDR string with the active throwaway/existing keypair. */
export function signWithActiveKey(txXdr: string): string {
  if (!_activeKeypair) throw new Error("No key loaded — connect a wallet first.");
  const tx = TransactionBuilder.fromXDR(txXdr, NETWORK_PASSPHRASE);
  tx.sign(_activeKeypair);
  return tx.toXDR();
}

// ---------------------------------------------------------------------------
// Freighter wallet
// ---------------------------------------------------------------------------

/** Check if the Freighter browser extension is available. */
export function isFreighterAvailable(): boolean {
  return typeof window !== "undefined" && "freighter" in window;
}

/** Request Freighter to sign a transaction. */
export async function signWithFreighter(txXdr: string): Promise<string> {
  if (!isFreighterAvailable()) {
    throw new Error(
      "Freighter is not installed. Install the Freighter browser extension to use wallet mode.",
    );
  }

  const freighterApi = await import("@stellar/freighter-api");

  const response = await freighterApi.signTransaction(txXdr, {
    networkPassphrase: NETWORK_PASSPHRASE,
  });

  if (response.error) {
    throw new Error(`Freighter signing error.`);
  }

  return response.signedTxXdr ?? txXdr;
}

/** Get the connected Freighter address. */
export async function getFreighterPublicKey(): Promise<string> {
  if (!isFreighterAvailable()) {
    throw new Error("Freighter is not installed.");
  }

  const freighterApi = await import("@stellar/freighter-api");
  const response = await freighterApi.getAddress();

  if (response.error) {
    throw new Error(`Freighter error.`);
  }

  return response.address ?? "";
}

/** Sign a transaction with whichever mode is active. */
export async function signTransaction(txXdr: string, mode: SignMode): Promise<string> {
  if (mode === "throwaway" || mode === "existing") return signWithActiveKey(txXdr);
  if (mode === "freighter") return signWithFreighter(txXdr);
  throw new Error("No signing mode selected. Connect a wallet or generate a throwaway key.");
}

// ---------------------------------------------------------------------------
// Legacy compatibility shims (used by tests that import these names directly)
// ---------------------------------------------------------------------------

/** @deprecated Use clearActiveKey() */
export function clearThrowawayKey(): void {
  clearActiveKey();
}

/** @deprecated Use getActivePublicKey() */
export function getThrowawayPublicKey(): string | null {
  return getActivePublicKey();
}

// Suppress unused import warning
void Networks;
