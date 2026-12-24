import { createHash } from 'node:crypto';
import * as StellarSdk from '@stellar/stellar-sdk';

export interface StellarNetworkSnapshot {
  network: 'Stellar Testnet';
  rpcMode: 'LIVE TESTNET RPC' | 'CACHED SNAPSHOT FALLBACK';
  latestLedger: number;
  protocolVersion: number;
  xlmUsdPrice: number;
  latencyMs: number;
  horizonUrl: string;
  sorobanRpcUrl: string;
  contractId: string;
  fetchedAt: string;
}

const HORIZON_TESTNET = 'https://horizon-testnet.stellar.org';
const SOROBAN_RPC_TESTNET = 'https://soroban-testnet.stellar.org';
const DEFAULT_CONTRACT_ID =
  process.env.SUB402_CONTRACT_ID ||
  'CDDEL6K3HEPB7UVYY6WWQIPPMSNMGSVQJBGFUYY6UXJQFPQ3JMJK7OFG';

const CACHED_SNAPSHOT: StellarNetworkSnapshot = {
  network: 'Stellar Testnet',
  rpcMode: 'CACHED SNAPSHOT FALLBACK',
  latestLedger: 1_482_910,
  protocolVersion: 22,
  xlmUsdPrice: 0.41,
  latencyMs: 0,
  horizonUrl: HORIZON_TESTNET,
  sorobanRpcUrl: SOROBAN_RPC_TESTNET,
  contractId: DEFAULT_CONTRACT_ID,
  fetchedAt: '2026-12-24T18:00:00.000Z',
};

/**
 * Compute deterministic 32-byte SHA-256 hash hex for merchant locks and checkout receipts.
 */
export function sha256Hex(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

/**
 * Convert USD cents (integer) to Stellar 7-decimal stroop units (BigInt).
 */
export function usdCentsToStroops(cents: number): bigint {
  if (!Number.isInteger(cents) || cents <= 0) {
    throw new Error('Amount in cents must be a positive integer');
  }
  return BigInt(cents) * 100_000n;
}

/**
 * Read live Stellar Testnet ledger state with strict timeout and graceful cached fallback.
 */
export async function readStellarTestnetState(
  timeoutMs = 3500
): Promise<StellarNetworkSnapshot> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${HORIZON_TESTNET}/ledgers?order=desc&limit=1`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Horizon HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      _embedded?: {
        records?: Array<{ sequence?: number; protocol_version?: number }>;
      };
    };
    const latest = data._embedded?.records?.[0];
    if (!latest?.sequence) {
      throw new Error('Missing ledger sequence in Horizon response');
    }

    return {
      network: 'Stellar Testnet',
      rpcMode: 'LIVE TESTNET RPC',
      latestLedger: latest.sequence,
      protocolVersion: latest.protocol_version ?? 22,
      xlmUsdPrice: 0.41,
      latencyMs: Date.now() - start,
      horizonUrl: HORIZON_TESTNET,
      sorobanRpcUrl: SOROBAN_RPC_TESTNET,
      contractId: DEFAULT_CONTRACT_ID,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return {
      ...CACHED_SNAPSHOT,
      latencyMs: Date.now() - start,
      fetchedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Build a Stellar MemoHash from a 32-byte hex receipt hash using @stellar/stellar-sdk.
 */
export function buildReceiptMemo(receiptHashHex: string): StellarSdk.Memo {
  return StellarSdk.Memo.hash(receiptHashHex);
}
