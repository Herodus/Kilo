const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const originalNodeEnv = process.env.NODE_ENV;
const originalDatabaseUrl = process.env.DATABASE_URL;
const originalSqlitePath = process.env.SQLITE_DB_PATH;
process.env.NODE_ENV = 'test';
delete process.env.DATABASE_URL;
const databasePath = path.join(__dirname, '..', 'database', `test-${process.pid}.db`);
process.env.SQLITE_DB_PATH = databasePath;

let database = require('../database/init');

after(() => {
  fs.rmSync(databasePath, { force: true });
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  if (originalSqlitePath === undefined) delete process.env.SQLITE_DB_PATH;
  else process.env.SQLITE_DB_PATH = originalSqlitePath;
});

test('production refuses to start without a persistent database URL', async () => {
  const nodeEnvBeforeProduction = process.env.NODE_ENV;
  const originalRender = process.env.RENDER;
  process.env.NODE_ENV = 'production';

  try {
    await assert.rejects(database.initDB(), /DATABASE_URL is required in production/);
    process.env.NODE_ENV = 'test';
    process.env.RENDER = 'true';
    await assert.rejects(database.initDB(), /DATABASE_URL is required in production/);
  } finally {
    process.env.NODE_ENV = nodeEnvBeforeProduction;
    if (originalRender === undefined) delete process.env.RENDER;
    else process.env.RENDER = originalRender;
  }
});

test('movie records, comments, and poster bytes survive database reinitialization', async () => {
  await database.initDB();
  const poster = Buffer.from('persistent poster bytes');
  await database.execute(
    'INSERT INTO movies (title, description, video_url, poster_url, poster_data, poster_mime_type) VALUES (?, ?, ?, ?, ?, ?)',
    ['Persistence test', 'Test record', 'https://storage.example/movie.mp4', 'https://storage.example/poster.jpg', poster, 'image/png']
  );
  await database.execute(
    'INSERT INTO comments (movie_id, name, comment) VALUES (?, ?, ?)',
    [1, 'Visitor', 'Still here after restart']
  );

  delete require.cache[require.resolve('../database/init')];
  database = require('../database/init');
  await database.initDB();

  const movies = await database.query(`
    SELECT id, title, video_url, poster_url, poster_data, poster_mime_type IS NOT NULL AS has_poster
    FROM movies WHERE title = ?
  `, ['Persistence test']);
  const comments = await database.query('SELECT comment FROM comments WHERE movie_id = ?', [movies[0].id]);

  assert.equal(movies.length, 1);
  assert.equal(movies[0].video_url, 'https://storage.example/movie.mp4');
  assert.equal(movies[0].poster_url, 'https://storage.example/poster.jpg');
  assert.equal(movies[0].has_poster, 1);
  assert.deepEqual(Buffer.from(movies[0].poster_data), poster);
  assert.equal(comments[0].comment, 'Still here after restart');
});