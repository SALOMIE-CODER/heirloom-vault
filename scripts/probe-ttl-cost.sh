#!/usr/bin/env bash
# probe-ttl-cost.sh — measure real resource fees for create_vault at different TTLs
#
# Records raw simulateTransaction JSON-RPC responses and submission results.
# Output: evidence/ttl-probe.json
#
# Usage:  ./scripts/probe-ttl-cost.sh
# Requirements: stellar CLI, curl, python3

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EVIDENCE_DIR="$REPO_ROOT/evidence"
RPC_URL="https://soroban-testnet.stellar.org"
HORIZON_URL="https://horizon-testnet.stellar.org"
FRIENDBOT_URL="https://friendbot.stellar.org"
NETWORK="testnet"
PASSPHRASE="Test SDF Network ; September 2015"

TMPKEYS=$(mktemp -d /tmp/heirloom-probe-XXXXXX)
trap 'rm -rf "$TMPKEYS"' EXIT
CFG="$TMPKEYS/cfg"
mkdir -p "$CFG"
printf '[settings]\ndotenv_parent_resolution = false\n' > "$CFG/config.toml"

S="stellar --config-dir $CFG"

die() { echo "FATAL: $*" >&2; exit 1; }

rpc() {
    curl -s --max-time 60 -X POST "$RPC_URL" \
        -H "Content-Type: application/json" \
        -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$1\",\"params\":$2}"
}

latest_ledger() {
    rpc getLatestLedger '{}' | python3 -c "import sys,json; print(json.load(sys.stdin)['result']['sequence'])"
}

fund_account() {
    local pk="$1" label="$2" i resp bal
    echo "  Funding $label ($pk)..."
    for i in 1 2 3 4 5; do
        resp=$(curl -s --max-time 30 "${FRIENDBOT_URL}/?addr=${pk}" 2>/dev/null || true)
        bal=$(curl -s --max-time 10 "${HORIZON_URL}/accounts/${pk}" 2>/dev/null | \
            python3 -c "import sys,json; d=json.load(sys.stdin); b=[x['balance'] for x in d.get('balances',[]) if x['asset_type']=='native']; print(b[0] if b else '0')" 2>/dev/null || echo "0")
        if python3 -c "exit(0 if float('$bal') > 1000 else 1)" 2>/dev/null; then
            echo "  $label funded ($bal XLM)"; return 0
        fi
        sleep 5
    done
    die "Could not fund $label"
}

echo "============================================================"
echo " heirloom-vault TTL cost probe"
echo " $(date -u)"
echo "============================================================"

# 1. Build WASM
echo ""
echo "--- Building WASM ---"
cd "$REPO_ROOT"
stellar contract build 2>&1 | tail -4
WASM="$REPO_ROOT/target/wasm32v1-none/release/heirloom_vault.wasm"
[ -f "$WASM" ] || die "WASM not found"
WASM_SHA=$(sha256sum "$WASM" | awk '{print $1}')
echo "  WASM sha256=$WASM_SHA"

# 2. Fresh accounts
echo ""
echo "--- Fresh probe accounts ---"
for n in probe_owner probe_heir1 probe_heir2; do
    $S keys generate "$n" 2>/dev/null || true
done
PROBE_OWNER=$($S keys public-key probe_owner)
PROBE_H1=$($S keys public-key probe_heir1)
PROBE_H2=$($S keys public-key probe_heir2)
echo "  probe_owner: $PROBE_OWNER"
echo "  probe_heir1: $PROBE_H1"
echo "  probe_heir2: $PROBE_H2"

fund_account "$PROBE_OWNER" "probe_owner"
fund_account "$PROBE_H1"    "probe_heir1"
fund_account "$PROBE_H2"    "probe_heir2"

echo "  Waiting 15s for accounts to be visible on RPC..."
sleep 15

TOKEN=$($S contract asset id --asset native --network "$NETWORK" 2>/dev/null)
echo "  native token contract: $TOKEN"

# 3. Upload WASM and deploy a fresh contract for the probe
echo ""
echo "--- Deploy probe contract ---"
UPLOAD_OUT=$($S contract upload --wasm "$WASM" --source probe_owner --network "$NETWORK" 2>&1)
WASM_HASH=$(echo "$UPLOAD_OUT" | grep -v "^[[:space:]]" | grep -v "^[ℹ✅❌⚠]" | tail -1 | tr -d '[:space:]')
echo "  WASM on-chain hash: $WASM_HASH"
[ -n "$WASM_HASH" ] || die "No WASM hash"

# Deploy
DEPLOY_OUT=$($S contract deploy --wasm-hash "$WASM_HASH" --source probe_owner --network "$NETWORK" 2>&1)
PROBE_CONTRACT=$(echo "$DEPLOY_OUT" | grep "^C" | tail -1 | tr -d '[:space:]')
[ "${#PROBE_CONTRACT}" -eq 56 ] || die "Bad contract id: '$PROBE_CONTRACT'"
echo "  probe contract: $PROBE_CONTRACT"

# Init
$S contract invoke --contract-id "$PROBE_CONTRACT" --source probe_owner \
    --network "$NETWORK" -- init --min_interval_secs 30 >/dev/null 2>&1
echo "  probe contract initialized"

# 4. Build a create_vault transaction with --build-only, then simulate it
# at different TTL values by actually running simulations at the network level.
#
# Strategy: use --build-only to get the unsigned XDR, then call simulateTransaction
# directly via JSON-RPC to see the resource fee.
#
# NOTE: EXTEND_TO_LEDGERS is baked into the WASM at compile time. To test different
# TTL values we can't simply change the input — the contract always uses its compiled
# constant. Instead, we:
#   a) Compile the contract with different EXTEND_TO_LEDGERS values and simulate each.
#   b) Alternatively, simulate create_vault with the current contract and report the
#      observed fee; then repeat with a recompiled contract at EXTEND_TO = 3110400.
#
# We do option (b): compile twice, deploy twice, simulate+submit each.

echo ""
echo "============================================================"
echo " Phase 1: Probe at EXTEND_TO_LEDGERS = 3,110,400 (network max)"
echo "============================================================"

# Recompile with EXTEND_TO = 3110400
echo "  Patching EXTEND_TO_LEDGERS to 3,110,400 for probe..."
# We use a temporary copy of lib.rs
LIB="$REPO_ROOT/contracts/heirloom-vault/src/lib.rs"
LIB_BACKUP="$TMPKEYS/lib.rs.bak"
cp "$LIB" "$LIB_BACKUP"

# Patch the constant (keep threshold proportional: 1_555_200 = half of 3110400)
sed -i \
    's/const EXTEND_TO_LEDGERS: u32 = 17_280;/const EXTEND_TO_LEDGERS: u32 = 3_110_400;/' \
    "$LIB"
sed -i \
    's/const EXTEND_THRESHOLD: u32 = 8_640;/const EXTEND_THRESHOLD: u32 = 1_555_200;/' \
    "$LIB"

stellar contract build 2>&1 | tail -4
WASM_MAX_SHA=$(sha256sum "$WASM" | awk '{print $1}')
echo "  WASM (max TTL) sha256=$WASM_MAX_SHA"

# Restore original lib.rs immediately
cp "$LIB_BACKUP" "$LIB"
echo "  Restored original lib.rs"

# Upload and deploy max-TTL contract
echo "  Uploading max-TTL WASM..."
UP_MAX_OUT=$($S contract upload --wasm "$WASM" --source probe_owner --network "$NETWORK" 2>&1)
WASM_MAX_HASH=$(echo "$UP_MAX_OUT" | grep -v "^[[:space:]]" | grep -v "^[ℹ✅❌⚠]" | tail -1 | tr -d '[:space:]')
[ -n "$WASM_MAX_HASH" ] || die "No max WASM hash"
echo "  max-TTL WASM hash: $WASM_MAX_HASH"

DEPLOY_MAX_OUT=$($S contract deploy --wasm-hash "$WASM_MAX_HASH" --source probe_owner --network "$NETWORK" 2>&1)
CONTRACT_MAX=$(echo "$DEPLOY_MAX_OUT" | grep "^C" | tail -1 | tr -d '[:space:]')
[ "${#CONTRACT_MAX}" -eq 56 ] || die "Bad max contract id: '$CONTRACT_MAX'"
echo "  max-TTL contract: $CONTRACT_MAX"

# Init the max-TTL contract
INIT_MAX_OUT=$($S contract invoke --contract-id "$CONTRACT_MAX" --source probe_owner \
    --network "$NETWORK" -- init --min_interval_secs 30 2>&1)
echo "  max-TTL contract initialized"

# Now simulate create_vault on the max-TTL contract using --build-only then simulateTransaction
echo "  Building create_vault tx (max TTL, --build-only)..."
CREATE_MAX_XDR=$($S contract invoke \
    --contract-id "$CONTRACT_MAX" \
    --source probe_owner \
    --network "$NETWORK" \
    --build-only \
    -- create_vault \
        --owner "$PROBE_OWNER" \
        --token "$TOKEN" \
        --interval_secs 60 \
        --heirs "[{\"address\":\"$PROBE_H1\",\"bps\":5000},{\"address\":\"$PROBE_H2\",\"bps\":5000}]" \
    2>/dev/null | tail -1)
[ -n "$CREATE_MAX_XDR" ] || die "No XDR from --build-only (max TTL)"
echo "  Unsigned tx XDR obtained (max TTL)"

# Call simulateTransaction via JSON-RPC with the unsigned tx
SIM_MAX_RAW=$(curl -s --max-time 60 -X POST "$RPC_URL" \
    -H "Content-Type: application/json" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"simulateTransaction\",\"params\":{\"transaction\":\"$CREATE_MAX_XDR\"}}")
echo "  simulateTransaction (max TTL) response received"

# Extract minResourceFee from simulation
SIM_MAX_FEE=$(echo "$SIM_MAX_RAW" | python3 -c "
import sys, json
d = json.load(sys.stdin)
r = d.get('result', {})
err = r.get('error')
if err:
    print('ERROR:' + str(err))
else:
    print(r.get('minResourceFee', 'missing'))
" 2>/dev/null || echo "parse_error")
echo "  minResourceFee (max TTL, stroops): $SIM_MAX_FEE"

# Check for simulation error
SIM_MAX_ERROR=$(echo "$SIM_MAX_RAW" | python3 -c "
import sys, json
d = json.load(sys.stdin)
r = d.get('result', {})
err = r.get('error')
print(err if err else 'none')
" 2>/dev/null || echo "parse_error")

# Try to submit for EXTEND_TO = 3,110,400
# Sign and submit the max-TTL create_vault tx
echo ""
echo "  Attempting to sign and submit create_vault at EXTEND_TO=3,110,400..."
CREATE_MAX_SUBMIT_OUT=$($S contract invoke \
    --contract-id "$CONTRACT_MAX" \
    --source probe_owner \
    --network "$NETWORK" \
    -- create_vault \
        --owner "$PROBE_OWNER" \
        --token "$TOKEN" \
        --interval_secs 60 \
        --heirs "[{\"address\":\"$PROBE_H1\",\"bps\":5000},{\"address\":\"$PROBE_H2\",\"bps\":5000}]" \
    2>&1 || true)
echo "  submit output (first 5 lines):"
echo "$CREATE_MAX_SUBMIT_OUT" | head -5

# Extract tx hash from submission
SUBMIT_MAX_HASH=$(echo "$CREATE_MAX_SUBMIT_OUT" | grep -o "Signing.*transaction: [a-f0-9]\{64\}" | tail -1 | awk '{print $NF}' || true)
echo "  submission tx hash: ${SUBMIT_MAX_HASH:-(none)}"

# Get getTransaction raw response for the max submission
GET_TX_MAX_RAW=""
if [ -n "$SUBMIT_MAX_HASH" ]; then
    echo "  Waiting for confirmation..."
    sleep 10
    GET_TX_MAX_RAW=$(rpc getTransaction "{\"hash\":\"$SUBMIT_MAX_HASH\"}")
    GET_TX_MAX_STATUS=$(echo "$GET_TX_MAX_RAW" | python3 -c "
import sys, json
d = json.load(sys.stdin)
r = d.get('result', {})
print(r.get('status', 'unknown'))
" 2>/dev/null || echo "unknown")
    GET_TX_MAX_FEE=$(echo "$GET_TX_MAX_RAW" | python3 -c "
import sys, json
d = json.load(sys.stdin)
r = d.get('result', {})
print(r.get('feeCharged', 'missing'))
" 2>/dev/null || echo "missing")
    echo "  getTransaction status: $GET_TX_MAX_STATUS"
    echo "  feeCharged (stroops): $GET_TX_MAX_FEE"
else
    echo "  No tx hash — submission failed or was rejected at simulation"
    GET_TX_MAX_STATUS="rejected_at_simulation_or_not_submitted"
    GET_TX_MAX_FEE="N/A"
fi

echo ""
echo "============================================================"
echo " Phase 2: Probe at EXTEND_TO_LEDGERS = 3,110,399"
echo "============================================================"

echo "  Patching EXTEND_TO_LEDGERS to 3,110,399..."
cp "$LIB_BACKUP" "$LIB"
sed -i \
    's/const EXTEND_TO_LEDGERS: u32 = 17_280;/const EXTEND_TO_LEDGERS: u32 = 3_110_399;/' \
    "$LIB"
sed -i \
    's/const EXTEND_THRESHOLD: u32 = 8_640;/const EXTEND_THRESHOLD: u32 = 1_555_199;/' \
    "$LIB"

stellar contract build 2>&1 | tail -4
WASM_MAX1_SHA=$(sha256sum "$WASM" | awk '{print $1}')

cp "$LIB_BACKUP" "$LIB"
echo "  Restored lib.rs"

UP_MAX1_OUT=$($S contract upload --wasm "$WASM" --source probe_owner --network "$NETWORK" 2>&1)
WASM_MAX1_HASH=$(echo "$UP_MAX1_OUT" | grep -v "^[[:space:]]" | grep -v "^[ℹ✅❌⚠]" | tail -1 | tr -d '[:space:]')
[ -n "$WASM_MAX1_HASH" ] || WASM_MAX1_HASH="$WASM_MAX_HASH"  # may be same WASM if hash matches
echo "  3110399 WASM hash: $WASM_MAX1_HASH"

DEPLOY_MAX1_OUT=$($S contract deploy --wasm-hash "$WASM_MAX1_HASH" --source probe_owner --network "$NETWORK" 2>&1)
CONTRACT_MAX1=$(echo "$DEPLOY_MAX1_OUT" | grep "^C" | tail -1 | tr -d '[:space:]')
[ "${#CONTRACT_MAX1}" -eq 56 ] || die "Bad 3110399 contract id: '$CONTRACT_MAX1'"
echo "  3110399 contract: $CONTRACT_MAX1"

$S contract invoke --contract-id "$CONTRACT_MAX1" --source probe_owner \
    --network "$NETWORK" -- init --min_interval_secs 30 >/dev/null 2>&1
echo "  3110399 contract initialized"

echo "  Building create_vault tx (3110399, --build-only)..."
CREATE_MAX1_XDR=$($S contract invoke \
    --contract-id "$CONTRACT_MAX1" \
    --source probe_owner \
    --network "$NETWORK" \
    --build-only \
    -- create_vault \
        --owner "$PROBE_OWNER" \
        --token "$TOKEN" \
        --interval_secs 60 \
        --heirs "[{\"address\":\"$PROBE_H1\",\"bps\":5000},{\"address\":\"$PROBE_H2\",\"bps\":5000}]" \
    2>/dev/null | tail -1)
[ -n "$CREATE_MAX1_XDR" ] || die "No XDR for 3110399"

SIM_MAX1_RAW=$(curl -s --max-time 60 -X POST "$RPC_URL" \
    -H "Content-Type: application/json" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"simulateTransaction\",\"params\":{\"transaction\":\"$CREATE_MAX1_XDR\"}}")

SIM_MAX1_FEE=$(echo "$SIM_MAX1_RAW" | python3 -c "
import sys, json
d = json.load(sys.stdin)
r = d.get('result', {})
err = r.get('error')
if err:
    print('ERROR:' + str(err))
else:
    print(r.get('minResourceFee', 'missing'))
" 2>/dev/null || echo "parse_error")
echo "  minResourceFee (3110399, stroops): $SIM_MAX1_FEE"

echo ""
echo "  Attempting to sign and submit create_vault at EXTEND_TO=3,110,399..."
CREATE_MAX1_SUBMIT_OUT=$($S contract invoke \
    --contract-id "$CONTRACT_MAX1" \
    --source probe_owner \
    --network "$NETWORK" \
    -- create_vault \
        --owner "$PROBE_OWNER" \
        --token "$TOKEN" \
        --interval_secs 60 \
        --heirs "[{\"address\":\"$PROBE_H1\",\"bps\":5000},{\"address\":\"$PROBE_H2\",\"bps\":5000}]" \
    2>&1 || true)
echo "  submit output (first 5 lines):"
echo "$CREATE_MAX1_SUBMIT_OUT" | head -5

SUBMIT_MAX1_HASH=$(echo "$CREATE_MAX1_SUBMIT_OUT" | grep -o "Signing.*transaction: [a-f0-9]\{64\}" | tail -1 | awk '{print $NF}' || true)
echo "  submission tx hash: ${SUBMIT_MAX1_HASH:-(none)}"

GET_TX_MAX1_RAW=""
if [ -n "$SUBMIT_MAX1_HASH" ]; then
    echo "  Waiting for confirmation..."
    sleep 10
    GET_TX_MAX1_RAW=$(rpc getTransaction "{\"hash\":\"$SUBMIT_MAX1_HASH\"}")
    GET_TX_MAX1_STATUS=$(echo "$GET_TX_MAX1_RAW" | python3 -c "
import sys, json
d = json.load(sys.stdin)
r = d.get('result', {})
print(r.get('status', 'unknown'))
" 2>/dev/null || echo "unknown")
    GET_TX_MAX1_FEE=$(echo "$GET_TX_MAX1_RAW" | python3 -c "
import sys, json
d = json.load(sys.stdin)
r = d.get('result', {})
print(r.get('feeCharged', 'missing'))
" 2>/dev/null || echo "missing")
    echo "  getTransaction status: $GET_TX_MAX1_STATUS"
    echo "  feeCharged (stroops): $GET_TX_MAX1_FEE"
else
    GET_TX_MAX1_STATUS="rejected_at_simulation_or_not_submitted"
    GET_TX_MAX1_FEE="N/A"
fi

echo ""
echo "============================================================"
echo " Phase 3: Probe at EXTEND_TO_LEDGERS = 518,400 (~30 days)"
echo "============================================================"

echo "  Patching EXTEND_TO_LEDGERS to 518,400..."
cp "$LIB_BACKUP" "$LIB"
sed -i \
    's/const EXTEND_TO_LEDGERS: u32 = 17_280;/const EXTEND_TO_LEDGERS: u32 = 518_400;/' \
    "$LIB"
sed -i \
    's/const EXTEND_THRESHOLD: u32 = 8_640;/const EXTEND_THRESHOLD: u32 = 259_200;/' \
    "$LIB"

stellar contract build 2>&1 | tail -4
cp "$LIB_BACKUP" "$LIB"
echo "  Restored lib.rs"

UP_518_OUT=$($S contract upload --wasm "$WASM" --source probe_owner --network "$NETWORK" 2>&1)
WASM_518_HASH=$(echo "$UP_518_OUT" | grep -v "^[[:space:]]" | grep -v "^[ℹ✅❌⚠]" | tail -1 | tr -d '[:space:]')
[ -n "$WASM_518_HASH" ] || die "No WASM hash for 518400"

DEPLOY_518_OUT=$($S contract deploy --wasm-hash "$WASM_518_HASH" --source probe_owner --network "$NETWORK" 2>&1)
CONTRACT_518=$(echo "$DEPLOY_518_OUT" | grep "^C" | tail -1 | tr -d '[:space:]')
[ "${#CONTRACT_518}" -eq 56 ] || die "Bad 518400 contract id"
echo "  518400 contract: $CONTRACT_518"

$S contract invoke --contract-id "$CONTRACT_518" --source probe_owner \
    --network "$NETWORK" -- init --min_interval_secs 30 >/dev/null 2>&1

CREATE_518_XDR=$($S contract invoke \
    --contract-id "$CONTRACT_518" \
    --source probe_owner \
    --network "$NETWORK" \
    --build-only \
    -- create_vault \
        --owner "$PROBE_OWNER" \
        --token "$TOKEN" \
        --interval_secs 60 \
        --heirs "[{\"address\":\"$PROBE_H1\",\"bps\":5000},{\"address\":\"$PROBE_H2\",\"bps\":5000}]" \
    2>/dev/null | tail -1)
[ -n "$CREATE_518_XDR" ] || die "No XDR for 518400"

SIM_518_RAW=$(curl -s --max-time 60 -X POST "$RPC_URL" \
    -H "Content-Type: application/json" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"simulateTransaction\",\"params\":{\"transaction\":\"$CREATE_518_XDR\"}}")

SIM_518_FEE=$(echo "$SIM_518_RAW" | python3 -c "
import sys, json
d = json.load(sys.stdin)
r = d.get('result', {})
err = r.get('error')
if err:
    print('ERROR:' + str(err))
else:
    print(r.get('minResourceFee', 'missing'))
" 2>/dev/null || echo "parse_error")
echo "  minResourceFee (518400, stroops): $SIM_518_FEE"

echo ""
echo "============================================================"
echo " Phase 4: Probe at EXTEND_TO_LEDGERS = 17,280 (current default)"
echo "============================================================"

# Use the already-deployed probe contract (current binary = 17280)
CREATE_17_XDR=$($S contract invoke \
    --contract-id "$PROBE_CONTRACT" \
    --source probe_owner \
    --network "$NETWORK" \
    --build-only \
    -- create_vault \
        --owner "$PROBE_OWNER" \
        --token "$TOKEN" \
        --interval_secs 60 \
        --heirs "[{\"address\":\"$PROBE_H1\",\"bps\":5000},{\"address\":\"$PROBE_H2\",\"bps\":5000}]" \
    2>/dev/null | tail -1)
[ -n "$CREATE_17_XDR" ] || die "No XDR for 17280"

SIM_17_RAW=$(curl -s --max-time 60 -X POST "$RPC_URL" \
    -H "Content-Type: application/json" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"simulateTransaction\",\"params\":{\"transaction\":\"$CREATE_17_XDR\"}}")

SIM_17_FEE=$(echo "$SIM_17_RAW" | python3 -c "
import sys, json
d = json.load(sys.stdin)
r = d.get('result', {})
err = r.get('error')
if err:
    print('ERROR:' + str(err))
else:
    print(r.get('minResourceFee', 'missing'))
" 2>/dev/null || echo "parse_error")
echo "  minResourceFee (17280, stroops): $SIM_17_FEE"

# ---------------------------------------------------------------------------
# Compute XLM values and write output
# ---------------------------------------------------------------------------
echo ""
echo "============================================================"
echo " Results"
echo "============================================================"

fee_in_xlm() {
    local stroops="$1"
    python3 -c "
s = '$stroops'
if s.startswith('ERROR') or s in ('missing','parse_error','N/A'):
    print(s)
else:
    try:
        v = int(s)
        xlm = v / 10_000_000
        print(f'{xlm:.7f}')
    except:
        print(s)
"
}

XLM_MAX=$(fee_in_xlm "$SIM_MAX_FEE")
XLM_MAX1=$(fee_in_xlm "$SIM_MAX1_FEE")
XLM_518=$(fee_in_xlm "$SIM_518_FEE")
XLM_17=$(fee_in_xlm "$SIM_17_FEE")

echo "  EXTEND_TO=3,110,400 : sim minResourceFee = $SIM_MAX_FEE stroops = $XLM_MAX XLM"
echo "  EXTEND_TO=3,110,399 : sim minResourceFee = $SIM_MAX1_FEE stroops = $XLM_MAX1 XLM"
echo "  EXTEND_TO=518,400   : sim minResourceFee = $SIM_518_FEE stroops = $XLM_518 XLM"
echo "  EXTEND_TO=17,280    : sim minResourceFee = $SIM_17_FEE stroops = $XLM_17 XLM"
echo ""
echo "  SUBMIT 3,110,400: status=$GET_TX_MAX_STATUS  feeCharged=$GET_TX_MAX_FEE stroops"
echo "  SUBMIT 3,110,399: status=$GET_TX_MAX1_STATUS  feeCharged=$GET_TX_MAX1_FEE stroops"

# ---------------------------------------------------------------------------
# Write evidence/ttl-probe.json
# ---------------------------------------------------------------------------
mkdir -p "$EVIDENCE_DIR"
PROBE_TIME=$(date -u +%Y-%m-%dT%H:%M:%SZ)

python3 -c "
import json, sys

sim_max_raw   = json.loads('''$(echo "$SIM_MAX_RAW"  | python3 -c "import sys,json; print(json.dumps(json.load(sys.stdin)))")''')
sim_max1_raw  = json.loads('''$(echo "$SIM_MAX1_RAW" | python3 -c "import sys,json; print(json.dumps(json.load(sys.stdin)))")''')
sim_518_raw   = json.loads('''$(echo "$SIM_518_RAW"  | python3 -c "import sys,json; print(json.dumps(json.load(sys.stdin)))")''')
sim_17_raw    = json.loads('''$(echo "$SIM_17_RAW"   | python3 -c "import sys,json; print(json.dumps(json.load(sys.stdin)))")''')

get_tx_max_raw  = json.loads('''$([ -n "$GET_TX_MAX_RAW"  ] && echo "$GET_TX_MAX_RAW"  | python3 -c "import sys,json; print(json.dumps(json.load(sys.stdin)))" || echo '{}')''') if '''$GET_TX_MAX_RAW''' else {}
get_tx_max1_raw = json.loads('''$([ -n "$GET_TX_MAX1_RAW" ] && echo "$GET_TX_MAX1_RAW" | python3 -c "import sys,json; print(json.dumps(json.load(sys.stdin)))" || echo '{}')''') if '''$GET_TX_MAX1_RAW''' else {}

out = {
    'probe_time': '$PROBE_TIME',
    'network': 'testnet',
    'network_passphrase': '$PASSPHRASE',
    'rpc_url': '$RPC_URL',
    'wasm_sha256_at_17280': '$WASM_SHA',
    'wasm_sha256_at_max': '$WASM_MAX_SHA',
    'ttl_3110400': {
        'extend_to_ledgers': 3110400,
        'contract_id': '$CONTRACT_MAX',
        'sim_response': sim_max_raw,
        'min_resource_fee_stroops': '$SIM_MAX_FEE',
        'min_resource_fee_xlm': '$XLM_MAX',
        'fee_arithmetic': 'stroops / 10_000_000 = XLM',
        'submit_tx_hash': '$SUBMIT_MAX_HASH',
        'get_transaction_response': get_tx_max_raw,
        'submit_status': '$GET_TX_MAX_STATUS',
        'submit_fee_charged_stroops': '$GET_TX_MAX_FEE'
    },
    'ttl_3110399': {
        'extend_to_ledgers': 3110399,
        'contract_id': '$CONTRACT_MAX1',
        'sim_response': sim_max1_raw,
        'min_resource_fee_stroops': '$SIM_MAX1_FEE',
        'min_resource_fee_xlm': '$XLM_MAX1',
        'fee_arithmetic': 'stroops / 10_000_000 = XLM',
        'submit_tx_hash': '$SUBMIT_MAX1_HASH',
        'get_transaction_response': get_tx_max1_raw,
        'submit_status': '$GET_TX_MAX1_STATUS',
        'submit_fee_charged_stroops': '$GET_TX_MAX1_FEE'
    },
    'ttl_518400': {
        'extend_to_ledgers': 518400,
        'contract_id': '$CONTRACT_518',
        'sim_response': sim_518_raw,
        'min_resource_fee_stroops': '$SIM_518_FEE',
        'min_resource_fee_xlm': '$XLM_518',
        'fee_arithmetic': 'stroops / 10_000_000 = XLM'
    },
    'ttl_17280': {
        'extend_to_ledgers': 17280,
        'contract_id': '$PROBE_CONTRACT',
        'sim_response': sim_17_raw,
        'min_resource_fee_stroops': '$SIM_17_FEE',
        'min_resource_fee_xlm': '$XLM_17',
        'fee_arithmetic': 'stroops / 10_000_000 = XLM'
    }
}
print(json.dumps(out, indent=2))
" > "$EVIDENCE_DIR/ttl-probe.json"

echo ""
echo "Written: $EVIDENCE_DIR/ttl-probe.json"
echo ""
echo "DONE. Examine evidence/ttl-probe.json to decide EXTEND_TO_LEDGERS."
