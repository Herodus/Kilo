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

test('Supabase movie downloads stream as attachments and support byte ranges', async () => {
  let fetchOptions;
  const handler = createMovieDownloadHandler({
    supabaseUrl: 'https://project-ref.supabase.co',
    bucket: 'kilo-movies',
    serviceRoleKey: 'test-service-role-key',
    query: async () => [{
      id: 42,
      title: 'Sample Movie',
      video_url: 'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/videos/sample.mp4'
    }],
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://project-ref.supabase.co/storage/v1/object/kilo-movies/videos/sample.mp4?download=Sample_Movie.mp4');
      fetchOptions = options;
      return new Response(Buffer.from('part'), {
        status: 206,
        headers: {
          'accept-ranges': 'bytes',
          'content-length': '4',
          'content-range': 'bytes 0-3/10',
          'content-type': 'video/mp4'
        }
      });
    }
  });
  const server = await startServer(handler);

  try {
    const response = await fetch(`${server.url}/movie/42/download`, {
      headers: { range: 'bytes=0-3' }
    });

    assert.equal(response.status, 206);
    assert.match(response.headers.get('content-disposition'), /attachment;.*Sample_Movie\.mp4/);
    assert.equal(response.headers.get('content-range'), 'bytes 0-3/10');
    assert.equal(response.headers.get('accept-ranges'), 'bytes');
    assert.equal(await response.text(), 'part');
    assert.equal(fetchOptions.headers.Range, 'bytes=0-3');
    assert.equal(fetchOptions.headers.apikey, 'test-service-role-key');
    assert.equal(fetchOptions.headers.Authorization, 'Bearer test-service-role-key');
  } finally {
    await server.close();
  }
});

test('Supabase video paths are converted to authenticated storage URLs safely', () => {
  const { getSupabaseObjectUrl } = require('../movie-download');

  assert.equal(
    getSupabaseObjectUrl(
      'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/videos/my%20movie.mp4',
      'https://project-ref.supabase.co',
      'kilo-movies',
      'My_Movie.mp4'
    ),
    'https://project-ref.supabase.co/storage/v1/object/kilo-movies/videos/my%20movie.mp4?download=My_Movie.mp4'
  );
  assert.throws(() => getSupabaseObjectUrl(
    'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/videos/%2e%2e/private.mp4',
    'https://project-ref.supabase.co',
    'kilo-movies',
    'Movie.mp4'
  ));
});

test('movies without a downloadable source do not trigger a file request', async () => {
  let fetched = false;
  const handler = createMovieDownloadHandler({
    supabaseUrl: 'https://project-ref.supabase.co',
    query: async () => [{ id: 9, title: 'YouTube Movie', video_url: 'https://youtu.be/abc123' }],
    fetchImpl: async () => { fetched = true; }
  });
  const server = await startServer(handler);

  try {
    const response = await fetch(`${server.url}/movie/9/download`);
    assert.equal(response.status, 404);
    assert.equal(fetched, false);
  } finally {
    await server.close();
  }
});