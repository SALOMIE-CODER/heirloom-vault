/**
 * Contract interaction: build calls, simulate, and decode results.
 * Uses the Stellar SDK to encode/decode Soroban XDR and to build transactions.
 */

import {
  Contract,
  rpc as SorobanRpc,
  Transaction,
  TransactionBuilder,
  xdr,
  Address,
  nativeToScVal,
  scValToNative,
  BASE_FEE,
  Keypair,
  StrKey,
  Account,
} from "@stellar/stellar-sdk";
import {
  simulateTransaction,
  sendTransaction,
  pollTransaction,
  getLatestLedger,
  SimulateTransactionResult,
  GetTransactionResult,
} from "./rpc.js";

export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";
export const CONTRACT_ID = "CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";

export type VaultStatus = "Active" | "Matured" | "Closed" | "Settled";

export interface HeirInfo {
  address: string;
  bps: number;
  claimed: boolean;
}

export interface VaultView {
  vaultId: number;
  owner: string;
  token: string;
  intervalSecs: number;
  deadline: number; // Unix secs
  balance: bigint;
  heirs: HeirInfo[];
  maturedBalance: bigint;
  claimsRemaining: number;
  closed: boolean;
  status: VaultStatus;
  timeLeft: number; // seconds, from ledger time
  claimableAmounts: bigint[]; // parallel to heirs
}

export interface SimulateResult {
  success: boolean;
  minResourceFee: bigint;
  txXdr: string; // assembled transaction with footprint
  error?: string;
  raw: SimulateTransactionResult;
}

export interface SubmitResult {
  hash: string;
  ledger: number;
  feeCharged: bigint;
  status: "SUCCESS" | "FAILED";
  raw: GetTransactionResult;
}

/** Build a base transaction for a contract call. */
async function buildTx(
  rpcUrl: string,
  contractId: string,
  sourcePublicKey: string,
  method: string,
  args: xdr.ScVal[],
): Promise<Transaction> {
  const server = new SorobanRpc.Server(rpcUrl, { allowHttp: false });
  const account = await server.getAccount(sourcePublicKey);

  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(300)
    .build();

  return tx;
}

/** Simulate a contract call without signing or paying fees. */
export async function simulateCall(
  rpcUrl: string,
  contractId: string,
  sourcePublicKey: string,
  method: string,
  args: xdr.ScVal[],
): Promise<SimulateResult> {
  const tx = await buildTx(rpcUrl, contractId, sourcePublicKey, method, args);
  const txXdr = tx.toXDR();
  const sim = await simulateTransaction(rpcUrl, txXdr);

  if (sim.error) {
    return {
      success: false,
      minResourceFee: 0n,
      txXdr,
      error: sim.error,
      raw: sim,
    };
  }

  const fee = BigInt(sim.minResourceFee ?? "0");
  return {
    success: true,
    minResourceFee: fee,
    txXdr,
    raw: sim,
  };
}

/** Assemble a simulated transaction with updated resource footprint for submission. */
export function assembleTx(
  tx: Transaction,
  sim: SimulateTransactionResult,
): Transaction {
  if (sim.error) throw new Error(`Simulation error: ${sim.error}`);
  // Cast through unknown to satisfy strict type checking
  const sdkSim = sim as unknown as SorobanRpc.Api.SimulateTransactionResponse;
  return SorobanRpc.assembleTransaction(tx, sdkSim).build();
}

/** Submit a signed transaction and poll until final. */
export async function submitAndPoll(
  rpcUrl: string,
  signedXdr: string,
): Promise<SubmitResult> {
  const send = await sendTransaction(rpcUrl, signedXdr);

  if (send.status === "ERROR") {
    throw new Error(
      `Transaction rejected by network: ${send.errorResultXdr ?? "unknown error"}`,
    );
  }

  const hash = send.hash ?? "";
  const result = await pollTransaction(rpcUrl, hash);

  if (result.status === "FAILED") {
    throw new Error(`Transaction failed on ledger: ${result.resultXdr ?? "no result XDR"}`);
  }

  if (result.status === "NOT_FOUND") {
    throw new Error(`Transaction ${hash} not found after polling.`);
  }

  return {
    hash,
    ledger: result.ledger ?? 0,
    feeCharged: 0n,
    status: "SUCCESS",
    raw: result,
  };
}

// ---------------------------------------------------------------------------
// ScVal builders
// ---------------------------------------------------------------------------

function uint64Val(n: bigint | number): xdr.ScVal {
  return xdr.ScVal.scvU64(xdr.Uint64.fromString(BigInt(n).toString()));
}

function int128Val(n: bigint): xdr.ScVal {
  // Split into hi and lo 64-bit parts
  const hi = n >> 64n;
  const lo = n & 0xffffffffffffffffn;
  return xdr.ScVal.scvI128(
    new xdr.Int128Parts({
      hi: xdr.Int64.fromString(hi.toString()),
      lo: xdr.Uint64.fromString(lo.toString()),
    }),
  );
}

function addressVal(addr: string): xdr.ScVal {
  return new Address(addr).toScVal();
}

function heirVal(address: string, bps: number): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("address"),
      val: addressVal(address),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("bps"),
      val: nativeToScVal(bps, { type: "u32" }),
    }),
  ]);
}

// ---------------------------------------------------------------------------
// Read-only vault view
// ---------------------------------------------------------------------------

/** Build a minimal unsigned transaction for simulating a read call. */
async function buildReadTx(
  rpcUrl: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<Transaction> {
  const latestLedger = await getLatestLedger(rpcUrl);
  // Use a dummy keypair for simulation
  const dummy = Keypair.random();
  void dummy;

  // Known funded testnet account for simulation; fallback to empty sequence
  const DUMMY_SOURCE = "GDXL77GNEZUXOIGR4U4HPV4Q3VX6O5J5ZGFB67WBAG2FEKWVPHVH5JVC";

  const server = new SorobanRpc.Server(rpcUrl, { allowHttp: false });
  let account;
  try {
    account = await server.getAccount(DUMMY_SOURCE);
  } catch {
    account = new Account(DUMMY_SOURCE, "0");
  }

  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(300)
    .build();

  void latestLedger;
  return tx;
}

/** Load full vault view by simulating all read calls. */
export async function loadVaultView(
  rpcUrl: string,
  contractId: string,
  vaultId: number,
): Promise<VaultView> {
  const vaultIdVal = uint64Val(BigInt(vaultId));

  // Simulate get_vault
  const getVaultTx = await buildReadTx(rpcUrl, contractId, "get_vault", [vaultIdVal]);
  const getVaultSim = await simulateTransaction(rpcUrl, getVaultTx.toXDR());

  if (getVaultSim.error) {
    throw new Error(getVaultSim.error);
  }

  if (!getVaultSim.results || getVaultSim.results.length === 0) {
    throw new Error("No result from get_vault simulation");
  }

  const vaultVal = xdr.ScVal.fromXDR(getVaultSim.results[0].xdr, "base64");
  const vaultNative = scValToNative(vaultVal) as Record<string, unknown>;

  // Simulate status
  const statusTx = await buildReadTx(rpcUrl, contractId, "status", [vaultIdVal]);
  const statusSim = await simulateTransaction(rpcUrl, statusTx.toXDR());
  let status: VaultStatus = "Active";
  if (!statusSim.error && statusSim.results && statusSim.results.length > 0) {
    const statusVal = xdr.ScVal.fromXDR(statusSim.results[0].xdr, "base64");
    // Soroban #[contracttype] unit enums decode as ["EnumName"] (a one-element array).
    const decoded = scValToNative(statusVal);
    const name = Array.isArray(decoded) ? decoded[0] : decoded;
    status = name as VaultStatus;
  }

  // Simulate time_left
  const timeTx = await buildReadTx(rpcUrl, contractId, "time_left", [vaultIdVal]);
  const timeSim = await simulateTransaction(rpcUrl, timeTx.toXDR());
  let timeLeft = 0;
  if (!timeSim.error && timeSim.results && timeSim.results.length > 0) {
    const timeVal = xdr.ScVal.fromXDR(timeSim.results[0].xdr, "base64");
    timeLeft = Number(scValToNative(timeVal));
  }

  // Extract vault state
  const heirs = (vaultNative.heirs as Array<{ address: string; bps: number }>) ?? [];
  const claimed = (vaultNative.claimed as boolean[]) ?? [];

  const heirInfos: HeirInfo[] = heirs.map((h, i) => ({
    address: h.address,
    bps: h.bps,
    claimed: claimed[i] ?? false,
  }));

  // Simulate claimable for each heir
  const claimableAmounts: bigint[] = [];
  for (const heir of heirInfos) {
    if (!StrKey.isValidEd25519PublicKey(heir.address)) {
      claimableAmounts.push(0n);
      continue;
    }
    const claimTx = await buildReadTx(rpcUrl, contractId, "claimable", [
      vaultIdVal,
      addressVal(heir.address),
    ]);
    const claimSim = await simulateTransaction(rpcUrl, claimTx.toXDR());
    if (!claimSim.error && claimSim.results && claimSim.results.length > 0) {
      const claimVal = xdr.ScVal.fromXDR(claimSim.results[0].xdr, "base64");
      claimableAmounts.push(BigInt(scValToNative(claimVal) as number));
    } else {
      claimableAmounts.push(0n);
    }
  }

  return {
    vaultId,
    owner: vaultNative.owner as string,
    token: vaultNative.token as string,
    intervalSecs: Number(vaultNative.interval_secs),
    deadline: Number(vaultNative.deadline),
    balance: BigInt(vaultNative.balance as string | number),
    heirs: heirInfos,
    maturedBalance: BigInt(vaultNative.matured_balance as string | number),
    claimsRemaining: Number(vaultNative.claims_remaining),
    closed: Boolean(vaultNative.closed),
    status,
    timeLeft,
    claimableAmounts,
  };
}

// ---------------------------------------------------------------------------
// Write operations — build + simulate + confirm + sign + submit
// ---------------------------------------------------------------------------

export interface WriteCallParams {
  rpcUrl: string;
  contractId: string;
  sourcePublicKey: string;
  method: string;
  args: xdr.ScVal[];
}

/** Build and simulate a write call. Returns the assembled XDR ready for signing. */
export async function prepareWrite(params: WriteCallParams): Promise<{
  assembledXdr: string;
  minResourceFee: bigint;
  sim: SimulateTransactionResult;
}> {
  const tx = await buildTx(
    params.rpcUrl,
    params.contractId,
    params.sourcePublicKey,
    params.method,
    params.args,
  );

  const sim = await simulateTransaction(params.rpcUrl, tx.toXDR());
  if (sim.error) throw new Error(sim.error);

  const assembled = assembleTx(tx, sim);
  return {
    assembledXdr: assembled.toXDR(),
    minResourceFee: BigInt(sim.minResourceFee ?? "0"),
    sim,
  };
}

// ---------------------------------------------------------------------------
// Argument builders for each contract function
// ---------------------------------------------------------------------------

export function argsCreateVault(
  owner: string,
  token: string,
  intervalSecs: number,
  heirs: Array<{ address: string; bps: number }>,
): xdr.ScVal[] {
  return [
    addressVal(owner),
    addressVal(token),
    uint64Val(intervalSecs),
    xdr.ScVal.scvVec(heirs.map((h) => heirVal(h.address, h.bps))),
  ];
}

export function argsDeposit(vaultId: number, from: string, amount: bigint): xdr.ScVal[] {
  return [uint64Val(vaultId), addressVal(from), int128Val(amount)];
}

export function argsHeartbeat(vaultId: number): xdr.ScVal[] {
  return [uint64Val(vaultId)];
}

export function argsWithdraw(vaultId: number, amount: bigint): xdr.ScVal[] {
  return [uint64Val(vaultId), int128Val(amount)];
}

export function argsClose(vaultId: number): xdr.ScVal[] {
  return [uint64Val(vaultId)];
}

export function argsClaim(vaultId: number, heir: string): xdr.ScVal[] {
  return [uint64Val(vaultId), addressVal(heir)];
}

export function argsBump(vaultId: number): xdr.ScVal[] {
  return [uint64Val(vaultId)];
}
