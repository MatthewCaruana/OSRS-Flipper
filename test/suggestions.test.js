import test from 'node:test';
import assert from 'node:assert/strict';
import {Archive} from '../lib/archive.js';
import {summariseBars, suggestionHistory} from '../lib/suggestions.js';
import {enrich, filterItems, scoreFlip} from '../public/market.js';

const time = 1_800_000_000;
const item = enrich({id:4151, name:'Abyssal whip', low:1000, high:1100,
  lowTime:time-20, highTime:time-10, limit:70, members:true});
const rows = count => Array.from({length:count}, (_, index)=>({
  item:item.id, start:time-300*(index+1), low:1000, high:1100, lowVolume:520, highVolume:300
}));
const history = summariseBars(rows(12));
const score = (quote=item, data=history, budget=null) => scoreFlip(quote,data,budget,time);

test('history rounds conservatively, applies tax and ignores missing or one-sided intervals', () => {
  const bars = rows(6);
  bars[0].high = null;
  bars[1].lowVolume = 0;
  Object.assign(bars[2],{low:1000.2,high:1100.9});
  bars[3].high = 1001; // a positive spread that loses money after tax
  bars[4].high = 50000;
  bars[5].low = null;
  const data = summariseBars([...bars,...bars.map(b=>({...b,item:379}))]);
  assert.equal(data.intervals,6);
  const p = data.profiles[item.id];
  assert.equal(p.samples,3);
  assert.equal(p.wins,2);
  assert.equal(p.last,time-600);
  assert.equal(p.margin,77);
  assert.equal(data.profiles[379].margin,99);
  assert.equal(p.volume,300);
  assert.ok(score(item,data));
});

test('a current profit needs three two-sided samples and a profitable majority', () => {
  assert.equal(score(item,summariseBars([])),null);
  assert.equal(score(item,summariseBars(rows(2))),null);
  const bars = rows(4);
  bars[0].high = bars[1].high = 1010;
  assert.equal(score(item,summariseBars(bars)),null);
  bars[1].high = 1100;
  assert.ok(score(item,summariseBars(bars)));
  assert.equal(score(enrich({...item,high:1010})),null);
  assert.equal(score(enrich({...item,low:null})),null);
  assert.equal(score(enrich({...item,id:13190}),summariseBars(bars.map(b=>({...b,item:13190})))),null);
});

test('fresh trades on both sides and recent local evidence are required', () => {
  for (const key of ['lowTime','highTime']) {
    for (const ts of [time-901,time+60,null]) assert.equal(score(enrich({...item,[key]:ts})),null);
    assert.ok(score(enrich({...item,[key]:time-900})));
  }
  assert.equal(score(item,summariseBars(rows(8).slice(4))),null);
});

test('confidence rewards coverage, stable prices, two-sided volume and margin agreement', () => {
  const base = score();
  const deep = score(item,summariseBars(rows(72)));
  assert.ok(deep.confidence>base.confidence && deep.confidence<=100);
  const noisy = rows(12).map((b,j)=>({...b,low:1000+100*(j%2),high:1100+100*(j%2)}));
  const thin = rows(12).map(b=>({...b,lowVolume:1}));
  const inconsistent = rows(12);
  inconsistent[0].high = 1000;
  for (const sample of [rows(3),noisy,thin,inconsistent]) {
    const reduced = score(item,summariseBars(sample));
    assert.ok(reduced.confidence>0 && reduced.confidence<base.confidence);
  }
  assert.ok(score(item,{...history,intervals:60}).confidence < base.confidence);
  const spike = score(enrich({...item,high:1500}));
  assert.equal(spike.profit,base.profit);
  assert.ok(spike.confidence<base.confidence && spike.rank<base.rank);
  const narrow = score(enrich({...item,high:1021}),summariseBars(rows(12).map(b=>({...b,high:1021}))));
  assert.ok(narrow.confidence<base.confidence);
});

test('batch profit and rank respect volume, limits and budget without changing confidence', () => {
  const base = score();
  assert.equal(base.quantity,30);
  assert.equal(base.profit,30*78);
  assert.equal(score(enrich({...item,high:1050})).profit,30*29);
  assert.equal(score({...item,limit:8}).quantity,8);
  assert.equal(score({...item,limit:null}).quantity,1);
  const limited = score(item,history,2500);
  assert.equal(limited.quantity,2);
  assert.ok(limited.rank<base.rank);
  assert.equal(limited.confidence,base.confidence);
  assert.equal(score(item,history,999),null);
  const a = {...item,...base}, b = {...item,id:379,members:false,...limited};
  const options = {query:'',filters:{},preset:'all',sort:'rank',ascending:false};
  assert.deepEqual(filterItems([b,a],options,time),[a,b]);
  assert.deepEqual(filterItems([b,a],{...options,filters:{members:'free'}},time),[b]);
});

test('the archive query caches each five-minute interval and rolls off data older than six hours', t => {
  const archive = new Archive(':memory:');
  t.after(()=>archive.close());
  const load = suggestionHistory(archive);
  assert.equal(load().intervals,0);
  const save = (timestamp, source='5m') => archive.save(source,{timestamp,data:{
    4151:{avgLowPrice:1000,avgHighPrice:1100,lowPriceVolume:100,highPriceVolume:300}
  }},timestamp+315);
  for (const {start} of rows(72).reverse()) save(start);
  const first = load();
  assert.equal(first.profiles[item.id].samples,72);
  save(time-300);
  save(time,'1h');
  assert.equal(load(),first);
  save(time);
  const next = load();
  assert.notEqual(next,first);
  assert.equal(next.bucket,time);
  assert.equal(next.intervals,72);
  assert.equal(next.profiles[item.id].samples,72);
  assert.equal(next.profiles[item.id].last,time+300);
});
