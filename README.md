# OSRSFlipper

A Grand Exchange scanner and price archive. The Node process collects data while it is running, even when the browser is closed. Local runs listen only on IPv4 loopback. No RuneScape login is required.

## Run

Use Node.js 24 or newer. From the project directory, run `npm ci` once if dependencies are missing, then run `npm start`. Open [the scanner](http://127.0.0.1:4173/) or [the local archive](http://127.0.0.1:4173/#history). Use Ctrl+C to stop a foreground server.

Only run one collector against this database. If the scanner is already open and live, there is no need to start another. On Windows, a hidden instance can be identified with `Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 4173 -State Listen` and stopped by its owning process ID in Task Manager after checking it is the OSRSFlipper Node process.

The server does not install a Windows service or start itself on login. When the computer sleeps or the server stops, local sampling pauses. Restarting resumes from the last successful feeds. Missed intervals are not automatically backfilled.

To override the default HTTP port set `PORT`. To include a contact handle with the descriptive API identifier set `WIKI_USER_AGENT` before starting. Use the same browser and origin to retain favourites, budget and filters, which are saved in local storage.

## Deploy on Render

Use **New > Blueprint** with [render.yaml](render.yaml) to create a free Node **Web Service** in Frankfurt. For manual setup, use the repository root, build command `npm ci`, start command `npm start` and health check path `/`. The server provides the page, font and `/api/*` routes together. A Static Site serving `public/` cannot run the collectors or serve the API.

Render supplies `RENDER`, `RENDER_EXTERNAL_HOSTNAME` and `PORT`. On Render the server listens on `0.0.0.0` and accepts the assigned `onrender.com` hostname. The hosted scanner and its market history are public.

For a [custom domain](https://render.com/docs/custom-domains), set `CUSTOM_DOMAINS` in the Web Service's **Environment** and deploy before verifying the domain. Use a comma-separated list of exact hostnames such as `www.example.com,example.com`, without protocols, paths or ports. Include all verified domains because Render may use any of them for [health checks](https://render.com/docs/health-checks). Unlisted hosts receive HTTP 403. Local runs ignore this setting.

Open the **Web Service** URL and check that `/api/market?world=regular` returns JSON. If the page loads but that request returns 404 or HTML, check whether you opened a Static Site. Pushing `render.yaml` does not convert an existing Static Site. Browser settings stay with the URL where you saved them.

Use one instance. [Free services](https://render.com/docs/free) sleep after 15 idle minutes and lose their SQLite history on sleep, restart or redeploy. For continuous collection and durable history, attach a [persistent disk](https://render.com/docs/disks) to a paid instance at `/opt/render/project/src/data`. The hosted archive starts empty and is separate from the one on your computer.

## Choose a market

Select **Regular Worlds** or **Hardcore Worlds** on any tab. Regular is the default and the browser remembers your choice. Both markets collect continuously while the server runs. Your favourites, budget and filters carry across markets. Prices, volumes, charts, archive totals and rankings always come from the selected market.

The existing Regular Worlds archive stays in `data/market.sqlite`. Hardcore Worlds starts a separate archive in `data/hardcore.sqlite` when the updated server first runs. Restart the server and reload any open pages after upgrading. No migration or manual copying is needed.

## Scan

- **Active flips** requires profit after tax, trades on both sides within 15 minutes and at least 250 units in the last reported hour. **High volume** raises that minimum to 10,000. **All items** includes losses, missing prices and older trades. Custom filters and the budget apply within each preset.
- Press `/` to search by name or item ID. Sort by clicking a column heading. Select an item to see the Wiki series, volumes, trade ages and calculator. Stars save favourites.
- Buy price is the latest instant sell. Sell price is the latest instant buy. These trades occur independently. A large margin can disappear before an offer fills.
- Net profit uses the [GE tax rules](https://oldschool.runescape.wiki/w/Grand_Exchange#Exempt_from_tax), including exemptions, per-item rounding and the 5 million GP cap. The [bond conversion fee](https://oldschool.runescape.wiki/w/Old_School_bond) requires a guide price unavailable in the feed, so bond profit and ROI are left blank.
- The calculator assumes the entire four-hour limit remains available. A budget further restricts the quantity. Unknown limits are shown as a dash and excluded from minimum total profit filtering. No account data or orders are accessed.

## Suggested Items

[Suggested Items](http://127.0.0.1:4173/#suggested) uses only the selected market's local history. The local server caches the summary until a new interval arrives. The browser reranks using each price refresh and your current budget. Select **Best picks** to restore the default ranking after sorting a column.

| Ranking rule | Regular Worlds | Hardcore Worlds |
| --- | --- | --- |
| History window | 6 hours of five-minute intervals | 24 hours of hourly intervals |
| Maximum age of both latest trades | 15 minutes | 60 minutes |
| Maximum time since a two-sided interval ended | 15 minutes | 2 hours |
| Volume for full liquidity credit | 999 per five minutes | 99 per hour |
| Share of typical volume used for batch size | 10% | 5% |

Hardcore trades are less frequent. Hourly averages capture activity across longer gaps. Beyond 15 minutes, the older trade reduces confidence further, with a linear penalty reaching 50% at one hour. A new Hardcore archive needs at least three reported hourly intervals before suggestions can appear. The scanner presets and user-selected filters keep their original thresholds in both markets.

- An item needs at least three intervals with trades on both sides. More than half must have positive margins after tax, rounding each average buy price up and sale price down to whole GP. The current margin must also be positive.
- **Confidence** measures the strength of the evidence on a scale of 0–100. The base score weights profitable intervals (35%), agreement between current and median margins (20%), price stability (20%), recency (15%) and two-sided volume (10%). Short or patchy histories and margins vulnerable to a 1 GP move reduce the score. It is a heuristic. It cannot predict the probability of filling an order.
- **Best picks** combines confidence with potential batch profit and ROI. Both use the lower of the current and median net margins. The batch uses the market's share of the median volume on the less active side of each interval, rounded down to at least one unit, capped by budget and buy limit. An unknown limit counts as one unit. Changing your budget can change the ranking without changing the confidence score.
- The **Profitable** column counts profitable intervals out of all observed two-sided intervals for that item. Select a row to see the median margin, batch size and estimated profit used for ranking. The regular calculator still uses the latest prices and your full available limit.

## Collection and storage

All market calls use the [OSRS Wiki Real-time Prices API](https://oldschool.runescape.wiki/w/RuneScape:Real-time_Prices) at `https://prices.runescape.wiki/api/v2/osrs` for Regular and `https://prices.runescape.wiki/api/v2/osrs-hc` for Hardcore. The local endpoints `/api/market`, `/api/history`, `/api/chart` and `/api/suggestions` take a `world` query parameter of `regular` (default) or `hardcore`. Item icons load from the OSRS Wiki, with RuneLite as fallback. Old School RuneScape and its artwork belong to Jagex.

| Feed | Collection schedule | Stored in SQLite |
| --- | --- | --- |
| `/latest` | Every 60 seconds | New observations when either price or trade time changes |
| `/5m` | Every five minutes | Both price averages and volumes per item and interval |
| `/1h` | Hourly | Both price averages and volumes per item and interval |
| `/mapping` | Every 24 hours | Latest item list |
| `/timeseries` | On demand | Cached by item and range for 5 minutes or 1 hour |

Aggregate requests follow UTC boundaries with a 12-second delay for cache expiry. One collector per market shares each bulk feed across browser tabs. Both markets share request pacing and pause together on HTTP 429 or Retry-After. Other failures back off independently. The last successful feeds remain available locally.

Timestamps use Unix seconds in UTC and the UI displays local time. Each successful collection writes a run, the current payload and historical rows in one transaction. `runs` tracks collection times including unchanged polls. `quotes` contains price and trade timestamp changes at the time observed. `bars` uses the start of the Wiki interval and its duration in seconds. The chart cache is separate from locally observed data. These are periodic observations, not a record of every trade.

Historical records have no automatic expiry. Monitor disk usage as the archive grows. Use SQLite's backup API for live backups, or stop the server and copy the entire data directory, including any WAL files.

## Verify

Run `npm test` to exercise calculations, filtering, archive recovery, scheduled polling, caching and error handling without live requests or changes to your market archive.
