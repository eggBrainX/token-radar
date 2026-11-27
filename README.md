# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/eggBrainX/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/eggBrainX/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar built from one sealed DefiLlama snapshot. The program reads every protocol in the snapshot, keeps the ones that record no token and are not a wrapped, staked, bridged or exchange product of a token that already trades, and ranks them by an **implied value** — what a launch could be worth if the protocol traded like its peers.

The valuation is a comparables model calibrated on the snapshot itself, never on a list of names: each category's multiple is the median market-cap/TVL of that category's own trading protocols, shrunk toward the global median by how few comps it has, then adjusted for seven-day TVL momentum and for how long the protocol has run with no token. Every row carries a confidence grade (the depth of evidence behind the number) and a six-step farm plan with a cost and a time on each step. Protocols whose token already trades are never ranked — the dashboard keeps them in a separate set at the market's own value, and they are the comparables the model calibrates on.

The dashboard is a static page that renders with no network: a sortable, filterable board of 198 protocols (the whole 40-protocol watchlist plus 158 early protocols below its floor), a detail view for each one showing the full derivation of its number, the already-trading set, and the model stated in full with its calibration table.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Node 22.18 or later, standard library only. The run writes `board.json` (the ranked board), `data.js` (the dashboard's dataset), `dashboard/` and `screenshots/` (copied from this repository) and `dossier.json` (built with the vendored `vendor/makefun-board.ts`) into the output directory. Open `dashboard/index.html` from the output directory to read the radar. The run is deterministic: the same snapshot always writes the same bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=egi-ramadhan&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
