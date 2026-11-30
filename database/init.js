const initSqlJs = require('sql.js');
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.SQLITE_DB_PATH || path.join(__dirname, 'kilo.db');

let db = null;
let pgPool = null;

async function initDB() {
  if (process.env.DATABASE_URL) {
    pgPool = new Pool({ connectionString: process.env.DATABASE_URL });

    try {
      await pgPool.query('SELECT 1');
      await pgPool.query(`
        CREATE TABLE IF NOT EXISTS movies (
          id BIGSERIAL PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT,
          video_url TEXT,
          poster_url TEXT,
          poster_filename TEXT,
          poster_data BYTEA,
          poster_mime_type TEXT,
          uploaded_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await pgPool.query('ALTER TABLE movies ADD COLUMN IF NOT EXISTS video_url TEXT');
      await pgPool.query('ALTER TABLE movies ADD COLUMN IF NOT EXISTS poster_url TEXT');
      await pgPool.query('ALTER TABLE movies ADD COLUMN IF NOT EXISTS poster_data BYTEA');
      await pgPool.query('ALTER TABLE movies ADD COLUMN IF NOT EXISTS poster_mime_type TEXT');

      const legacyFilename = await pgPool.query(`
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'movies'
          AND column_name = 'filename'
      `);
      if (legacyFilename.rows.length > 0) {
        await pgPool.query('UPDATE movies SET video_url = filename WHERE filename IS NOT NULL AND video_url IS NULL');
        await pgPool.query('ALTER TABLE movies DROP COLUMN filename');
      }

      await pgPool.query(`
        CREATE TABLE IF NOT EXISTS comments (
          id BIGSERIAL PRIMARY KEY,
          movie_id BIGINT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          comment TEXT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        )
      `);
      console.log('Connected to persistent PostgreSQL database');
      return pgPool;
    } catch (error) {
      await pgPool.end();
      pgPool = null;
      throw error;
    }
  }

  if (process.env.NODE_ENV === 'production' || process.env.RENDER === 'true') {
    throw new Error('DATABASE_URL is required in production. Configure a persistent PostgreSQL database.');
  }

  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS movies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      video_url TEXT,
      poster_url TEXT,
      poster_filename TEXT,
      poster_data BLOB,
      poster_mime_type TEXT,
      uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const movieColumns = db.exec('PRAGMA table_info(movies)')[0].values.map(column => column[1]);
  if (!movieColumns.includes('video_url')) {
    db.run('ALTER TABLE movies ADD COLUMN video_url TEXT');
  }
  if (!movieColumns.includes('poster_url')) {
    db.run('ALTER TABLE movies ADD COLUMN poster_url TEXT');
  }
  if (movieColumns.includes('filename')) {
    db.run('UPDATE movies SET video_url = filename WHERE filename IS NOT NULL AND video_url IS NULL');
    try {
      db.run('ALTER TABLE movies DROP COLUMN filename');
    } catch (e) {
      // Keep the legacy column if this SQLite version cannot drop it.
    }
  }
  if (!movieColumns.includes('poster_data')) db.run('ALTER TABLE movies ADD COLUMN poster_data BLOB');
  if (!movieColumns.includes('poster_mime_type')) db.run('ALTER TABLE movies ADD COLUMN poster_mime_type TEXT');

  db.run(`
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      movie_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      comment TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE
    )
  `);

  saveDB();
  return db;
}

function saveDB() {
  if (db) {
    const data = db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(data));
  }
}

function toPostgresPlaceholders(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

async function execute(sql, params = []) {
  if (pgPool) return pgPool.query(toPostgresPlaceholders(sql), params);

  const result = db.run(sql, params);
  saveDB();
  return result;
}

async function query(sql, params = []) {
  if (pgPool) {
    const result = await pgPool.query(toPostgresPlaceholders(sql), params);
    return result.rows;
  }

  const result = db.exec(sql, params);
  if (result.length === 0) return [];
  const columns = result[0].columns;
  const values = result[0].values;
  return values.map(row => {
    const obj = {};
    columns.forEach((col, i) => {
      obj[col] = row[i];
    });
    return obj;
  });
}

module.exports = { initDB, execute, query };
