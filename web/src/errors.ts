/**
 * Contract error codes mapped to names and plain-language descriptions.
 *
 * These are derived from the Error enum in contracts/heirloom-vault/src/lib.rs.
 * The test in errors.test.ts parses lib.rs and fails if this map diverges.
 */

export interface ContractErrorInfo {
  name: string;
  description: string;
}

export const CONTRACT_ERRORS: Record<number, ContractErrorInfo> = {
  1: {
    name: "AlreadyInitialized",
    description: "The contract has already been initialised; init() cannot be called twice.",
  },
  2: {
    name: "NotInitialized",
    description: "The contract has not been initialised yet; call init() first.",
  },
  3: {
    name: "IntervalTooShort",
    description: "The interval_secs value is below the minimum allowed by this contract.",
  },
  4: {
    name: "NoHeirs",
    description: "At least one heir is required to create a vault.",
  },
  5: {
    name: "TooManyHeirs",
    description: "A vault may have at most 10 heirs.",
  },
  6: {
    name: "ZeroBps",
    description: "Every heir's basis-point share must be at least 1 (0.01%).",
  },
  7: {
    name: "BadBpsSum",
    description: "Heir shares must sum to exactly 10,000 basis points (100%).",
  },
  8: {
    name: "DuplicateHeir",
    description: "Two heirs share the same address; every heir must be unique.",
  },
  9: {
    name: "OwnerIsHeir",
    description: "The vault owner cannot also be listed as an heir.",
  },
  10: {
    name: "VaultNotFound",
    description: "No vault exists with this id.",
  },
  11: {
    name: "VaultClosed",
    description: "The vault was closed by the owner; no further actions are allowed.",
  },
  12: {
    name: "VaultMatured",
    description: "The deadline has passed; this action is only allowed before maturity.",
  },
  13: {
    name: "NotMatured",
    description: "The deadline has not passed yet; claims are only allowed after maturity.",
  },
  14: {
    name: "InvalidAmount",
    description: "The amount must be greater than zero.",
  },
  15: {
    name: "InsufficientBalance",
    description: "The withdraw amount exceeds the vault balance.",
  },
  16: {
    name: "NotAnHeir",
    description: "The caller is not listed as an heir of this vault.",
  },
  17: {
    name: "AlreadyClaimed",
    description: "This heir has already claimed their share.",
  },
  18: {
    name: "AlreadySettled",
    description: "All heirs have claimed; the vault is fully settled.",
  },
  19: {
    name: "Overflow",
    description: "Arithmetic overflow during balance computation.",
  },
};

/** Format a contract error code as a human-readable string. */
export function formatContractError(code: number): string {
  const info = CONTRACT_ERRORS[code];
  if (info) {
    return `${info.name} (code ${code}): ${info.description}`;
  }
  return `Unknown contract error (code ${code}).`;
}

/**
 * Parse a Soroban diagnostic error and extract a contract error code, if any.
 * Returns null if the error is not a recognised contract error.
 */
export function parseContractErrorCode(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  // Try extracting from result.error.code path
  if ("result" in obj) {
    const result = obj.result as Record<string, unknown>;
    if (result && typeof result.error === "object" && result.error !== null) {
      const err = result.error as Record<string, unknown>;
      if (typeof err.code === "number") return err.code;
    }
  }

  // Try a numeric error code on the top level
  if (typeof obj.code === "number") return obj.code;

  return null;
}

export function formatRpcError(error: unknown): string {
  if (!error) return "Unknown error.";
  if (typeof error === "string") return error;
  if (error instanceof Error) {
    const msg = error.message;
    // Look for contract error code in the message
    const match = msg.match(/Error\(Contract, V0\((\d+)\)\)/);
    if (match) {
      return formatContractError(parseInt(match[1], 10));
    }
    // Auth failure
    if (msg.includes("auth") || msg.includes("Auth") || msg.includes("authorization")) {
      return "Authorization failed: make sure you are signing with the correct account.";
    }
    return msg;
  }
  if (typeof error === "object") {
    const obj = error as Record<string, unknown>;
    if (typeof obj.message === "string") return formatRpcError({ message: obj.message } as Error);
    return JSON.stringify(error);
  }
  return String(error);
}
