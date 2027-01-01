import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {Archive} from '../lib/archive.js';
import {openMarkets,createMarketServer} from '../lib/server.js';
import {suggestionHistory} from '../lib/suggestions.js';
import {enrich,scoreFlip} from '../public/market.js';

const time = 1_800_000_000;
const quote = low => ({low,high:low+100,lowTime:time-120,highTime:time-10});
const bar = (timestamp,low) => ({timestamp,data:{
  4151:{avgLowPrice:low,avgHighPrice:low+100,lowPriceVolume:360,highPriceVolume:200}
}});

const directory = () => mkdtempSync(join(tmpdir(),'flipper-worlds-'));

test('both collectors, local API responses and caches stay separate across restarts',async t=>{
  const dir = directory();
  // An existing regular archive must keep its quotes and never seed Hardcore.
  const existing = new Archive(join(dir,'market.sqlite'));
  existing.save('latest',{data:{4151:quote(500)}},time-120);
  existing.close();
  const calls = [];
  const request = async url=>{
    calls.push(url);
    const [slug,route] = new URL(url).pathname.split('/').slice(-2);
    const low = slug==='osrs-hc' ? 2000 : 1000;
    return Response.json({
      latest:{data:{4151:quote(low)}},
      mapping:[{id:4151,name:'Abyssal whip',limit:70,members:true}],
      '5m':bar(time-300,low),'1h':bar(time-3600,low),
      timeseries:{itemId:4151,data:[bar(time-300,low).data[4151]]}
    }[route]);
  };
  const options = {request,clock:()=>time,spacingMs:0};
  let markets = openMarkets(dir,options);
  const close = ()=>{for (const {archive} of markets.values()) archive.close();};
  let server;
  t.after(()=>{server?.close();close();rmSync(dir,{recursive:true});});
  assert.equal(markets.get('hardcore').archive.stats().length,0);
  for (const [key,{archive,collector}] of markets) {
    const low = key==='regular' ? 1000 : 2000;
    const feed = key==='regular' ? '5m' : '1h';
    const period = feed==='5m' ? 300 : 3600;
    for (const j of [3,2]) archive.save(feed,bar(time-period*j,low),time-period*j+period);
    await collector.tick();
  }
  server = createMarketServer(markets);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base = 'http://127.0.0.1:'+server.address().port+'/api/';
  const api = async (path,world)=>{
    const r = await fetch(base+path+(world ? (path.includes('?')?'&':'?')+'world='+world : ''));
    assert.equal(r.status,200);
    assert.equal(r.headers.get('X-OSRS-World'),world || 'regular');
    return r.json();
  };
  for (const world of [undefined,'hardcore','regular','hardcore']) {
    const hc = world==='hardcore';
    const low = hc ? 2000 : 1000;
    const market = await api('market',world);
    assert.equal(market.world,world || 'regular');
    assert.equal(market.items[0].low,low);
    assert.equal(market.items[0].avgLow,low);
    assert.equal(market.stats.find(s=>s.source==='latest').records,hc ? 1 : 2);
    const history = await api('history?id=4151&source=latest&before='+(time+1),world);
    assert.deepEqual(history.rows.map(r=>r.low),hc ? [2000] : [1000,500]);
    const chart = await api('chart?id=4151&range=24h',world);
    assert.equal(chart.data[0].avgLowPrice,low);
    const scores = await api('suggestions',world);
    assert.equal(scores.world,market.world);
    assert.equal(scores.profiles[4151].margin,hc ? 58 : 78);
    assert.equal(scores.profiles[4151].samples,3);
  }
  for (const bad of ['','fake','__proto__','regular&world=hardcore']) {
    assert.equal((await fetch(base+'market?world='+bad)).status,400);
  }
  await new Promise(resolve=>server.close(resolve));
  server = null;
  close();
  markets = openMarkets(dir,options);
  for (const [key,{collector,archive}] of markets) {
    const hc = key==='hardcore';
    const low = hc ? 2000 : 1000;
    assert.equal(archive.feeds.latest.payload.data[4151].low,low);
    assert.equal((await collector.chart(4151,'24h')).data[0].avgLowPrice,low);
    await collector.tick();
    const prefix = 'https://prices.runescape.wiki/api/v2/'+(hc?'osrs-hc':'osrs')+'/';
    assert.deepEqual(calls.filter(url=>url.startsWith(prefix)).map(url=>url.slice(prefix.length)),
      ['latest','5m','1h','mapping','timeseries?id=4151&lookback=24h']);
  }
});

test('a Wiki cooldown in one world pauses requests and charts for both',async t=>{
  let calls = 0;
  const dir = directory();
  const markets = openMarkets(dir,{clock:()=>time,spacingMs:0,request:async()=>{
    calls++;
    return new Response('',{status:429,headers:{'Retry-After':'120'}});
  }});
  t.after(()=>{
    for (const {archive} of markets.values()) archive.close();
    rmSync(dir,{recursive:true});
  });
  await markets.get('hardcore').collector.tick();
  const regular = markets.get('regular').collector;
  await regular.tick();
  await assert.rejects(regular.chart(4151,'24h'));
  assert.equal(regular.status().latest.next,time+120);
  assert.equal(calls,1);
});

test('Hardcore uses up to 24 hourly samples, ignoring five-minute data and older hours',t=>{
  const archive = new Archive(':memory:');
  t.after(()=>archive.close());
  const get = suggestionHistory(archive,'hardcore');
  for (let i=4;i>0;i--) archive.save('5m',bar(time-i*300,500),time-i*300+300);
  assert.equal(get().intervals,0);
  for (let i=25;i>0;i--) archive.save('1h',bar(time-i*3600,1000),time-i*3600+3600);
  const data = get();
  assert.equal(data.intervals,24);
  assert.equal(data.profiles[4151].samples,24);
  assert.equal(data.profiles[4151].last,time);
  assert.equal(data.profiles[4151].margin,78);
  archive.save('5m',bar(time,600),time+300);
  assert.equal(get(),data);
});

test('Hardcore allows slower trades with reduced confidence and smaller batches',t=>{
  const archive = new Archive(':memory:');
  t.after(()=>archive.close());
  const get = suggestionHistory(archive,'hardcore');
  const score = (age,history=get()) => scoreFlip(enrich({id:4151,...quote(1000),lowTime:time-age,limit:70}),
    history,null,time);
  for (let i=3;i>1;i--) archive.save('1h',bar(time-i*3600,1000),time-i*3600+3600);
  assert.equal(score(120),null);
  archive.save('1h',bar(time-3600,1000),time);
  const fresh = score(120), slow = score(2400);
  assert.ok(fresh.confidence > slow.confidence && slow.confidence > score(3600).confidence);
  assert.equal(fresh.quantity,10);
  assert.equal(score(3601),null);
  assert.equal(score(2400,{...get(),world:'regular'}),null);
  assert.equal(score(120,{...get(),world:'regular'}).quantity,20);
  const profile = get().profiles[4151];
  for (const changes of [{last:time-7201},{wins:1},{volume:0}]) {
    assert.equal(score(120,{...get(),profiles:{4151:{...profile,...changes}}}),null);
  }
});
