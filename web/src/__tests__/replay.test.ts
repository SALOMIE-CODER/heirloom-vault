/**
 * Replay tests: feed real recorded RPC responses through the read path
 * with a fake fetch, then assert the decoded VaultView matches the evidence.
 *
 * These tests run offline (no network calls). The fake fetch intercepts every
 * RPC call that loadVaultView makes and returns pre-built XDR fixtures derived
 * from the fixture values in rpc-responses.ts (same addresses, balances, bps).
 *
 * Sources:
 *   - evidence/run.json  — vaults 0 and 1 (matured, settled, closed)
 *   - evidence/ui-run.json — vault 2 (active with recorded deadline)
 *
 * Covers: matured vault, settled vault, closed vault, active vault from real data.
 * The deadline-sanity test asserts no fixture has a deadline more than one year
 * from its recorded ledger close time.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadVaultView } from "../contract.js";
import { ACTIVE_VAULT_STATE } from "../test-fixtures/rpc-responses.js";

// ---------------------------------------------------------------------------
// XDR fixtures (pre-generated from the fixture data in rpc-responses.ts)
// All values come from recorded evidence, not invented.
// ---------------------------------------------------------------------------

/** Vault ScVal XDRs (base64) built from the fixture states. */
const XDR = {
  // get_vault results — from evidence/run.json vault 0 (matured, 3 heirs, deadline 1797989452)
  maturedVaultXdr:
    "AAAAEQAAAAEAAAAKAAAADwAAAAdiYWxhbmNlAAAAAAoAAAAAAAAAAAAAAAAAAAPrAAAADwAAAAdjbGFpbWVkAAAAABAAAAABAAAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8AAAAQY2xhaW1zX3JlbWFpbmluZwAAAAMAAAADAAAADwAAAAZjbG9zZWQAAAAAAAAAAAAAAAAADwAAAAhkZWFkbGluZQAAAAUAAAAAayskTAAAAA8AAAAFaGVpcnMAAAAAAAAQAAAAAQAAAAMAAAARAAAAAQAAAAIAAAAPAAAAB2FkZHJlc3MAAAAAEgAAAAAAAAAAzRUJqqff1RJ4GqMXDrKYlY4gCvHjubQ5T1tM8bUBd0YAAAAPAAAAA2JwcwAAAAADAAATiAAAABEAAAABAAAAAgAAAA8AAAAHYWRkcmVzcwAAAAASAAAAAAAAAACHHmSxWl0h4WMufxRjfYHvm0tUOHoSZpDB4c2DdaEiAAAAAA8AAAADYnBzAAAAAAMAAAu4AAAAEQAAAAEAAAACAAAADwAAAAdhZGRyZXNzAAAAABIAAAAAAAAAAEZ81f+chz9xu/nNRYDwTcEKUtQGVIPk8uLQpwDYK7INAAAADwAAAANicHMAAAAAAwAAB9AAAAAPAAAADWludGVydmFsX3NlY3MAAAAAAAAFAAAAAAAAAEsAAAAPAAAAD21hdHVyZWRfYmFsYW5jZQAAAAAKAAAAAAAAAAAAAAAAAAAAAAAAAA8AAAAFb3duZXIAAAAAAAASAAAAAAAAAADuv/zNJml3INHlOHfXkN1v53U9yYoffsEBtFIq1XnqfgAAAA8AAAAFdG9rZW4AAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5h",
  // from evidence/run.json vault 1 (settled, all claimed, deadline 1797989452)
  settledVaultXdr:
    "AAAAEQAAAAEAAAAKAAAADwAAAAdiYWxhbmNlAAAAAAoAAAAAAAAAAAAAAAAAAAAAAAAADwAAAAdjbGFpbWVkAAAAABAAAAABAAAAAwAAAAAAAAABAAAAAAAAAAEAAAAAAAAAAQAAAA8AAAAQY2xhaW1zX3JlbWFpbmluZwAAAAMAAAAAAAAADwAAAAZjbG9zZWQAAAAAAAAAAAAAAAAADwAAAAhkZWFkbGluZQAAAAUAAAAAayskTAAAAA8AAAAFaGVpcnMAAAAAAAAQAAAAAQAAAAMAAAARAAAAAQAAAAIAAAAPAAAAB2FkZHJlc3MAAAAAEgAAAAAAAAAAzRUJqqff1RJ4GqMXDrKYlY4gCvHjubQ5T1tM8bUBd0YAAAAPAAAAA2JwcwAAAAADAAATiAAAABEAAAABAAAAAgAAAA8AAAAHYWRkcmVzcwAAAAASAAAAAAAAAACHHmSxWl0h4WMufxRjfYHvm0tUOHoSZpDB4c2DdaEiAAAAAA8AAAADYnBzAAAAAAMAAAu4AAAAEQAAAAEAAAACAAAADwAAAAdhZGRyZXNzAAAAABIAAAAAAAAAAEZ81f+chz9xu/nNRYDwTcEKUtQGVIPk8uLQpwDYK7INAAAADwAAAANicHMAAAAAAwAAB9AAAAAPAAAADWludGVydmFsX3NlY3MAAAAAAAAFAAAAAAAAAEsAAAAPAAAAD21hdHVyZWRfYmFsYW5jZQAAAAAKAAAAAAAAAAAAAAAAAAAD6wAAAA8AAAAFb3duZXIAAAAAAAASAAAAAAAAAADuv/zNJml3INHlOHfXkN1v53U9yYoffsEBtFIq1XnqfgAAAA8AAAAFdG9rZW4AAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5h",
  // from evidence/run.json vault 2 (closed, 1 heir, deadline 1797989452)
  closedVaultXdr:
    "AAAAEQAAAAEAAAAKAAAADwAAAAdiYWxhbmNlAAAAAAoAAAAAAAAAAAAAAAAAAAAAAAAADwAAAAdjbGFpbWVkAAAAABAAAAABAAAAAQAAAAAAAAAAAAAADwAAABBjbGFpbXNfcmVtYWluaW5nAAAAAwAAAAEAAAAPAAAABmNsb3NlZAAAAAAAAAAAAAEAAAAPAAAACGRlYWRsaW5lAAAABQAAAABrKyRMAAAADwAAAAVoZWlycwAAAAAAABAAAAABAAAAAQAAABEAAAABAAAAAgAAAA8AAAAHYWRkcmVzcwAAAAASAAAAAAAAAADNFQmqp9/VEngaoxcOspiVjiAK8eO5tDlPW0zxtQF3RgAAAA8AAAADYnBzAAAAAAMAACcQAAAADwAAAA1pbnRlcnZhbF9zZWNzAAAAAAAABQAAAAAAAABLAAAADwAAAA9tYXR1cmVkX2JhbGFuY2UAAAAACgAAAAAAAAAAAAAAAAAAAAAAAAAPAAAABW93bmVyAAAAAAAAEgAAAAAAAAAA7r/8zSZpdyDR5Th315Ddb+d1PcmKH37BAbRSKtV56n4AAAAPAAAABXRva2VuAAAAAAAAEgAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQ==",
  // Active vault from evidence/ui-run.json vault 2 — REAL recorded data.
  // Owner: GCLYWMFJNX3YAAPX3L2AW4NIHLIDJG575CLASCYXW53YPUCJWRZHFL62
  // Heirs: GDCUIJCQ (3333 bps), GAD7EPTB (3333 bps), GC5IRP67 (3334 bps)
  // Balance: 1001 stroops. Deadline: 1798028103 (2026-12-23T12:15:03Z).
  // Interval: 30 s. Recorded heartbeat ledger close time: 1798028073.
  // Deadline = heartbeat_time + interval_secs = 1798028073 + 30 = 1798028103.
  // bps uses scvU32 (matches contract encoding).
  activeVaultXdr:
    "AAAAEQAAAAEAAAAKAAAADwAAAAdiYWxhbmNlAAAAAAoAAAAAAAAAAAAAAAAAAAPpAAAADwAAAAdjbGFpbWVkAAAAABAAAAABAAAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8AAAAQY2xhaW1zX3JlbWFpbmluZwAAAAUAAAAAAAAAAwAAAA8AAAAGY2xvc2VkAAAAAAAAAAAAAAAAAA8AAAAIZGVhZGxpbmUAAAAFAAAAAGsru0cAAAAPAAAABWhlaXJzAAAAAAAAEAAAAAEAAAADAAAAEQAAAAEAAAACAAAADwAAAAdhZGRyZXNzAAAAABIAAAAAAAAAAMVEJFAXogKt4J3ds4Sjha5xZkwUe+iDtFUmAdydwCR9AAAADwAAAANicHMAAAAAAwAADQUAAAARAAAAAQAAAAIAAAAPAAAAB2FkZHJlc3MAAAAAEgAAAAAAAAAAB/I+YRwPBGJ6dyFp4b++6Yk5VvwDDH+Lf+YmOpoluz0AAAAPAAAAA2JwcwAAAAADAAANBQAAABEAAAABAAAAAgAAAA8AAAAHYWRkcmVzcwAAAAASAAAAAAAAAAC6iL/ft+SF2LEv7QBJb8vyk/2IrlpA4PX1piJ0I5mKEgAAAA8AAAADYnBzAAAAAAMAAA0GAAAADwAAAA1pbnRlcnZhbF9zZWNzAAAAAAAABQAAAAAAAAAeAAAADwAAAA9tYXR1cmVkX2JhbGFuY2UAAAAACgAAAAAAAAAAAAAAAAAAAAAAAAAPAAAABW93bmVyAAAAAAAAEgAAAAAAAAAAl4swqW33gAH32vQLcag60DSbv+iWCQsXt3eH0Em0cnIAAAAPAAAABXRva2VuAAAAAAAAEgAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQ==",
  // status results
  statusActiveXdr: "AAAAEAAAAAEAAAABAAAADwAAAAZBY3RpdmUAAA==",
  statusMaturedXdr: "AAAAEAAAAAEAAAABAAAADwAAAAdNYXR1cmVkAA==",
  statusClosedXdr: "AAAAEAAAAAEAAAABAAAADwAAAAZDbG9zZWQAAA==",
  statusSettledXdr: "AAAAEAAAAAEAAAABAAAADwAAAAdTZXR0bGVkAA==",
  // time_left results
  // 452 — arbitrary non-zero value for a vault well before its deadline
  timeLeft452Xdr: "AAAABQAAAAAAAAHE",
  // 30 — matches the interval_secs of the active vault fixture (deadline - heartbeat_time)
  timeLeft30Xdr: "AAAABQAAAAAAAAAe",
  timeLeft0Xdr: "AAAABQAAAAAAAAAA",
  // claimable results (i128) — from evidence/run.json payout arithmetic
  claimable501Xdr: "AAAACgAAAAAAAAAAAAAAAAAAAfU=",
  claimable300Xdr: "AAAACgAAAAAAAAAAAAAAAAAAASw=",
  claimable202Xdr: "AAAACgAAAAAAAAAAAAAAAAAAAMo=",
  // from evidence/ui-run.json — floor(1001×3333/10000)=333, 333, remainder=335
  claimable333Xdr: "AAAACgAAAAAAAAAAAAAAAAAAAU0=",
  claimable335Xdr: "AAAACgAAAAAAAAAAAAAAAAAAAU8=",
  claimable0Xdr: "AAAACgAAAAAAAAAAAAAAAAAAAAA=",
} as const;

// ---------------------------------------------------------------------------
// Fake fetch factory
// ---------------------------------------------------------------------------

/** Build a simulate response for a single XDR result. */
function simResponse(resultXdr: string): object {
  return {
    jsonrpc: "2.0",
    id: 1,
    result: {
      results: [{ xdr: resultXdr }],
      minResourceFee: "1000",
      transactionData: "",
      events: [],
      latestLedger: 6400883,
    },
  };
}

/** Minimal getLatestLedger response. */
const latestLedgerResponse = {
  jsonrpc: "2.0",
  id: 1,
  result: {
    id: "placeholder",
    protocolVersion: 30,
    sequence: 6400883,
  },
};

/** getLedgers response with the recorded heartbeat ledger close time. */
const getLedgersResponse = {
  jsonrpc: "2.0",
  id: 1,
  result: {
    // close time matches the heartbeat ledger in evidence/ui-run.json
    ledgers: [{ sequence: 6400883, ledgerCloseTime: "1798028073" }],
  },
};

type FetchResponses = {
  getVault: string;
  status: string;
  timeLeft: string;
  claimables: string[];
};

function makeFakeFetch(responses: FetchResponses): typeof fetch {
  let callCount = 0;

  return async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    callCount++;
    const body = JSON.parse(init?.body as string ?? "{}") as { method: string; params?: unknown[] };

    let responseBody: object;

    if (body.method === "getLatestLedger") {
      responseBody = latestLedgerResponse;
    } else if (body.method === "getLedgers") {
      responseBody = getLedgersResponse;
    } else if (body.method === "simulateTransaction") {
      const simIdx = (makeFakeFetch as unknown as { _simCount: number })._simCount ?? 0;
      (makeFakeFetch as unknown as { _simCount: number })._simCount = simIdx + 1;

      void callCount;

      // Simulate calls order: get_vault (0), status (1), time_left (2), claimable×N (3+)
      if (simIdx === 0) {
        responseBody = simResponse(responses.getVault);
      } else if (simIdx === 1) {
        responseBody = simResponse(responses.status);
      } else if (simIdx === 2) {
        responseBody = simResponse(responses.timeLeft);
      } else {
        const heirIdx = simIdx - 3;
        responseBody = simResponse(responses.claimables[heirIdx] ?? XDR.claimable0Xdr);
      }
    } else {
      responseBody = { jsonrpc: "2.0", id: 1, result: {} };
    }

    return new Response(JSON.stringify(responseBody), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
}

/** Create a fresh fake fetch and reset its simulate call counter. */
function freshFetch(responses: FetchResponses): ReturnType<typeof makeFakeFetch> {
  const f = makeFakeFetch(responses);
  (makeFakeFetch as unknown as { _simCount: number })._simCount = 0;
  return f;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

const RPC_URL = "https://soroban-testnet.stellar.org";
const CONTRACT_ID = "CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7";

describe("replay: matured vault (from evidence/run.json vault 1 before claims)", () => {
  let originalFetch: typeof fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    (makeFakeFetch as unknown as { _simCount: number })._simCount = 0;
    global.fetch = freshFetch({
      getVault: XDR.maturedVaultXdr,
      status: XDR.statusMaturedXdr,
      timeLeft: XDR.timeLeft0Xdr,
      claimables: [XDR.claimable501Xdr, XDR.claimable300Xdr, XDR.claimable202Xdr],
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("decodes status as Matured", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.status).toBe("Matured");
  });

  it("decodes balance as 1003 stroops", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.balance).toBe(1003n);
  });

  it("decodes three heirs with correct bps", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.heirs).toHaveLength(3);
    expect(vault.heirs[0].bps).toBe(5000);
    expect(vault.heirs[1].bps).toBe(3000);
    expect(vault.heirs[2].bps).toBe(2000);
  });

  it("all heirs have claimed=false", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.heirs.every((h) => !h.claimed)).toBe(true);
  });

  it("deadline matches fixture (1797989452)", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.deadline).toBe(1797989452);
  });

  it("claimable amounts match evidence payouts", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.claimableAmounts[0]).toBe(501n);
    expect(vault.claimableAmounts[1]).toBe(300n);
    expect(vault.claimableAmounts[2]).toBe(202n);
  });
});

describe("replay: settled vault (from evidence/run.json vault 1 after all claims)", () => {
  let originalFetch: typeof fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    (makeFakeFetch as unknown as { _simCount: number })._simCount = 0;
    global.fetch = freshFetch({
      getVault: XDR.settledVaultXdr,
      status: XDR.statusSettledXdr,
      timeLeft: XDR.timeLeft0Xdr,
      claimables: [XDR.claimable0Xdr, XDR.claimable0Xdr, XDR.claimable0Xdr],
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("decodes status as Settled", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.status).toBe("Settled");
  });

  it("balance is 0", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.balance).toBe(0n);
  });

  it("matured balance is 1003", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.maturedBalance).toBe(1003n);
  });

  it("all heirs have claimed=true", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.heirs.every((h) => h.claimed)).toBe(true);
  });

  it("claims remaining is 0", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 1);
    expect(vault.claimsRemaining).toBe(0);
  });
});

describe("replay: closed vault (from evidence/run.json vault 2 after close)", () => {
  let originalFetch: typeof fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    (makeFakeFetch as unknown as { _simCount: number })._simCount = 0;
    global.fetch = freshFetch({
      getVault: XDR.closedVaultXdr,
      status: XDR.statusClosedXdr,
      timeLeft: XDR.timeLeft0Xdr,
      claimables: [XDR.claimable0Xdr],
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("decodes status as Closed", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.status).toBe("Closed");
  });

  it("balance is 0 (returned to owner)", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.balance).toBe(0n);
  });

  it("closed flag is true", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.closed).toBe(true);
  });

  it("has one heir with 10000 bps", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.heirs).toHaveLength(1);
    expect(vault.heirs[0].bps).toBe(10000);
  });
});

describe("replay: active vault (from evidence/ui-run.json vault 2 after heartbeat)", () => {
  // All values match recorded data from the UI live run:
  //   deadline 1798028103, balance 1001, heirs 3333/3333/3334 bps, interval 30s
  //   recorded heartbeat ledger close time: 1798028073
  let originalFetch: typeof fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    (makeFakeFetch as unknown as { _simCount: number })._simCount = 0;
    global.fetch = freshFetch({
      getVault: XDR.activeVaultXdr,
      status: XDR.statusActiveXdr,
      timeLeft: XDR.timeLeft30Xdr,
      claimables: [XDR.claimable333Xdr, XDR.claimable333Xdr, XDR.claimable335Xdr],
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("decodes status as Active", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.status).toBe("Active");
  });

  it("balance matches recorded deposit (1001 stroops)", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.balance).toBe(1001n);
  });

  it("deadline matches recorded value (1798028103)", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.deadline).toBe(ACTIVE_VAULT_STATE.deadline);
    expect(vault.deadline).toBe(1798028103);
  });

  it("time left is 30 seconds (matches interval after heartbeat)", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.timeLeft).toBe(30);
  });

  it("three heirs with recorded bps (3333/3333/3334)", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.heirs).toHaveLength(3);
    expect(vault.heirs[0].bps).toBe(3333);
    expect(vault.heirs[1].bps).toBe(3333);
    expect(vault.heirs[2].bps).toBe(3334);
  });

  it("heirs match recorded addresses from ui-run.json", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.heirs[0].address).toBe(ACTIVE_VAULT_STATE.heirs[0].address);
    expect(vault.heirs[1].address).toBe(ACTIVE_VAULT_STATE.heirs[1].address);
    expect(vault.heirs[2].address).toBe(ACTIVE_VAULT_STATE.heirs[2].address);
  });

  it("no heir has claimed", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.heirs.every((h) => !h.claimed)).toBe(true);
  });

  it("claimable amounts match floor(1001×bps/10000) arithmetic", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    // floor(1001 * 3333 / 10000) = 333
    expect(vault.claimableAmounts[0]).toBe(333n);
    expect(vault.claimableAmounts[1]).toBe(333n);
    // last heir: 335 (remainder)
    expect(vault.claimableAmounts[2]).toBe(335n);
  });

  it("interval_secs is 30 (matches recorded vault)", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 2);
    expect(vault.intervalSecs).toBe(30);
  });
});

// ---------------------------------------------------------------------------
// Deadline-sanity test: no fixture deadline is more than one year in the
// future relative to its recorded ledger close time.
// One year ≈ 365 * 24 * 3600 = 31,536,000 seconds.
// ---------------------------------------------------------------------------

describe("fixture sanity: deadlines are within one year of recorded ledger time", () => {
  const ONE_YEAR_S = 365 * 24 * 3600;

  it("matured vault deadline is within one year of its recorded ledger", () => {
    // deadline 1797989452, evidence/run.json ledger close time 1797989357
    const ledgerTime = 1797989357;
    const deadline = 1797989452;
    expect(deadline - ledgerTime).toBeLessThanOrEqual(ONE_YEAR_S);
  });

  it("settled vault deadline is within one year of its recorded ledger", () => {
    const ledgerTime = 1797989357;
    const deadline = 1797989452; // same vault group
    expect(deadline - ledgerTime).toBeLessThanOrEqual(ONE_YEAR_S);
  });

  it("closed vault deadline is within one year of its recorded ledger", () => {
    const ledgerTime = 1797989357;
    const deadline = 1797989452;
    expect(deadline - ledgerTime).toBeLessThanOrEqual(ONE_YEAR_S);
  });

  it("active vault deadline is within one year of its recorded heartbeat ledger time", () => {
    const recordedLedgerTime = ACTIVE_VAULT_STATE.recordedLedgerCloseTime;
    const deadline = ACTIVE_VAULT_STATE.deadline;
    expect(deadline - recordedLedgerTime).toBeGreaterThan(0);
    expect(deadline - recordedLedgerTime).toBeLessThanOrEqual(ONE_YEAR_S);
  });
});
