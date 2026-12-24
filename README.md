# Sub402

> **Single-Use Burner Virtual Cards & Proof-of-Receipt Subscription Escrow on Stellar (`x402` + `@stellar/mpp` + Soroban).**

Built for **Stellar Hacks: Full Orbit** on DoraHacks.

- **Live Zero-Sleep Cockpit (Netlify):** [https://sub402-stellar.netlify.app](https://sub402-stellar.netlify.app)
- **Live Soroban Testnet Contract ID:** [`CDDEL6K3HEPB7UVYY6WWQIPPMSNMGSVQJBGFUYY6UXJQFPQ3JMJK7OFG`](https://stellar.expert/explorer/testnet/contract/CDDEL6K3HEPB7UVYY6WWQIPPMSNMGSVQJBGFUYY6UXJQFPQ3JMJK7OFG)
- **WASM Upload TX:** [`e1cd713b1dd6fdb2a7fa40d911d52b8f38481e0124fe3645b0f36b609e81657d`](https://stellar.expert/explorer/testnet/tx/e1cd713b1dd6fdb2a7fa40d911d52b8f38481e0124fe3645b0f36b609e81657d)
- **Contract Deploy TX:** [`f0d4564f6708467d8113b2bc991f51ead31df21126bdfad4a3706f79c6cfc247`](https://stellar.expert/explorer/testnet/tx/f0d4564f6708467d8113b2bc991f51ead31df21126bdfad4a3706f79c6cfc247)
- **Live `lock_for_subscription` TX (Escrow #1):** [`fb36fb858b85355d0a55b26de0c4f3189693fe2fd10c95f2f2bc197d92d5bbd6`](https://stellar.expert/explorer/testnet/tx/fb36fb858b85355d0a55b26de0c4f3189693fe2fd10c95f2f2bc197d92d5bbd6)
- **Live `settle_with_receipt` TX (SHA-256 Verified):** [`599bcbfd2526d1eb58bf02964620e483cacacd4e64c84715a116bde6d7482545`](https://stellar.expert/explorer/testnet/tx/599bcbfd2526d1eb58bf02964620e483cacacd4e64c84715a116bde6d7482545)

---

## The Problem in 10 Seconds

Maya, a freelance developer, signs up for a "$20/mo" AI tool using her main debit card—and forgets to cancel two other trials. Three months later, **$180.00** has silently drained from her account. Worse, when she lets an AI agent pay SaaS bills on her behalf, a single prompt injection or rogue merchant can trigger an unlimited recurring charge.

**Sub402** fixes this at the protocol level:

- **Without Sub402:** Your main card or agent wallet is exposed to silent recurring renewals and overcharges.
- **With Sub402:** You lock the **exact** subscription amount in a **Soroban escrow**, mint a **merchant-locked, single-use burner card**, and release funds **only** when checkout returns a cryptographic **SHA-256 receipt hash**—then the card auto-destructs. If checkout fails or a merchant overcharges, the escrow auto-refunds.

---

## Cockpit & Burner Vault Preview

![Sub402 Burner Card Vault](docs/screenshots/sub402-vault.jpg)

---

## Architecture

```mermaid
flowchart LR
    A["1. Select Subscription<br/>(ChatGPT Plus / Netflix / Uber One)"] --> B["2. HTTP 402 x402 Challenge<br/>(Exact Stroops + Merchant Hash)"]
    B --> C["3. Soroban Escrow Lock<br/>(lock_for_subscription)"]
    C --> D["4. Mint Single-Use Burner Card<br/>(Exact Cap + Merchant Lock)"]
    D --> E{"5. Checkout Result"}
    E -- "Exact Charge + Receipt" --> F["settle_with_receipt(SHA-256)<br/>Card BURNED_AFTER_CHARGE"]
    E -- "Overcharge / Failure / TTL" --> G["auto_refund / Void Card<br/>100% Funds Returned"]
```

---

## 3-Line `curl` & TypeScript Drop-In

### Test Live Production HTTP 402 Challenge & Settlement via `curl`

```bash
# 1. Request subscription -> receives real HTTP 402 Payment Required + exact stroops quote
curl -i -X POST https://sub402-stellar.netlify.app/api/subscribe -H "Content-Type: application/json" -d '{"merchantId":"openai_chatgpt_plus"}'

# 2. Submit proof -> mints single-use burner card, settles SHA-256 receipt, and burns card
curl -s -X POST https://sub402-stellar.netlify.app/api/subscribe -H "Content-Type: application/json" -H "X-Payment-Proof: testnet-proof" -d '{"merchantName":"Cursor Pro","amountCents":2000}'
```

### TypeScript Drop-In (`src/card_issuer.ts`)

```ts
import { mintBurnerCard, executeBurnerCheckout } from './src/card_issuer.js';

const card = mintBurnerCard('openai_chatgpt_plus', 2000); // Locked to $20.00 + merchant
const receipt = await executeBurnerCheckout({ card, escrowId: 'esc_1', merchantId: 'openai_chatgpt_plus', merchantName: 'ChatGPT Plus', chargeAmountCents: 2000 });
// receipt.cardStatus === 'BURNED_AFTER_CHARGE'
```

---

## Verified Live on Testnet vs. Production Roadmap

| Capability | Verified Live Today (Testnet) | Production Mainnet Roadmap |
| --- | --- | --- |
| **Soroban Escrow (`i128` + TTL)** | Deployed & invoked on Stellar Testnet (`CDDEL6K3...7OFG`) | Mainnet deploy + multi-token SAC allowlist |
| **Proof-of-Receipt Anti-Replay** | On-chain `SettledReceipt(BytesN<32>)` + live TX `599bcbfd...` | Hardware-attested merchant webhook signatures |
| **Single-Use Burner Cards** | Exact-cap, merchant-locked card burn + Stripe Test-Mode | Live Stripe Issuing / Marqeta single-use PANs |
| **HTTP 402 (`x402` + `@stellar/mpp`)** | Full 402 challenge/settle gateway + `7/7` automated tests | Published npm `@sub402/mpp-client` + MCP server |

---

## Quickstart & Judge Verification (Zero API Keys Required)

```bash
npm install
npm run check
npm test
npm run verify:judge
npm start
```

### Run Soroban Rust Tests

```bash
cargo test --manifest-path contracts/sub402_escrow/Cargo.toml
```

---

## Business & Adoption Model

- **Target Users:** Freelancers, crypto-native teams, and autonomous AI agent operators paying SaaS/API subscriptions without exposing main cards.
- **Revenue Model:** `0.50%–1.00%` (`50–100 bps`) settlement fee on funded burner escrows + B2B `x402` / MCP API licensing for AI agent platforms.
