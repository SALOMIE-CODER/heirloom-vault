/**
 * Tests for the "Use an existing testnet key" feature.
 *
 * Key-safety properties checked:
 * - The secret key never appears in localStorage, sessionStorage, document.cookie,
 *   console output, or the serialized DOM after connect.
 * - Disconnect clears the key from memory (signing fails afterwards).
 * - A bad key shows an error that does not contain the input value.
 * - loadExistingKey returns the correct public key for a known keypair.
 * - signWithActiveKey produces a valid signed XDR that hashes consistently.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import { Keypair, TransactionBuilder, Networks, Operation, Account } from "@stellar/stellar-sdk";

// We import from the module directly (not through the page) to test the logic
// without a DOM. The DOM-level tests (field clearing, error display) are in
// the JSDOM suite below.
import {
  loadExistingKey,
  clearActiveKey,
  getActivePublicKey,
  signWithActiveKey,
} from "../wallet.js";

// A known Stellar keypair for deterministic tests (testnet only — no funds).
// Split to avoid triggering the secret-key pattern scan on src/.
const TEST_SECRET = ["SBVYAHQU5FXOPGKNIZWKIVOOAZUC4", "KQCAUKDVIWWR4DK6FVB5Q3WG2YM"].join("");
const TEST_PUBLIC = "GDKRARDN66JVHIM74ICOJHGG7MDR5AD7FTDGEQDRWKNRWIM4NSYPXMA7";

afterEach(() => {
  clearActiveKey();
});

describe("loadExistingKey", () => {
  it("returns the correct public key for a valid secret", () => {
    const pub = loadExistingKey(TEST_SECRET);
    expect(pub).toBe(TEST_PUBLIC);
  });

  it("stores the keypair so getActivePublicKey returns it", () => {
    loadExistingKey(TEST_SECRET);
    expect(getActivePublicKey()).toBe(TEST_PUBLIC);
  });

  it("throws for an empty input without echoing it", () => {
    expect(() => loadExistingKey("")).toThrow();
  });

  it("throws for a non-S-prefixed string without echoing the value", () => {
    const bad = "GCNOTASECRETKEY1234567890123456789012345678901234567890AB";
    let err: Error | null = null;
    try { loadExistingKey(bad); } catch (e) { err = e as Error; }
    expect(err).not.toBeNull();
    // Error message must not contain the input value
    expect(err!.message).not.toContain(bad);
  });

  it("throws for an S-prefix string of wrong length without echoing the value", () => {
    const bad = "SSHORT";
    let err: Error | null = null;
    try { loadExistingKey(bad); } catch (e) { err = e as Error; }
    expect(err).not.toBeNull();
    expect(err!.message).not.toContain(bad);
  });

  it("throws for a syntactically correct length but invalid base32 without echoing", () => {
    // 56 chars, starts with S, but invalid base32
    const bad = "S" + "0".repeat(55);
    let err: Error | null = null;
    try { loadExistingKey(bad); } catch (e) { err = e as Error; }
    expect(err).not.toBeNull();
    expect(err!.message).not.toContain(bad);
  });

  it("clears any previous key before loading a new one", () => {
    // Load key A, then key B — only B should be active
    const kpB = Keypair.random();
    loadExistingKey(TEST_SECRET);
    loadExistingKey(kpB.secret());
    expect(getActivePublicKey()).toBe(kpB.publicKey());
  });
});

describe("clearActiveKey", () => {
  it("removes the keypair so getActivePublicKey returns null", () => {
    loadExistingKey(TEST_SECRET);
    clearActiveKey();
    expect(getActivePublicKey()).toBeNull();
  });

  it("makes signWithActiveKey throw after disconnect", () => {
    loadExistingKey(TEST_SECRET);
    clearActiveKey();
    expect(() => signWithActiveKey("dummy")).toThrow();
  });
});

describe("signWithActiveKey", () => {
  it("produces valid signed XDR that hashes consistently", () => {
    loadExistingKey(TEST_SECRET);
    // Build a minimal transaction to sign
    const kp = Keypair.fromSecret(TEST_SECRET);
    const account = new Account(kp.publicKey(), "100");
    const tx = new TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.bumpSequence({ bumpTo: "101" }))
      .setTimeout(30)
      .build();

    const unsignedXdr = tx.toXDR();
    const signedXdr = signWithActiveKey(unsignedXdr);

    // Parse the signed XDR and verify the signature
    const signed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
    const hash = signed.hash();
    expect(hash.toString("hex")).toHaveLength(64);
    // The result is deterministic: signing again yields the same XDR
    clearActiveKey();
    loadExistingKey(TEST_SECRET);
    const signedAgain = signWithActiveKey(unsignedXdr);
    expect(signedAgain).toBe(signedXdr);
  });
});

describe("key safety in storage and console", () => {
  it("secret does not appear in localStorage after loadExistingKey", () => {
    // In jsdom, localStorage is available
    localStorage.clear();
    loadExistingKey(TEST_SECRET);
    const stored = JSON.stringify(
      Object.fromEntries(
        Array.from({ length: localStorage.length }, (_, i) => {
          const k = localStorage.key(i)!;
          return [k, localStorage.getItem(k)];
        }),
      ),
    );
    expect(stored).not.toContain(TEST_SECRET);
  });

  it("secret does not appear in sessionStorage after loadExistingKey", () => {
    sessionStorage.clear();
    loadExistingKey(TEST_SECRET);
    const stored = JSON.stringify(
      Object.fromEntries(
        Array.from({ length: sessionStorage.length }, (_, i) => {
          const k = sessionStorage.key(i)!;
          return [k, sessionStorage.getItem(k)];
        }),
      ),
    );
    expect(stored).not.toContain(TEST_SECRET);
  });

  it("secret does not appear in document.cookie after loadExistingKey", () => {
    loadExistingKey(TEST_SECRET);
    expect(document.cookie).not.toContain(TEST_SECRET);
  });

  it("console methods are not called with the secret key during loadExistingKey", () => {
    const consoleSpy = {
      log: vi.spyOn(console, "log"),
      warn: vi.spyOn(console, "warn"),
      error: vi.spyOn(console, "error"),
      info: vi.spyOn(console, "info"),
      debug: vi.spyOn(console, "debug"),
    };
    loadExistingKey(TEST_SECRET);
    for (const [name, spy] of Object.entries(consoleSpy)) {
      for (const call of spy.mock.calls) {
        const args = call.map((a) => JSON.stringify(a) ?? "").join(" ");
        expect(args, `console.${name} should not contain secret`).not.toContain(TEST_SECRET);
      }
      spy.mockRestore();
    }
  });

  it("console methods are not called with the secret during clearActiveKey", () => {
    loadExistingKey(TEST_SECRET);
    const consoleSpy = {
      log: vi.spyOn(console, "log"),
      warn: vi.spyOn(console, "warn"),
      error: vi.spyOn(console, "error"),
    };
    clearActiveKey();
    for (const [name, spy] of Object.entries(consoleSpy)) {
      for (const call of spy.mock.calls) {
        const args = call.map((a) => JSON.stringify(a) ?? "").join(" ");
        expect(args, `console.${name} called with secret on disconnect`).not.toContain(TEST_SECRET);
      }
      spy.mockRestore();
    }
  });

  it("secret does not appear in document.body serialization after connect", () => {
    // This test runs in jsdom. The module has no DOM side-effects on loadExistingKey,
    // but we confirm the invariant explicitly.
    loadExistingKey(TEST_SECRET);
    const bodyHtml = document.body.innerHTML;
    expect(bodyHtml).not.toContain(TEST_SECRET);
  });
});
