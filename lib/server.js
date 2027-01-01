import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { Archive } from './archive.js';
import { Collector, now, ranges } from './collector.js';
import { suggestionHistory } from './suggestions.js';
import { worlds } from '../public/market.js';

const root = new URL('../', import.meta.url);

export function openMarkets(dir, {request, clock, spacingMs=600} = {}) {
  const throttle = {retryAt:0, spacingMs};
  const markets = new Map();
  for (const world of Object.keys(worlds)) {
    const archive = new Archive(join(dir,world==='regular' ? 'market.sqlite' : 'hardcore.sqlite'));
    const collector = new Collector(archive,request,clock,{world,throttle});
    const suggestions = suggestionHistory(archive,world);
    markets.set(world,{archive,collector,suggestions});
  }
  return markets;
}

const files = {
  '/': 'public/index.html', '/style.css': 'public/style.css', '/app.js': 'public/app.js',
  '/market.js': 'public/market.js', '/chart.js': 'public/chart.js', '/logo.svg': 'public/logo.svg',
  '/inter.woff2': 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'
};
const mimes = {html:'text/html; charset=utf-8', js:'text/javascript; charset=utf-8',
  css:'text/css; charset=utf-8', svg:'image/svg+xml', woff2:'font/woff2'};

function market({archive,collector}) {
  const {mapping, latest, '5m': five, '1h': hour} = archive.feeds;
  const items = (mapping?.payload || []).map(({id, name, icon, members, limit}) => {
    const quote = latest?.payload.data[id];
    const short = five?.payload.data[id];
    const long = hour?.payload.data[id];
    return {id, name, icon, members, limit, ...quote,
      volume: hour ? (long?.lowPriceVolume ?? 0) + (long?.highPriceVolume ?? 0) : null,
      vol5: five ? (short?.lowPriceVolume ?? 0) + (short?.highPriceVolume ?? 0) : null,
      avgLow: long?.avgLowPrice, avgHigh: long?.avgHighPrice};
  });
  return {world:collector.world, items, feeds: collector.status(), stats: archive.stats()};
}

export function createMarketServer(markets, {externalHost, customDomains = ''} = {}) {
  const externalHosts = new Set();
  // Render also uses verified custom domains for HTTP health checks.
  if (externalHost) {
    for (const name of [externalHost, ...customDomains.split(',')]) {
      const hostname = name.trim().toLowerCase();
      if (!/^[a-z0-9.-]+$/.test(hostname)) continue;
      externalHosts.add(hostname);
      externalHosts.add(hostname + ':443');
    }
  }
  return createServer((req,res)=>handleRequest(req,res,markets,externalHosts));
}

async function handleRequest(req,res,markets,externalHosts) {
  const json = (body, status = 200) => {
    res.writeHead(status, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
    res.end(JSON.stringify(body));
  };
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://oldschool.runescape.wiki https://static.runelite.net; frame-ancestors 'none'; base-uri 'none'");
  try {
    const port = req.socket.localPort;
    const host = req.headers.host?.toLowerCase();
    const local = host === 'localhost:' + port || host === '127.0.0.1:' + port;
    if (req.method !== 'GET' || !(local || externalHosts.has(host))) {
      return json({error: 'Forbidden'}, 403);
    }
    const {pathname, searchParams} = new URL(req.url, 'http://localhost');
    if (Object.hasOwn(files, pathname)) {
      const file = files[pathname];
      const data = await readFile(new URL(file, root));
      res.writeHead(200, {'Content-Type': mimes[file.split('.').pop()], 'Cache-Control':'no-cache'});
      return res.end(data);
    }
    const world = searchParams.get('world') ?? 'regular';
    const context = markets.get(world);
    if (!context || searchParams.getAll('world').length>1) return json({error:'Invalid world'},400);
    const {archive,collector,suggestions} = context;
    res.setHeader('X-OSRS-World',world);
    if (pathname === '/api/suggestions') return json(suggestions());
    if (pathname === '/api/market') {
      const version = JSON.stringify(collector.status());
      if (context.cached?.version !== version) {
        const raw = Buffer.from(JSON.stringify(market(context)));
        context.cached = {version, raw, gzip: gzipSync(raw)};
      }
      const {cached} = context;
      const gzip = req.headers['accept-encoding']?.includes('gzip');
      if (gzip) res.setHeader('Content-Encoding', 'gzip');
      res.writeHead(200, {'Content-Type':'application/json', 'Cache-Control':'no-store', 'Vary':'Accept-Encoding'});
      return res.end(gzip ? cached.gzip : cached.raw);
    }
    if (pathname === '/api/chart' || pathname === '/api/history') {
      const id = Number(searchParams.get('id'));
      if (!archive.feeds.mapping?.payload.some(i => i.id === id)) return json({error:'Unknown item'}, 404);
      if (pathname === '/api/chart') {
        const range = searchParams.get('range');
        if (!ranges.includes(range)) return json({error:'Invalid range'}, 400);
        try { return json(await collector.chart(id, range)); }
        catch { return json({error:'Chart temporarily unavailable'}, 503); }
      }
      const source = searchParams.get('source');
      const before = Number(searchParams.get('before') || now() + 1);
      if (!['latest','5m','1h'].includes(source) || !Number.isSafeInteger(before)) return json({error:'Invalid query'},400);
      const rows = archive.history(id, source, before, 51);
      return json({rows: rows.slice(0, 50), more: rows.length > 50});
    }
    json({error:'Not found'},404);
  } catch (e) {
    console.error(e);
    json({error:'Unable to serve this request'},500);
  }
}
