const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createMovieDownloadHandler } = require('../movie-download');

async function startServer(handler) {
  const app = express();
  app.get('/movie/:id/download', handler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  };
}

test('Supabase movie downloads redirect directly to the public attachment URL', async () => {
  const handler = createMovieDownloadHandler({
    supabaseUrl: 'https://project-ref.supabase.co',
    bucket: 'kilo-movies',
    query: async () => [{
      id: 42,
      title: 'Sample Movie',
      video_url: 'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/videos/sample.mp4'
    }]
  });
  const server = await startServer(handler);

  try {
    const response = await fetch(`${server.url}/movie/42/download`, { redirect: 'manual' });

    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), 'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/videos/sample.mp4?download=Sample_Movie.mp4');
    await response.body?.cancel();
  } finally {
    await server.close();
  }
});

test('Supabase video paths become public attachment URLs safely', () => {
  const { getSupabaseObjectUrl } = require('../movie-download');

  assert.equal(
    getSupabaseObjectUrl(
      'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/videos/my%20movie.mp4',
      'https://project-ref.supabase.co',
      'kilo-movies',
      'My_Movie.mp4'
    ),
    'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/videos/my%20movie.mp4?download=My_Movie.mp4'
  );
  assert.throws(() => getSupabaseObjectUrl(
    'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/videos/%2e%2e/private.mp4',
    'https://project-ref.supabase.co',
    'kilo-movies',
    'Movie.mp4'
  ));
});

test('movies without a downloadable source return not found', async () => {
  const handler = createMovieDownloadHandler({
    supabaseUrl: 'https://project-ref.supabase.co',
    query: async () => [{ id: 9, title: 'YouTube Movie', video_url: 'https://youtu.be/abc123' }]
  });
  const server = await startServer(handler);

  try {
    const response = await fetch(`${server.url}/movie/9/download`);
    assert.equal(response.status, 404);
  } finally {
    await server.close();
  }
});