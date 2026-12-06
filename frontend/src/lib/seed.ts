const I64_MIN = -(1n << 63n);
const I64_MAX = (1n << 63n) - 1n;
const MASK_48 = (1n << 48n) - 1n;
const MASK_64 = (1n << 64n) - 1n;

export function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

/**
 * Parses either a canonical 64-bit integer string or hashes an arbitrary string
 * using Minecraft Java's String.hashCode() semantics.
 */
export function parseSeedInput(raw: string): {
  seed: string;
  wasTextHash: boolean;
  valid: boolean;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { seed: '0', wasTextHash: false, valid: false, error: 'Empty seed' };
  }

  // Exact integer match (optional leading minus)
  if (/^-?\d+$/.test(trimmed)) {
    try {
      const val = BigInt(trimmed);
      if (val >= I64_MIN && val <= I64_MAX) {
        return { seed: val.toString(), wasTextHash: false, valid: true };
      }
      return {
        seed: trimmed,
        wasTextHash: false,
        valid: false,
        error: 'Out of int64 range',
      };
    } catch {
      return { seed: trimmed, wasTextHash: false, valid: false, error: 'Invalid integer' };
    }
  }

  // Java String.hashCode() (UTF-16 code units, 32-bit signed wrap)
  let h = 0;
  for (let i = 0; i < raw.length; i++) {
    h = (Math.imul(31, h) + raw.charCodeAt(i)) | 0;
  }
  return { seed: String(h), wasTextHash: true, valid: true };
}

export function randomSeed(): string {
  const buf = new BigInt64Array(1);
  crypto.getRandomValues(buf);
  return buf[0].toString();
}

export function randomSeedRange(span = 500_000n): { first: string; last: string } {
  const buf = new BigUint64Array(1);
  crypto.getRandomValues(buf);
  // Keep comfortable room below I64_MAX
  const maxStart = I64_MAX - span - 10n;
  const start = BigInt.asIntN(64, buf[0] & 0x3fffffffffffffffn);
  const clamped = start > maxStart ? maxStart : start;
  return {
    first: clamped.toString(),
    last: (clamped + span).toString(),
  };
}

/**
 * Exact Minecraft Java Edition slime chunk check using 64-bit BigInt arithmetic.
 */
export function isSlimeChunk(seedStr: string, chunkX: number, chunkZ: number): boolean {
  let seed: bigint;
  try {
    seed = BigInt(seedStr);
  } catch {
    return false;
  }
  const cx = BigInt(chunkX | 0);
  const cz = BigInt(chunkZ | 0);

  const term1 = BigInt.asIntN(32, cx * cx * 0x4c1906n);
  const term2 = BigInt.asIntN(32, cx * 0x5ac0dbn);
  const term3 = BigInt.asIntN(64, cz * cz) * 0x4307a7n;
  const term4 = BigInt.asIntN(32, cz * 0x5f24fn);

  const mixed = ((seed + term1 + term2 + term3 + term4) & MASK_64) ^ 0x3ad8025fn;
  let rnd = (mixed ^ 0x5deece66dn) & MASK_48;

  // Java Random.nextInt(10)
  for (;;) {
    rnd = (rnd * 0x5deece66dn + 0xbn) & MASK_48;
    const bits = Number(rnd >> 17n);
    const val = bits % 10;
    if (bits - val + 9 >= 0) {
      return val === 0;
    }
  }
}

export function formatBigCount(val: string | number): string {
  const str = String(val);
  if (/^\d+$/.test(str)) {
    const n = Number(str);
    if (Number.isFinite(n)) {
      if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
      if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
      if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
      return n.toLocaleString();
    }
  }
  return str;
}

export function formatRate(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '0';
  if (rate >= 1_000_000) return `${(rate / 1_000_000).toFixed(2)}M`;
  if (rate >= 1_000) return `${(rate / 1_000).toFixed(1)}K`;
  return Math.round(rate).toLocaleString();
}
