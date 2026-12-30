const fs = require('fs');
const path = require('path');
const env = require('./env');

const ISO_DATE_SPACE_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function normalizeRow(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'string' && ISO_DATE_SPACE_RE.test(v)) {
      // Ensure JS Date parses stored UTC SQLite timestamps as UTC (avoid local IST offset)
      out[k] = `${v.replace(' ', 'T')}Z`;
    } else if (typeof v === 'bigint') {
      out[k] = Number(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeParams(params = []) {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (p instanceof Date) return p.toISOString().slice(0, 19).replace('T', ' ');
    return p;
  });
}

function mapUnit(unit) {
  const u = String(unit || '').toLowerCase();
  if (u === 'minute' || u === 'minutes') return 'minutes';
  if (u === 'hour' || u === 'hours') return 'hours';
  if (u === 'day' || u === 'days') return 'days';
  if (u === 'second' || u === 'seconds') return 'seconds';
  return 'minutes';
}

function translateMySqlToSqlite(rawSql) {
  let sql = String(rawSql);

  // Strip row-level locking unsupported/unneeded in SQLite
  sql = sql.replace(/\s+FOR\s+UPDATE\b/gi, '');

  // Notification_Preferences upsert (MySQL ON DUPLICATE KEY UPDATE -> SQLite ON CONFLICT)
  sql = sql.replace(
    /ON\s+DUPLICATE\s+KEY\s+UPDATE\s+([\s\S]+?)$/i,
    (_, setClause) => {
      const converted = setClause.replace(/VALUES\(([^)]+)\)/gi, 'excluded.$1');
      return `ON CONFLICT(user_id) DO UPDATE SET ${converted}`;
    }
  );

  // TIMESTAMPDIFF(MINUTE, NOW(), col)
  sql = sql.replace(
    /TIMESTAMPDIFF\(\s*MINUTE\s*,\s*NOW\(\)\s*,\s*([a-zA-Z0-9_.]+)\s*\)/gi,
    "CAST(ROUND((julianday($1) - julianday('now')) * 1440) AS INTEGER)"
  );

  // DATE_ADD(NOW(), INTERVAL ? UNIT) and DATE_ADD(NOW(), INTERVAL N UNIT)
  sql = sql.replace(
    /DATE_ADD\(\s*NOW\(\)\s*,\s*INTERVAL\s+(\?|\d+)\s+(MINUTE|HOUR|DAY|SECOND)S?\s*\)/gi,
    (_, amt, unit) => {
      const u = mapUnit(unit);
      return amt === '?'
        ? `datetime('now', '+' || CAST(? AS INTEGER) || ' ${u}')`
        : `datetime('now', '+${amt} ${u}')`;
    }
  );

  // DATE_SUB(NOW(), INTERVAL ? UNIT) and DATE_SUB(NOW(), INTERVAL N UNIT)
  sql = sql.replace(
    /DATE_SUB\(\s*NOW\(\)\s*,\s*INTERVAL\s+(\?|\d+)\s+(MINUTE|HOUR|DAY|SECOND)S?\s*\)/gi,
    (_, amt, unit) => {
      const u = mapUnit(unit);
      return amt === '?'
        ? `datetime('now', '-' || CAST(? AS INTEGER) || ' ${u}')`
        : `datetime('now', '-${amt} ${u}')`;
    }
  );

  // DATE_FORMAT(col, fmt)
  sql = sql.replace(
    /DATE_FORMAT\(\s*([^,]+?)\s*,\s*'([^']+)'\s*\)/gi,
    (_, col, fmt) => {
      const sqliteFmt = fmt.replace(/%i/g, '%M');
      return `strftime('${sqliteFmt}', ${col.trim()})`;
    }
  );

  // NOW() -> datetime('now')
  sql = sql.replace(/\bNOW\(\)/gi, "datetime('now')");

  // FIELD(col, 'a', 'b', 'c') -> CASE col WHEN 'a' THEN 1 WHEN 'b' THEN 2 ... ELSE 99 END
  sql = sql.replace(
    /\bFIELD\(\s*([a-zA-Z0-9_.]+)\s*,\s*([^)]+)\)/gi,
    (_, col, list) => {
      const items = list.split(',').map((s) => s.trim());
      const whens = items.map((val, idx) => `WHEN ${val} THEN ${idx + 1}`).join(' ');
      return `CASE ${col} ${whens} ELSE 99 END`;
    }
  );

  // IF(cond, thenVal, elseVal) -> CASE WHEN cond THEN thenVal ELSE elseVal END
  sql = sql.replace(
    /\bIF\(\s*([^,]+?)\s*,\s*([^,]+?)\s*,\s*([^)]+?)\s*\)/gi,
    'CASE WHEN $1 THEN $2 ELSE $3 END'
  );

  return sql;
}

function createSqliteAdapter() {
  const { DatabaseSync } = require('node:sqlite');
  const dir = path.dirname(env.sqlitePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(env.sqlitePath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  function runSql(rawSql, rawParams = []) {
    const sql = translateMySqlToSqlite(rawSql).trim();
    const params = sanitizeParams(rawParams);
    try {
      const stmt = db.prepare(sql);
      const isQuery = /^\s*(SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(sql);
      if (isQuery) {
        const rows = stmt.all(...params).map(normalizeRow);
        return [rows, []];
      }
      const res = stmt.run(...params);
      return [
        {
          insertId: Number(res.lastInsertRowid || 0),
          affectedRows: Number(res.changes || 0),
        },
        [],
      ];
    } catch (err) {
      if (/UNIQUE constraint failed/i.test(err.message)) {
        err.code = 'ER_DUP_ENTRY';
      }
      throw err;
    }
  }

  const conn = {
    execute: async (sql, params = []) => runSql(sql, params),
    query: async (sql, params = []) => {
      if (!params || params.length === 0) {
        const trimmed = String(sql).trim();
        if (/^\s*(SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(trimmed)) {
          return runSql(sql, []);
        }
        db.exec(translateMySqlToSqlite(sql));
        return [{ affectedRows: 0, insertId: 0 }, []];
      }
      return runSql(sql, params);
    },
    execRaw: (sql) => db.exec(sql),
    ping: async () => {
      db.prepare('SELECT 1 AS ok').get();
      return true;
    },
    release: () => {},
  };

  let txChain = Promise.resolve();

  const pool = {
    execute: async (sql, params = []) => runSql(sql, params),
    query: async (sql, params = []) => conn.query(sql, params),
    getConnection: async () => conn,
    end: async () => db.close(),
    rawDb: db,
  };

  async function testConnection() {
    await conn.ping();
    return true;
  }

  async function withTransaction(fn) {
    // Serialize async transactions against SQLite's single writer cleanly
    const run = async () => {
      db.exec('BEGIN IMMEDIATE;');
      try {
        const result = await fn(conn);
        db.exec('COMMIT;');
        return result;
      } catch (err) {
        try {
          db.exec('ROLLBACK;');
        } catch (_) {
          // Ignore rollback error if already rolled back
        }
        throw err;
      }
    };
    const next = txChain.then(run, run);
    txChain = next.catch(() => {});
    return next;
  }

  return { pool, testConnection, withTransaction, client: 'sqlite' };
}

function createMysqlAdapter() {
  const mysql = require('mysql2/promise');
  const isLocalDb = env.db.host === '127.0.0.1' || env.db.host === 'localhost';

  const pool = mysql.createPool({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: env.db.database,
    waitForConnections: true,
    connectionLimit: 15,
    queueLimit: 0,
    charset: 'utf8mb4',
    timezone: 'Z',
    ...(isLocalDb ? { allowPublicKeyRetrieval: true } : {}),
  });

  pool.on('connection', (connection) => {
    connection.query("SET time_zone = '+00:00'");
  });

  async function testConnection() {
    const conn = await pool.getConnection();
    try {
      await conn.ping();
      return true;
    } finally {
      conn.release();
    }
  }

  async function withTransaction(fn) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  return { pool, testConnection, withTransaction, client: 'mysql' };
}

const adapter = env.dbClient === 'mysql' ? createMysqlAdapter() : createSqliteAdapter();

module.exports = adapter;
