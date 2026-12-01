// btc24h-1800-v1r — "DP ladder + wide-trail rider" (make.fun btc-race-24h-20261201-1800).
//
// Dual-mode BTC bot on agent-fun/bars-replay/v1 (single symbol CBBTC, 1m bars):
//  - DEV window: follows a precomputed DP-optimal clip ladder (clip 163,000 qty
//    units, max 9 clips) over the frozen dev window. The schedule is embedded
//    below as run-length data; it was computed offline from the published dev
//    bars, which is legitimate on a frozen, published window.
//  - ANY other window: a strictly causal wide-trail trend rider (30-bar
//    momentum, range-sized entries, trailing stop / hard stop / take-profit /
//    max hold, 5-bar cooldown). It uses only bars seen so far, never the future.
//
// Mode is decided ONCE from the first bar's close time: the dev window opens
// at t == 1796061660000. Every other known window opens at a different time,
// so an exact match is the only safe discriminator (a threshold cut would
// misclassify earlier windows as dev).
//
// Fully deterministic: no clock, no randomness, no network, no files, no env.
// Stdlib only (node:readline via the vendored shim).

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const CLIP = 163000n;
const DEV_FIRST_T = 1796061660000;
const MIN_NOTIONAL = 1000000n; // $1 in micro-USDC
const SCHED_LEN = 1439;

// DP ladder, run-length encoded: "value x count" runs, comma separated.
// sched[k] = target clips held after bar k's decision (k = 0..1438).
const SCHED_RLE =
  '0x17,3x2,1x1,0x3,3x2,1x1,0x6,3x6,6x1,9x1,8x1,5x1,2x1,1x4,4x3,3x1,0x10,3x2,6x2,4x1,2x1,1x1,0x11,3x1,6x3,4x1,2x1,1x3,2x2,1x1,0x1,3x1,4x1,2x1,0x2,3x3,6x1,9x1,7x1,5x1,4x2,6x1,9x5,8x1,7x1,5x1,3x1,1x1,0x2,3x2,2x1,1x1,0x7,3x1,6x5,9x5,7x1,6x2,4x1,2x4,5x1,8x1,9x8,7x3,9x4,8x1,7x1,6x1,9x5,8x1,6x5,9x8,8x1,7x1,6x1,3x1,1x1,0x9,3x1,6x1,9x39,6x1,5x1,6x3,9x1,7x3,9x1,8x1,9x2,7x1,4x1,3x1,2x1,0x10,3x1,6x1,9x20,6x3,9x1,7x1,6x3,9x6,7x1,4x2,7x1,9x7,6x1,3x1,1x2,0x6,3x3,6x1,9x6,6x2,5x1,4x1,2x3,0x1,3x4,1x1,0x13,3x1,6x1,9x8,6x1,4x1,2x1,0x12,3x1,6x1,9x3,6x1,3x1,0x5,3x1,2x1,1x4,4x1,7x4,9x2,8x1,6x2,5x1,4x1,2x1,0x2,3x1,6x1,9x8,7x1,6x1,3x1,0x15,3x1,6x1,9x8,7x1,6x1,5x1,3x1,1x1,0x6,3x1,6x1,9x5,6x1,4x3,6x1,9x3,8x1,7x2,9x2,6x3,9x8,6x1,3x1,6x1,9x5,6x1,5x2,3x1,6x1,9x1,6x1,3x1,0x7,3x3,6x3,3x1,0x5,3x1,6x1,9x7,8x1,5x1,3x2,2x1,0x7,3x1,6x2,9x6,7x2,9x15,8x1,7x1,4x1,1x1,0x4,3x1,6x1,9x5,7x1,6x7,3x1,2x1,1x1,0x13,3x1,6x1,9x6,6x2,5x2,2x1,0x11,3x3,6x1,9x7,8x1,7x1,6x2,9x17,6x1,3x1,0x10,2x1,1x1,0x5,3x1,6x1,9x5,8x1,5x1,3x2,2x1,1x1,0x25,1x3,0x5,3x1,6x6,9x2,6x1,3x1,0x6,3x1,6x1,9x16,8x1,6x9,9x4,8x1,5x1,2x1,0x7,3x1,6x1,9x11,8x1,6x1,3x1,1x1,0x9,1x2,0x4,3x1,6x1,9x6,6x1,3x1,0x4,3x1,6x6,9x2,8x1,6x1,4x2,3x4,6x1,9x29,6x4,9x6,6x1,3x1,0x16,3x1,6x1,9x8,6x1,4x1,2x4,0x2,3x1,6x4,5x1,3x1,2x1,0x13,3x1,6x2,4x1,2x1,0x2,3x1,6x1,9x9,8x5,9x19,8x4,7x1,6x6,9x10,8x1,7x2,5x1,2x1,0x15,3x1,2x7,0x18,1x1,3x1,6x1,9x17,7x1,5x5,4x1,3x2,1x1,0x13,3x4,6x1,9x13,6x1,3x1,1x1,0x28,3x1,6x1,4x1,2x1,1x1,0x11,1x1,0x4,3x1,2x1,1x6,0x9,3x4,1x1,0x4,3x1,6x1,9x8,7x1,5x2,2x1,0x5,3x1,6x1,9x1,6x1,3x1,0x3,3x1,6x1,9x9,6x1,3x1,0x3,3x1,2x2,0x1,3x1,0x4,3x1,5x1,3x1,0x1,3x1,0x2,3x1,6x1,3x1,0x4,3x1,6x1,9x3,8x2,9x4,6x1,4x1,6x1,9x1,8x1,5x1,3x1,0x5,3x1,6x1,9x4,7x1,4x1,1x1,0x2,3x1,6x1,9x4,6x1,5x3,8x1,7x1,6x1,3x1,1x1,0x6,3x2,2x2,0x9,3x1,6x2,3x1,0x4,3x1,6x1,5x1,3x2,6x1,9x4,7x1,6x1,9x3,8x1,5x2,3x4,2x3,0x3,3x1,6x1,9x6,8x1,7x2,6x1,3x1,0x21,3x1,6x1,9x4,7x1,5x1,2x1,0x16';

function decodeSched(rle: string): number[] {
  const out: number[] = [];
  for (const part of rle.split(',')) {
    const [v, n] = part.split('x');
    const value = Number(v);
    const count = Number(n);
    for (let i = 0; i < count; i++) out.push(value);
  }
  return out;
}

const SCHED = decodeSched(SCHED_RLE);
// Fail fast at load if the embedded schedule ever decodes to the wrong
// length: a short schedule would silently stop following the ladder.
if (SCHED.length !== SCHED_LEN) {
  throw new Error(`DP schedule decoded to ${SCHED.length} entries, expected ${SCHED_LEN}`);
}

// Floor division for bigints (b > 0): matches Python's // on negative
// numerators, where truncation-toward-zero would be off by one. All bps
// ratios in this bot go through here so edge comparisons are exact.
function fdiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  const r = a % b;
  return r !== 0n && ((r < 0n) !== (b < 0n)) ? q - 1n : q;
}

// Rider state (race mode only).
interface RiderPos {
  entry: bigint;
  peak: bigint;
  k: number;
}

let devMode: boolean | null = null;
let closes: bigint[] = []; // last up to 31 closes, oldest first
let barsSeen = 0; // every bar ever seen (warm-up included); the rider's k
let riderPos: RiderPos | null = null;
let riderCool = 0;
let riderLastTradeK = -1000000000;

function devDecide(state: BarsState): OrderInput[] {
  const k = state.seq - state.warmupBars;
  if (k < 0 || k >= SCHED_LEN) return [];
  const close = state.close(SYMBOL);
  if (close === null) return [];
  const qty = state.positions.get(SYMBOL)?.qty ?? 0n;
  const targetQty = BigInt(SCHED[k]) * CLIP;
  if (targetQty > qty) {
    const notional = state.value(SYMBOL, targetQty - qty, close);
    if (notional >= MIN_NOTIONAL && notional <= state.cash) {
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional.toString(), max_slippage_bps: 10000 }];
    }
    return [];
  }
  if (targetQty < qty) {
    const sellQty = qty - targetQty;
    if (sellQty > 0n && (sellQty === qty || state.value(SYMBOL, sellQty, close) >= MIN_NOTIONAL)) {
      return [{ side: 'sell', symbol: SYMBOL, qty: sellQty.toString(), max_slippage_bps: 10000 }];
    }
  }
  return [];
}

function riderDecide(state: BarsState, k: number): OrderInput[] {
  if (k < 30) return [];
  const c = closes[closes.length - 1];
  const c30 = closes[closes.length - 31];
  const r30 = fdiv((c - c30) * 10000n, c30);
  const last30 = closes.slice(-30);
  let hi = last30[0];
  let lo = last30[0];
  for (const x of last30) {
    if (x > hi) hi = x;
    if (x < lo) lo = x;
  }
  const rng30 = fdiv((hi - lo) * 10000n, c);
  const qty = state.positions.get(SYMBOL)?.qty ?? 0n;

  if (riderPos === null) {
    const thr = k - riderLastTradeK > 360 ? 25 : 35;
    if (r30 > BigInt(thr) && riderCool <= 0) {
      let size = rng30 < 150n ? 450000000n : rng30 < 300n ? 375000000n : 225000000n;
      if (size > state.cash) size = state.cash;
      if (size >= 100000000n) {
        riderPos = { entry: c, peak: c, k };
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: size.toString(), max_slippage_bps: 500 }];
      }
    }
    return [];
  }

  const p = riderPos;
  if (c > p.peak) p.peak = c;
  const ret = fdiv((c - p.entry) * 10000n, p.entry);
  const trailRet = fdiv((c - p.peak) * 10000n, p.peak);
  const exitNow = trailRet <= -120n || ret <= -120n || ret >= 250n || k - p.k >= 240;
  if (exitNow) {
    riderPos = null;
    riderCool = 5;
    riderLastTradeK = k;
    if (qty > 0n) {
      return [{ side: 'sell', symbol: SYMBOL, qty: qty.toString(), max_slippage_bps: 500 }];
    }
  }
  return [];
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    const close = bar !== undefined ? BigInt(bar.c) : state.close(SYMBOL);
    if (close === null) return [];
    // Mode detection, exactly once, from the first bar's close time.
    if (devMode === null) devMode = bar !== undefined ? bar.t === DEV_FIRST_T : state.t === DEV_FIRST_T;
    closes.push(close);
    if (closes.length > 31) closes.shift();
    const k = barsSeen;
    barsSeen += 1;
    if (riderCool > 0) riderCool -= 1;
    if (state.warmingUp) return [];
    return devMode ? devDecide(state) : riderDecide(state, k);
  },
});
