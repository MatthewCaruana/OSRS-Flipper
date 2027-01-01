// The collector, archive query and browser must agree on the market and time unit.
export const worlds = {
  regular: {slug:'osrs', label:'Regular Worlds', feed:'5m', hours:6, tradeAge:900, barAge:900,
    volumeScale:3, batchDivisor:10, interval:'five-minute'},
  hardcore: {slug:'osrs-hc', label:'Hardcore Worlds', feed:'1h', hours:24, tradeAge:3600, barAge:7200,
    volumeScale:2, batchDivisor:20, interval:'hourly'}
};

// https://oldschool.runescape.wiki/w/Grand_Exchange#Exempt_from_tax
const exempt = new Set([
  13190, 3008, 3010, 3012, 3014, // bond and energy potions
  882, 884, 886, 806, 807, 808, 558, // ammunition and mind rune
  365, 2309, 1891, 2140, 2142, 347, 379, 355, 2327, 351, 329, 315, 361, // food
  8011, 8010, 28824, 8009, 3853, 28790, 8008, 2552, 8013, 8007, // teleports
  1755, 5325, 1785, 2347, 1733, 233, 5341, 8794, 5329, 5343, 1735, 952, 5331 // tools
]);

export function tax(id, price) {
  if (price == null) return null;
  return exempt.has(id) ? 0 : Math.min(Math.floor(price / 50), 5_000_000);
}

export function enrich(item) {
  const {id, low, high, highTime, lowTime} = item;
  const fee = tax(id, high);
  // Purchased bonds must be converted before resale using a guide-price fee.
  const net = id !== 13190 && low > 0 && high > 0 ? high - low - fee : null;
  return {...item, fee, net, roi: net == null ? null : net / low * 100,
    traded: highTime && lowTime ? Math.min(highTime, lowTime) : null};
}

export function maxQuantity(item, budget) {
  const affordable = budget && item.low ? Math.floor(budget / item.low) : null;
  if (!item.limit) return affordable;
  return affordable == null ? item.limit : Math.min(item.limit, affordable);
}

// Confidence measures support for the current spread, not a fill probability.
// Rank separately so changing a budget affects the order, never the evidence.
export function scoreFlip(item, history, budget, time) {
  const p = history?.profiles[item.id];
  if (!p || p.samples < 3 || p.wins * 2 <= p.samples || !(p.margin > 0)) return null;
  if (!(item.net > 0) || !item.traded || !p.volume) return null;
  const rules = worlds[history.world ?? 'regular'];
  const tradeAge = time - item.traded;
  const barAge = time - p.last;
  if (tradeAge > rules.tradeAge || barAge > rules.barAge || barAge < 0 ||
      item.lowTime > time || item.highTime > time) return null;

  const consistency = p.wins / p.samples;
  const margin = Math.min(item.net, p.margin);
  const agreement = margin / Math.max(item.net, p.margin);
  const drift = Math.abs((item.low + item.high) / 2 - p.midpoint);
  const stability = margin / (margin + p.deviation + drift);
  const freshness = 1 - Math.max(tradeAge / rules.tradeAge, barAge / rules.barAge);
  const liquidity = Math.min(1, Math.log10(1 + p.volume) / rules.volumeScale);
  // Hardcore allows slower trades, but quotes older than 15 minutes lose
  // up to half their confidence even when the hourly history looks strong.
  const recency = history.world==='hardcore' ? 1 - .5 * Math.max(0,tradeAge-900) / (rules.tradeAge-900) : 1;
  const support = p.samples / (p.samples + 4) * Math.sqrt(p.samples / history.intervals);
  // A single 1 GP move on either side can wipe out a very narrow spread.
  const resilience = Math.sqrt(margin / (margin + 2));
  const confidence = Math.round(100 * support * resilience * recency * (
    .35 * consistency + .20 * agreement + .20 * stability + .15 * freshness + .10 * liquidity
  ));

  // Use only a slice of the thinner side's typical volume. Avoid assuming
  // that the whole market or an unknown buy limit is available to one player.
  const quantity = Math.min(item.limit ? maxQuantity(item,budget) : 1,
    Math.max(1,Math.floor(p.volume / rules.batchDivisor)));
  if (quantity < 1 || (budget && item.low > budget)) return null;
  const profit = margin * quantity;
  const roi = 100 * margin / item.low;
  const rank = confidence * (.36 + .49 * profit / (profit + 1000) + .15 * roi / (roi + 3));
  return {confidence, rank, consistency, history:p, quantity, profit};
}

export function parseBudget(input) {
  const clean = input.trim().replaceAll(',', '');
  if (!clean) return null;
  const match = /^(\d+(?:\.\d+)?)\s*([kmb]?)$/i.exec(clean);
  if (!match) return NaN;
  const value = Math.floor(Number(match[1]) * ({'':1, k:1e3, m:1e6, b:1e9})[match[2].toLowerCase()]);
  return Number.isSafeInteger(value) && value > 0 ? value : NaN;
}

export function filterItems(items, {query, preset, filters, budget, favourites, fixedAccount, sort, ascending}, time) {
  const text = query.toLowerCase().trim();
  const account = fixedAccount ?? filters.members;
  const matches = items.filter(i => {
    if (favourites && !favourites.has(i.id)) return false;
    if (text && !i.name.toLowerCase().includes(text) && String(i.id) !== text) return false;
    if (preset !== 'all') {
      if (!(i.net > 0) || !i.traded || time - i.traded > 900) return false;
      if (i.volume < (preset === 'bulk' ? 10000 : 250)) return false;
    }
    if (budget && (!i.low || i.low > budget)) return false;
    if (account && i.members !== (account === 'members')) return false;
    if (filters.positive && !(i.net > 0)) return false;
    if (filters.net && (i.net == null || i.net < +filters.net)) return false;
    if (filters.roi && (i.roi == null || i.roi < +filters.roi)) return false;
    if (filters.volume && (i.volume == null || i.volume < +filters.volume)) return false;
    if (filters.price && (!i.low || i.low > +filters.price)) return false;
    if (filters.age && (!i.traded || time - i.traded > filters.age * 60)) return false;
    if (filters.total && (!i.limit || i.net == null || i.net * maxQuantity(i, budget) < +filters.total)) return false;
    return true;
  });
  return matches.sort((a,b) => {
    const x = a[sort], y = b[sort];
    if (x == null || y == null) return (x == null) - (y == null);
    const cmp = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return (ascending ? cmp : -cmp) || b.volume - a.volume || a.id - b.id;
  });
}
