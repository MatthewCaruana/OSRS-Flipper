import { DatabaseSync } from 'node:sqlite';

// All times are Unix seconds. A quote only needs another row when a price
// or a trade time changes. The runs table records even unchanged polls.
export class Archive {
  constructor(filename) {
    const db = this.db = new DatabaseSync(filename);
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS feeds (
        source TEXT PRIMARY KEY, fetched INTEGER NOT NULL, payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runs (
        source TEXT, fetched INTEGER, bucket INTEGER, items INTEGER, changes INTEGER,
        PRIMARY KEY(source, fetched)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS quotes (
        item INTEGER, observed INTEGER, low INTEGER, lowTime INTEGER, high INTEGER, highTime INTEGER,
        PRIMARY KEY(item, observed)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS bars (
        item INTEGER, period INTEGER, start INTEGER, low REAL, high REAL, lowVolume INTEGER, highVolume INTEGER,
        PRIMARY KEY(item, period, start)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS recent_five_minute_bars ON bars(start) WHERE period=300;
      CREATE INDEX IF NOT EXISTS recent_hourly_bars ON bars(start) WHERE period=3600;
      CREATE TABLE IF NOT EXISTS charts (
        item INTEGER, lookback TEXT, fetched INTEGER, payload TEXT,
        PRIMARY KEY(item, lookback)
      ) WITHOUT ROWID;
    `);
    this.feeds = {};
    for (const {source, fetched, payload} of db.prepare('SELECT * FROM feeds').all()) {
      this.feeds[source] = { fetched, payload: JSON.parse(payload) };
    }
  }

  save(source, payload, fetched) {
    const {db} = this;
    const rows = source === 'mapping' ? payload : payload.data;
    const count = Object.keys(rows).length;
    let changes = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (source === 'latest') {
        const previous = this.feeds.latest?.payload.data;
        const insert = db.prepare('INSERT OR REPLACE INTO quotes VALUES (?,?,?,?,?,?)');
        for (const [id, q] of Object.entries(rows)) {
          const old = previous?.[id];
          if (old && old.low === q.low && old.high === q.high &&
              old.highTime === q.highTime && old.lowTime === q.lowTime) continue;
          insert.run(Number(id), fetched, q.low ?? null, q.lowTime ?? null, q.high ?? null, q.highTime ?? null);
          changes++;
        }
      } else if (source === '5m' || source === '1h') {
        const period = source === '5m' ? 300 : 3600;
        const insert = db.prepare('INSERT INTO bars VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING');
        for (const [id, bar] of Object.entries(rows)) {
          changes += insert.run(Number(id), period, payload.timestamp,
            bar.avgLowPrice ?? null, bar.avgHighPrice ?? null,
            bar.lowPriceVolume ?? 0, bar.highPriceVolume ?? 0).changes;
        }
      }
      db.prepare('INSERT OR REPLACE INTO runs VALUES (?,?,?,?,?)')
        .run(source, fetched, payload.timestamp ?? null, count, changes);
      db.prepare('INSERT OR REPLACE INTO feeds VALUES (?,?,?)').run(source, fetched, JSON.stringify(payload));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    this.feeds[source] = {fetched, payload};
    return {count, changes};
  }

  stats() {
    return this.db.prepare(`SELECT source, min(fetched) AS first, max(fetched) AS last,
      count(*) AS polls, sum(changes) AS records FROM runs WHERE source <> 'mapping' GROUP BY source`).all();
  }

  history(id, source, before, limit) {
    if (source === 'latest') {
      return this.db.prepare(`SELECT observed AS time,low,high,lowTime,highTime FROM quotes
        WHERE item=? AND observed < ? ORDER BY observed DESC LIMIT ?`).all(id, before, limit);
    }
    return this.db.prepare(`SELECT start AS time,low,high,lowVolume,highVolume FROM bars
      WHERE item=? AND period=? AND start < ? ORDER BY start DESC LIMIT ?`)
      .all(id, source === '5m' ? 300 : 3600, before, limit);
  }

  chart(id, range) {
    const row = this.db.prepare('SELECT * FROM charts WHERE item=? AND lookback=?').get(id, range);
    if (row) return {fetched: row.fetched, data: JSON.parse(row.payload)};
  }

  saveChart(id, range, fetched, data) {
    this.db.prepare('INSERT OR REPLACE INTO charts VALUES (?,?,?,?)')
      .run(id, range, fetched, JSON.stringify(data));
  }

  close() { this.db.close(); }
}
