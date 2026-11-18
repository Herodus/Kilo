const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'kilo.db');

let db = null;

async function initDB() {
  const SQL = await initSqlJs();
  
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  // Create tables
  db.run(`
    CREATE TABLE IF NOT EXISTS movies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      video_url TEXT,
      poster_filename TEXT,
      uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Migrate old 'filename' column to 'video_url' if it exists
  try {
    db.run(`ALTER TABLE movies ADD COLUMN video_url TEXT`);
    db.run(`UPDATE movies SET video_url = filename WHERE filename IS NOT NULL`);
  } catch (e) {
    // Column already exists
  }
  try {
    db.run(`ALTER TABLE movies DROP COLUMN filename`);
  } catch (e) {
    // Column doesn't exist
  }
  saveDB();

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
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
  }
}

function getDB() {
  return db;
}

function execute(sql, params = []) {
  const result = db.run(sql, params);
  saveDB();
  return result;
}

function query(sql, params = []) {
  const result = db.exec(sql, params);
  // Parse the results into a more usable format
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

function getLastID() {
  const result = db.exec('SELECT last_insert_rowid() as id');
  return result[0].values[0][0];
}

module.exports = { initDB, getDB, execute, query, getLastID, saveDB };
