/**
 * Error map tests.
 * Parses lib.rs to extract the Error enum and verifies that CONTRACT_ERRORS
 * has an entry for every code and name. Fails if any code or name diverges.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { CONTRACT_ERRORS, formatContractError, formatRpcError } from "../errors.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** Extract error variants from lib.rs Error enum. */
function parseErrorsFromLibRs(): Map<number, string> {
  const libRsPath = join(__dirname, "../../../contracts/heirloom-vault/src/lib.rs");
  const src = readFileSync(libRsPath, "utf-8");

  // Find the Error enum block
  const enumMatch = src.match(/pub enum Error \{([^}]+)\}/s);
  if (!enumMatch) throw new Error("Could not find Error enum in lib.rs");

  const enumBody = enumMatch[1];

  const errors = new Map<number, string>();

  // Match lines like: "    Name = 1,"
  const lineRegex = /^\s+([A-Za-z]+)\s*=\s*(\d+)\s*,/gm;
  let m: RegExpExecArray | null;
  while ((m = lineRegex.exec(enumBody)) !== null) {
    errors.set(parseInt(m[2], 10), m[1]);
  }

  return errors;
}

describe("CONTRACT_ERRORS matches lib.rs Error enum", () => {
  const libErrors = parseErrorsFromLibRs();

  it("has the same number of entries as lib.rs", () => {
    expect(Object.keys(CONTRACT_ERRORS).length).toBe(libErrors.size);
  });

  for (const [code, name] of libErrors) {
    it(`code ${code} maps to name ${name}`, () => {
      const entry = CONTRACT_ERRORS[code];
      expect(entry, `Missing entry for code ${code}`).toBeDefined();
      expect(entry.name).toBe(name);
    });
  }

  it("has no extra codes not in lib.rs", () => {
    for (const code of Object.keys(CONTRACT_ERRORS).map(Number)) {
      expect(libErrors.has(code), `Extra code ${code} in CONTRACT_ERRORS`).toBe(true);
    }
  });
});

describe("formatContractError", () => {
  it("formats a known error", () => {
    const result = formatContractError(10);
    expect(result).toContain("VaultNotFound");
    expect(result).toContain("10");
  });

  it("formats an unknown error code", () => {
    const result = formatContractError(999);
    expect(result).toContain("999");
    expect(result).toContain("Unknown");
  });

  it("includes description for each known error", () => {
    for (const [code] of Object.entries(CONTRACT_ERRORS)) {
      const result = formatContractError(Number(code));
      expect(result.length).toBeGreaterThan(10);
    }
  });
});

describe("formatRpcError", () => {
  it("extracts contract error from Error(Contract, V0(N)) message", () => {
    const err = new Error("Error(Contract, V0(13))");
    const result = formatRpcError(err);
    expect(result).toContain("NotMatured");
  });

  it("handles string input", () => {
    expect(formatRpcError("some error")).toBe("some error");
  });

  it("handles null", () => {
    expect(formatRpcError(null)).toBe("Unknown error.");
  });

  it("handles auth failure message", () => {
    const err = new Error("authorization failed");
    const result = formatRpcError(err);
    expect(result).toContain("Authorization failed");
  });

  it("handles Error object with plain message", () => {
    const err = new Error("RPC timeout");
    expect(formatRpcError(err)).toBe("RPC timeout");
  });
});
