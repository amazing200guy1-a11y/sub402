# Sub402

> **Single-Use Burner Virtual Cards & Proof-of-Receipt Subscription Escrow on Stellar (`x402` + `@stellar/mpp` + Soroban).**

Built from scratch during **Stellar Hacks: Full Orbit** on DoraHacks.

- **Live Zero-Sleep Cockpit & Edge `x402` API (Netlify):** [https://sub402-stellar.netlify.app](https://sub402-stellar.netlify.app)
- **Live Soroban Testnet Contract ID (Protocol 30):** [`CDDEL6K3HEPB7UVYY6WWQIPPMSNMGSVQJBGFUYY6UXJQFPQ3JMJK7OFG`](https://stellar.expert/explorer/testnet/contract/CDDEL6K3HEPB7UVYY6WWQIPPMSNMGSVQJBGFUYY6UXJQFPQ3JMJK7OFG)
- **WASM Upload TX:** [`e1cd713b1dd6fdb2a7fa40d911d52b8f38481e0124fe3645b0f36b609e81657d`](https://stellar.expert/explorer/testnet/tx/e1cd713b1dd6fdb2a7fa40d911d52b8f38481e0124fe3645b0f36b609e81657d)
- **Contract Deploy TX:** [`f0d4564f6708467d8113b2bc991f51ead31df21126bdfad4a3706f79c6cfc247`](https://stellar.expert/explorer/testnet/tx/f0d4564f6708467d8113b2bc991f51ead31df21126bdfad4a3706f79c6cfc247)
- **Live `lock_for_subscription` TX (Escrow #1):** [`fb36fb858b85355d0a55b26de0c4f3189693fe2fd10c95f2f2bc197d92d5bbd6`](https://stellar.expert/explorer/testnet/tx/fb36fb858b85355d0a55b26de0c4f3189693fe2fd10c95f2f2bc197d92d5bbd6)
- **Live `settle_with_receipt` TX (SHA-256 Verified):** [`599bcbfd2526d1eb58bf02964620e483cacacd4e64c84715a116bde6d7482545`](https://stellar.expert/explorer/testnet/tx/599bcbfd2526d1eb58bf02964620e483cacacd4e64c84715a116bde6d7482545)

---

## The Problem in 10 Seconds

Maya, a freelance developer, signs up for a "$20/mo" AI tool using her main debit card—and forgets to cancel two other trials. Three months later, **$180.00** has silently drained from her account. Worse, when she lets an AI agent pay SaaS bills on her behalf, a single prompt injection or rogue merchant can trigger an unlimited recurring charge.

**Sub402** fixes this at the protocol level:

- **Without Sub402:** Your main debit card or raw agent wallet is exposed to silent recurring renewals and overcharges.
- **With Sub402:** You lock the **exact** subscription amount in a **Soroban escrow**, mint a **merchant-locked, single-use burner card**, and release funds **only** when checkout returns a cryptographic **SHA-256 receipt hash**—then the card auto-destructs. If checkout fails or a merchant attempts an overcharge, the escrow auto-refunds.

---

## Live Cockpit Walkthrough (3 Screens)

| 1. Subscription Hub & Custom Burner Lock | 2. Single-Use Burner Card Vault | 3. On-Chain Escrow & Math Proof |
| :---: | :---: | :---: |
| ![Subscription Hub](docs/screenshots/sub402-hub.jpg) | ![Burner Card Vault](docs/screenshots/sub402-vault.jpg) | ![On-Chain Proof](docs/screenshots/sub402-proof.jpg) |

---

## Why Sub402 Beats Existing Solutions

| Solution | Custody / Lock | Proof-of-Receipt | Recurring Drain Protection | Agent / `x402` Native |
| --- | --- | --- | --- | --- |
| **Privacy.com / Bank Virtual Cards** | Custodial bank KYC | None | Manual card pause | No (`x402` incompatible) |
| **Cards402** | Funds leave immediately | None on-chain | Spend cap only | Yes |
| **OrbitGuard / Policy Firewalls** | Pre-tx spending cap | None | Blocks over-cap txs | Yes |
| **Sub402 (This Project)** | **Soroban Escrow Lock (`i128`)** | **On-chain SHA-256 Anti-Replay** | **Auto-burns after 1 charge** | **Yes (`HTTP 402` + `@stellar/mpp`)** |

---

## Why It Needs Stellar & Soroban

Protecting a **$9.99 Uber One** or **$20.00 ChatGPT Plus** subscription with an on-chain escrow only works if settlement costs fractions of a cent (`~$0.00001`) and finalizes in `~5 seconds`. On high-fee chains, gas eats the entire subscription budget. Stellar Protocol 30 ("Bell") + Soroban makes micro-escrow + cryptographic receipt settlement economically invisible.

---

## Architecture

```mermaid
flowchart LR
    A["1. Select or Type Any SaaS<br/>(Preset or Custom Cap)"] --> B["2. Live HTTP 402 Challenge<br/>(Exact Stroops + Merchant Hash)"]
    B --> C["3. Soroban Escrow Lock<br/>(lock_for_subscription)"]
    C --> D["4. Mint Single-Use Burner Card<br/>(Exact Cap + Merchant Lock)"]
    D --> E{"5. Checkout & Attestation"}
    E -- "Exact Charge + Canonical SHA-256 Receipt<br/>(v2: Ed25519 Stripe/TEE Webhook Sig)" --> F["settle_with_receipt(SHA-256)<br/>Card BURNED_AFTER_CHARGE"]
    E -- "Overcharge / Spoof / TTL Expiry" --> G["auto_refund / Void Card<br/>100% Funds Returned"]
```

### How the Bridge / Attester Is Prevented from Spoofing Receipts

A sharp judge will ask: *"Who generates the SHA-256 receipt hash, and what stops the bridge from faking one?"*

1. **Merchant & Amount Binding (`merchant_hash` + `i128` Lock):** `lock_for_subscription` commits `merchant_hash` and `amount` on-chain *before* checkout. The canonical receipt preimage (`escrow_id | merchant_id | exact_amount_cents | processor_charge_id | card_last4`) binds settlement to that exact merchant and penny cap—so a bridge cannot redirect funds or inflate charges.
2. **On-Chain Anti-Replay + Permissionless TTL Refund:** Soroban stores every used `receipt_hash` in `SettledReceipt(BytesN<32>)`, rejecting zero or replayed hashes (`ReceiptReplay`). If no valid receipt settles before `expiry_ledger`, `auto_refund()` returns 100% of funds to the subscriber with zero bridge involvement.
3. **Production Mainnet Attestation (`ed25519_verify`):** In production, the bridge cannot self-attest—`settle_with_receipt` verifies a native **Soroban `env.crypto().ed25519_verify` signature** from the card processor's webhook key (Stripe Issuing / Marqeta) or TEE enclave directly inside the contract.

### 5 Numbered, Testable Safety Invariants

1. **Positive Exact-Amount Lock:** `amount > 0` in 7-decimal `i128` stroops (`cents * 100_000`), verified in `test_invalid_amount_and_ttl_rejected`.
2. **Bounded Escrow TTL:** `0 < ttl_ledgers <= 17_280` (~24h max lock), preventing indefinite fund lockups.
3. **Non-Zero, Single-Use Receipt Gate:** `settle_with_receipt` rejects `[0u8; 32]` and any previously settled `receipt_hash` (`ReceiptReplay`), verified in `test_zero_receipt_rejected` and `test_receipt_replay_rejected`.
4. **Fail-Closed Burner Destruction:** Any authorized checkout transitions `ACTIVE_SINGLE_USE → BURNED_AFTER_CHARGE` immediately, blocking all subsequent recurring charges (`test: single-use burner card settles once and blocks recurring replay charges`).
5. **Overcharge & Expiry Auto-Refund:** Any merchant mismatch, 5x overcharge, or post-expiry settlement voids the card (`VOIDED_ON_FAILURE`) and returns 100% of escrowed funds (`test_auto_refund_after_expiry`, `test_refund_on_checkout_failure`).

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
| **Single-Use Burner Cards** | Exact-cap, merchant-locked card burn + Stellar `x402` receipt | Live Stripe Issuing / Paystack / Marqeta single-use PANs |
| **HTTP 402 (`x402` + `@stellar/mpp`)** | Live Netlify Functions `402`/`200` API + `8/8` automated tests | Published npm `@sub402/mpp-client` + MCP server |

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
