import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReceiptMemo,
  sha256Hex,
  usdCentsToStroops,
} from '../src/stellar_client.js';
import {
  executeBurnerCheckout,
  mintBurnerCard,
} from '../src/card_issuer.js';
import { createSub402Server } from '../src/x402_server.js';

test('usdCentsToStroops converts integer cents to 7-decimal stroops', () => {
  assert.equal(usdCentsToStroops(2000), 200_000_000n);
  assert.throws(() => usdCentsToStroops(0));
  assert.throws(() => usdCentsToStroops(-50));
  assert.throws(() => usdCentsToStroops(19.99));
});

test('buildReceiptMemo creates a valid Stellar hash memo', () => {
  const hash = sha256Hex('esc_1|openai_chatgpt_plus|2000|rcpt_1|4242');
  const memo = buildReceiptMemo(hash);
  assert.equal(memo.type, 'hash');
});

test('single-use burner card settles once and blocks recurring replay charges', async () => {
  const card = mintBurnerCard('openai_chatgpt_plus', 2000);
  assert.equal(card.status, 'ACTIVE_SINGLE_USE');

  const first = await executeBurnerCheckout({
    card,
    escrowId: 'esc_101',
    merchantId: 'openai_chatgpt_plus',
    merchantName: 'ChatGPT Plus',
    chargeAmountCents: 2000,
  });

  assert.equal(first.settled, true);
  assert.equal(first.cardStatus, 'BURNED_AFTER_CHARGE');
  assert.equal(first.receiptHashHex.length, 64);

  // Attempt recurring charge on the same burned card
  const replay = await executeBurnerCheckout({
    card,
    escrowId: 'esc_102',
    merchantId: 'openai_chatgpt_plus',
    merchantName: 'ChatGPT Plus',
    chargeAmountCents: 2000,
  });

  assert.equal(replay.settled, false);
  assert.match(replay.failureReason || '', /recurring\/replay charge blocked/i);
});

test('rogue 5x overcharge is blocked fail-closed and voids burner card', async () => {
  const card = mintBurnerCard('netflix_standard', 1549);

  const rogue = await executeBurnerCheckout({
    card,
    escrowId: 'esc_103',
    merchantId: 'netflix_standard',
    merchantName: 'Netflix Standard',
    chargeAmountCents: 1549,
    simulateRogueOvercharge: true,
  });

  assert.equal(rogue.settled, false);
  assert.equal(rogue.cardStatus, 'VOIDED_ON_FAILURE');
  assert.match(rogue.failureReason || '', /Overcharge blocked/i);
});

test('merchant mismatch is blocked fail-closed', async () => {
  const card = mintBurnerCard('uber_one_pass', 999);

  const mismatch = await executeBurnerCheckout({
    card,
    escrowId: 'esc_104',
    merchantId: 'evil_drain_merchant',
    merchantName: 'Evil Drain',
    chargeAmountCents: 999,
  });

  assert.equal(mismatch.settled, false);
  assert.equal(mismatch.cardStatus, 'VOIDED_ON_FAILURE');
  assert.match(mismatch.failureReason || '', /Merchant mismatch/i);
});

test('x402 HTTP server returns 402 challenge then settles with X-Payment-Proof', async () => {
  const server = createSub402Server();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const challengeRes = await fetch(`${baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantId: 'openai_chatgpt_plus' }),
    });
    assert.equal(challengeRes.status, 402);
    const challenge = (await challengeRes.json()) as {
      protocol: string;
      escrowId: string;
      amountStroops: string;
    };
    assert.equal(challenge.protocol, 'stellar-x402-mpp/v1');
    assert.equal(challenge.amountStroops, '200000000');

    const settleRes = await fetch(`${baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Payment-Proof': `testnet-proof:${challenge.escrowId}`,
      },
      body: JSON.stringify({
        merchantId: 'openai_chatgpt_plus',
        escrowId: challenge.escrowId,
      }),
    });
    assert.equal(settleRes.status, 200);
    const settled = (await settleRes.json()) as {
      escrowStatus: string;
      card: { status: string };
      receipt: { receiptHashHex: string };
    };
    assert.equal(settled.escrowStatus, 'SETTLED_WITH_RECEIPT');
    assert.equal(settled.card.status, 'BURNED_AFTER_CHARGE');
    assert.equal(settled.receipt.receiptHashHex.length, 64);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('x402 HTTP server supports custom merchantName and exact amountCents', async () => {
  const server = createSub402Server();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const res402 = await fetch(`${baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantName: 'Cursor Pro', amountCents: 2000 }),
    });
    assert.equal(res402.status, 402);

    const badRes = await fetch(`${baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantName: 'Cursor Pro', amountCents: -50 }),
    });
    assert.equal(badRes.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('x402 HTTP server rejects oversized payloads with 413', async () => {
  const server = createSub402Server();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const oversized = JSON.stringify({ merchantId: 'a'.repeat(40_000) });
    const res = await fetch(`${baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: oversized,
    });
    assert.equal(res.status, 413);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('x402 HTTP server supports custom merchantName and exact amountCents', async () => {
  const server = createSub402Server();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const res402 = await fetch(`${baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantName: 'Cursor Pro', amountCents: 2000 }),
    });
    assert.equal(res402.status, 402);

    const badRes = await fetch(`${baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantName: 'Cursor Pro', amountCents: -50 }),
    });
    assert.equal(badRes.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
