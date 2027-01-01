import {enrich, maxQuantity, filterItems, parseBudget, scoreFlip, worlds} from './market.js';
import {drawChart} from './chart.js';

const $ = id => document.getElementById(id);
const paths = {
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c5 5.5 5 14.5 0 20-5-5.5-5-14.5 0-20Z',
  skull:'M7 17a4 4 0 0 1-4-4v-2a9 9 0 1 1 18 0v2a4 4 0 0 1-4 4v4H7v-4Zm3 1v3m4-3v3M10 11a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0Zm7 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0ZM12 14v1',
  sparkles:'M10 3c1.3 6.7 2.3 7.7 9 9-6.7 1.3-7.7 2.3-9 9-1.3-6.7-2.3-7.7-9-9 6.7-1.3 7.7-2.3 9-9ZM19 2v5m-2.5-2.5h5M20 17v4m-2-2h4',
  shield: 'M12 2 3.5 5.5V11c0 5 3.3 8.6 8.5 11 5.2-2.4 8.5-6 8.5-11V5.5L12 2Z',
  scan: 'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M7 14l3-4 3 3 4-5',
  star: 'm12 2 3.1 6.4 7 1-5.1 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-5 7-1z',
  history: 'M3 11a9 9 0 1 1 2 7M3 4v7h6m3-4v5l3 2',
  refresh: 'M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5m5 6a9 9 0 0 1-15 5l-3-3m0 5v-5h5',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4.5 2.6C12.5 12.2 12 13 12 14m0 3h.01',
  coins:'M15 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0M9 6v4m-1 7a7 7 0 1 0 10-10m-3 7 2 2',
  down:'m6 9 6 6 6-6', prev:'m15 6-6 6 6 6', next:'m9 6 6 6-6 6',
  sliders:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h3m4 0h11M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m-7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5',
  calculator:'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m2 5h8M8 11h.1m3.9 0h.1m3.9 0h.1M8 15h.1m3.9 0h.1m3.9 0v3M8 18h.1m3.9 0h.1',
  reset:'M3 4v6h6M3 10a9 9 0 1 1 2 8', database:'M21 6c0 5.3-18 5.3-18 0s18-5.3 18 0v12c0 5.3-18 5.3-18 0V6m18 6c0 5.3-18 5.3-18 0',
  external:'M14 3h7v7m0-7L11 13m-2-8H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  close:'m6 6 12 12M6 18 18 6', arrow:'M12 4v16m-6-6 6 6 6-6', crown:'M3 6l5 5 4-7 4 7 5-5-2 11H5zM6 20h12',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2'
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" class="i ${name==='search'?'magnifier':name}"><path d="${paths[name]}"/></svg>`;
document.querySelectorAll('[data-icon]').forEach(i => i.outerHTML = icon(i.dataset.icon));
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const now = () => Math.floor(Date.now()/1000);
const nf = new Intl.NumberFormat('en-US', {maximumFractionDigits:2});
const compact = new Intl.NumberFormat('en-US', {notation:'compact', maximumFractionDigits:1});
const fmt = n => n == null ? '—' : nf.format(n);
const short = n => n >= 10000 ? compact.format(n) : fmt(n);
const sign = n => (n > 0 ? '+' : '') + fmt(n);
const color = n => n > 0 ? 'gain' : n < 0 ? 'loss' : '';
const percent = n => n == null ? '—' : n.toFixed(2) + '%';
const date = t => t ? new Date(t * 1000).toLocaleString('en-GB',{day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', second:'2-digit'}) : 'Waiting';
const age = t => {
  if (!t) return 'No trades';
  const s = Math.max(0, now() - t);
  return (s < 60 ? s+'s' : s < 3600 ? Math.floor(s/60)+'m' : s < 86400 ? Math.floor(s/3600)+'h' : Math.floor(s/86400)+'d')+' ago';
};
const get = (key, fallback) => {
  try {return JSON.parse(localStorage.getItem('flipper.'+key)) ?? fallback;} catch {return fallback;}
};
const save = (key,value) => localStorage.setItem('flipper.'+key,JSON.stringify(value));
const favourites = new Set(get('stars', []));
let world = get('world','regular') === 'hardcore' ? 'hardcore' : 'regular';
let session = new AbortController(), connectionHint = '';
const state = {query:'', preset:'active', budget:get('budget',null), filters:get('filters',{}), sort:'net', ascending:false};
let items = [], byId = new Map(), feeds, stats, offline = false, page = 1, tab, selected;
let range = '24h', lastChart, historyFeed = 'latest', cursors = [null], historyToken = 0;
let expanded = false, autoQuantity = true, searchTimer, inspecting = false;
const pageSize = 10;
const mobile = matchMedia('(max-width: 1060px)');
const columns = [
  ['name','Item'], ['low','Buy price','Last instant sell in GP'], ['high','Sell price','Last instant buy in GP'],
  ['net','Net profit','GP per item after tax'], ['roi','ROI','Return on investment after tax'],
  ['volume','Vol. 1h','Total traded in last reported hour'], ['limit','Limit','Four-hour buy limit']
];
const suggestionColumns = [...columns.slice(0,4),
  ['confidence','Confidence','Strength of historical evidence out of 100'], columns[4],
  ['consistency','Profitable','Profitable intervals out of those with trades on both sides']
];
let suggestionData, suggestionError, loadingSuggestions = false;
const suggested = new Map();
const suggestionOrder = {sort:'rank', ascending:false};
const sortOrder = () => tab==='suggested' ? suggestionOrder : state;

class MarketSetupError extends Error {}

async function marketData(endpoint,params={},timeout=8000) {
  const requested = world;
  const query = new URLSearchParams({world:requested,...params});
  const signal = AbortSignal.any([session.signal,AbortSignal.timeout(timeout)]);
  const response = await fetch('/api/'+endpoint+'?'+query,{signal});
  // Static hosts can return either a 404 or the HTML page for unknown API routes.
  if (endpoint==='market' && (response.status===404 ||
      (response.ok && response.headers.get('Content-Type')?.startsWith('text/html')))) {
    throw new MarketSetupError('This site did not return market data at /api/market. Open OSRSFlipper from its Node web service.');
  }
  if (!response.ok) throw new Error('Market request failed');
  // Never display an unlabelled response from a pre-selector server as Hardcore.
  if ((response.headers.get('X-OSRS-World') ?? 'regular') !== requested) {
    throw new MarketSetupError('Restart OSRSFlipper to enable Hardcore Worlds. You can still use Regular Worlds.');
  }
  return response.json();
}

function showWorld() {
  const rules = worlds[world];
  for (const b of $('worlds').querySelectorAll('button')) {
    b.setAttribute('aria-pressed',b.dataset.world===world);
  }
  $('wiki-market').href = 'https://prices.runescape.wiki/'+rules.slug+'/';
  $('ranking-window').textContent = `We check up to ${rules.hours} hours of recorded history for ${rules.label}. An item needs trades on both sides in at least three ${rules.interval} intervals. Its average prices must leave a profit after tax in more than half of those intervals.`;
  $('ranking-age').textContent = 'The latest prices must still leave a profit. ' + (world==='hardcore' ?
    'Both trades must be within one hour and the last two-sided interval must have ended within two hours. Quotes over 15 minutes old lose up to half their confidence.' :
    'Both trades and the end of the last interval with both sides must be within 15 minutes.');
  $('batch-share').textContent = `${100/rules.batchDivisor}% of typical ${rules.interval} volume`;
}

function switchWorld(next) {
  if (world===next || !Object.hasOwn(worlds,next)) return;
  session.abort();
  session = new AbortController();
  world = next;
  save('world',world);
  showWorld();
  refreshing = loadingSuggestions = offline = false;
  connectionHint = '';
  suggestionData = suggestionError = feeds = stats = lastChart = undefined;
  suggested.clear();
  items = [];
  byId.clear();
  page = 1;
  cursors = [null];
  historyToken++;
  inspecting = expanded = false;
  autoQuantity = true;
  if (tab==='suggested') choose(undefined);
  $('lookup').value = '';
  for (const id of ['names','archive-since','totals','records','feed-status','chart']) $(id).replaceChildren();
  $('chart').dataset.chart = '';
  $('older').disabled = $('newer').disabled = true;
  render();
  status();
  sync();
}

function bestPicks() {
  suggestionOrder.sort = 'rank';
  suggestionOrder.ascending = false;
  page = 1;
  choose(undefined);
}

async function loadSuggestions() {
  if (tab!=='suggested' || !feeds || offline || loadingSuggestions) return;
  if (suggestionData && suggestionData.bucket===feeds[worlds[world].feed].bucket) return;
  const active = session;
  loadingSuggestions = true;
  suggestionError = null;
  try {
    const data = await marketData('suggestions');
    if (active===session) suggestionData = data;
  } catch {
    if (active===session) suggestionError = 'Could not load price history.';
  } finally {
    if (active===session) {
      loadingSuggestions = false;
      if (suggestionError) suggestionData = null;
      if (tab==='suggested') render(true);
    }
  }
}

function picture(i) {
  const name = encodeURIComponent((i.icon || i.name+'.png').replaceAll(' ','_'));
  return `<img class="sprite" alt="" referrerpolicy="no-referrer" data-id="${i.id}" src="https://oldschool.runescape.wiki/images/${name}">`;
}
document.addEventListener('error', e => {
  const img = e.target;
  if (!img.classList?.contains('sprite')) return;
  if (img.src.startsWith('https://oldschool.')) img.src = 'https://static.runelite.net/cache/item/icon/'+img.dataset.id+'.png';
  else img.replaceWith('◇');
}, true);

function star(i) {
  const marked = favourites.has(i.id);
  return `<button class="icon mark" data-star="${i.id}" aria-pressed="${marked}" aria-label="Favourite ${esc(i.name)}" title="${marked?'Remove from favourites':'Add to favourites'}">${icon('star')}</button>`;
}

function choose(id, show = false) {
  if (id !== selected) {
    selected = id;
    inspecting = false;
    autoQuantity = true;
    cursors = [null];
  }
  if (show) expanded = true;
}

const titles = {scanner:'Market scanner', f2p:'Free to play', suggested:'Suggested Items', favourites:'Favourites', history:'Market history'};
function view() {
  const route = location.hash.slice(1);
  tab = Object.hasOwn(titles, route) ? route : 'scanner';
  state.fixedAccount = tab==='f2p' ? 'free' : undefined;
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === '#'+tab) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  $('title').textContent = titles[tab];
  document.title = $('title').textContent+' · OSRSFlipper';
  $('tools').hidden = $('scanner').hidden = $('matches').hidden = tab === 'history';
  $('archive').hidden = tab !== 'history';
  $('presets').hidden = tab === 'suggested';
  $('suggestion-tools').hidden = tab !== 'suggested';
  if (tab==='suggested') {
    bestPicks();
    loadSuggestions();
  }
  state.preset = tab === 'scanner' || state.fixedAccount ? 'active' : 'all';
  state.query = $('query').value = '';
  page = 1;
  expanded = false;
  inspecting = false;
  cursors = [null];
  render();
}
function render(keepSelection = false) {
  $('fav-count').textContent = favourites.size;
  $('fav-count').hidden = !favourites.size;
  $('budget-value').textContent = state.budget ? fmt(state.budget)+' GP' : 'Any budget';
  $('budget').classList.toggle('set', !!state.budget);
  const count = Object.entries(state.filters).filter(([key,value]) =>
    value && !(state.fixedAccount && key === 'members')).length;
  $('filter-count').hidden = !count;
  $('filter-count').textContent = count;
  if (tab === 'history') {
    $('outside').hidden = true;
    if (items.length && !byId.has(selected)) choose(byId.has(4151) ? 4151 : items[0]?.id);
    renderHistory();
  } else {
    renderTable(keepSelection);
  }
  renderDetails();
}

function renderTable(keepSelection) {
  $('presets').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed', b.dataset.mode===state.preset));
  const time = now();
  const ranking = tab==='suggested';
  const order = sortOrder();
  if (ranking) {
    $('best-picks').setAttribute('aria-pressed', order.sort==='rank');
    suggested.clear();
    if (suggestionData && !offline) {
      for (const item of items) {
        const score = scoreFlip(item,suggestionData,state.budget,time);
        if (score) suggested.set(item.id,{...item,...score});
      }
    }
    // Close the mobile panel if its item expires instead of switching items mid-calculation.
    if (!suggested.has(selected)) expanded = false;
  }
  const matches = filterItems(ranking ? [...suggested.values()] : items,
    {...state, sort:order.sort, ascending:order.ascending, favourites:tab==='favourites'?favourites:null}, time);
  $('matches').textContent = fmt(matches.length)+' '+(matches.length===1?'item':'items');
  const pages = Math.ceil(matches.length/pageSize);
  page = Math.max(1, Math.min(page,pages));
  const start = (page-1)*pageSize;
  const rows = matches.slice(start, start+pageSize);
  const preserve = ((keepSelection && inspecting) || (expanded && mobile.matches)) &&
    (ranking ? suggested : byId).has(selected);
  const outside = !rows.some(i=>i.id===selected);
  if (items.length && outside && !preserve) choose(rows[0]?.id);
  $('outside').hidden = !(outside && preserve && selected);
  $('columns').innerHTML = (ranking ? suggestionColumns : columns).map(([id,text,title]) => {
    const active = id === order.sort;
    return `<th aria-sort="${active ? order.ascending?'ascending':'descending':'none'}"><button data-sort="${id}" title="${title || 'Sort by item'}">${text}${active?icon('arrow'):''}</button></th>`;
  }).join('');
  $('results').innerHTML = rows.map(i=>`
    <tr data-id="${i.id}" class="${i.id===selected?'selected':''}">
      <td><div class="namecell">${star(i)}<button class="item-button" title="${esc(i.name)}">${picture(i)}<span>${esc(i.name)}</span></button></div></td>
      <td title="${date(i.lowTime)}">${fmt(i.low)}</td>
      <td title="${date(i.highTime)}">${fmt(i.high)}</td>
      <td class="net ${color(i.net)}">${sign(i.net)}</td>
      ${ranking ? `<td><span class="score" title="Confidence ${i.confidence} out of 100"><span class="meter" aria-hidden="true" style="--score:${i.confidence}%"></span>${i.confidence}<small>/100</small></span></td>` : ''}
      <td><span class="return ${color(i.roi)}">${percent(i.roi)}</span></td>
      ${ranking ? `<td>${i.history.wins} / ${i.history.samples}</td>` :
        `<td title="${fmt(i.volume)} traded in 1h · ${fmt(i.vol5)} in 5m">${short(i.volume)}</td>
        <td>${fmt(i.limit)}</td>`}
    </tr>`).join('');
  $('empty').hidden = !!rows.length;
  if (!rows.length) {
    const loading = !items.length || !feeds?.latest.fetched;
    const none = tab==='favourites' && !favourites.size;
    $('empty').innerHTML = loading ? (offline || feeds?.latest.error || feeds?.mapping.error ?
      'Waiting for market data. Retrying automatically.' : 'Loading the Grand Exchange…') :
      ranking ? emptySuggestions() :
      none ? `${icon('star')}<h2>No favourites yet</h2><p>Star an item in the scanner to follow it here.</p><a class="control" href="#scanner">Open scanner</a>` :
      `${icon('search')}<h2>No matching items</h2><p>Try a different search or include all items.</p><button id="show-all" class="control">Clear filters and show all</button>`;
  }
  const numbers = [];
  for (let n=1;n<=pages;n++) {
    if (n===1 || n===pages || Math.abs(n-page)<=1 || (page<=2 && n<=3) || (page>=pages-1 && n>=pages-2)) {
      numbers.push(`<button data-page="${n}" ${n===page?'aria-current="page"':''}>${n}</button>`);
    } else if (numbers.at(-1)!=='<span>…</span>') numbers.push('<span>…</span>');
  }
  $('pagination').hidden = !rows.length;
  $('pagination').innerHTML = `<span>${fmt(start+1)}–${fmt(start+rows.length)} of ${fmt(matches.length)}</span>
    <div><button data-page="${page-1}" aria-label="Previous page" ${page<=1?'disabled':''}>${icon('prev')}</button>
    ${numbers.join('')}<button data-page="${page+1}" aria-label="Next page" ${page>=pages?'disabled':''}>${icon('next')}</button></div>`;
}

function emptySuggestions() {
  if (offline) return 'Waiting for the market server to reconnect…';
  if (suggestionError) return `<p>${suggestionError}</p><button class="control" id="retry-suggestions">Retry</button>`;
  if (!suggestionData) return 'Checking price history…';
  if (suggestionData.intervals<3) return `${icon('clock')}<h2>Building price history</h2>
    <p>Recorded ${suggestionData.intervals} of the first 3 ${worlds[world].interval} intervals for ${worlds[world].label}. Suggestions appear automatically as trades come in.</p>`;
  if (suggested.size || state.budget) return `${icon('search')}<h2>No matching suggestions</h2>
    <p>Try a different search, budget or filter.</p><button class="control" id="show-all">Clear search, budget and filters</button>`;
  return `${icon('clock')}<h2>No qualifying flips right now</h2>
    <p>Waiting for recent trades with a consistent profit after tax.</p>`;
}

function renderDetails() {
  const i = byId.get(selected);
  $('details').hidden = !i;
  document.body.classList.toggle('open',!!i && expanded && mobile.matches);
  if (!i) { lastChart = null; return; }
  $('item-heading').innerHTML = `<div class="portrait">${picture(i)}</div><div class="identity"><h2>${esc(i.name)}</h2>
    <div>${i.members?icon('crown')+'Members':'Free to play'}<span>·</span>ID ${i.id}</div></div>
    ${star(i)}<a class="icon" aria-label="View on OSRS Wiki" title="View on OSRS Wiki" href="https://prices.runescape.wiki/${worlds[world].slug}/item/${i.id}" target="_blank" rel="noopener">${icon('external')}</a>
    <button class="icon" id="close-details" aria-label="Close details">${icon('close')}</button>`;
  const pick = tab==='suggested' && suggested.get(i.id);
  $('reason').hidden = !pick;
  if (pick) {
    const {confidence,history,profit,quantity} = pick;
    $('reason').innerHTML = `<strong>${icon('sparkles')} Confidence ${confidence}/100</strong>
      <p>Profitable in ${history.wins} of ${history.samples} ${worlds[world].interval} intervals. Median net profit ${sign(history.margin)} gp per item.</p>
      <p>Estimated batch profit • ${sign(profit)} gp for ${fmt(quantity)} ${quantity===1?'item':'items'}</p>`;
  }
  $('prices').innerHTML = ['low','high'].map((key,j)=>`<div><span class="${key}">${j?'Sell':'Buy'} price</span>
    <strong>${fmt(i[key])} <small>gp</small></strong><time title="${date(i[key+'Time'])}" data-time="${i[key+'Time']||0}">${age(i[key+'Time'])}</time></div>`).join('');
  $('ranges').innerHTML = ['6h','24h','7d','30d','6m','1y'].map(r=>
    `<button data-range="${r}" aria-pressed="${r===range}">${r.toUpperCase()}</button>`).join('');
  $('summary').innerHTML = `<div>GE tax<b>${fmt(i.fee)} gp</b></div><div>Net profit<b class="${color(i.net)}">${sign(i.net)} gp</b></div><div>ROI<b class="${color(i.net)}">${percent(i.roi)}</b></div>`;
  $('volume').innerHTML = `<span>Volume</span><span title="From ${date(feeds['5m'].bucket)}">5m <b>${fmt(i.vol5)}</b></span><span title="From ${date(feeds['1h'].bucket)}">1h <b>${fmt(i.volume)}</b></span>`;
  const cap = maxQuantity(i,state.budget);
  $('quantity').max = cap ?? 2147483647;
  if (autoQuantity) $('quantity').value = cap ?? 1;
  else if (Number($('quantity').value)>cap && cap!=null) $('quantity').value = cap;
  calculate();
  if (!mobile.matches || expanded) chart();
}

function calculate() {
  const i = byId.get(selected);
  if (!i) return;
  const cap = maxQuantity(i,state.budget);
  const q = Number($('quantity').value);
  const ok = i.net!=null && Number.isInteger(q) && q>0 && q<=Number($('quantity').max);
  $('quantity').disabled = cap === 0;
  $('max').disabled = cap==null || !cap;
  $('minus').disabled = q<=1;
  $('plus').disabled = q>=Number($('quantity').max);
  if (i.id===13190) {
    $('calculation').innerHTML = '<p class="notice">Bonds require a conversion fee of 10% of the GE guide price before resale. The Wiki trade feed does not include that guide price, so profit is unavailable.</p>';
    return;
  }
  const total = ok ? i.net*q : null;
  $('calculation').innerHTML = `<div>Buy limit <span>${i.limit?fmt(i.limit)+' / 4h':'Unknown'}</span></div>
    <div>Investment <span>${ok?fmt(i.low*q)+' gp':'—'}</span></div>
    <div class="total">Potential profit <strong class="${color(total)}">${ok?sign(total)+' gp':'—'}</strong></div>`;
}

async function chart(force=false) {
  const key = world+':'+selected+':'+range;
  if (!force && lastChart?.key===key && Date.now()-lastChart.time < 300000) return;
  const request = lastChart = {key, time:Date.now()};
  $('chart').dataset.chart = '';
  $('chart').innerHTML = '<div class="blank">Loading price history…</div>';
  try {
    const body = await marketData('chart',{id:selected,range},23000);
    if (lastChart===request) drawChart($('chart'),body,range);
  } catch {
    if (lastChart===request) $('chart').innerHTML = '<div class="blank">Price history unavailable<button class="control" id="retry">Retry</button></div>';
  }
}
async function renderHistory() {
  const request = ++historyToken;
  const i = byId.get(selected);
  if (!i || !stats?.length) {
    $('records').innerHTML = '<div class="blank">Waiting for the first collection…</div>';
    return;
  }
  $('archive-since').textContent = 'Since '+date(Math.min(...stats.map(s=>s.first)));
  $('totals').innerHTML = [['latest','Quote changes'],['5m','5-minute records'],['1h','Hourly records']].map(([key,title])=>
    `<div>${title}<b>${fmt(stats.find(s=>s.source===key)?.records)}</b></div>`).join('');
  if (document.activeElement!==$('lookup')) $('lookup').value = i.name;
  if (!$('names').children.length) $('names').innerHTML = items.map(i=>`<option value="${esc(i.name)}"></option>`).join('');
  $('periods').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed', b.dataset.feed===historyFeed));
  const before = cursors.at(-1);
  $('older').disabled = $('newer').disabled = true;
  try {
    const params = {id:selected,source:historyFeed};
    if (before) params.before = before;
    const {rows,more} = await marketData('history',params);
    if (request!==historyToken) return;
    const quotes = historyFeed==='latest';
    $('records').innerHTML = `<div class="record-label"><button id="review">${picture(i)}${esc(i.name)} ${icon('next')}</button><small>${quotes?'Changed quotes':'Interval averages'} · Local time</small></div>
      <div class="scroll"><table><thead><tr><th>${quotes?'Collected':'Interval start'}</th><th>Buy (gp)</th><th>Sell (gp)</th>
      <th>${quotes?'Buy trade':'Buy volume'}</th><th>${quotes?'Sell trade':'Sell volume'}</th></tr></thead><tbody>
      ${rows.map(r=>`<tr><td>${date(r.time)}</td><td>${fmt(r.low)}</td><td>${fmt(r.high)}</td><td>${quotes?r.lowTime?date(r.lowTime):'—':fmt(r.lowVolume)}</td><td>${quotes?r.highTime?date(r.highTime):'—':fmt(r.highVolume)}</td></tr>`).join('')}
      </tbody></table></div>${rows.length?'':'<div class="blank">No observations for this item yet.</div>'}`;
    $('newer').disabled = cursors.length===1;
    $('older').disabled = !more;
    $('older').dataset.before = rows.at(-1)?.time;
  } catch {
    if (request===historyToken) $('records').innerHTML = '<div class="blank">Price history unavailable. Reconnecting…</div>';
  }
}

function status() {
  const time = now();
  const elapsed = time - (feeds?.latest.fetched || 0);
  const stale = offline || feeds && Object.values(feeds).some(f=>f.error) || feeds?.latest.fetched && elapsed>120;
  const ready = feeds && Object.values(feeds).every(f=>f.fetched);
  $('live').className = stale?'stale':ready?'':'wait';
  $('live').textContent = offline?'Offline':stale?'Delayed':ready?'Live':'Syncing';
  const seconds = (feeds?.latest.next || 0) - time;
  $('countdown').textContent = offline?'Reconnecting':seconds>0?'Refresh in '+seconds+'s':'Refreshing';
  $('warning').hidden = !stale;
  $('warning').textContent = connectionHint ||
    (offline?'Cannot reach the market server. ':'Market updates delayed. ')+
    (feeds?.latest.fetched?'Last price sync '+date(feeds.latest.fetched)+'. ':'')+'Retrying automatically.';
  $('saved').textContent = stats?.length ? 'Price history · '+fmt(stats.reduce((n,r)=>n+r.records,0))+' records' : 'Waiting for first collection';
  if (feeds) $('feed-status').innerHTML = Object.entries(feeds).map(([key,f])=>
    `<div><b>${key}</b><span>${f.error?esc(f.error)+' · ':''}${f.bucket?'Interval from '+date(f.bucket):'Synced '+date(f.fetched)}</span></div>`).join('');
  document.querySelectorAll('time[data-time]').forEach(t=> {
    t.textContent = age(+t.dataset.time);
    t.classList.toggle('old',time-t.dataset.time>900);
  });
}

let refreshing = false, nextLocal = 0;
async function sync() {
  if (refreshing) return;
  const active = session;
  refreshing = true;
  try {
    const data = await marketData('market');
    if (active!==session) return;
    items = data.items.map(enrich);
    byId = new Map(items.map(i=>[i.id,i]));
    feeds = data.feeds;
    stats = data.stats;
    offline = false;
    connectionHint = '';
    const due = Math.min(...Object.values(feeds).map(f=>f.next));
    nextLocal = Math.max(now()+3,Math.min(now()+62,due+2));
  } catch (error) {
    if (active!==session) return;
    connectionHint = error instanceof MarketSetupError ? error.message : '';
    offline = true;
    nextLocal = now()+(connectionHint?60:10);
  } finally {if (active===session) refreshing = false;}
  loadSuggestions();
  render(true);
  status();
}

function setBudget(value) {
  state.budget = value;
  save('budget',value);
  budgetMenu(false);
  autoQuantity = true;
  page = 1;
  render();
}
function budgetMenu(open) {
  $('budget-form').hidden = !open;
  $('budget').setAttribute('aria-expanded',open);
  if (open) {
    $('amount').value = state.budget || '';
    $('amount').setCustomValidity('');
    $('amount').focus();
  }
}
function saveFilters(values) {
  // Free to play preserves the scanner's saved account preference.
  if (state.fixedAccount && state.filters.members) values.members = state.filters.members;
  state.filters = values;
  save('filters',values);
}
function setFilters(values) {
  saveFilters(values);
  $('filter-dialog').close();
  page = 1;
  render();
}

$('filter-form').onsubmit = e => {
  e.preventDefault();
  setFilters(Object.fromEntries(new FormData(e.target)));
};
$('budget-form').onsubmit = e => {
  e.preventDefault();
  const amount = parseBudget($('amount').value);
  if (Number.isNaN(amount)) {
    $('amount').setCustomValidity('Enter a positive GP amount such as 2.5m');
    $('amount').reportValidity();
  } else setBudget(amount);
};
$('amount').oninput = ()=>$('amount').setCustomValidity('');
$('quantity').onfocus = () => {inspecting=true;};
$('quantity').oninput = () => {autoQuantity=false; calculate();};
$('quantity').onchange = () => {
  $('quantity').value = Math.min(+$('quantity').max, Math.max(1,Math.floor(+$('quantity').value)));
  calculate();
};
$('query').oninput = e => {
  state.query=e.target.value;
  page=1;
  clearTimeout(searchTimer);
  searchTimer=setTimeout(render,220);
};
$('lookup').oninput = e => {
  const text = e.target.value.trim().toLowerCase();
  const match = items.find(i=>i.name.toLowerCase()===text || String(i.id)===text);
  if (match) {choose(match.id);render();}
};
$('lookup').onfocus = ()=>$('lookup').select();
$('lookup').onblur = () => { $('lookup').value = byId.get(selected)?.name || ''; };
document.addEventListener('keydown',e => {
  if (e.key==='Escape') {
    budgetMenu(false);
    if (expanded) {expanded=false;render();}
  }
  if (e.key==='/' && !/INPUT|SELECT/.test(e.target.tagName) && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    $(tab==='history'?'lookup':'query').focus();
  }
});
document.addEventListener('click',e => {
  const el = e.target.closest('button');
  const id = el?.id;
  const d = el?.dataset || {};
  if (!e.target.closest('.budget-wrap')) budgetMenu(false);
  if (el?.closest('#calculator') || d.range) inspecting=true;
  if (id==='unpin') {expanded=false;inspecting=false;render();}
  if (e.target.tagName==='DIALOG') e.target.close();
  if (el?.classList.contains('close')) el.closest('dialog').close();
  if (d.world) switchWorld(d.world);
  if (id==='help') $('info-dialog').showModal();
  if (id==='ranking-help') $('ranking-dialog').showModal();
  if (id==='retry-suggestions') {loadSuggestions();render();}
  if (id==='best-picks') {bestPicks();render();}
  if (id==='budget') budgetMenu($('budget-form').hidden);
  if (id==='budget-clear') setBudget(null);
  if (el?.closest('.quick')) setBudget(parseBudget(el.textContent));
  if (id==='filters') {
    const form = $('filter-form');
    $('filter-note').textContent = tab==='suggested' ? 'These filters narrow the list of qualifying suggestions.' :
      'These filters apply within the selected market preset.';
    form.reset();
    for (const [k,v] of Object.entries(state.filters)) {
      if (k==='positive') form.elements[k].checked = !!v;
      else form.elements[k].value = v;
    }
    form.elements.members.disabled = Boolean(state.fixedAccount);
    if (state.fixedAccount) form.elements.members.value = state.fixedAccount;
    $('filter-dialog').showModal();
  }
  if (id==='clear-filters') setFilters({});
  if (id==='show-all') {
    state.preset = 'all';
    state.query = $('query').value = '';
    saveFilters({});
    setBudget(null);
  }
  if (d.star) {
    const key = Number(d.star);
    if (favourites.has(key)) favourites.delete(key); else favourites.add(key);
    save('stars',[...favourites]);
    if (tab==='favourites' && !favourites.has(key)) expanded=false;
    render(tab!=='favourites');
  } else if (e.target.closest('#results tr') || id==='review') {
    choose(id==='review'?selected:Number(e.target.closest('tr').dataset.id), mobile.matches);
    inspecting=true;
    render();
  }
  if (d.mode) { state.preset=d.mode;page=1;render(); }
  if (d.sort) {
    const order = sortOrder();
    order.ascending = d.sort===order.sort ? !order.ascending : d.sort==='name';
    order.sort=d.sort;
    page=1;
    render();
  }
  if (d.page) {page=+d.page;render();}
  if (d.range) {range=d.range;renderDetails();}
  if (id==='retry') chart(true);
  if (id==='minus' || id==='plus') {
    if (id==='minus') $('quantity').stepDown(); else $('quantity').stepUp();
    autoQuantity=false;
    calculate();
  }
  if (id==='max' || id==='reset-calc') {autoQuantity=true;renderDetails();}
  if (id==='close-details') {expanded=false;render();}
  if (d.feed) {historyFeed=d.feed;cursors=[null];renderHistory();}
  if (id==='older') {cursors.push(+d.before);renderHistory();}
  if (id==='newer') {cursors.pop();renderHistory();}
  if (id==='recording') location.hash='history';
});
window.addEventListener('hashchange',view);
mobile.addEventListener('change',()=>{expanded=false;render();});
document.addEventListener('visibilitychange',()=>{if (!document.hidden && now()>=nextLocal) sync();});
showWorld();
view();
sync();
setInterval(()=>{
  if (document.hidden) return;
  status();
  if (now()>=nextLocal) sync();
},1000);
