import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Archive} from '../lib/archive.js';
import {Collector,nextPoll,retryDelay} from '../lib/collector.js';

const latest = {data:{4151:{low:101,lowTime:108,high:111,highTime:107}}};
const bar = {timestamp:0,data:{4151:{avgLowPrice:103.5,lowPriceVolume:3,avgHighPrice:null,highPriceVolume:0}}};
const mapping = [{id:4151,name:'Abyssal whip'}];
const feeds = {latest, '5m':bar,'1h':bar,mapping};

test('archive survives a restart and stores only changed quotes and distinct time buckets', t=>{
  const dir=mkdtempSync(join(tmpdir(),'osrs-flipper-test-'));
  const filename=join(dir,'test.sqlite');
  let db=new Archive(filename);
  t.after(()=>{db.close();rmSync(dir,{recursive:true});});
  db.save('latest',latest,120);
  db.save('5m',bar,120);
  db.save('1h',bar,120);
  db.close();
  db=new Archive(filename);
  assert.deepEqual(db.feeds.latest.payload,latest);
  assert.equal(db.save('latest',latest,180).changes,0);
  assert.equal(db.save('5m',bar,420).changes,0);
  assert.equal(db.save('latest',{data:{4151:{...latest.data[4151],highTime:200}}},240).changes,1);
  assert.equal(db.stats().find(r=>r.source==='latest').polls,3);
  assert.equal(db.stats().find(r=>r.source==='latest').records,2);
  assert.deepEqual(db.history(4151,'latest',999,10).map(r=>r.time),[240,120]);
  assert.equal(db.history(4151,'latest',240,10)[0].time,120);
  assert.equal(db.history(4151,'5m',999,10)[0].low,103.5);
  assert.equal(db.history(4151,'1h',999,10)[0].high,null);
});

test('aggregate polling follows UTC cache boundaries and other jobs use elapsed time',()=>{
  assert.equal(nextPoll('latest',72),132);
  assert.equal(nextPoll('mapping',72),86472);
  assert.equal(nextPoll('5m',120),312);
  assert.equal(nextPoll('1h',120),3612);
  assert.equal(nextPoll('5m',312),612);
  assert.equal(nextPoll('1h',3612),7212);
});

test('one bulk request per due feed, with no overlapping ticks or eager restart requests', async t=>{
  const db=new Archive(':memory:');
  t.after(()=>db.close());
  let time=120;
  const calls=[];
  const request=async (url,options)=>{
    const source=url.split('/').pop();
    assert.ok(options.headers['User-Agent']);
    calls.push(source);
    return Response.json(feeds[source]);
  };
  const instance=()=>new Collector(db,request,()=>time);
  const c=instance();
  await Promise.all([c.tick(),c.tick()]);
  assert.deepEqual(calls,['latest','5m','1h','mapping']);
  await instance().tick();
  assert.equal(calls.length,4);
  time+=60;
  await c.tick();
  assert.deepEqual(calls.slice(4),['latest']);
  time=312;
  await c.tick();
  assert.deepEqual(calls.slice(5),['latest','5m']);
});

test('a 429 pauses shared Wiki traffic and honours Retry-After',async t=>{
  const db=new Archive(':memory:');
  t.after(()=>db.close());
  let time=120, calls=0;
  const c=new Collector(db,async url=>{
    if (++calls===1) return new Response('',{status:429,headers:{'Retry-After':'240'}});
    return Response.json(feeds[url.split('/').pop()]);
  },()=>time);
  await c.tick();
  assert.equal(c.retryAt,360);
  assert.equal(c.status().latest.error,'Wiki HTTP 429');
  time=359;
  await c.tick();
  await assert.rejects(c.chart(4151,'24h'));
  assert.equal(calls,1);
  time=360;
  await c.tick();
  assert.equal(calls,5);
  assert.equal(c.status().latest.error,undefined);
  assert.equal(retryDelay('Thu, 01 Jan 1970 00:05:00 GMT',100),200);
});

test('bad responses keep last good data available',async t=>{
  const db=new Archive(':memory:');
  t.after(()=>db.close());
  for (const [k,v] of Object.entries(feeds)) db.save(k,v,120);
  const c=new Collector(db,async ()=>Response.json({data:{}}),()=>180);
  await c.tick();
  assert.equal(c.status().latest.fetched,120);
  assert.match(c.status().latest.error,/Invalid/);
  assert.deepEqual(db.feeds.latest.payload,latest);
});

test('overlapping chart requests share a response, with a persistent cache and stale fallback',async t=>{
  const db=new Archive(':memory:');
  t.after(()=>db.close());
  let time=100, calls=0;
  const request=async ()=>{
    if (++calls>1) throw new Error('offline');
    return Response.json({itemId:4151,data:[bar.data[4151]]});
  };
  const c=new Collector(db,request,()=>time);
  await Promise.all([c.chart(4151,'24h'),c.chart(4151,'24h')]);
  const restarted=new Collector(db,request,()=>time);
  const hit=await restarted.chart(4151,'24h');
  assert.equal(calls,1);
  time+=301;
  const backup=await restarted.chart(4151,'24h');
  assert.equal(calls,2);
  assert.deepEqual(hit.data,backup.data);
  assert.ok(backup.stale);
});
