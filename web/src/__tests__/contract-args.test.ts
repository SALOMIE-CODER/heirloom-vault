/**
 * Transaction-building tests: verify that each argsXxx() function produces
 * ScVal arrays matching the contract's function signatures (derived from lib.rs).
 *
 * Contract signatures from lib.rs:
 *   create_vault(owner: Address, token: Address, interval_secs: u64, heirs: Vec<Heir>)
 *   deposit(vault_id: u64, from: Address, amount: i128)
 *   heartbeat(vault_id: u64)
 *   withdraw(vault_id: u64, amount: i128)
 *   close(vault_id: u64)
 *   claim(vault_id: u64, heir: Address)
 *   bump(vault_id: u64)
 */

import { describe, it, expect } from "vitest";
import { xdr, scValToNative } from "@stellar/stellar-sdk";
import {
  argsCreateVault,
  argsDeposit,
  argsHeartbeat,
  argsWithdraw,
  argsClose,
  argsClaim,
  argsBump,
} from "../contract.js";

const OWNER = "GDXL77GNEZUXOIGR4U4HPV4Q3VX6O5J5ZGFB67WBAG2FEKWVPHVH5JVC";
const TOKEN = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const HEIR1 = "GDGRKCNKU7P5KETYDKRRODVSTCKY4IAK6HR3TNBZJ5NUZ4NVAF3UM2HN";
const HEIR2 = "GCDR4ZFRLJOSDYLDFZ7RIY35QHXZWS2UHB5BEZUQYHQ43A3VUERABIIM";

function scType(val: xdr.ScVal): string {
  return val.switch().name;
}

describe("argsCreateVault", () => {
  const args = argsCreateVault(OWNER, TOKEN, 75, [
    { address: HEIR1, bps: 5000 },
    { address: HEIR2, bps: 5000 },
  ]);

  it("produces 4 arguments", () => {
    expect(args.length).toBe(4);
  });

  it("arg[0] is an Address (owner)", () => {
    // Address ScVals are scvAddress
    expect(args[0].switch().name).toBe("scvAddress");
  });

  it("arg[1] is an Address (token)", () => {
    expect(args[1].switch().name).toBe("scvAddress");
  });

  it("arg[2] is u64 (interval_secs)", () => {
    expect(args[2].switch().name).toBe("scvU64");
  });

  it("arg[2] value is 75", () => {
    // scvU64 value via native conversion
    const val = scValToNative(args[2]);
    expect(Number(val)).toBe(75);
  });

  it("arg[3] is a Vec (heirs)", () => {
    expect(args[3].switch().name).toBe("scvVec");
  });

  it("arg[3] vec has 2 entries", () => {
    const vec = args[3].vec();
    expect(vec?.length).toBe(2);
  });

  it("each heir entry is a Map with address and bps keys", () => {
    const vec = args[3].vec()!;
    const heir = vec[0];
    expect(heir.switch().name).toBe("scvMap");
    const map = heir.map()!;
    const keys = map.map((e) => scValToNative(e.key()));
    expect(keys).toContain("address");
    expect(keys).toContain("bps");
  });
});

describe("argsDeposit", () => {
  const args = argsDeposit(0, OWNER, 1_000_000n);

  it("produces 3 arguments", () => {
    expect(args.length).toBe(3);
  });

  it("arg[0] is u64 (vault_id)", () => {
    expect(scType(args[0])).toBe("scvU64");
  });

  it("arg[1] is Address (from)", () => {
    expect(scType(args[1])).toBe("scvAddress");
  });

  it("arg[2] is i128 (amount)", () => {
    expect(scType(args[2])).toBe("scvI128");
  });

  it("arg[2] value is 1,000,000", () => {
    const val = scValToNative(args[2]);
    expect(BigInt(val as number)).toBe(1_000_000n);
  });
});

describe("argsHeartbeat", () => {
  const args = argsHeartbeat(0);

  it("produces 1 argument", () => {
    expect(args.length).toBe(1);
  });

  it("arg[0] is u64 (vault_id)", () => {
    expect(scType(args[0])).toBe("scvU64");
  });
});

describe("argsWithdraw", () => {
  const args = argsWithdraw(0, 500_000n);

  it("produces 2 arguments", () => {
    expect(args.length).toBe(2);
  });

  it("arg[0] is u64 (vault_id)", () => {
    expect(scType(args[0])).toBe("scvU64");
  });

  it("arg[1] is i128 (amount)", () => {
    expect(scType(args[1])).toBe("scvI128");
  });
});

describe("argsClose", () => {
  const args = argsClose(0);

  it("produces 1 argument", () => {
    expect(args.length).toBe(1);
  });

  it("arg[0] is u64 (vault_id)", () => {
    expect(scType(args[0])).toBe("scvU64");
  });
});

describe("argsClaim", () => {
  const args = argsClaim(0, HEIR1);

  it("produces 2 arguments", () => {
    expect(args.length).toBe(2);
  });

  it("arg[0] is u64 (vault_id)", () => {
    expect(scType(args[0])).toBe("scvU64");
  });

  it("arg[1] is Address (heir)", () => {
    expect(scType(args[1])).toBe("scvAddress");
  });
});

describe("argsBump", () => {
  const args = argsBump(5);

  it("produces 1 argument", () => {
    expect(args.length).toBe(1);
  });

  it("arg[0] is u64 (vault_id = 5)", () => {
    expect(scType(args[0])).toBe("scvU64");
    expect(Number(scValToNative(args[0]))).toBe(5);
  });
});
