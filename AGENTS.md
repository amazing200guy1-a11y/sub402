# AGENTS.md — Sub402

## Overview
**Sub402** is a Single-Use Burner Virtual Card & Proof-of-Receipt Subscription Escrow on Stellar (`x402` + `@stellar/mpp` + Soroban).

## Architecture
- `contracts/sub402_escrow/` — Soroban Rust smart contract (`lock_for_subscription`, `settle_with_receipt`, `auto_refund`) with `i128` fixed-point bounds and SHA-256 receipt hash verification.
- `src/` — TypeScript `x402` / `@stellar/mpp` gateway (`x402_server.ts`), single-use burner card issuer + Stripe Test-Mode checkout (`card_issuer.ts`), and Stellar Testnet client.
- `public/` — Sculpted Gunmetal Titanium UI + Autonomous Ghost-Cursor Mascot (zero-sleep hosting on Vercel / GitHub Pages).
- `scripts/verify-judge.mjs` — Zero-key CLI verification (`npm run verify:judge`) checking live Stellar Testnet contract state and cryptographic receipts.

## Commands
- `cargo test --manifest-path contracts/sub402_escrow/Cargo.toml` — Run Soroban contract unit tests.
- `npm test` — Run TypeScript server, x402, and card-issuer tests.
- `npm run verify:judge` — Run zero-key judge verification against Stellar Testnet.

## Strict Rules
- Never commit secrets, `.env` files, or private keys.
- Never generate `render.yaml`; deploy frontend/UI only to Vercel or GitHub Pages.
- All external RPC calls must include timeouts and an honest `LIVE TESTNET RPC` vs. `CACHED SNAPSHOT FALLBACK` badge.
- Never fabricate Testnet contract IDs, transaction hashes, or Stripe receipt URLs.
