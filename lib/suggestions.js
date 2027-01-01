import {tax, worlds} from '../public/market.js';
import {intervals} from './collector.js';

function median(values) {
  values.sort((a,b) => a-b);
  const mid = Math.floor(values.length/2);
  return values.length % 2 ? values[mid] : (values[mid-1]+values[mid])/2;
}

// Each interval gets one vote. A frequently changing quote
// should not count as many independent observations of the same margin.
export function summariseBars(rows, period = 300) {
  const groups = new Map();
  const intervals = new Set();
  for (const {item, start, low, high, lowVolume, highVolume} of rows) {
    intervals.add(start);
    if (!(low > 0 && high > 0 && lowVolume > 0 && highVolume > 0)) continue;
    if (!groups.has(item)) groups.set(item, []);
    // Round the average buy up and the average sale down to whole GP.
    const sell = Math.floor(high);
    groups.get(item).push({
      end: start + period,
      net: sell - tax(item, sell) - Math.ceil(low),
      midpoint: (low + high) / 2,
      volume: Math.min(lowVolume, highVolume)
    });
  }
  const profiles = {};
  for (const [id, bars] of groups) {
    if (bars.length < 3) continue;
    const midpoint = median(bars.map(b=>b.midpoint));
    profiles[id] = {
      samples: bars.length,
      wins: bars.filter(b=>b.net > 0).length,
      last: Math.max(...bars.map(b=>b.end)),
      margin: median(bars.map(b=>b.net)),
      volume: median(bars.map(b=>b.volume)),
      midpoint,
      deviation: median(bars.map(b=>Math.abs(b.midpoint-midpoint)))
    };
  }
  return {intervals:intervals.size, profiles};
}

// Cache the cross-item query until the next distinct local interval arrives.
export function suggestionHistory(archive, world = 'regular') {
  const {feed,hours} = worlds[world];
  const period = intervals[feed];
  let cached;
  return () => {
    const bucket = archive.feeds[feed]?.payload.timestamp;
    if (bucket == null) return {world, intervals:0, profiles:{}};
    if (cached?.bucket !== bucket) {
      const rows = archive.db.prepare(`SELECT * FROM bars WHERE period=?
        AND start > ? AND start <= ?`).iterate(period, bucket-hours*3600, bucket);
      cached = {world, bucket, ...summariseBars(rows,period)};
    }
    return cached;
  };
}
