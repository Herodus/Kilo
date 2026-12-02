const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ejs = require('ejs');

const viewsPath = path.join(__dirname, '..', 'views');

test('admin upload form accepts video and poster files without a video URL field', async () => {
  const html = await ejs.renderFile(path.join(viewsPath, 'admin', 'dashboard.ejs'), {
    movies: [],
    title: 'Admin Dashboard - Kilo MOVIES'
  });

  assert.match(html, /type="file"[^>]+name="video"/);
  assert.match(html, /type="file"[^>]+name="poster"/);
  assert.doesNotMatch(html, /Video URL|name="videoUrl"/);
});

test('movie page renders the stored video and poster URLs', async () => {
  const videoUrl = 'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/videos/movie.mp4';
  const posterUrl = 'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/posters/poster.jpg';
  const html = await ejs.renderFile(path.join(viewsPath, 'movie.ejs'), {
    movie: {
      id: 1,
      title: 'Uploaded Movie',
      description: '',
      video_url: videoUrl,
      video_type: 'video',
      player_url: videoUrl,
      download_url: videoUrl,
      poster_url: posterUrl,
      has_poster: true,
      poster_filename: null,
      uploaded_at: new Date()
    },
    comments: [],
    title: 'Uploaded Movie - Kilo MOVIES'
  });

  assert.match(html, new RegExp(`<source src="${videoUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">`));
  assert.match(html, /href="\/movie\/1\/download"/);
  assert.match(html, new RegExp(`<img src="${posterUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
});

test('movie page renders embed sources in an iframe and keeps a supported download action', async () => {
  const html = await ejs.renderFile(path.join(viewsPath, 'movie.ejs'), {
    movie: {
      id: 2,
      title: 'Drive Movie',
      description: '',
      video_url: 'https://drive.google.com/file/d/abc123/view',
      video_type: 'embed',
      player_url: 'https://drive.google.com/file/d/abc123/preview',
      download_url: 'https://drive.google.com/uc?export=download&id=abc123',
      poster_url: null,
      has_poster: false,
      poster_filename: null,
      uploaded_at: new Date()
    },
    comments: [],
    title: 'Drive Movie - Kilo MOVIES'
  });

  assert.match(html, /<iframe src="https:\/\/drive\.google\.com\/file\/d\/abc123\/preview"/);
  assert.match(html, /href="\/movie\/2\/download"/);
  assert.match(html, /Download Movie/);
  assert.doesNotMatch(html, /<video[^>]*>[\s\S]*drive\.google\.com/);
});