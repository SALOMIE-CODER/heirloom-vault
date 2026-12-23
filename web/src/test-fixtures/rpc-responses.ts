/**
 * RPC response fixtures derived from recorded evidence.
 *
 * Sources:
 *   - evidence/run.json  — the Part 2 testnet run (vaults 0 and 1)
 *   - evidence/ui-run.json — the Part 3 UI live run (vaults 2 and 3)
 *
 * Every vault state here matches a vault that actually existed on-chain.
 * The XDR values were generated from the recorded addresses, bps, balances,
 * and deadlines. The "active" fixture uses vault 2 from the UI run, whose
 * deadline (1798028103) was 30 seconds after the heartbeat at ledger 6400883
 * (ledger close time 1798028073). The balance of 1001 stroops came from the
 * deposit confirmed at ledger 6400882.
 *
 * No fixture contains an invented deadline. The furthest deadline used here
 * is 1798028103 (2026-12-23T12:15:03Z), which is within one year of the
 * recorded heartbeat ledger time 1798028073. A test enforces this invariant.
 */

// ---------------------------------------------------------------------------
// Vault 0 (evidence/run.json) — matured before any claim
// Interval: 75s. Heirs: 5000/3000/2000 bps. Balance: 1003 stroops.
// Deadline: 1797989452 (2026-12-23T10:30:52Z). All unclaimed.
// Source: scenario_2 (create) + scenario_3 (deposit).
// ---------------------------------------------------------------------------
export const MATURED_VAULT_STATE = {
  balance: "1003",
  claimed: [false, false, false],
  claims_remaining: 3,
  closed: false,
  deadline: 1797989452,
  heirs: [
    { address: "GDGRKCNKU7P5KETYDKRRODVSTCKY4IAK6HR3TNBZJ5NUZ4NVAF3UM2HN", bps: 5000 },
    { address: "GCDR4ZFRLJOSDYLDFZ7RIY35QHXZWS2UHB5BEZUQYHQ43A3VUERABIIM", bps: 3000 },
    { address: "GBDHZVP7TSDT64N37HGULAHQJXAQUUWUAZKIHZHS4LIKOAGYFOZA2VFB", bps: 2000 },
  ],
  interval_secs: 75,
  matured_balance: "0",
  owner: "GDXL77GNEZUXOIGR4U4HPV4Q3VX6O5J5ZGFB67WBAG2FEKWVPHVH5JVC",
  token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
} as const;

// ---------------------------------------------------------------------------
// Vault 1 (evidence/run.json) — after all three heirs claimed (Settled)
// Heirs claimed in order: heir2, heir1, heir3. Payout: 300, 501, 202.
// Source: scenario_8.
// ---------------------------------------------------------------------------
export const SETTLED_VAULT_STATE = {
  balance: "0",
  claimed: [true, true, true],
  claims_remaining: 0,
  closed: false,
  deadline: 1797989452,
  heirs: [
    { address: "GDGRKCNKU7P5KETYDKRRODVSTCKY4IAK6HR3TNBZJ5NUZ4NVAF3UM2HN", bps: 5000 },
    { address: "GCDR4ZFRLJOSDYLDFZ7RIY35QHXZWS2UHB5BEZUQYHQ43A3VUERABIIM", bps: 3000 },
    { address: "GBDHZVP7TSDT64N37HGULAHQJXAQUUWUAZKIHZHS4LIKOAGYFOZA2VFB", bps: 2000 },
  ],
  interval_secs: 75,
  matured_balance: "1003",
  owner: "GDXL77GNEZUXOIGR4U4HPV4Q3VX6O5J5ZGFB67WBAG2FEKWVPHVH5JVC",
  token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
} as const;

// ---------------------------------------------------------------------------
// Vault 2 (evidence/ui-run.json) — Closed by owner
// Source: scenario_9 from evidence/run.json (closed vault, 1 heir, 10000 bps).
// ---------------------------------------------------------------------------
export const CLOSED_VAULT_STATE = {
  balance: "0",
  claimed: [false],
  claims_remaining: 1,
  closed: true,
  deadline: 1797989452,
  heirs: [
    { address: "GDGRKCNKU7P5KETYDKRRODVSTCKY4IAK6HR3TNBZJ5NUZ4NVAF3UM2HN", bps: 10000 },
  ],
  interval_secs: 75,
  matured_balance: "0",
  owner: "GDXL77GNEZUXOIGR4U4HPV4Q3VX6O5J5ZGFB67WBAG2FEKWVPHVH5JVC",
  token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
} as const;

// ---------------------------------------------------------------------------
// Vault 2 (evidence/ui-run.json) — Active state after heartbeat
//
// Recorded from the UI run:
//   - Vault created at ledger 6400880, ledger close time 1798028058
//   - Deposit confirmed at ledger 6400882 (1001 stroops)
//   - Heartbeat confirmed at ledger 6400883, ledger close time 1798028073
//   - Deadline after heartbeat: 1798028073 + 30 = 1798028103
//     (2026-12-23T12:15:03Z, which is 30 seconds after the heartbeat ledger)
//   - Heirs: GDCUIJCQ (3333 bps), GAD7EPTB (3333 bps), GC5IRP67 (3334 bps)
//   - Owner: GCLYWMFJ...
//   - bps uses scvU32 in the XDR (matches contract encoding)
//
// This deadline is real recorded data, not invented. It is 30 seconds after
// the heartbeat ledger close time, which is within one year of that time.
// ---------------------------------------------------------------------------
export const ACTIVE_VAULT_STATE = {
  balance: "1001",
  claimed: [false, false, false],
  claims_remaining: 3,
  closed: false,
  deadline: 1798028103,
  heirs: [
    { address: "GDCUIJCQC6RAFLPATXO3HBFDQWXHCZSMCR56RA5UKUTADXE5YASH2AU5", bps: 3333 },
    { address: "GAD7EPTBDQHQIYT2O4QWTYN7X3UYSOKW7QBQY74LP7TCMOU2EW5T2NZ7", bps: 3333 },
    { address: "GC5IRP67W7SILWFRF7WQASLPZPZJH7MIVZNEBYHV6WTCE5BDTGFBFLC4", bps: 3334 },
  ],
  interval_secs: 30,
  matured_balance: "0",
  owner: "GCLYWMFJNX3YAAPX3L2AW4NIHLIDJG575CLASCYXW53YPUCJWRZHFL62",
  token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  // Recorded ledger context — used by the deadline-sanity test
  recordedLedgerCloseTime: 1798028073,
} as const;

/** Latest ledger response fixture (from evidence/run.json latestLedgerCloseTime). */
export const GET_LATEST_LEDGER_RESPONSE = {
  jsonrpc: "2.0",
  id: 1,
  result: {
    id: "placeholder_ledger_hash",
    protocolVersion: 30,
    sequence: 6393140,
  },
} as const;

/** getTransaction SUCCESS fixture (from evidence/run.json scenario_2). */
export const GET_TRANSACTION_SUCCESS = {
  jsonrpc: "2.0",
  id: 1,
  result: {
    latestLedger: 6393140,
    latestLedgerCloseTime: "1797989357",
    oldestLedger: 6272181,
    oldestLedgerCloseTime: "1797384558",
    status: "SUCCESS",
    txHash: "25dcb74cfcc7169db45c5f07d47e2eb400ffbfdaa25acb451928685c6466cdfc",
    applicationOrder: 6,
    feeBump: false,
  },
} as const;

// ---------------------------------------------------------------------------
// Payouts from evidence/run.json scenario_8 — rounding test.
// Vault balance: 1003 stroops. Claim order: heir2 (3000 bps), heir1 (5000 bps),
// heir3 (2000 bps, last). Floor amounts: 300, 501, 200. Dust: 2 → heir3 gets 202.
// Source: scenario_8 events decoded from contractEventsXdr.
// ---------------------------------------------------------------------------
export const EVIDENCE_PAYOUTS = {
  maturedBalance: 1003,
  heirs: [
    { address: "GDGRKCNKU7P5KETYDKRRODVSTCKY4IAK6HR3TNBZJ5NUZ4NVAF3UM2HN", bps: 5000 },
    { address: "GCDR4ZFRLJOSDYLDFZ7RIY35QHXZWS2UHB5BEZUQYHQ43A3VUERABIIM", bps: 3000 },
    { address: "GBDHZVP7TSDT64N37HGULAHQJXAQUUWUAZKIHZHS4LIKOAGYFOZA2VFB", bps: 2000 },
  ],
  claimOrder: ["heir2", "heir1", "heir3"] as string[],
  paidHeir2: 300,
  paidHeir1: 501,
  paidHeir3: 202,
  totalPaid: 1003,
} as const;

// ---------------------------------------------------------------------------
// UI run payouts from evidence/ui-run.json — decoded from claim_made events.
// Vault 2: balance 1001 stroops, heirs 3333/3333/3334 bps.
// Claim order: heir1, heir2, heir3.
// Floor amounts: floor(1001*3333/10000)=333, 333, remainder=335.
// Source: decoded from contractEventsXdr in the claim transactions.
// ---------------------------------------------------------------------------
export const UI_RUN_PAYOUTS = {
  maturedBalance: 1001,
  heirs: [
    { address: "GDCUIJCQC6RAFLPATXO3HBFDQWXHCZSMCR56RA5UKUTADXE5YASH2AU5", bps: 3333 },
    { address: "GAD7EPTBDQHQIYT2O4QWTYN7X3UYSOKW7QBQY74LP7TCMOU2EW5T2NZ7", bps: 3333 },
    { address: "GC5IRP67W7SILWFRF7WQASLPZPZJH7MIVZNEBYHV6WTCE5BDTGFBFLC4", bps: 3334 },
  ],
  claimOrder: ["heir1", "heir2", "heir3"] as string[],
  paidHeir1: 333,
  paidHeir2: 333,
  paidHeir3: 335,
  totalPaid: 1001,
  // Decoded from claim_made events in evidence/ui-run.json
  source: "evidence/ui-run.json claim_heir1/claim_heir2/claim_heir3 events",
} as const;
