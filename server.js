import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {openMarkets, createMarketServer} from './lib/server.js';

const port = Number(process.env.PORT || 4173);
const externalHost = process.env.RENDER === 'true' ? process.env.RENDER_EXTERNAL_HOSTNAME : undefined;
const host = externalHost ? '0.0.0.0' : '127.0.0.1';
const dir = fileURLToPath(new URL('data/',import.meta.url));
await mkdir(dir,{recursive:true});
const markets = openMarkets(dir);
const server = createMarketServer(markets,{externalHost, customDomains:process.env.CUSTOM_DOMAINS});

server.listen(port,host,()=>{
  const url = externalHost ? 'https://' + externalHost : 'http://' + host + ':' + server.address().port;
  console.log('OSRSFlipper is running at ' + url);
  for (const {collector} of markets.values()) {
    collector.tick();
    setInterval(()=>collector.tick(),1000);
  }
});
