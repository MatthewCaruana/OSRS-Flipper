import test from 'node:test';
import assert from 'node:assert/strict';
import {enrich, filterItems, tax, parseBudget, maxQuantity} from '../public/market.js';
import {groupPoints} from '../public/chart.js';

const item = enrich({id: 4151, name:'Abyssal whip', low:700901, high:718856, lowTime:940,
  highTime:999, members:true, volume:284, limit:70});
const params = {preset:'active', query:'', filters:{}, sort:'net', ascending:false};

test('GE fee floors per item, caps and recognises exemptions', () => {
  assert.deepEqual([49,50,99,100,249999999,250000000,4000000000].map(p=>tax(4151,p)),[0,1,1,2,4999999,5000000,5000000]);
  for (const id of [13190,2347,8007,3008,3014,379,558,3853]) assert.equal(tax(id, 5000),0);
  assert.equal(tax(4151,null),null);
  assert.equal(enrich({...item,id:13190}).net,null);
});

test('profit uses the intended passive trade direction and after-tax ROI', () => {
  assert.equal(item.fee,14377);
  assert.equal(item.net,3578);
  assert.equal(item.roi.toFixed(2),'0.51');
  assert.equal(enrich({...item,high:700901}).net,-14018);
  assert.equal(enrich({...item,low:null}).net,null);
  assert.equal(enrich({...item,high:null}).roi,null);
});

test('budget and buy limits cap a flip independently', () => {
  assert.equal(parseBudget('5m'),5000000);
  assert.equal(parseBudget('1.5 B'),1500000000);
  assert.equal(parseBudget(' 15,000 '),15000);
  assert.equal(parseBudget(''),null);
  assert.ok(Number.isNaN(parseBudget('0')));
  assert.ok(Number.isNaN(parseBudget('-5k')));
  assert.equal(maxQuantity(item,5000000),7);
  assert.equal(maxQuantity(item,100000000),70);
  assert.equal(maxQuantity(item,null),70);
  assert.equal(maxQuantity(item,500),0);
  assert.equal(maxQuantity({...item,limit:null},null),null);
});

test('active preset uses both timestamps, reported hourly volume and net returns', () => {
  const stale=enrich({...item,lowTime:50}), quiet={...item,volume:249}, bulk={...item,volume:10000};
  const items=[stale,quiet,item,bulk,enrich({...item,high:null}),enrich({...item,high:700902})];
  assert.deepEqual(filterItems(items,params,1000),[bulk,item]);
  assert.deepEqual(filterItems(items,{...params,preset:'bulk'},1000),[bulk]);
  assert.equal(filterItems(items,{...params,preset:'all'},1000).length,items.length);
});

test('Free to play keeps every preset scoped without changing the saved account filter', () => {
  const free = {...item, id:379, name:'Lobster', members:false, volume:15000};
  const items = [free, item, {...item, members:undefined}];
  const filters = {members:'members'};
  for (const preset of ['active','bulk','all']) {
    assert.deepEqual(filterItems(items,{...params,filters,preset,fixedAccount:'free'},1000),[free]);
  }
  assert.deepEqual(filterItems(items,{...params,filters},1000),[item]);
  assert.deepEqual(filterItems(items,{...params,fixedAccount:'free',query:'whip'},1000),[]);
  assert.deepEqual(filterItems(items,{...params,fixedAccount:'free',filters:{roi:5}},1000),[]);
});

test('the account type filter excludes free and unclassified items across presets', () => {
  const member = {...item,volume:15000};
  const free = {...member,id:379,name:'Lobster',members:false};
  const items = [member,free,{...member,id:12,members:undefined}];
  const options = {...params,filters:{members:'members'}};
  for (const preset of ['active','bulk','all']) {
    assert.deepEqual(filterItems(items,{...options,preset},1000),[member]);
  }
  assert.deepEqual(filterItems(items,{...options,query:'lobster'},1000),[]);
  assert.deepEqual(filterItems(items,{...options,budget:100},1000),[]);
  assert.deepEqual(filterItems(items,{...params,filters:{members:'free'}},1000),[free]);
});

test('filters combine favourites, search, membership and profit with the budget', () => {
  const options={...params, query:'WHIP', favourites:new Set([item.id]), budget:5000000,
    filters:{members:'members',net:1000,roi:'0.4',age:'5',total:25046,volume:280}};
  assert.deepEqual(filterItems([item],options,1000),[item]);
  assert.deepEqual(filterItems([item],{...options,budget:4500000},1000),[]);
  assert.deepEqual(filterItems([item],{...options,favourites:new Set()},1000),[]);
  assert.deepEqual(filterItems([item],{...options,filters:{members:'free'}},1000),[]);
  const unpriced=enrich({...item,id:10,high:null});
  assert.deepEqual(filterItems([unpriced,item],{...params,preset:'all',ascending:true},1000),[item,unpriced]);
});

test('chart grouping preserves fractional prices, side weighting and missing data', () => {
  const rows=[
    {timestamp:0,avgLowPrice:22.5,lowPriceVolume:1,avgHighPrice:null,highPriceVolume:0},
    {timestamp:300,avgLowPrice:24.5,lowPriceVolume:3,avgHighPrice:null,highPriceVolume:0}
  ];
  assert.deepEqual(groupPoints(rows,3),[{time:0,low:24,high:null,volume:4}]);
});

test('quiet time is not compressed into an apparent continuous series', () => {
  const samples = [0,300,1200].map(timestamp=>({timestamp,avgLowPrice:22,lowPriceVolume:1}));
  const points = groupPoints(samples,300,'6h',21600);
  assert.equal(points.length,72);
  assert.equal(points[2].low,null);
  assert.equal(points[4].time,1200);
  assert.equal(points.at(-1).volume,0);
});
