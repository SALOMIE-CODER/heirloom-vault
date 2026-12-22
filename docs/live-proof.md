# Live proof

Generated from `evidence/run.json` on 2026-12-22T19:32:53Z.

| Field | Value |
|---|---|
| Network | testnet |
| Protocol | 30 |
| Contract | [`CA4QAKNVJPTO27F4TYB4NHCRG24TXMC3DPGCRIT4J6U6HPW35YAO47BU`](https://stellar.expert/explorer/testnet/contract/CA4QAKNVJPTO27F4TYB4NHCRG24TXMC3DPGCRIT4J6U6HPW35YAO47BU) |
| WASM sha256 | `dd57ce4295cadbf2236194afc066cf486fbd5e3a0a9843cc0df834424d94af44` |
| Run time | 2026-12-22T19:32:53Z |

## Scenarios

| # | Description | Outcome | Link |
|---|---|---|---|
| 1 | Deploy + init; 2nd init rejected | ✅ | [deploy](https://stellar.expert/explorer/testnet/tx/940b0eab63ead5b30567ab2dc817ef208e4296fed9dccff4c74173cf3e34f27c) · [init](https://stellar.expert/explorer/testnet/tx/5ebcce9f91b8645087a6350da5d51b5a1634fec907fb59ae5b819271577a3a6d) |
| 2 | Create vault 1 (3 heirs, 5000/3000/2000) | ✅ | [tx](https://stellar.expert/explorer/testnet/tx/03df2589f0400b23e21a0d1f4ff13cc1f008f2df237550f7e27d3d9ccc58e1ca) |
| 3 | Deposit by owner + third party | ✅ | [owner](https://stellar.expert/explorer/testnet/tx/627a5d309f2f0eb3fdccef83301d8eba3f856625d6bade3d340364bf5fc646e8) · [3rd](https://stellar.expert/explorer/testnet/tx/0873b6aef9f1d33754cad27981717aa6321c6f807120647d55be73467a4ca965) |
| 4 | Heartbeat: deadline advanced by 15s | ✅ | [tx](https://stellar.expert/explorer/testnet/tx/aeac72b50bee7011af35031a453ec2d5b739e10af333ea3ffc56ee3d396562c0) |
| 5 | Partial withdraw (500 stroops) | ✅ | [tx](https://stellar.expert/explorer/testnet/tx/b41195c21efeaf8f890209fd10a70dda4fdb1291758887e5394fb3782d80a1c7) |
| 6a | Claim before maturity → NotMatured | ✅ rejected at simulation | — |
| 6b | Withdraw by non-owner → auth error | ✅ rejected at simulation | — |
| 6c | Deposit of zero → InvalidAmount | ✅ rejected at simulation | — |
| 7 | Maturity reached; deposit fails VaultMatured | ✅ | ledger ts=1797967927 |
| 7d | Stranger claims → NotAnHeir | ✅ rejected at simulation | — |
| 8 | Claims heir2→heir1→heir3; sum=1500=matured | ✅ Settled | [h2](https://stellar.expert/explorer/testnet/tx/34e5e3bc89e76f7c559fc6e6ac3a7edd8516cdec3b8279811de86d8b79529d1f) · [h1](https://stellar.expert/explorer/testnet/tx/7de5fd16af381347a9d2f7c8ec95aef5ad0aee5d423cc6e2716f5c3f7049d019) · [h3](https://stellar.expert/explorer/testnet/tx/125a33f61bbdb26c812200029fcf8076152bfd7a712b87fbdbf49d29e4ce9ab0) |
| 8d | Double claim → AlreadyClaimed | ✅ rejected at simulation | — |
| 9 | Vault 2: create, deposit, close | ✅ Closed | [close](https://stellar.expert/explorer/testnet/tx/cb2ab098d9e906052920ccfd53683da007302cba4530641431a036728eb8c9bc) |
| 9d | Claim on closed vault → VaultClosed | ✅ rejected at simulation | — |
| 10 | Bump; record TTL | ✅ | [bump](https://stellar.expert/explorer/testnet/tx/6ffef5c6606298352c92632f01dd991a4e41db35e388e3e7acf2c0c8f3071299) |

## Rounding (scenario 8)

Matured balance: **1500** stroops  
Claim order: heir2, heir1, heir3 (heir3 receives remainder)

| Heir | bps | Floor | Received |
|---|---|---|---|
| heir2 | 3000 | 450 | 450 |
| heir1 | 5000 | 750 | 750 |
| heir3 (last) | 2000 | 300 | 300 |
| **Total** | 10000 | — | **1500** |

## Storage lifetime

Network `maxEntryTtl` (protocol 30 testnet): **3,110,400 ledgers**.  
Contract uses `EXTEND_TO_LEDGERS = 17,280` (1 day at 5 s/ledger).  
Reason: a new-entry call at maxEntryTtl costs ~6,396 XLM; at 17,280 it costs ~996 XLM,
which fits within a single friendbot-funded testnet account (10,000 XLM).
