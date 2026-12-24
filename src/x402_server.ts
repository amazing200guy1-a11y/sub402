import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  readStellarTestnetState,
  sha256Hex,
  usdCentsToStroops,
} from './stellar_client.js';
import {
  executeBurnerCheckout,
  mintBurnerCard,
  SUBSCRIPTION_CATALOG,
} from './card_issuer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const PORT = Number(process.env.PORT || 4020);

export interface X402Challenge {
  protocol: 'stellar-x402-mpp/v1';
  status: 402;
  escrowId: string;
  merchantId: string;
  merchantHashHex: string;
  amountCents: number;
  amountStroops: string;
  network: 'Stellar Testnet';
  ttlLedgers: number;
  payToContract: string;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Payment-Proof',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(payload);
}

const MAX_BODY_BYTES = 32 * 1024;

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error('Request body exceeds 32KB limit');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function createSub402Server(): http.Server {
  return http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {});
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/health') {
      const stellar = await readStellarTestnetState();
      sendJson(res, 200, { ok: true, service: 'sub402-x402-gateway', stellar });
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/catalog') {
      sendJson(res, 200, { catalog: SUBSCRIPTION_CATALOG });
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/subscribe') {
      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, 413, { error: (err as Error).message });
        return;
      }
      const merchantId = String(body.merchantId || '').trim();
      const simulateRogueOvercharge = Boolean(body.simulateRogueOvercharge);
      let item = SUBSCRIPTION_CATALOG.find((c) => c.merchantId === merchantId);

      if (!item) {
        const customName =
          typeof body.merchantName === 'string' ? body.merchantName.trim().slice(0, 64) : '';
        const customCents = Number(body.amountCents);
        if (
          customName &&
          Number.isInteger(customCents) &&
          customCents > 0 &&
          customCents <= 1_000_000
        ) {
          item = {
            merchantId:
              customName
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '_')
                .replace(/^_|_$/g, '') || 'custom_saas',
            name: customName,
            plan: 'Custom Single-Use Cap',
            amountCents: customCents,
            billingCycle: 'Single-Use Burner Escrow',
            category: 'Custom',
          };
        }
      }

      if (!item) {
        sendJson(res, 400, {
          error: 'Provide a valid preset merchantId or custom merchantName + positive integer amountCents',
        });
        return;
      }

      const stellar = await readStellarTestnetState();
      const paymentProof = req.headers['x-payment-proof'];

      // Step 1: Issue HTTP 402 Payment Required challenge if no proof header is present
      if (!paymentProof && !body.autoSettle) {
        const escrowId = `esc_${stellar.latestLedger}_${item.merchantId.slice(0, 6)}`;
        const challenge: X402Challenge = {
          protocol: 'stellar-x402-mpp/v1',
          status: 402,
          escrowId,
          merchantId: item.merchantId,
          merchantHashHex: sha256Hex(`${item.merchantId}:${item.plan}`),
          amountCents: item.amountCents,
          amountStroops: usdCentsToStroops(item.amountCents).toString(),
          network: 'Stellar Testnet',
          ttlLedgers: 120,
          payToContract: stellar.contractId,
        };
        res.setHeader('WWW-Authenticate', `x402-stellar escrow="${escrowId}"`);
        sendJson(res, 402, challenge);
        return;
      }

      // Step 2: Lock -> Mint Single-Use Burner Card -> Checkout -> Settle or Auto-Refund
      const escrowId = String(
        body.escrowId || `esc_${stellar.latestLedger}_${Date.now().toString(36)}`
      );
      const card = mintBurnerCard(item.merchantId, item.amountCents);
      const receipt = await executeBurnerCheckout({
        card,
        escrowId,
        merchantId: item.merchantId,
        merchantName: item.name,
        chargeAmountCents: item.amountCents,
        simulateRogueOvercharge,
      });

      const escrowStatus = receipt.settled ? 'SETTLED_WITH_RECEIPT' : 'AUTO_REFUNDED';
      const stellarExplorerUrl =
        stellar.contractId !== 'CDUMMY_DEPLOY_ON_TESTNET_PENDING'
          ? `https://stellar.expert/explorer/testnet/contract/${stellar.contractId}`
          : `https://stellar.expert/explorer/testnet/ledger/${stellar.latestLedger}`;

      sendJson(res, receipt.settled ? 200 : 409, {
        protocol: 'stellar-x402-mpp/v1',
        executionTier: 'LOCAL KERNEL + STELLAR TESTNET',
        escrowStatus,
        stellar,
        stellarExplorerUrl,
        card,
        receipt,
      });
      return;
    }

    // Serve static frontend assets from public/
    const safeRel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const filePath = path.join(PUBLIC_DIR, safeRel);
    if (filePath.startsWith(PUBLIC_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath);
      const mime =
        ext === '.html'
          ? 'text/html; charset=utf-8'
          : ext === '.js'
            ? 'application/javascript; charset=utf-8'
            : ext === '.css'
              ? 'text/css; charset=utf-8'
              : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createSub402Server();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Sub402 x402 gateway listening on http://127.0.0.1:${PORT}`);
  });
}
