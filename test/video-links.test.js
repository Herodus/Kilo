const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ejs = require('ejs');
const { getVideoLinks } = require('../video-links');

test('Google Drive share links produce an inline preview and a download link', () => {
  const links = getVideoLinks('https://drive.google.com/file/d/abc_123-xyz/view?usp=sharing');

  assert.equal(links.video_type, 'embed');
  assert.equal(links.player_url, 'https://drive.google.com/file/d/abc_123-xyz/preview');
  assert.equal(links.download_url, 'https://drive.google.com/uc?export=download&id=abc_123-xyz');
});

test('YouTube links produce an inline player without a misleading download link', () => {
  const links = getVideoLinks('https://youtu.be/abc_123-xyz');

  assert.equal(links.video_type, 'embed');
  assert.equal(links.player_url, 'https://www.youtube-nocookie.com/embed/abc_123-xyz');
  assert.equal(links.download_url, null);
});

test('Cloudinary video links keep playback unchanged and request attachment for download', () => {
  const sourceUrl = 'https://res.cloudinary.com/demo/video/upload/v123/movie.mp4';
  const links = getVideoLinks(sourceUrl);

  assert.equal(links.video_type, 'video');
  assert.equal(links.player_url, sourceUrl);
  assert.equal(links.download_url, 'https://res.cloudinary.com/demo/video/upload/fl_attachment/v123/movie.mp4');
});

test('invalid and non-web URLs do not become playable or downloadable links', () => {
  assert.equal(getVideoLinks('not a url').player_url, null);
  assert.equal(getVideoLinks('javascript:alert(1)').download_url, null);
});

test('home page renders inline playback and download controls for a Drive movie', async () => {
  const movie = {
    id: 7,
    title: 'Drive Movie',
    description: '',
    poster_filename: null,
    has_poster: false,
    ...getVideoLinks('https://drive.google.com/file/d/abc123/view')
  };
  const html = await ejs.renderFile(path.join(__dirname, '..', 'views', 'index.ejs'), {
    movies: [movie],
    search: '',
    title: 'Kilo MOVIES'
  });

  assert.match(html, /src="https:\/\/drive\.google\.com\/file\/d\/abc123\/preview"/);
  assert.match(html, /href="\/movie\/7\/download"/);
  assert.match(html, /Download\s*<\/a>/);
});

test('home page sends Supabase movie downloads through the direct-download route', async () => {
  const videoUrl = 'https://project-ref.supabase.co/storage/v1/object/public/kilo-movies/videos/sample.mp4';
  const movie = {
    id: 42,
    title: 'Uploaded Movie',
    description: '',
    poster_filename: null,
    has_poster: false,
    ...getVideoLinks(videoUrl)
  };
  const html = await ejs.renderFile(path.join(__dirname, '..', 'views', 'index.ejs'), {
    movies: [movie],
    search: '',
    title: 'Kilo MOVIES'
  });

  assert.match(html, /src="https:\/\/project-ref\.supabase\.co\/storage\/v1\/object\/public\/kilo-movies\/videos\/sample\.mp4"/);
  assert.match(html, /href="\/movie\/42\/download"/);
  assert.match(html, /Download\s*<\/a>/);
});