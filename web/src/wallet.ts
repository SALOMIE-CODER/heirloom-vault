/**
 * Signing modes: Freighter wallet and throwaway keypair.
 *
 * Key-handling rules:
 * - Throwaway key: lives only in module-level memory (a closure).
 * - Never stored in localStorage, sessionStorage, URL, or logs.
 * - Only the public key is shown in the UI.
 * - Closing the tab destroys the key irrecoverably.
 */

import { Keypair, TransactionBuilder, Networks } from "@stellar/stellar-sdk";
import { FRIENDBOT_URL, NETWORK_PASSPHRASE } from "./contract.js";

export type SignMode = "freighter" | "throwaway" | "none";

export interface WalletState {
  mode: SignMode;
  publicKey: string | null;
}

// ---------------------------------------------------------------------------
// Throwaway key — lives only in this closure
// ---------------------------------------------------------------------------

let _throwawayKeypair: Keypair | null = null;

export function getThrowawayPublicKey(): string | null {
  return _throwawayKeypair?.publicKey() ?? null;
}

/** Generate a new throwaway keypair and fund it via friendbot. */
export async function createThrowawayKey(): Promise<string> {
  _throwawayKeypair = Keypair.random();
  const pub = _throwawayKeypair.publicKey();

  // Fund via friendbot
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(pub)}`);
  if (!res.ok) {
    _throwawayKeypair = null;
    throw new Error(`Friendbot funding failed: HTTP ${res.status}`);
  }

  return pub;
}

/** Sign a transaction XDR string with the throwaway key. */
export function signWithThrowaway(txXdr: string): string {
  if (!_throwawayKeypair) throw new Error("No throwaway key — generate one first.");
  // TransactionBuilder.fromXDR handles both v1 and fee-bump transactions in stellar-sdk v13
  const tx = TransactionBuilder.fromXDR(txXdr, NETWORK_PASSPHRASE);
  tx.sign(_throwawayKeypair);
  return tx.toXDR();
}

/** Clear the throwaway key from memory. */
export function clearThrowawayKey(): void {
  _throwawayKeypair = null;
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

  // Use dynamic import to avoid bundling Freighter API as a hard requirement
  const freighterApi = await import("@stellar/freighter-api");

  const response = await freighterApi.signTransaction(txXdr, {
    networkPassphrase: NETWORK_PASSPHRASE,
  });

  if (response.error) {
    throw new Error(`Freighter error: ${String(response.error)}`);
  }

  return response.signedTxXdr ?? txXdr;
}

/** Get the connected Freighter address. */
export async function getFreighterPublicKey(): Promise<string> {
  if (!isFreighterAvailable()) {
    throw new Error("Freighter is not installed.");
  }

  const freighterApi = await import("@stellar/freighter-api");
  // Freighter v6: getAddress() returns { address, error? }
  const response = await freighterApi.getAddress();

  if (response.error) {
    throw new Error(`Freighter error: ${String(response.error)}`);
  }

  return response.address ?? "";
}

/** Sign a transaction with whichever mode is active. */
export async function signTransaction(txXdr: string, mode: SignMode): Promise<string> {
  if (mode === "throwaway") return signWithThrowaway(txXdr);
  if (mode === "freighter") return signWithFreighter(txXdr);
  throw new Error("No signing mode selected. Connect a wallet or generate a throwaway key.");
}

// Suppress unused import warning
void Networks;
