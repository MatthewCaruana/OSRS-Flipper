// Combine adjacent buckets on narrow plots, preserving volume-weighted
// prices for each trade side. A missing side stays missing.
export function groupPoints(rows, width, range, fetched) {
  if (!rows.length) return [];
  // The Wiki omits intervals without trades. Keep their place on the time
  // axis, including quiet periods at the beginning and end of a chart.
  const duration = { '6h':21600, '24h':86400, '7d':604800, '30d':2592000,
    '6m':183*86400, '1y':365*86400 }[range];
  const maxBins = Math.max(1, Math.floor(width / 3));
  const gaps = rows.slice(1).map((r,i)=>r.timestamp-rows[i].timestamp).filter(t=>t>0);
  const step = Math.min(...gaps, duration ? duration / 72 : Infinity);
  const unit = Number.isFinite(step) ? Math.max(1,Math.floor(step)) : 1;
  const first = rows[0].timestamp;
  const last = rows.at(-1).timestamp;
  const end = duration ? Math.max(last, Math.floor(fetched / unit) * unit - unit) : last;
  const start = duration ? Math.min(first, end - duration + unit) : first;
  const bin = Math.max(1,Math.ceil((end-start+unit) / (maxBins*unit))) * unit;
  const groups = Array.from({length:Math.floor((end-start)/bin)+1},()=>[]);
  for (const row of rows) groups[Math.floor((row.timestamp-start)/bin)].push(row);
  return groups.map((group, index) => {
    const point = {time: start + bin*index, volume:0};
    for (const side of ['low','high']) {
      const field = side==='low'?'avgLowPrice':'avgHighPrice';
      let sum=0, weight=0;
      for (const row of group) {
        const v = row[side+'PriceVolume'] || 0;
        point.volume += v;
        if (row[field] != null) {
          sum += row[field]*(v||1);
          weight += v||1;
        }
      }
      point[side] = weight ? sum/weight : null;
    }
    return point;
  });
}

let observer;
const number = new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
function axis(n,step) {
  const scale = n>=1e9?1e9:n>=1e6?1e6:n>=1e4?1000:1;
  const decimals = Math.min(5,Math.max(0, Math.ceil(Math.log10(scale/step))+1));
  return Number((n/scale).toFixed(decimals))+({1:'',1000:'k',1000000:'m',1000000000:'b'}[scale]);
}
export function drawChart(host, body, range) {
  observer?.disconnect();
  if (!body.data.some(p=>p.avgLowPrice!=null || p.avgHighPrice!=null)) {
    host.innerHTML='<div class="blank">No trades in this period</div>';
    return;
  }
  function draw() {
    if (!host.isConnected || !host.offsetWidth || host.dataset.chart!==key) return;
    const w=host.clientWidth, h=host.clientHeight;
    const right=w-55, bottom=h-56, left=5;
    const points=groupPoints(body.data, right-left, range, body.fetched);
    const values=points.flatMap(p=>[p.low,p.high]).filter(v=>v!=null);
    const hi=Math.max(...values), lo=Math.min(...values);
    const margin=(hi-lo)*0.1 || 1;
    const min=Math.max(0,lo-margin), max=hi+margin, step=(max-min)/4;
    const round=n=>+n.toFixed(2);
    const x=i=>round(left+(right-left)*i/Math.max(1,points.length-1));
    const y=n=>round(8+(bottom-8)*(max-n)/(max-min));
    const maxVol=Math.max(...points.map(p=>p.volume),1);
    const formatDate=(time,full=false) => new Date(time*1000).toLocaleString('en-GB',
      full?{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}:
        range.endsWith('h')?{hour:'2-digit',minute:'2-digit'}:{month:'short',day:'numeric'});
    const colors={high:'#40e2ae',low:'#9b91ff'};
    let svg='';
    for (let j=0;j<=4;j++) {
      const value=min+step*j;
      svg+=`<path d="M${left} ${y(value)}H${right}" stroke="#303844" stroke-dasharray="3 4"/><text x="${w-1}" text-anchor="end" y="${y(value)+4}">${axis(value,step)}</text>`;
    }
    for (let j=0;j<5;j++) {
      const i=Math.round((points.length-1)*j/4);
      svg+=`<text x="${x(i)}" y="${h-3}" text-anchor="${j===0?'start':j===4?'end':'middle'}">${formatDate(points[i].time)}</text>`;
    }
    const barWidth=Math.max(1,Math.min(8,(right-left)/points.length*0.69));
    points.forEach((p,i)=>{
      const height=p.volume?Math.max(1,28*p.volume/maxVol):0;
      svg+=`<rect x="${x(i)-barWidth/2}" y="${h-21-height}" width="${barWidth}" height="${height}" rx="0.6" fill="#43505f"/>`;
    });
    for (const side of ['high','low']) {
      const color=colors[side];
      svg+=`<defs><linearGradient id="${side}Fill" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${color}" stop-opacity="0.17"/><stop offset="1" stop-color="${color}" stop-opacity="0.01"/></linearGradient></defs>`;
      let line='',start, end;
      function flush() {
        if (!line) return;
        svg+=`<path d="${line}L${x(end)} ${bottom}H${x(start)}Z" fill="url(#${side}Fill)"/>
          <path d="${line}" stroke="${color}" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
        if (start===end || end===points.length-1) svg+=`<circle cx="${x(end)}" cy="${y(points[end][side])}" r="2.6" fill="${color}"/>`;
        line='';
      }
      points.forEach((p,i)=>{
        if (p[side]==null) {flush();return;}
        if (!line) start=i;
        end=i;
        line+=(line?'L':'M')+x(i)+' '+y(p[side]);
      });
      flush();
    }
    host.innerHTML=`<svg width="${w}" height="${h}" role="img" aria-label="Average sell and buy prices with traded volume over ${range}">${svg}<path id="cross" stroke="#8591a5" stroke-dasharray="3 3"/></svg><div class="tip" hidden></div>${body.stale?'<small class="cached">Cached</small>':''}`;
    const tip=host.querySelector('.tip'), cross=host.querySelector('#cross');
    host.onpointermove=e=>{
      const idx=Math.max(0,Math.min(points.length-1,Math.round((e.clientX-host.getBoundingClientRect().left-left)/(right-left)*(points.length-1))));
      const p=points[idx];
      cross.setAttribute('d',`M${x(idx)} 0V${h-21}`);
      tip.hidden=false;
      tip.style.left=(x(idx)>w/2?4:w-158)+'px';
      tip.innerHTML=`<strong>${formatDate(p.time,true)}</strong><div class="high">Sell <b>${p.high==null?'—':number.format(p.high)}</b></div>
        <div class="low">Buy <b>${p.low==null?'—':number.format(p.low)}</b></div><div>Volume <b>${number.format(p.volume)}</b></div>`;
    };
    host.onpointerleave=()=>{tip.hidden=true;cross.removeAttribute('d');};
  }
  const key=host.dataset.chart=String(performance.now());
  observer=new ResizeObserver(draw);
  observer.observe(host);
}
