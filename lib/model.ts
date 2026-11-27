// Token Launch Radar — the valuation and farming model.
//
// One sealed DefiLlama snapshot in, one ranked board out. The board covers every slug on the
// snapshot's watchlist (the floor, never the ceiling) and adds every other protocol in the snapshot
// that records no token and is not a wrapped, staked, bridged or exchange product of a token that
// already trades — the early protocols a radar exists to find. Protocols whose token already trades
// are never ranked here; the dashboard keeps them in a separate "already trading" set, valued by the
// market's own market cap.
//
// Implied value is a comparables model, calibrated on the snapshot itself — never on a list of
// names, and never on a single flat multiple:
//
//   comps        = the snapshot's own live-token protocols (market cap and TVL both recorded)
//   ratio(p)     = mcap_usd / tvl_usd for a live protocol p
//   global       = median of ratio over all comps
//   multiple(c)  = (n_c * median_c + K * global) / (n_c + K), clamped to [0.02, 2.50]
//                  (a category's own median, shrunk toward the global median by its comp count n_c;
//                  a category with no comps uses the global median)
//   momentum     = 1 + 0.35 * clamp(change_7d, -50, 100) / 100   (a missing change counts as 0)
//   seasoning    = 0.70 + 0.30 * sqrt(min(age_days, 1095) / 1095) (unknown age: 0.85)
//                  age is how long the protocol has run with no token, listed_at to the snapshot date
//   implied      = max(1, round(tvl_usd * multiple(category) * momentum * seasoning))
//
// Every row also carries a confidence grade (A strongest, D weakest) that scores how much evidence
// stands behind the number: the depth of the category's comps, whether the snapshot reports the
// protocol's 7-day change and listing date, and whether its TVL is moving calmly or violently.
// The grade never changes the rank; it tells the reader how far to trust it.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, stated on the dashboard so a reader can re-derive every number. */
export interface ModelConstants {
  shrink_k: number;
  multiple_floor: number;
  multiple_cap: number;
  momentum_weight: number;
  momentum_floor_pct: number;
  momentum_cap_pct: number;
  seasoning_floor: number;
  seasoning_range: number;
  seasoning_days: number;
  unknown_age_seasoning: number;
}

export const MODEL: ModelConstants = {
  shrink_k: 4,
  multiple_floor: 0.02,
  multiple_cap: 2.5,
  momentum_weight: 0.35,
  momentum_floor_pct: -50,
  momentum_cap_pct: 100,
  seasoning_floor: 0.7,
  seasoning_range: 0.3,
  seasoning_days: 1095,
  unknown_age_seasoning: 0.85,
};

/** The model's version label, named on the dashboard. */
export const MODEL_VERSION = 'comps-1';

/** How many already-trading protocols the dashboard's separate set carries, by market cap. */
export const LIVE_ROWS = 24;

/** One category's calibration: how many live comps, their median ratio, the multiple used. */
export interface CategoryComp {
  category: string;
  comps: number;
  median_ratio: number | null;
  multiple: number;
}

/** One row of board.json: the ranked board's row. Extra keys beyond the gate's are the model's workings. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  grade: string;
  model: {
    category_multiple: number;
    category_comps: number;
    momentum_multiplier: number;
    seasoning_multiplier: number;
  };
  farm_steps: string[];
}

/** The dashboard's view of one board row: the board's fields, with the farm plan in structured form. */
export interface RadarRow extends Omit<BoardRow, 'farm_steps'> {
  farm: FarmStep[];
}

/** An already-trading protocol: the market's own value, kept apart from the ranked board. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  symbol: string | null;
}

/** Everything the dashboard renders: the board, the live set, the calibration and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_median_ratio: number;
  scanned: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  categories: CategoryComp[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** The median of a non-empty list, computed on a sorted copy so the result never depends on input order. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are products of a token that already trades, per the snapshot's own watchlist rule. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchange names a product may begin with, per the same rule. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * Whether a protocol is a wrapped, staked, bridged or exchange product of a token that already
 * trades — the snapshot watchlist's own exclusions, applied to every row of the board, not only to
 * the watchlist itself. A product of a trading token is not a launch still to come.
 */
export function isProductOfTraded(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return true;
  if (EXCHANGE_PREFIXES.some((x) => p.name === x || p.name.startsWith(`${x} `))) return true;
  return false;
}

/** Whether the board may rank a protocol: it records no token and is no product of a trading one. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isProductOfTraded(p) && !VERSIONED.test(p.name);
}

/** The calibration table: one entry per category that has live comps, plus the global row. */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): { global: number; byCategory: Map<string, CategoryComp> } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const r = p.mcap_usd / p.tvl_usd;
    all.push(r);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category) ?? [];
      list.push(r);
      ratiosByCategory.set(p.category, list);
    }
  }
  const global = all.length > 0 ? median(all) : 0.2;
  const byCategory = new Map<string, CategoryComp>();
  for (const [category, ratios] of [...ratiosByCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const med = median(ratios);
    const multiple = clamp((ratios.length * med + model.shrink_k * global) / (ratios.length + model.shrink_k), model.multiple_floor, model.multiple_cap);
    byCategory.set(category, { category, comps: ratios.length, median_ratio: round4(med), multiple: round4(multiple) });
  }
  return { global, byCategory };
}

/** The multiple a protocol's category trades at, and how many comps stand behind it. */
function multipleFor(p: SnapshotProtocol, cal: { global: number; byCategory: Map<string, CategoryComp> }, model: ModelConstants): { multiple: number; comps: number } {
  if (p.category !== null) {
    const c = cal.byCategory.get(p.category);
    if (c !== undefined) return { multiple: c.multiple, comps: c.comps };
  }
  return { multiple: clamp(cal.global, model.multiple_floor, model.multiple_cap), comps: 0 };
}

/** The confidence grade behind one row's number: comp depth, data completeness, TVL calm. */
export function gradeFor(comps: number, p: SnapshotProtocol): string {
  let points = 0;
  if (comps >= 8) points += 2;
  else if (comps >= 4) points += 1.5;
  else if (comps >= 1) points += 0.5;
  if (p.change_7d !== null) points += 1;
  if (p.listed_at !== null) points += 1;
  if (p.change_7d !== null && Math.abs(p.change_7d) <= 25) points += 1;
  if (points >= 4.5) return 'A';
  if (points >= 3.5) return 'B';
  if (points >= 2) return 'C';
  return 'D';
}

/** The three multipliers and the implied value one protocol gets under the model. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  cal: { global: number; byCategory: Map<string, CategoryComp> },
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; comps: number; momentumMult: number; seasoningMult: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const { multiple, comps } = multipleFor(p, cal, model);
  const pct = clamp(p.change_7d ?? 0, model.momentum_floor_pct, model.momentum_cap_pct);
  const momentumMult = 1 + model.momentum_weight * (pct / 100);
  const seasoningMult =
    age === null
      ? model.unknown_age_seasoning
      : model.seasoning_floor + model.seasoning_range * Math.sqrt(Math.min(age, model.seasoning_days) / model.seasoning_days);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * momentumMult * seasoningMult));
  return { implied, multiple, comps, momentumMult, seasoningMult, age };
}

/** The board's rows, strongest first, with ranks 1..n: the watchlist whole, then every early protocol. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const cal = calibrate(snapshot, model);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const watchlist = new Set(snapshot.watchlist);
  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, cal, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    on_watchlist: watchlist.has(s.p.slug),
    implied_value_usd: s.implied,
    grade: gradeFor(s.comps, s.p),
    model: {
      category_multiple: round4(s.multiple),
      category_comps: s.comps,
      momentum_multiplier: round4(s.momentumMult),
      seasoning_multiplier: round4(s.seasoningMult),
    },
    farm_steps: farmPlan(s.p, s.age).map((step) => `${step.action} Cost: ${step.cost}. Time: ${step.time}.`),
  }));
}

/** One farm step: the action, what it costs, how long it takes. */
export interface FarmStep {
  action: string;
  cost: string;
  time: string;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A plain-language gas band for a chain: Ethereum mainnet is dear, most other chains are not. */
function gasBand(chain: string): string {
  if (chain === 'Ethereum') return '$6–12 of ETH in gas per transaction';
  if (chain === 'Solana') return 'under $1 of SOL in fees per transaction';
  if (chain === 'Bitcoin') return '$2–6 of BTC in fees per transaction';
  return '$1–3 of gas per transaction';
}

/** How much capital one farm position needs, scaled to the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  if (p.tvl_usd >= 10_000_000) return 50;
  return 25;
}

/** How long to hold so the activity survives more than one snapshot: younger protocols, longer. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The core farming action for a protocol's category family, in words a farmer can follow. */
function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Supply $${capital} of USDC to ${name} on ${chain}; if it offers borrowing, take one small loan against it and repay it a week later so both sides of the market see the wallet`;
  }
  if (c.includes('dex') || c.includes('aggregator')) {
    return `Swap about $${Math.max(10, Math.round(capital / 5))} through ${name} on ${chain}, then provide $${capital} to its main stable pool and keep the LP position open`;
  }
  if (c.includes('deriv') || c.includes('perpetual') || c.includes('option')) {
    return `Deposit $${capital} of USDC as margin on ${name} and trade one small hedged position a week, sized so fees stay under a tenth of the capital`;
  }
  if (c.includes('bridge')) {
    return `Bridge $${capital} of USDC from Ethereum to ${chain === 'Ethereum' ? 'a chain the protocol serves' : chain} through ${name}, then use the bridged funds in one app on the far side instead of bridging straight back`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and hold the receipt token in the same wallet`;
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) {
    return `Deposit $${capital} into one curated ${name} vault on ${chain} and keep the vault shares; curators count depositors who stay, not depositors who flash through`;
  }
  if (c.includes('rwa') || c.includes('real world')) {
    return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} through its own app and hold it past the first distribution date`;
  }
  if (c.includes('prediction')) {
    return `Fund $${capital} on ${name} and take one position in a liquid market, then let it settle rather than trading in and out`;
  }
  if (c.includes('stable')) {
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it in the wallet that minted it`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy to expiry`;
  }
  if (c.includes('yield') || c.includes('farm')) {
    return `Deposit $${capital} into ${name}'s main vault on ${chain} and keep the position open; compounding vaults reward wallets that stay through weekly snapshots`;
  }
  if (c.includes('launchpad') || c.includes('launch')) {
    return `Register the wallet on ${name}, complete its participation steps, and take part in one sale or campaign with about $${capital}`;
  }
  if (c.includes('gaming') || c.includes('game')) {
    return `Play ${name}'s live game on ${chain} with about $${capital} of in-game spend spread over several sessions, not one`;
  }
  if (c.includes('nft') || c.includes('marketplace')) {
    return `Make about $${capital} of genuine trades on ${name} on ${chain} — buy one item you would keep and list one you own — rather than washing volume`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open`;
}

/**
 * A protocol's farm plan: six concrete steps, each with a cost and a time, derived from the
 * protocol's own record — its category, first chain, TVL tier and age. The shape follows a working
 * farmer's routine: a clean wallet, one real position, a weekly qualifying habit, a hold that
 * survives snapshots, a claim made only from the protocol's own pages, and a log with an exit.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasBand(chain);
  return [
    {
      action: `Set up a fresh wallet for ${p.name} alone, fund it from an exchange (never from a mixer or another farm wallet), and keep its seed phrase offline`,
      cost: 'no fee to create; the funding transfer costs one exchange withdrawal fee',
      time: '10 minutes, once',
    },
    {
      action: coreAction(p, capital, chain),
      cost: `$${capital} of capital in the position, plus ${gas}`,
      time: '15 minutes to set up',
    },
    {
      action: `Repeat one small qualifying action every week — a deposit, a swap, a vote or a claim of accrued rewards — so the wallet reads as a user, not a snapshot tourist`,
      cost: `${gas} a week`,
      time: '10 minutes a week',
    },
    {
      action: `Hold the position for at least ${hold} days without withdrawing, so the activity is counted in more than one weekly snapshot or points epoch`,
      cost: `the $${capital} stays locked in the position for the whole window`,
      time: `${hold} days`,
    },
    {
      action: `Check ${p.name}'s own site and verified social account for a points or rewards page; claim only from a link those publish, and never pay a fee or sign an approval to "unlock" a claim`,
      cost: 'free to check; a real claim never charges an unlock fee',
      time: '10 minutes, weekly',
    },
    {
      action: `Log the wallet, dates, amounts and transaction hashes in a farm journal, and write the exit before you need it: the position unwinds back to USDC on ${chain} in one session when the campaign ends or the thesis breaks`,
      cost: 'nothing but the journal; unwinding costs one round of gas',
      time: '5 minutes to log, 15 minutes to exit',
    },
  ];
}

/** The already-trading protocols, by market cap, for the dashboard's separate set. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      symbol: p.symbol,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const cal = calibrate(snapshot, model);
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlist = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_median_ratio: round4(cal.global),
    scanned: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watchlist.has(r.slug)).length,
    live_size: live.length,
    categories: [...cal.byCategory.values()],
    rows: board.map((row) => {
      const { farm_steps, ...rest } = row;
      return { ...rest, farm: farmPlan(index.get(row.slug)!, row.age_days) };
    }),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board holds ${board.length} rows: the gate wants at least 100`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'every row shares one implied value: a board that ranks nothing by value is not a ranking';
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
