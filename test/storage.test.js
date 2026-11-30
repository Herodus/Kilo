const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createStorageObjectPath,
  getContentType,
  getResumableUploadEndpoint
} = require('../storage');

test('storage object paths use approved folders and safe unique names', () => {
  const firstPath = createStorageObjectPath('videos', 'Movie Name.MP4');
  const secondPath = createStorageObjectPath('videos', 'Movie Name.MP4');

  assert.match(firstPath, /^videos\/[0-9a-f-]{36}\.mp4$/);
  assert.notEqual(firstPath, secondPath);
  assert.throws(() => createStorageObjectPath('../outside', 'movie.mp4'), /Unsupported storage folder/);
  assert.throws(() => createStorageObjectPath('videos', 'movie.exe'), /Unsupported file type/);
});

test('storage upload content types are derived from supported file extensions', () => {
  assert.equal(getContentType('poster.PNG'), 'image/png');
  assert.equal(getContentType('movie.mkv'), 'video/x-matroska');
  assert.throws(() => getContentType('movie.txt'), /Unsupported file type/);
});

test('resumable upload endpoint uses Supabase Storage host for hosted projects', () => {
  assert.equal(
    getResumableUploadEndpoint('https://project-ref.supabase.co'),
    'https://project-ref.storage.supabase.co/storage/v1/upload/resumable'
  );
});

test('resumable upload endpoint supports local Supabase URLs', () => {
  assert.equal(
    getResumableUploadEndpoint('http://127.0.0.1:54321'),
    'http://127.0.0.1:54321/storage/v1/upload/resumable'
  );
});