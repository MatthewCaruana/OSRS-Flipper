import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {openMarkets, createMarketServer} from './lib/server.js';

const port = Number(process.env.PORT || 4173);
const dir = fileURLToPath(new URL('data/',import.meta.url));
await mkdir(dir,{recursive:true});
const markets = openMarkets(dir);
const server = createMarketServer(markets);

server.listen(port,'127.0.0.1',()=>{
  console.log('OSRSFlipper is running at http://127.0.0.1:' + port);
  for (const {collector} of markets.values()) {
    collector.tick();
    setInterval(()=>collector.tick(),1000);
  }
});
