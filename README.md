# Sub402

> **Single-Use Burner Virtual Cards & Proof-of-Receipt Subscription Escrow on Stellar (`x402` + `@stellar/mpp` + Soroban).**

Built for **Stellar Hacks: Full Orbit** on DoraHacks.

- **Live Zero-Sleep Cockpit (Netlify):** https://sub402-stellar.netlify.app
- **GitHub Pages Mirror:** https://amazing200guy1-a11y.github.io/sub402/
- **Live Soroban Testnet Contract ID:** [`CDDEL6K3HEPB7UVYY6WWQIPPMSNMGSVQJBGFUYY6UXJQFPQ3JMJK7OFG`](https://stellar.expert/explorer/testnet/contract/CDDEL6K3HEPB7UVYY6WWQIPPMSNMGSVQJBGFUYY6UXJQFPQ3JMJK7OFG)
- **WASM Upload TX:** [`e1cd713b...657d`](https://stellar.expert/explorer/testnet/tx/e1cd713b1dd6fdb2a7fa40d911d52b8f38481e0124fe3645b0f36b609e81657d)
- **Contract Deploy TX:** [`f0d4564f...c247`](https://stellar.expert/explorer/testnet/tx/f0d4564f6708467d8113b2bc991f51ead31df21126bdfad4a3706f79c6cfc247)
- **Live `lock_for_subscription` TX (Escrow #1):** [`fb36fb85...bbd6`](https://stellar.expert/explorer/testnet/tx/fb36fb858b85355d0a55b26de0c4f3189693fe2fd10c95f2f2bc197d92d5bbd6)
- **Live `settle_with_receipt` TX (SHA-256 Verified):** [`599bcbfd...545`](https://stellar.expert/explorer/testnet/tx/599bcbfd2526d1eb58bf02964620e483cacacd4e64c84715a116bde6d7482545)

---

## The Problem in 10 Seconds

Maya, a freelance developer, signs up for a "$20/mo" AI tool using her main debit card—and forgets to cancel two other trials. Three months later, **$180.00** has silently drained from her account. Worse, when she lets an AI agent pay SaaS bills on her behalf, a single prompt injection or rogue merchant can trigger an unlimited recurring charge.

**Sub402** fixes this at the protocol level:

- **Without Sub402:** Your main card or agent wallet is exposed to silent recurring renewals and overcharges.
- **With Sub402:** You lock the **exact** subscription amount in a **Soroban escrow**, mint a **merchant-locked, single-use burner card**, and release funds **only** when checkout returns a cryptographic **SHA-256 receipt hash**—then the card auto-destructs. If checkout fails or a merchant overcharges, the escrow auto-refunds.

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

## Repository Structure

- [`contracts/sub402_escrow/src/lib.rs`](contracts/sub402_escrow/src/lib.rs) — Soroban Rust escrow contract (`lock_for_subscription`, `settle_with_receipt`, `refund_on_checkout_failure`, `auto_refund`) with `i128` checked math and SHA-256 anti-replay receipt tracking.
- [`src/x402_server.ts`](src/x402_server.ts) — TypeScript `HTTP 402` (`x402` + `@stellar/mpp`) gateway.
- [`src/card_issuer.ts`](src/card_issuer.ts) — Exact-amount, merchant-locked single-use burner card issuer + Stripe Test-Mode checkout.
- [`src/stellar_client.ts`](src/stellar_client.ts) — Live Stellar Testnet Horizon reader with strict timeout + `CACHED SNAPSHOT FALLBACK`.
- [`public/index.html`](public/index.html) — Sculpted Gunmetal Titanium cockpit + Autonomous Ghost-Cursor Mascot with 1-Click Manual Judge Override.
- [`scripts/verify-judge.mjs`](scripts/verify-judge.mjs) — Zero-key CLI verification (`npm run verify:judge`).

---

## Quickstart & Judge Verification (Zero API Keys Required)

```bash
npm install
npm run check
npm test
npm run verify:judge
npm start
```

Open `http://127.0.0.1:4020` in your browser to test the live cockpit, Autonomous Ghost-Cursor Mascot, and 1-Click Rogue Merchant Stress Benchmark.

### Run Soroban Rust Tests

```bash
cargo test --manifest-path contracts/sub402_escrow/Cargo.toml
```

---

## Business & Adoption Model

- **Target Users:** Freelancers, crypto-native teams, and autonomous AI agent operators paying SaaS/API subscriptions without exposing main cards.
- **Revenue Model:** `0.50%–1.00%` (`50–100 bps`) settlement fee on funded burner escrows + B2B `x402` / MCP API licensing for AI agent platforms.
