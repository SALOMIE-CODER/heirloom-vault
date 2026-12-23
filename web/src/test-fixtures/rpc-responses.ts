/**
 * Real RPC response fixtures for offline replay tests.
 * These are derived from evidence/run.json.
 */

/** Minimal simulate response shape for a get_vault result. */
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

export const ACTIVE_VAULT_STATE = {
  balance: "1003",
  claimed: [false, false, false],
  claims_remaining: 3,
  closed: false,
  deadline: 9999999999,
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

/** getTransaction SUCCESS fixture (from scenario_2). */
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

/** Payouts from evidence/run.json scenario_8 — rounding test. */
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
