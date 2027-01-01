import {setTimeout as delay} from 'node:timers/promises';
import {worlds} from '../public/market.js';

const base = 'https://prices.runescape.wiki/api/v2/';
export const intervals = { latest: 60, '5m': 300, '1h': 3600, mapping: 86400 };
export const ranges = ['6h', '24h', '7d', '30d', '6m', '1y'];
export const now = () => Math.floor(Date.now() / 1000);

export function nextPoll(source, fetched) {
  const period = intervals[source];
  if (source === '5m' || source === '1h') {
    // Wiki aggregate caches expire ten seconds after the UTC boundary.
    return (Math.floor((fetched - 12) / period) + 1) * period + 12;
  }
  return fetched + period;
}

export function retryDelay(value, time) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  return Math.max(0, Math.ceil(Date.parse(value) / 1000 - time) || 0);
}

function validate(source, payload) {
  if (source === 'mapping') {
    if (!Array.isArray(payload) || !payload.length ||
        !payload.every(i => Number.isSafeInteger(i.id) && typeof i.name === 'string')) {
      throw new Error('Invalid item list');
    }
    return;
  }
  if (!payload?.data || Array.isArray(payload.data) ||
      !Object.keys(payload.data).length || !Object.keys(payload.data).every(id => /^\d+$/.test(id)) ||
      (source !== 'latest' && !Number.isSafeInteger(payload.timestamp))) throw new Error('Invalid Wiki feed');
  const fields = source === 'latest' ? ['low','high','lowTime','highTime']
    : ['avgLowPrice','avgHighPrice','lowPriceVolume','highPriceVolume'];
  for (const row of Object.values(payload.data)) {
    if (!row || !fields.every(k => Object.hasOwn(row,k) && (row[k] === null || Number.isFinite(row[k])))) {
      throw new Error('Invalid price record');
    }
  }
}

export class Collector {
  constructor(archive, request = fetch, clock = now, {world='regular', throttle={retryAt:0}} = {}) {
    this.archive = archive;
    this.request = request;
    this.clock = clock;
    this.world = world;
    this.base = base + worlds[world].slug + '/';
    this.throttle = throttle;
    this.jobs = {};
    this.pendingCharts = new Map();
    for (const source of Object.keys(intervals)) {
      const feed = archive.feeds[source];
      this.jobs[source] = {next: feed ? nextPoll(source, feed.fetched) : 0, failures: 0};
    }
  }

  get retryAt() {return this.throttle.retryAt;}

  async get(path) {
    if (this.retryAt > this.clock()) throw new Error('Waiting for Wiki retry window');
    // Both markets and on-demand charts share a start rate and a retry window.
    const gate = this.throttle;
    if (gate.spacingMs) {
      const start = Math.max(Date.now(),gate.nextStart || 0);
      gate.nextStart = start + gate.spacingMs;
      if (start > Date.now()) await delay(start - Date.now());
      if (this.retryAt > this.clock()) throw new Error('Waiting for Wiki retry window');
    }
    const response = await this.request(this.base + path, {
      headers: {'User-Agent': process.env.WIKI_USER_AGENT || 'OSRSFlipper/1.0 (Grand Exchange market analysis)'},
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const wait = retryDelay(response.headers.get('Retry-After'), this.clock());
      if (wait || response.status === 429) gate.retryAt = Math.max(this.retryAt,this.clock() + Math.max(60, wait));
      throw new Error('Wiki HTTP ' + response.status);
    }
    return response.json();
  }

  status() {
    return Object.fromEntries(Object.entries(this.jobs).map(([source, job]) => {
      const feed = this.archive.feeds[source];
      return [source, {fetched: feed?.fetched, bucket: feed?.payload.timestamp,
        next: Math.max(job.next, this.retryAt), error: job.error}];
    }));
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      for (const [source, job] of Object.entries(this.jobs)) {
        if (Math.max(job.next, this.retryAt) > this.clock()) continue;
        try {
          const body = await this.get(source);
          validate(source, body);
          const time = this.clock();
          const {count, changes} = this.archive.save(source, body, time);
          job.next = nextPoll(source, time);
          job.failures = 0;
          job.error = undefined;
          console.log(new Date().toISOString(), this.world, source, count, 'items,', changes, 'new records');
        } catch (e) {
          job.error = e.cause?.code || e.message;
          job.next = this.clock() + Math.min(3600, 60 * 2 ** job.failures++);
          console.error(new Date().toISOString(), this.world, source, job.error);
        }
      }
    } finally { this.running = false; }
  }

  chart(id, range) {
    const key = id + ':' + range;
    if (this.pendingCharts.has(key)) return this.pendingCharts.get(key);
    const cached = this.archive.chart(id, range);
    const ttl = range.endsWith('h') ? 300 : 3600;
    if (cached && cached.fetched + ttl > this.clock()) return Promise.resolve(cached);
    if (this.pendingCharts.size >= 3 || this.clock() < (this.chartPause || 0)) {
      if (cached) return Promise.resolve({...cached, stale: true});
      return Promise.reject(new Error('Chart unavailable'));
    }
    const task = this.get('timeseries?id=' + id + '&lookback=' + range).then(body => {
      if (Number(body.itemId) !== id || !Array.isArray(body.data)) throw new Error('Invalid series');
      const fetched = this.clock();
      this.archive.saveChart(id, range, fetched, body.data);
      return {data: body.data, fetched};
    }).catch(error => {
      this.chartPause = this.clock() + 30;
      if (cached) return {...cached, stale: true};
      throw error;
    }).finally(() => this.pendingCharts.delete(key));
    this.pendingCharts.set(key, task);
    return task;
  }
}
