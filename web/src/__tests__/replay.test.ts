/**
 * Replay tests: feed real recorded RPC responses through the read path
 * with a fake fetch, then assert the decoded VaultView matches the evidence.
 *
 * These tests run offline (no network calls). The fake fetch intercepts every
 * RPC call that loadVaultView makes and returns pre-built XDR fixtures derived
 * from the fixture values in rpc-responses.ts (same addresses, balances, bps).
 *
 * Covers: matured vault, settled vault, closed vault, active vault.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadVaultView } from "../contract.js";

// ---------------------------------------------------------------------------
// XDR fixtures (pre-generated from the fixture data in rpc-responses.ts)
// ---------------------------------------------------------------------------

/** Vault ScVal XDRs (base64) built from the fixture states. */
const XDR = {
  // get_vault results
  maturedVaultXdr:
    "AAAAEQAAAAEAAAAKAAAADwAAAAdiYWxhbmNlAAAAAAoAAAAAAAAAAAAAAAAAAAPrAAAADwAAAAdjbGFpbWVkAAAAABAAAAABAAAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8AAAAQY2xhaW1zX3JlbWFpbmluZwAAAAMAAAADAAAADwAAAAZjbG9zZWQAAAAAAAAAAAAAAAAADwAAAAhkZWFkbGluZQAAAAUAAAAAayskTAAAAA8AAAAFaGVpcnMAAAAAAAAQAAAAAQAAAAMAAAARAAAAAQAAAAIAAAAPAAAAB2FkZHJlc3MAAAAAEgAAAAAAAAAAzRUJqqff1RJ4GqMXDrKYlY4gCvHjubQ5T1tM8bUBd0YAAAAPAAAAA2JwcwAAAAADAAATiAAAABEAAAABAAAAAgAAAA8AAAAHYWRkcmVzcwAAAAASAAAAAAAAAACHHmSxWl0h4WMufxRjfYHvm0tUOHoSZpDB4c2DdaEiAAAAAA8AAAADYnBzAAAAAAMAAAu4AAAAEQAAAAEAAAACAAAADwAAAAdhZGRyZXNzAAAAABIAAAAAAAAAAEZ81f+chz9xu/nNRYDwTcEKUtQGVIPk8uLQpwDYK7INAAAADwAAAANicHMAAAAAAwAAB9AAAAAPAAAADWludGVydmFsX3NlY3MAAAAAAAAFAAAAAAAAAEsAAAAPAAAAD21hdHVyZWRfYmFsYW5jZQAAAAAKAAAAAAAAAAAAAAAAAAAAAAAAAA8AAAAFb3duZXIAAAAAAAASAAAAAAAAAADuv/zNJml3INHlOHfXkN1v53U9yYoffsEBtFIq1XnqfgAAAA8AAAAFdG9rZW4AAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5h",
  settledVaultXdr:
    "AAAAEQAAAAEAAAAKAAAADwAAAAdiYWxhbmNlAAAAAAoAAAAAAAAAAAAAAAAAAAAAAAAADwAAAAdjbGFpbWVkAAAAABAAAAABAAAAAwAAAAAAAAABAAAAAAAAAAEAAAAAAAAAAQAAAA8AAAAQY2xhaW1zX3JlbWFpbmluZwAAAAMAAAAAAAAADwAAAAZjbG9zZWQAAAAAAAAAAAAAAAAADwAAAAhkZWFkbGluZQAAAAUAAAAAayskTAAAAA8AAAAFaGVpcnMAAAAAAAAQAAAAAQAAAAMAAAARAAAAAQAAAAIAAAAPAAAAB2FkZHJlc3MAAAAAEgAAAAAAAAAAzRUJqqff1RJ4GqMXDrKYlY4gCvHjubQ5T1tM8bUBd0YAAAAPAAAAA2JwcwAAAAADAAATiAAAABEAAAABAAAAAgAAAA8AAAAHYWRkcmVzcwAAAAASAAAAAAAAAACHHmSxWl0h4WMufxRjfYHvm0tUOHoSZpDB4c2DdaEiAAAAAA8AAAADYnBzAAAAAAMAAAu4AAAAEQAAAAEAAAACAAAADwAAAAdhZGRyZXNzAAAAABIAAAAAAAAAAEZ81f+chz9xu/nNRYDwTcEKUtQGVIPk8uLQpwDYK7INAAAADwAAAANicHMAAAAAAwAAB9AAAAAPAAAADWludGVydmFsX3NlY3MAAAAAAAAFAAAAAAAAAEsAAAAPAAAAD21hdHVyZWRfYmFsYW5jZQAAAAAKAAAAAAAAAAAAAAAAAAAD6wAAAA8AAAAFb3duZXIAAAAAAAASAAAAAAAAAADuv/zNJml3INHlOHfXkN1v53U9yYoffsEBtFIq1XnqfgAAAA8AAAAFdG9rZW4AAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5h",
  closedVaultXdr:
    "AAAAEQAAAAEAAAAKAAAADwAAAAdiYWxhbmNlAAAAAAoAAAAAAAAAAAAAAAAAAAAAAAAADwAAAAdjbGFpbWVkAAAAABAAAAABAAAAAQAAAAAAAAAAAAAADwAAABBjbGFpbXNfcmVtYWluaW5nAAAAAwAAAAEAAAAPAAAABmNsb3NlZAAAAAAAAAAAAAEAAAAPAAAACGRlYWRsaW5lAAAABQAAAABrKyRMAAAADwAAAAVoZWlycwAAAAAAABAAAAABAAAAAQAAABEAAAABAAAAAgAAAA8AAAAHYWRkcmVzcwAAAAASAAAAAAAAAADNFQmqp9/VEngaoxcOspiVjiAK8eO5tDlPW0zxtQF3RgAAAA8AAAADYnBzAAAAAAMAACcQAAAADwAAAA1pbnRlcnZhbF9zZWNzAAAAAAAABQAAAAAAAABLAAAADwAAAA9tYXR1cmVkX2JhbGFuY2UAAAAACgAAAAAAAAAAAAAAAAAAAAAAAAAPAAAABW93bmVyAAAAAAAAEgAAAAAAAAAA7r/8zSZpdyDR5Th315Ddb+d1PcmKH37BAbRSKtV56n4AAAAPAAAABXRva2VuAAAAAAAAEgAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQ==",
  activeVaultXdr:
    "AAAAEQAAAAEAAAAKAAAADwAAAAdiYWxhbmNlAAAAAAoAAAAAAAAAAAAAAAAAAAPrAAAADwAAAAdjbGFpbWVkAAAAABAAAAABAAAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8AAAAQY2xhaW1zX3JlbWFpbmluZwAAAAMAAAADAAAADwAAAAZjbG9zZWQAAAAAAAAAAAAAAAAADwAAAAhkZWFkbGluZQAAAAUAAAACVAvj/wAAAA8AAAAFaGVpcnMAAAAAAAAQAAAAAQAAAAMAAAARAAAAAQAAAAIAAAAPAAAAB2FkZHJlc3MAAAAAEgAAAAAAAAAAzRUJqqff1RJ4GqMXDrKYlY4gCvHjubQ5T1tM8bUBd0YAAAAPAAAAA2JwcwAAAAADAAATiAAAABEAAAABAAAAAgAAAA8AAAAHYWRkcmVzcwAAAAASAAAAAAAAAACHHmSxWl0h4WMufxRjfYHvm0tUOHoSZpDB4c2DdaEiAAAAAA8AAAADYnBzAAAAAAMAAAu4AAAAEQAAAAEAAAACAAAADwAAAAdhZGRyZXNzAAAAABIAAAAAAAAAAEZ81f+chz9xu/nNRYDwTcEKUtQGVIPk8uLQpwDYK7INAAAADwAAAANicHMAAAAAAwAAB9AAAAAPAAAADWludGVydmFsX3NlY3MAAAAAAAAFAAAAAAAAAEsAAAAPAAAAD21hdHVyZWRfYmFsYW5jZQAAAAAKAAAAAAAAAAAAAAAAAAAAAAAAAA8AAAAFb3duZXIAAAAAAAASAAAAAAAAAADuv/zNJml3INHlOHfXkN1v53U9yYoffsEBtFIq1XnqfgAAAA8AAAAFdG9rZW4AAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5h",
  // status results
  statusActiveXdr: "AAAAEAAAAAEAAAABAAAADwAAAAZBY3RpdmUAAA==",
  statusMaturedXdr: "AAAAEAAAAAEAAAABAAAADwAAAAdNYXR1cmVkAA==",
  statusClosedXdr: "AAAAEAAAAAEAAAABAAAADwAAAAZDbG9zZWQAAA==",
  statusSettledXdr: "AAAAEAAAAAEAAAABAAAADwAAAAdTZXR0bGVkAA==",
  // time_left results
  timeLeft452Xdr: "AAAABQAAAAAAAAHE",
  timeLeft0Xdr: "AAAABQAAAAAAAAAA",
  // claimable results (i128)
  claimable501Xdr: "AAAACgAAAAAAAAAAAAAAAAAAAfU=",
  claimable300Xdr: "AAAACgAAAAAAAAAAAAAAAAAAASw=",
  claimable202Xdr: "AAAACgAAAAAAAAAAAAAAAAAAAMo=",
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
      latestLedger: 6393140,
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
    sequence: 6393140,
  },
};

/** Minimal getLedgers response with a close time. */
const getLedgersResponse = {
  jsonrpc: "2.0",
  id: 1,
  result: {
    ledgers: [{ sequence: 6393140, ledgerCloseTime: "1797989357" }],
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
  // Order of calls that loadVaultView makes:
  // 1: getLatestLedger (for buildTx sequence)
  // 2: simulateTransaction (get_vault)
  // 3: getLatestLedger (for status tx)
  // 4: simulateTransaction (status)
  // 5: getLatestLedger (for time_left tx)
  // 6: simulateTransaction (time_left)
  // Then for each heir:
  //   getLatestLedger + simulateTransaction (claimable)
  const sequence: Array<() => object> = [
    () => latestLedgerResponse, // buildTx for get_vault → getLatestLedger
    () => getLedgersResponse,    // getLedgerCloseTime in buildReadTx via getLatestLedger? No, buildTx only calls getLatestLedger
  ];

  // We need to intercept by looking at the request body
  return async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    callCount++;
    const body = JSON.parse(init?.body as string ?? "{}") as { method: string; params?: unknown[] };

    let responseBody: object;

    if (body.method === "getLatestLedger") {
      responseBody = latestLedgerResponse;
    } else if (body.method === "getLedgers") {
      responseBody = getLedgersResponse;
    } else if (body.method === "simulateTransaction") {
      // Determine which call this is by counting simulate calls
      // We track via a closure counter on simulates
      const simIdx = (makeFakeFetch as unknown as { _simCount: number })._simCount ?? 0;
      (makeFakeFetch as unknown as { _simCount: number })._simCount = simIdx + 1;

      void callCount; // used
      void sequence;

      // The simulate calls come in this order:
      // 0: get_vault
      // 1: status
      // 2: time_left
      // 3..N: claimable for each heir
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
    // Reset the simulate counter on makeFakeFetch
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

describe("replay: active vault (deadline far future)", () => {
  let originalFetch: typeof fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    (makeFakeFetch as unknown as { _simCount: number })._simCount = 0;
    global.fetch = freshFetch({
      getVault: XDR.activeVaultXdr,
      status: XDR.statusActiveXdr,
      timeLeft: XDR.timeLeft452Xdr,
      claimables: [XDR.claimable0Xdr, XDR.claimable0Xdr, XDR.claimable0Xdr],
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("decodes status as Active", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 0);
    expect(vault.status).toBe("Active");
  });

  it("balance is 1003", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 0);
    expect(vault.balance).toBe(1003n);
  });

  it("deadline is far future (9999999999)", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 0);
    expect(vault.deadline).toBe(9999999999);
  });

  it("time left is 452 from fixture", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 0);
    expect(vault.timeLeft).toBe(452);
  });

  it("no heir has claimed", async () => {
    const vault = await loadVaultView(RPC_URL, CONTRACT_ID, 0);
    expect(vault.heirs.every((h) => !h.claimed)).toBe(true);
  });
});
