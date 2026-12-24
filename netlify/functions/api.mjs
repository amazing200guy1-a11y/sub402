import { createHash, randomBytes } from 'node:crypto';

const CONTRACT_ID = 'CDDEL6K3HEPB7UVYY6WWQIPPMSNMGSVQJBGFUYY6UXJQFPQ3JMJK7OFG';
const HORIZON_TESTNET = 'https://horizon-testnet.stellar.org';

const CATALOG = [
  { merchantId: 'openai_chatgpt_plus', name: 'ChatGPT Plus', plan: 'Monthly Pro Seat', amountCents: 2000, category: 'AI Productivity' },
  { merchantId: 'netflix_standard', name: 'Netflix Standard', plan: 'HD Streaming', amountCents: 1549, category: 'Media' },
  { merchantId: 'uber_one_pass', name: 'Uber One Pass', plan: 'Monthly Member Pass', amountCents: 999, category: 'Mobility' },
];

const sha256Hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

async function readTestnet() {
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${HORIZON_TESTNET}/ledgers?order=desc&limit=1`, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const seq = data?._embedded?.records?.[0]?.sequence;
    if (!seq) throw new Error('Missing ledger sequence');
    return {
      network: 'Stellar Testnet',
      rpcMode: 'LIVE TESTNET RPC',
      latestLedger: seq,
      latencyMs: Date.now() - t0,
      contractId: CONTRACT_ID,
    };
  } catch {
    return {
      network: 'Stellar Testnet',
      rpcMode: 'CACHED SNAPSHOT FALLBACK',
      latestLedger: 6423575,
      latencyMs: Date.now() - t0,
      contractId: CONTRACT_ID,
    };
  } finally {
    clearTimeout(timer);
  }
}

function jsonResp(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, X-Payment-Proof',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      ...extraHeaders,
    },
  });
}

export default async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/\.netlify\/functions\/api/, '/api');

  if (req.method === 'OPTIONS') return jsonResp(204, {});

  if (req.method === 'GET' && path.endsWith('/health')) {
    const stellar = await readTestnet();
    return jsonResp(200, { ok: true, service: 'sub402-x402-gateway', stellar });
  }

  if (req.method === 'GET' && path.endsWith('/catalog')) {
    return jsonResp(200, { catalog: CATALOG });
  }

  if (req.method === 'POST' && path.endsWith('/subscribe')) {
    const raw = await req.text();
    if (raw.length > 32 * 1024) {
      return jsonResp(413, { error: 'Request body exceeds 32KB limit' });
    }
    let body = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      return jsonResp(400, { error: 'Invalid JSON body' });
    }

    const preset = CATALOG.find((c) => c.merchantId === String(body.merchantId || ''));
    const customName = typeof body.merchantName === 'string' ? body.merchantName.trim().slice(0, 64) : '';
    const customCents = Number(body.amountCents);

    let item = preset;
    if (!item && customName && Number.isInteger(customCents) && customCents > 0 && customCents <= 1_000_000) {
      item = {
        merchantId: customName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'custom_saas',
        name: customName,
        plan: 'Custom Single-Use Cap',
        amountCents: customCents,
      };
    }
    if (!item) {
      return jsonResp(400, { error: 'Provide a valid preset merchantId or custom merchantName + positive integer amountCents' });
    }

    const stellar = await readTestnet();
    const proof = req.headers.get('x-payment-proof');

    if (!proof && !body.autoSettle) {
      const escrowId = `esc_${stellar.latestLedger}_${item.merchantId.slice(0, 6)}`;
      return jsonResp(
        402,
        {
          protocol: 'stellar-x402-mpp/v1',
          status: 402,
          escrowId,
          merchantId: item.merchantId,
          merchantName: item.name,
          merchantHashHex: sha256Hex(`${item.merchantId}:${item.plan}`),
          amountCents: item.amountCents,
          amountStroops: (BigInt(item.amountCents) * 100_000n).toString(),
          network: 'Stellar Testnet',
          ttlLedgers: 120,
          payToContract: CONTRACT_ID,
        },
        { 'WWW-Authenticate': `x402-stellar escrow="${escrowId}"` }
      );
    }

    const escrowId = String(body.escrowId || `esc_${stellar.latestLedger}_${Date.now().toString(36)}`);
    const last4 = String(1000 + (randomBytes(2).readUInt16BE(0) % 9000));
    const simulateRogue = Boolean(body.simulateRogueOvercharge);

    if (simulateRogue) {
      const attemptedCents = item.amountCents * 5;
      return jsonResp(409, {
        protocol: 'stellar-x402-mpp/v1',
        executionTier: 'NETLIFY EDGE + STELLAR TESTNET',
        escrowStatus: 'AUTO_REFUNDED',
        stellar,
        stellarExplorerUrl: `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`,
        card: { cardId: `sub402_card_${last4}`, last4, lockedMerchantId: item.merchantId, exactAmountCents: item.amountCents, status: 'VOIDED_ON_FAILURE' },
        receipt: {
          receiptId: `rcpt_void_${randomBytes(4).toString('hex')}`,
          escrowId,
          merchantId: item.merchantId,
          merchantName: item.name,
          amountCents: attemptedCents,
          settled: false,
          failureReason: `Overcharge blocked: card capped at $${(item.amountCents / 100).toFixed(2)}, merchant attempted $${(attemptedCents / 100).toFixed(2)}.`,
          receiptHashHex: '',
        },
      });
    }

    let mode = 'STRIPE_TEST_SANDBOX_SIM';
    let receiptId = `ch_test_${randomBytes(8).toString('hex')}`;
    let stripeReceiptUrl = `https://dashboard.stripe.com/test/payments/${receiptId}`;

    const stripeKey = process.env.STRIPE_SECRET_KEY;
    if (stripeKey && stripeKey.startsWith('sk_test_')) {
      try {
        const form = new URLSearchParams({
          amount: String(item.amountCents),
          currency: 'usd',
          payment_method: 'pm_card_visa',
          confirm: 'true',
          'automatic_payment_methods[enabled]': 'true',
          'automatic_payment_methods[allow_redirects]': 'never',
          description: `Sub402 ${item.name} (${escrowId})`,
        });
        const stripeRes = await fetch('https://api.stripe.com/v1/payment_intents', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${stripeKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form,
        });
        if (stripeRes.ok) {
          const pi = await stripeRes.json();
          if (pi.id) {
            mode = 'STRIPE_TEST_LIVE';
            receiptId = pi.id;
            stripeReceiptUrl = `https://dashboard.stripe.com/test/payments/${pi.id}`;
          }
        }
      } catch {
        // Fall back cleanly to deterministic test-mode sandbox receipt
      }
    }

    const receiptHashHex = sha256Hex(`${escrowId}|${item.merchantId}|${item.amountCents}|${receiptId}|${last4}`);
    return jsonResp(200, {
      protocol: 'stellar-x402-mpp/v1',
      executionTier: 'NETLIFY EDGE + STELLAR TESTNET',
      escrowStatus: 'SETTLED_WITH_RECEIPT',
      stellar,
      stellarExplorerUrl: `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`,
      card: { cardId: `sub402_card_${last4}`, last4, lockedMerchantId: item.merchantId, exactAmountCents: item.amountCents, status: 'BURNED_AFTER_CHARGE' },
      receipt: {
        receiptId,
        escrowId,
        merchantId: item.merchantId,
        merchantName: item.name,
        amountCents: item.amountCents,
        mode,
        settled: true,
        stripeReceiptUrl,
        receiptHashHex,
      },
    });
  }

  return jsonResp(404, { error: 'Not found' });
};
