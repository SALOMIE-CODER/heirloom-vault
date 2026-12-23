import { describe, it, expect } from "vitest";
import {
  stroopsToXlm,
  bpsToPercent,
  percentToBps,
  formatCountdown,
  secsUntilDeadline,
  formatBalance,
  formatInterval,
  formatLocalDatetime,
  formatUtcDatetime,
} from "../format.js";

describe("stroopsToXlm", () => {
  it("converts whole XLM", () => {
    expect(stroopsToXlm(10_000_000n)).toBe("1 XLM");
  });
  it("converts zero", () => {
    expect(stroopsToXlm(0n)).toBe("0 XLM");
  });
  it("converts fractional XLM", () => {
    expect(stroopsToXlm(1_968_128n)).toBe("0.1968128 XLM");
  });
  it("converts large amounts", () => {
    expect(stroopsToXlm(1_000_000_000n)).toBe("100 XLM");
  });
  it("accepts number input", () => {
    expect(stroopsToXlm(10_000_000)).toBe("1 XLM");
  });
  it("accepts string input", () => {
    expect(stroopsToXlm("10000000")).toBe("1 XLM");
  });
  it("trims trailing zeros in fraction", () => {
    expect(stroopsToXlm(1_000_000n)).toBe("0.1 XLM");
  });
  it("converts 1 stroop", () => {
    expect(stroopsToXlm(1n)).toBe("0.0000001 XLM");
  });
  it("converts evidence fee 1,968,128 stroops = 0.1968128 XLM", () => {
    expect(stroopsToXlm(1_968_128n)).toBe("0.1968128 XLM");
  });
  it("converts evidence fee 89,156 stroops = 0.0089156 XLM", () => {
    expect(stroopsToXlm(89_156n)).toBe("0.0089156 XLM");
  });
});

describe("bpsToPercent", () => {
  it("converts 5000 bps to 50%", () => {
    expect(bpsToPercent(5000)).toBe("50%");
  });
  it("converts 10000 bps to 100%", () => {
    expect(bpsToPercent(10000)).toBe("100%");
  });
  it("converts 1 bps to 0.01%", () => {
    expect(bpsToPercent(1)).toBe("0.01%");
  });
  it("converts 3333 bps", () => {
    expect(bpsToPercent(3333)).toBe("33.33%");
  });
  it("converts 2000 bps to 20%", () => {
    expect(bpsToPercent(2000)).toBe("20%");
  });
});

describe("percentToBps", () => {
  it("converts 50% to 5000", () => {
    expect(percentToBps("50")).toBe(5000);
  });
  it("converts 100% to 10000", () => {
    expect(percentToBps(100)).toBe(10000);
  });
  it("converts 0.01% to 1", () => {
    expect(percentToBps("0.01")).toBe(1);
  });
  it("converts 33.33% correctly", () => {
    expect(percentToBps("33.33")).toBe(3333);
  });
  it("handles invalid input", () => {
    expect(percentToBps("abc")).toBe(0);
  });
  it("three heirs with odd total: 50+30+20=100", () => {
    expect(percentToBps("50") + percentToBps("30") + percentToBps("20")).toBe(10000);
  });
  it("rounding: 33.3+33.3+33.4 ≈ 10000", () => {
    const sum = percentToBps("33.3") + percentToBps("33.3") + percentToBps("33.4");
    expect(sum).toBe(10000);
  });
});

describe("formatCountdown", () => {
  it("shows 'Matured' for 0 seconds", () => {
    expect(formatCountdown(0)).toBe("Matured");
  });
  it("shows 'Matured' for negative", () => {
    expect(formatCountdown(-1)).toBe("Matured");
  });
  it("formats days+hours", () => {
    expect(formatCountdown(86400 + 3600)).toBe("1d 1h 0m 0s");
  });
  it("formats hours+minutes", () => {
    expect(formatCountdown(3661)).toBe("1h 1m 1s");
  });
  it("formats minutes+seconds", () => {
    expect(formatCountdown(75)).toBe("1m 15s");
  });
  it("formats seconds only", () => {
    expect(formatCountdown(45)).toBe("45s");
  });
  it("formats 1 second", () => {
    expect(formatCountdown(1)).toBe("1s");
  });
});

describe("secsUntilDeadline", () => {
  it("returns positive diff when deadline is in the future", () => {
    expect(secsUntilDeadline(1000, 500)).toBe(500);
  });
  it("returns 0 when at deadline", () => {
    expect(secsUntilDeadline(1000, 1000)).toBe(0);
  });
  it("returns 0 when past deadline", () => {
    expect(secsUntilDeadline(1000, 1500)).toBe(0);
  });
});

describe("formatBalance", () => {
  it("shows 0 stroops for zero", () => {
    expect(formatBalance(0n)).toBe("0 stroops");
  });
  it("shows stroops for small values", () => {
    expect(formatBalance(999n)).toBe("999 stroops");
  });
  it("shows XLM for large values", () => {
    expect(formatBalance(10_000_000n)).toBe("1 XLM");
  });
  it("shows XLM for the evidence matured balance of 1003 stroops", () => {
    // 1003 stroops is below 1 XLM, displays as stroops
    expect(formatBalance(1003n)).toBe("1003 stroops");
  });
});

describe("formatInterval", () => {
  it("formats seconds", () => {
    expect(formatInterval(1)).toBe("1 second");
  });
  it("formats 75 seconds", () => {
    expect(formatInterval(75)).toBe("1 minute");
  });
  it("formats hours", () => {
    expect(formatInterval(7200)).toBe("2 hours");
  });
  it("formats days", () => {
    expect(formatInterval(86400)).toBe("1 day");
  });
});

describe("datetime formatters", () => {
  it("formatUtcDatetime formats correctly", () => {
    // 1797989357 is from evidence/run.json latestLedgerCloseTime
    const result = formatUtcDatetime(1797989357);
    expect(result).toContain("UTC");
    expect(result).toMatch(/\d{4}/);
  });

  it("formatLocalDatetime returns a non-empty string", () => {
    const result = formatLocalDatetime(1797989357);
    expect(result.length).toBeGreaterThan(0);
  });
});
