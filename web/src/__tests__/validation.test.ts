import { describe, it, expect } from "vitest";
import { validateHeirs, isValidAddress, validateShareInput, validateAmount } from "../validation.js";
import type { HeirRow } from "../validation.js";

const OWNER = "GDXL77GNEZUXOIGR4U4HPV4Q3VX6O5J5ZGFB67WBAG2FEKWVPHVH5JVC";
const HEIR1 = "GDGRKCNKU7P5KETYDKRRODVSTCKY4IAK6HR3TNBZJ5NUZ4NVAF3UM2HN";
const HEIR2 = "GCDR4ZFRLJOSDYLDFZ7RIY35QHXZWS2UHB5BEZUQYHQ43A3VUERABIIM";
const HEIR3 = "GBDHZVP7TSDT64N37HGULAHQJXAQUUWUAZKIHZHS4LIKOAGYFOZA2VFB";

describe("isValidAddress", () => {
  it("accepts a valid G address", () => {
    expect(isValidAddress(OWNER)).toBe(true);
  });
  it("rejects an empty string", () => {
    expect(isValidAddress("")).toBe(false);
  });
  it("rejects a truncated address", () => {
    expect(isValidAddress("GDXL77GNEZUX")).toBe(false);
  });
  it("rejects a C address (contract)", () => {
    // C addresses are not valid Ed25519 public keys
    expect(isValidAddress("CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7")).toBe(false);
  });
});

describe("validateHeirs — NoHeirs", () => {
  it("fails with empty list", () => {
    const r = validateHeirs(OWNER, []);
    expect(r.valid).toBe(false);
    expect(r.error).toContain("heir");
  });
});

describe("validateHeirs — TooManyHeirs", () => {
  it("fails with 11 heirs", () => {
    const rows: HeirRow[] = Array.from({ length: 11 }, (_) => ({
      address: HEIR1,
      percentStr: "9.09",
    }));
    const r = validateHeirs(OWNER, rows);
    expect(r.valid).toBe(false);
    expect(r.error).toContain("10");
  });
});

describe("validateHeirs — ZeroBps", () => {
  it("fails when share is 0", () => {
    const rows: HeirRow[] = [{ address: HEIR1, percentStr: "0" }];
    const r = validateHeirs(OWNER, rows);
    expect(r.valid).toBe(false);
    expect(r.error).toContain("0.01%");
  });

  it("fails when share is below 0.01%", () => {
    const rows: HeirRow[] = [{ address: HEIR1, percentStr: "0.001" }];
    const r = validateHeirs(OWNER, rows);
    expect(r.valid).toBe(false);
  });
});

describe("validateHeirs — BadBpsSum", () => {
  it("fails when shares do not sum to 100%", () => {
    const rows: HeirRow[] = [
      { address: HEIR1, percentStr: "50" },
      { address: HEIR2, percentStr: "49" },
    ];
    const r = validateHeirs(OWNER, rows);
    expect(r.valid).toBe(false);
    expect(r.error).toContain("100%");
  });

  it("passes when shares sum exactly to 100%", () => {
    const rows: HeirRow[] = [
      { address: HEIR1, percentStr: "50" },
      { address: HEIR2, percentStr: "30" },
      { address: HEIR3, percentStr: "20" },
    ];
    const r = validateHeirs(OWNER, rows);
    expect(r.valid).toBe(true);
  });
});

describe("validateHeirs — DuplicateHeir", () => {
  it("fails with duplicate addresses", () => {
    const rows: HeirRow[] = [
      { address: HEIR1, percentStr: "50" },
      { address: HEIR1, percentStr: "50" },
    ];
    const r = validateHeirs(OWNER, rows);
    expect(r.valid).toBe(false);
    expect(r.error).toContain("duplicate");
  });
});

describe("validateHeirs — OwnerIsHeir", () => {
  it("fails when owner is listed as heir", () => {
    const rows: HeirRow[] = [
      { address: OWNER, percentStr: "50" },
      { address: HEIR2, percentStr: "50" },
    ];
    const r = validateHeirs(OWNER, rows);
    expect(r.valid).toBe(false);
    expect(r.error?.toLowerCase()).toContain("owner");
  });
});

describe("validateHeirs — invalid address", () => {
  it("fails with an invalid address", () => {
    const rows: HeirRow[] = [{ address: "not-an-address", percentStr: "100" }];
    const r = validateHeirs(OWNER, rows);
    expect(r.valid).toBe(false);
    expect(r.error).toContain("valid Stellar address");
  });
});

describe("validateHeirs — IntervalTooShort", () => {
  it("fails when interval is below minimum", () => {
    const rows: HeirRow[] = [{ address: HEIR1, percentStr: "100" }];
    const r = validateHeirs(OWNER, rows, 60, 30);
    expect(r.valid).toBe(false);
    expect(r.error).toContain("minimum");
  });

  it("passes when interval meets minimum", () => {
    const rows: HeirRow[] = [{ address: HEIR1, percentStr: "100" }];
    const r = validateHeirs(OWNER, rows, 60, 60);
    expect(r.valid).toBe(true);
  });
});

describe("validateHeirs — full valid case", () => {
  it("passes for the evidence heirs (50/30/20)", () => {
    const rows: HeirRow[] = [
      { address: HEIR1, percentStr: "50" },
      { address: HEIR2, percentStr: "30" },
      { address: HEIR3, percentStr: "20" },
    ];
    const r = validateHeirs(OWNER, rows);
    expect(r.valid).toBe(true);
    expect(r.error).toBeUndefined();
  });
});

describe("validateShareInput", () => {
  it("accepts valid percent", () => {
    expect(validateShareInput("50").valid).toBe(true);
  });
  it("rejects 0", () => {
    expect(validateShareInput("0").valid).toBe(false);
  });
  it("rejects negative", () => {
    expect(validateShareInput("-1").valid).toBe(false);
  });
  it("rejects > 100", () => {
    expect(validateShareInput("101").valid).toBe(false);
  });
  it("rejects non-numeric", () => {
    expect(validateShareInput("abc").valid).toBe(false);
  });
  it("accepts 0.01 (1 bps)", () => {
    expect(validateShareInput("0.01").valid).toBe(true);
  });
  it("rejects 0.001 (< 1 bps)", () => {
    expect(validateShareInput("0.001").valid).toBe(false);
  });
});

describe("validateAmount", () => {
  it("accepts positive amount", () => {
    expect(validateAmount("1000").valid).toBe(true);
  });
  it("rejects empty string", () => {
    expect(validateAmount("").valid).toBe(false);
  });
  it("rejects zero", () => {
    // Note: BigInt("0") is 0n; 0 <= 0 is true
    expect(validateAmount("0").valid).toBe(false);
  });
});
