# Sub402 — 2m30s Pitch & Top 5 Hostile Judge Q&A Kill-Shots

## 2m30s Walkthrough Script (TTS-Ready)

**[0:00–0:15] Live Hook**
Look at this cockpit. [ZOOM IN] One click negotiates an H-T-T-P 402 challenge on Stellar, mints a single-use burner card, pays the bill, and burns the card forever. Zero recurring drain.

**[0:15–0:40] The Real Human Problem**
Maya, a freelance developer, signs up for a twenty-dollar A-I tool—and forgets two other trials. Three months later, one hundred eighty dollars is gone. Worse, an A-I agent with a raw wallet can be prompt-injected into an unlimited plan in one second.

**[0:40–1:50] Live Walkthrough & Receipt**
[ZOOM IN] Sub402 locks the exact twenty dollars in our Soroban Rust escrow contract, `sub402_escrow`. It mints a merchant-locked, exact-amount burner card. When checkout succeeds, the S-H-A-256 receipt hash unlocks settlement—and the card status flips to `BURNED_AFTER_CHARGE`. [ZOOM IN] Now watch the Rogue Merchant Stress Benchmark: a five-X overcharge hits, the card voids fail-closed, and the escrow auto-refunds.

**[1:50–2:20] Math & Hybrid Moat**
Every amount uses checked `i128` stroop math (`cents * 100,000`) with strict ledger T-T-L bounds and on-chain receipt anti-replay. Our TypeScript gateway reads live Stellar Testnet Horizon ledgers with automatic cached-snapshot fallback.

**[2:20–2:35] Business Viability & Close**
Sub402 charges fifty to one hundred basis points per settled burner escrow, plus B-2-B `x402` A-P-I licensing for agent platforms. Clone the repo, run `npm run verify:judge`, and see every check pass in seconds.

---

## Top 5 Hostile Judge Q&A Kill-Shots

1. **Why not just use a standard bank virtual card (Privacy.com / Revolut)?**
   Bank virtual cards require custodial KYC bank accounts and cannot be triggered atomically by autonomous AI agents or settled with verifiable on-chain SHA-256 receipt proofs on Stellar.
2. **What happens if Stellar Testnet RPC or Horizon times out during a demo?**
   `readStellarTestnetState` enforces a strict 3.5-second abort timeout and degrades gracefully to a `CACHED SNAPSHOT FALLBACK` badge without crashing the UI or checkout flow.
3. **How do you stop replay attacks or double-spending receipts?**
   `sub402_escrow` stores every settled `receipt_hash` in persistent `SettledReceipt(BytesN<32>)` storage and rejects zero hashes or duplicate hashes fail-closed (`ReceiptReplay`).
4. **How does Sub402 make money?**
   A `0.50%–1.00%` (`50–100 bps`) settlement fee on funded burner escrows plus B2B `x402` / MCP API licensing for AI agent frameworks.
5. **What was built inside the Stellar Hacks: Full Orbit window?**
   Every single line—the Soroban Rust escrow contract, TypeScript `x402` gateway, single-use card issuer, automated test suite, `verify:judge` CLI, and Sculpted Titanium UI—was built and committed atomically inside the Dec 14–29 window.
