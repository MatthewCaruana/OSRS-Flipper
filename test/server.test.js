import assert from 'node:assert/strict';
import {once} from 'node:events';
import {request} from 'node:http';
import test from 'node:test';
import {createMarketServer} from '../lib/server.js';

async function serve(t, externalHost, customDomains) {
  const markets = new Map(['regular','hardcore'].map(world=>[world, {
    archive:{feeds:{},stats:()=>[]},
    collector:{world,status:()=>({})}
  }]));
  const server = createMarketServer(markets,{externalHost,customDomains});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const {port} = server.address();
  return (host,path='/',method='GET') => new Promise((resolve,reject)=>{
    const req = request({hostname:'127.0.0.1',port,path,method,headers:{Host:host}},res=>{
      const chunks = [];
      res.on('data',chunk=>chunks.push(chunk));
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
      res.on('error',reject);
    });
    req.on('error',reject);
    req.end();
  });
}

test('local runs reject external hostnames',async t=>{
  const get = await serve(t,undefined,'www.example.com');
  assert.equal((await get('scanner.onrender.com')).status,403);
  assert.equal((await get('www.example.com')).status,403);
});

test('Render accepts only configured custom domains for health checks and market data',async t=>{
  const get = await serve(t,'scanner.onrender.com',' WWW.example.com, ,prices.example.org ');
  assert.equal((await get('scanner.onrender.com')).status,200);
  assert.equal((await get('www.example.com')).status,200);
  assert.equal((await get('PRICES.example.org:443','/inter.woff2')).status,200);
  for (const world of ['regular','hardcore']) {
    const api = await get('WWW.example.com:443','/api/market?world='+world);
    assert.equal(api.status,200);
    assert.equal(JSON.parse(api.body).world,world);
  }
  for (const host of ['example.com','www.example.com.fake.org','www.example.com:8080','other.example.com']) {
    assert.equal((await get(host)).status,403);
  }
  assert.equal((await get('www.example.com','/api/market','POST')).status,403);
});

test('Render serves the page, API and font only for the configured external host',async t=>{
  const host = 'scanner.onrender.com';
  const get = await serve(t,host);
  const page = await get(host);
  assert.equal(page.status,200);
  assert.match(page.headers['content-type'],/^text\/html/);
  for (const world of ['regular','hardcore']) {
    const api = await get(host,'/api/market?world='+world);
    assert.equal(api.status,200);
    assert.equal(api.headers['content-type'],'application/json');
    assert.equal(api.headers['x-osrs-world'],world);
    assert.equal(JSON.parse(api.body).world,world);
  }
  const font = await get(host,'/inter.woff2');
  assert.equal(font.status,200);
  assert.equal(font.headers['content-type'],'font/woff2');
  assert.equal((await get(host+':443')).status,200);
  assert.equal((await get(host+'.example.com')).status,403);
  assert.equal((await get('other.onrender.com')).status,403);
  assert.equal((await get(host,'/api/market','POST')).status,403);
});
