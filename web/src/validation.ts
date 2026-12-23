/**
 * Client-side validation for vault creation inputs.
 * Rules mirror the contract's rules exactly (from lib.rs).
 */

import { StrKey } from "@stellar/stellar-sdk";
import { percentToBps, BPS_TOTAL } from "./format.js";

export interface HeirRow {
  address: string;
  percentStr: string; // e.g. "50" or "33.3"
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

/** Validate a Stellar address. */
export function isValidAddress(addr: string): boolean {
  try {
    return StrKey.isValidEd25519PublicKey(addr.trim());
  } catch {
    return false;
  }
}

/** Validate the heirs list against all contract rules. Returns the first broken rule. */
export function validateHeirs(
  ownerAddress: string,
  heirs: HeirRow[],
  minIntervalSecs?: number,
  intervalSecs?: number,
): ValidationResult {
  if (heirs.length === 0) {
    return { valid: false, error: "At least one heir is required." };
  }
  if (heirs.length > 10) {
    return { valid: false, error: "A vault may have at most 10 heirs." };
  }

  let bpsSum = 0;
  const seenAddresses = new Set<string>();

  for (let i = 0; i < heirs.length; i++) {
    const h = heirs[i];
    const addr = h.address.trim();

    if (!isValidAddress(addr)) {
      return {
        valid: false,
        error: `Heir ${i + 1}: "${addr}" is not a valid Stellar address.`,
      };
    }

    const bps = percentToBps(h.percentStr);
    if (isNaN(bps) || bps < 1) {
      return {
        valid: false,
        error: `Heir ${i + 1}: share must be at least 0.01% (1 basis point).`,
      };
    }

    if (addr === ownerAddress.trim()) {
      return {
        valid: false,
        error: `Heir ${i + 1}: the vault owner cannot also be an heir.`,
      };
    }

    if (seenAddresses.has(addr)) {
      return {
        valid: false,
        error: `Heir ${i + 1}: duplicate address — every heir must be unique.`,
      };
    }
    seenAddresses.add(addr);

    bpsSum += bps;
  }

  if (bpsSum !== BPS_TOTAL) {
    const pct = (bpsSum / 100).toFixed(2);
    return {
      valid: false,
      error: `Shares sum to ${pct}% (${bpsSum} bps); they must sum to exactly 100% (10,000 bps).`,
    };
  }

  if (
    minIntervalSecs !== undefined &&
    intervalSecs !== undefined &&
    intervalSecs < minIntervalSecs
  ) {
    return {
      valid: false,
      error: `Interval (${intervalSecs}s) is below the minimum allowed by this contract (${minIntervalSecs}s).`,
    };
  }

  return { valid: true };
}

/** Validate a single percentage string input for a share. */
export function validateShareInput(percentStr: string): ValidationResult {
  const p = parseFloat(percentStr);
  if (isNaN(p)) return { valid: false, error: "Enter a valid number." };
  if (p <= 0) return { valid: false, error: "Share must be greater than 0%." };
  if (p > 100) return { valid: false, error: "Share cannot exceed 100%." };
  const bps = percentToBps(percentStr);
  if (bps < 1) return { valid: false, error: "Share must be at least 0.01% (1 basis point)." };
  return { valid: true };
}

/** Validate an amount input (stroop count). */
export function validateAmount(raw: string): ValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, error: "Enter an amount." };
  const n = BigInt(trimmed);
  if (n <= 0n) return { valid: false, error: "Amount must be greater than zero." };
  return { valid: true };
}

/** Validate a vault id input. */
export function validateVaultId(raw: string): ValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, error: "Enter a vault id." };
  const n = parseInt(trimmed, 10);
  if (isNaN(n) || n < 0) return { valid: false, error: "Vault id must be a non-negative integer." };
  return { valid: true };
}
