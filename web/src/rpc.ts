/**
 * Raw JSON-RPC client for the Stellar Soroban RPC endpoint.
 * No signing, no SDK abstractions — just fetch and decode.
 */

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params: unknown[];
}

export interface JsonRpcResponse<T = unknown> {
  jsonrpc: "2.0";
  id: number;
  result?: T;
  error?: { code: number; message: string; data?: unknown };
}

export interface LedgerEntry {
  key: string;
  xdr: string;
  lastModifiedLedgerSeq?: number;
  liveUntilLedgerSeq?: number;
}

export interface GetLatestLedgerResult {
  id: string;
  protocolVersion: number;
  sequence: number;
}

export interface SimulateTransactionResult {
  error?: string;
  results?: Array<{
    xdr: string;
    auth?: string[];
  }>;
  cost?: {
    cpuInsns: string;
    memBytes: string;
  };
  minResourceFee?: string;
  transactionData?: string;
  events?: string[];
  restorePreamble?: {
    minResourceFee: string;
    transactionData: string;
  };
  stateChanges?: unknown[];
  latestLedger?: number;
}

export interface GetTransactionResult {
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  txHash?: string;
  applicationOrder?: number;
  feeBump?: boolean;
  envelopeXdr?: string;
  resultXdr?: string;
  resultMetaXdr?: string;
  ledger?: number;
  createdAt?: string;
  latestLedger?: number;
  latestLedgerCloseTime?: string;
  oldestLedger?: number;
  oldestLedgerCloseTime?: string;
}

export interface SendTransactionResult {
  status: "PENDING" | "DUPLICATE" | "TRY_AGAIN_LATER" | "ERROR";
  hash?: string;
  errorResultXdr?: string;
  diagnosticEventsXdr?: string[];
  latestLedger?: number;
  latestLedgerCloseTime?: string;
}

export interface LedgerCloseTime {
  sequence: number;
  closeTime: number; // Unix seconds
}

let _requestId = 1;
function nextId(): number {
  return _requestId++;
}

/** Fetch wrapper that throws on HTTP error or JSON-RPC error. */
async function rpcFetch<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const body: JsonRpcRequest = {
    jsonrpc: "2.0",
    id: nextId(),
    method,
    params,
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`RPC HTTP ${res.status}: ${res.statusText}`);
  }

  const json = (await res.json()) as JsonRpcResponse<T>;

  if (json.error) {
    throw new Error(`RPC error ${json.error.code}: ${json.error.message}`);
  }

  if (json.result === undefined) {
    throw new Error("RPC response missing result field");
  }

  return json.result;
}

/** Get the latest ledger sequence and close time. */
export async function getLatestLedger(rpcUrl: string): Promise<GetLatestLedgerResult> {
  return rpcFetch<GetLatestLedgerResult>(rpcUrl, "getLatestLedger", []);
}

/**
 * Get the latest ledger close time by calling getLatestLedger.
 * The result includes protocolVersion, sequence, and id (hash).
 * Note: getLatestLedger does not directly return a close timestamp;
 * we pair it with getLedgers to get the actual close time.
 */
export async function getLedgerCloseTime(rpcUrl: string): Promise<LedgerCloseTime> {
  // Use getLedgers with the latest ledger sequence
  const latest = await getLatestLedger(rpcUrl);

  // getLedgers returns the close time of a specific ledger
  const result = await rpcFetch<{
    ledgers?: Array<{ sequence: number; ledgerCloseTime?: string }>;
    cursor?: string;
    latestLedger?: number;
    latestLedgerCloseTime?: string;
  }>(rpcUrl, "getLedgers", [{ startLedger: latest.sequence, limit: 1, pagination: {} }]);

  // Try to get closeTime from result
  if (result.ledgers && result.ledgers.length > 0) {
    const l = result.ledgers[0];
    const closeTime = l.ledgerCloseTime ? parseInt(l.ledgerCloseTime, 10) : 0;
    return { sequence: l.sequence, closeTime };
  }

  // Fallback: use latestLedgerCloseTime from the response if present
  if (result.latestLedgerCloseTime) {
    return {
      sequence: latest.sequence,
      closeTime: parseInt(result.latestLedgerCloseTime, 10),
    };
  }

  throw new Error("Could not determine ledger close time");
}

/** Simulate a transaction (no fee, no signing). */
export async function simulateTransaction(
  rpcUrl: string,
  txXdr: string,
): Promise<SimulateTransactionResult> {
  return rpcFetch<SimulateTransactionResult>(rpcUrl, "simulateTransaction", [
    { transaction: txXdr },
  ]);
}

/** Submit a signed transaction. */
export async function sendTransaction(
  rpcUrl: string,
  txXdr: string,
): Promise<SendTransactionResult> {
  return rpcFetch<SendTransactionResult>(rpcUrl, "sendTransaction", [{ transaction: txXdr }]);
}

/** Poll getTransaction until it is final (SUCCESS or FAILED) or timeout. */
export async function getTransaction(
  rpcUrl: string,
  hash: string,
): Promise<GetTransactionResult> {
  return rpcFetch<GetTransactionResult>(rpcUrl, "getTransaction", [{ hash }]);
}

/** Poll getTransaction with exponential backoff until final. */
export async function pollTransaction(
  rpcUrl: string,
  hash: string,
  timeoutMs = 60_000,
): Promise<GetTransactionResult> {
  const start = Date.now();
  let delay = 1000;
  while (Date.now() - start < timeoutMs) {
    const result = await getTransaction(rpcUrl, hash);
    if (result.status === "SUCCESS" || result.status === "FAILED") {
      return result;
    }
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.5, 5000);
  }
  throw new Error(`Transaction ${hash} did not finalize within ${timeoutMs}ms`);
}
