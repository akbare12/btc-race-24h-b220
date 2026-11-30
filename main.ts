import { runBars } from './vendor/makefun-bars.ts';
/* Vol-Scaled True-Anchor Washout Sniper V202-24h: tunggu washout tajam vs anchor, kunci trough, masuk bertahap saat rebound terkonfirmasi. Satu chunk per bar, fill di-match via client_id eksplisit. */
const MIC = 1000000n; const CHUNK = 155n * MIC; const MICRO = 1500000n; const BPS = 10000n;
const K_VOL = 3.8; const ANCHOR_OFF = 79; const TP = 248n; const SL = 145n; const TRAIL_ARM = 130n; const TRAIL_GIVE = 80n; const TROUGH_WAIT = 8; const REBOUND = 20; const COOL = 120; const WIN_LO = 60; const WIN_HI = 1350; const STAGES = 3; const INS_BAR = 1436; const MAX_SHOTS = 2; const BUY_SLIP = 30; const SELL_SLIP = 100;
let SYM = 'CBBTC'; let closes: number[] = []; let rets: number[] = []; let open0: number | null = null;
let armed = false; let trough = 0; let troughBar = -1; let entered = false; let trigBar = -1; let stage = 0; let pend: string | null = null;
let peak = 0n; let shots = 0; let lastExit = -100000; let filledTrades = 0; let insSent = false; let insBought = false; let prevHolding = false;
function sma(n: number): number { const a = closes.slice(-n); let s = 0; for (const v of a) s += v; return s / a.length; }
function maxClose(n: number): number { const a = closes.slice(-n); let m = 0; for (const v of a) if (v > m) m = v; return m; }
function vol60(): number { const a = rets.slice(-120); if (a.length < 10) return 0; let s = 0; for (const v of a) s += v * v; return Math.sqrt(s / a.length) * Math.sqrt(60); }
function buyOrder(id: string, amt: bigint): any { return { side: 'buy', client_id: id, symbol: SYM, notional_quote_units: amt, max_slippage_bps: BUY_SLIP }; }
function sellAll(id: string, qty: bigint): any { return { side: 'sell', client_id: id, symbol: SYM, qty: qty, max_slippage_bps: SELL_SLIP }; }
function sendStage(i: number, st: any): any { if (st.cash < CHUNK) return null; const id = 'c' + trigBar + 's' + stage + 'a1'; pend = id; return buyOrder(id, CHUNK); }

await runBars({
  onHello(state: any) { const s = state.hello.symbols[0]; if (s) SYM = s.symbol; },
  onBatch(state: any, batch: any) {
    const i = state.seq - state.warmupBars;
    for (const f of batch.fills) { if (f.status === 'filled') { filledTrades++; if (f.client_id === pend) pend = null; if (f.side === 'sell') { if (f.client_id.slice(0, 2) === 'xi') insBought = false; else if (f.client_id.slice(0, 1) === 'x') { peak = 0n; armed = false; entered = false; stage = 0; shots++; lastExit = i; } } if (f.client_id === 'ins1436') insBought = true; } else if (f.status === 'rejected' && f.client_id === pend) pend = null; }
    const bar = batch.bars.find((b: any) => b.symbol === SYM) ?? batch.bars[0]; if (!bar) return [];
    const c = Number(BigInt(bar.c)); const o = Number(BigInt(bar.o)); if (open0 === null) open0 = o;
    if (closes.length > 0) rets.push((c - closes[closes.length - 1]) / closes[closes.length - 1] * 10000); closes.push(c);
    if (state.warmingUp) return []; const n = closes.length; if (n < 50) return [];
    const held = state.positions.get(SYM); const val = held != null ? state.value(SYM, held.qty) : 0n;
    const holding = held != null && val >= MIC;
    if (!holding && prevHolding) peak = 0n; if (holding && !prevHolding) peak = 0n; prevHolding = holding;
    if (held != null && val > 0n && val < MIC) return [sellAll('dust' + i, held.qty)];
    if (insBought && holding && i > INS_BAR) return [sellAll('xi' + i, held.qty)];
    if (holding) { const cost = held.cost; const gain = cost > 0n ? (val - cost) * BPS / cost : 0n; if (gain > peak) peak = gain; if (gain <= -SL || gain >= TP || (peak >= TRAIL_ARM && gain <= peak - TRAIL_GIVE)) return [sellAll('x' + i, held.qty)]; }
    if (entered) { if (pend !== null) return []; if (stage >= STAGES) return []; if (stage === 0 && i - trigBar > 10) { entered = false; armed = false; stage = 0; return []; } if (i - trigBar > 10) return []; if (state.cash < CHUNK) return []; stage++; const ord = sendStage(i, state); return ord ? [ord] : []; }

    if (i === INS_BAR && filledTrades === 0 && !insSent && state.cash >= 2000000n) { insSent = true; return [buyOrder('ins1436', MICRO)]; }
    if (shots >= MAX_SHOTS || i < WIN_LO || i > WIN_HI || i - lastExit < COOL) return [];
    const dynDip = Math.max(130, K_VOL * vol60()); const dropHi = (1 - c / maxClose(480)) * 10000; const anchor = Math.min(open0 as number, sma(360)); const anchorEff = anchor * (10000 - ANCHOR_OFF) / 10000;
    if (!armed) { if (dropHi >= dynDip && c <= anchorEff) { armed = true; trough = c; troughBar = i; } else return []; }
    if (c < trough) { trough = c; troughBar = i; }
    if (n < 31) return []; const r5 = (c - closes[n - 6]) / closes[n - 6] * 10000; const r30 = (c - closes[n - 31]) / closes[n - 31] * 10000; const rebound = (c - trough) / trough * 10000;
    if (i - troughBar >= TROUGH_WAIT && rebound >= REBOUND && r5 > 0 && r30 >= -40) { entered = true; trigBar = i; stage = 0; if (state.cash < CHUNK) return []; stage++; const ord = sendStage(i, state); return ord ? [ord] : []; }
    return [];
  },
});
