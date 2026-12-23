/**
 * Payout arithmetic tests.
 * Re-derives the claim amounts from the evidence (scenario_8) using the
 * same integer-division rounding logic as the contract.
 */

import { describe, it, expect } from "vitest";
import { EVIDENCE_PAYOUTS } from "../test-fixtures/rpc-responses.js";

function computePayout(
  maturedBalance: number,
  bps: number,
  claimsRemaining: number,
  currentBalance: number,
): number {
  if (claimsRemaining === 1) return currentBalance;
  return Math.floor((maturedBalance * bps) / 10_000);
}

describe("claim payout arithmetic (from evidence/run.json scenario_8)", () => {
  const { maturedBalance, heirs, paidHeir2, paidHeir1, paidHeir3, totalPaid } = EVIDENCE_PAYOUTS;

  // Claim order: heir2, heir1, heir3
  // heir2 is at index 1, bps=3000
  // heir1 is at index 0, bps=5000
  // heir3 is at index 2, bps=2000 (last claimer)

  it("heir2 payout is floor(1003 * 3000 / 10000) = 300", () => {
    const payout = computePayout(maturedBalance, heirs[1].bps, 3, maturedBalance);
    expect(payout).toBe(paidHeir2);
  });

  it("heir1 payout is floor(1003 * 5000 / 10000) = 501", () => {
    // After heir2 claimed 300, balance = 1003 - 300 = 703
    const balanceAfterHeir2 = maturedBalance - paidHeir2;
    const payout = computePayout(maturedBalance, heirs[0].bps, 2, balanceAfterHeir2);
    expect(payout).toBe(paidHeir1);
  });

  it("heir3 is last and gets the remaining balance = 202", () => {
    // After heir2 (300) and heir1 (501), balance = 1003 - 300 - 501 = 202
    const balanceAfterTwo = maturedBalance - paidHeir2 - paidHeir1;
    const payout = computePayout(maturedBalance, heirs[2].bps, 1, balanceAfterTwo);
    expect(payout).toBe(paidHeir3);
  });

  it("total paid equals matured balance", () => {
    expect(paidHeir2 + paidHeir1 + paidHeir3).toBe(totalPaid);
    expect(totalPaid).toBe(maturedBalance);
  });

  it("matured balance is odd and not divisible by 10,000", () => {
    expect(maturedBalance % 2).toBe(1); // odd
    expect(maturedBalance % 10_000).not.toBe(0);
  });

  it("rounding dust: floor amounts sum to less than matured balance", () => {
    const floor2 = Math.floor((maturedBalance * heirs[1].bps) / 10_000); // 300
    const floor1 = Math.floor((maturedBalance * heirs[0].bps) / 10_000); // 501
    const floor3 = Math.floor((maturedBalance * heirs[2].bps) / 10_000); // 200
    const dustExpected = maturedBalance - floor1 - floor2 - floor3; // 1003-501-300-200=2
    expect(dustExpected).toBeGreaterThan(0);
    // heir3 (last) absorbs the dust
    expect(paidHeir3 - floor3).toBe(dustExpected);
  });
});

describe("countdown arithmetic", () => {
  it("seconds until deadline is positive when now < deadline", () => {
    const deadline = 1797989452;
    const now = 1797989000;
    expect(Math.max(0, deadline - now)).toBe(452);
  });

  it("seconds until deadline is 0 at exactly deadline", () => {
    const deadline = 1797989452;
    expect(Math.max(0, deadline - deadline)).toBe(0);
  });

  it("seconds until deadline is 0 when now > deadline", () => {
    const deadline = 1797989452;
    const now = 1797989999;
    expect(Math.max(0, deadline - now)).toBe(0);
  });
});
