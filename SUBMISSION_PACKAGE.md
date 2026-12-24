# Sub402 — DoraHacks Submission Package (Stellar Hacks: Full Orbit)

## Project Name
**Sub402**

## Tagline
Single-Use Burner Virtual Cards & Proof-of-Receipt Subscription Escrow on Stellar (`x402` + `@stellar/mpp` + Soroban).

## Track / Tags
- **Platform:** Stellar / Soroban
- **Tags:** `Soroban`, `Rust`, `DeFi`, `Payments`, `Stablecoins`, `AI Agents`, `x402`

## Short Description (DoraHacks Summary)
Sub402 stops silent recurring subscription drains and prompt-injected AI agent overcharges. Instead of exposing your main debit card or raw agent wallet, Sub402 negotiates an HTTP 402 (`x402` / `@stellar/mpp`) challenge, locks the exact amount in a Soroban escrow (`lock_for_subscription`), mints a merchant-locked single-use burner card, and releases funds **only** when checkout returns a verifiable SHA-256 receipt hash (`settle_with_receipt`)—or auto-refunds on failure or TTL expiry.

## Key Links
- **GitHub Repository:** https://github.com/amazing200guy1-a11y/sub402
- **Live Zero-Sleep Cockpit (Netlify):** https://sub402-stellar.netlify.app
- **Live Stellar Testnet Contract ID:** `CDDEL6K3HEPB7UVYY6WWQIPPMSNMGSVQJBGFUYY6UXJQFPQ3JMJK7OFG` ([Stellar Expert](https://stellar.expert/explorer/testnet/contract/CDDEL6K3HEPB7UVYY6WWQIPPMSNMGSVQJBGFUYY6UXJQFPQ3JMJK7OFG))
- **Contract Deploy TX:** https://stellar.expert/explorer/testnet/tx/f0d4564f6708467d8113b2bc991f51ead31df21126bdfad4a3706f79c6cfc247
- **Live `lock_for_subscription` TX:** https://stellar.expert/explorer/testnet/tx/fb36fb858b85355d0a55b26de0c4f3189693fe2fd10c95f2f2bc197d92d5bbd6
- **Live `settle_with_receipt` TX:** https://stellar.expert/explorer/testnet/tx/599bcbfd2526d1eb58bf02964620e483cacacd4e64c84715a116bde6d7482545
- **Zero-Key Judge Verification:** `npm install && npm run check && npm test && npm run verify:judge`

## What Makes Sub402 10x Different
1. **Soroban Proof-of-Receipt Escrow:** Funds stay locked in `sub402_escrow` until a non-zero, unspent SHA-256 checkout receipt hash is verified on-chain (with anti-replay tracking and permissionless `auto_refund` after TTL).
2. **Single-Use Burner Card Auto-Destruction:** Exact-amount, merchant-locked card transitions immediately from `ACTIVE_SINGLE_USE` → `BURNED_AFTER_CHARGE` after one charge (or `VOIDED_ON_FAILURE` on any overcharge/mismatch).
3. **Autonomous Ghost-Cursor Checkout UX:** Built-in titanium mascot demonstrates the full `x402` → burner card → receipt flow in 10 seconds, pausing immediately on any judge click (`JUDGE IN CONTROL`).
