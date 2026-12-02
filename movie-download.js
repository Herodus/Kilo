const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { getVideoLinks } = require('./video-links');

const VIDEO_EXTENSIONS = new Set(['.avi', '.mkv', '.mov', '.mp4', '.ogg', '.ogv', '.webm']);

function isSupabaseVideoUrl(videoUrl, supabaseUrl, bucket) {
  try {
    const url = new URL(videoUrl);
    const bucketName = encodeURIComponent(bucket);
    const objectPrefix = `/storage/v1/object/public/${bucketName}/videos/`;
    const configuredOrigin = supabaseUrl ? new URL(supabaseUrl).origin : null;
    const isSupabaseHost = url.hostname.endsWith('.supabase.co');

    return url.protocol === 'https:' &&
      (configuredOrigin ? url.origin === configuredOrigin : isSupabaseHost) &&
      url.pathname.startsWith(objectPrefix) &&
      url.pathname.length > objectPrefix.length;
  } catch (error) {
    return false;
  }
}

function getDownloadFilename(title, videoUrl) {
  const extension = new URL(videoUrl).pathname.match(/\.[^.\/]+$/)?.[0].toLowerCase();
  const safeExtension = VIDEO_EXTENSIONS.has(extension) ? extension : '.mp4';
  const safeTitle = String(title || 'movie')
    .normalize('NFKC')
    .replace(/\s+/g, '_')
    .replace(/[^\p{L}\p{N}_.-]/gu, '')
    .replace(/^\.+/, '')
    .slice(0, 120);

  return `${safeTitle || 'movie'}${safeExtension}`;
}

function getSupabaseObjectUrl(videoUrl, supabaseUrl, bucket, downloadFilename) {
  const sourceUrl = new URL(videoUrl);
  const objectPrefix = `/storage/v1/object/public/${encodeURIComponent(bucket)}/videos/`;
  if (!sourceUrl.pathname.startsWith(objectPrefix)) {
    throw new Error('Invalid Supabase video path.');
  }
  const objectPath = `videos/${sourceUrl.pathname.slice(objectPrefix.length)}`;
  const pathSegments = objectPath.split('/').map(segment => decodeURIComponent(segment));

  if (pathSegments.some(segment => !segment || segment === '.' || segment === '..')) {
    throw new Error('Invalid Supabase video path.');
  }

  const storageUrl = new URL(supabaseUrl);
  storageUrl.pathname = `/storage/v1/object/${encodeURIComponent(bucket)}/${pathSegments.map(encodeURIComponent).join('/')}`;
  storageUrl.search = '';
  storageUrl.searchParams.set('download', downloadFilename);
  return storageUrl.href;
}

function createMovieDownloadHandler({
  query,
  fetchImpl = globalThis.fetch,
  supabaseUrl = process.env.SUPABASE_URL,
  bucket = process.env.SUPABASE_STORAGE_BUCKET || 'kilo-movies',
  serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
}) {
  return (req, res) => {
    downloadMovie({ req, res, query, fetchImpl, supabaseUrl, bucket, serviceRoleKey }).catch(error => {
      if (res.headersSent) {
        res.destroy(error);
      } else {
        res.status(500).send('Could not download this movie.');
      }
    });
  };
}

async function downloadMovie({ req, res, query, fetchImpl, supabaseUrl, bucket, serviceRoleKey }) {
  const movies = await query('SELECT id, title, video_url FROM movies WHERE id = ?', [req.params.id]);
  if (movies.length === 0) return res.status(404).send('Movie not found.');

  const movie = movies[0];
  const links = getVideoLinks(movie.video_url);
  if (!links.download_url) return res.status(404).send('A download is not available for this movie.');

  const isSupabaseVideo = isSupabaseVideoUrl(movie.video_url, supabaseUrl, bucket);
  if (!isSupabaseVideo) {
    return res.redirect(302, links.download_url);
  }

  const filename = getDownloadFilename(movie.title, movie.video_url);
  const upstreamUrl = serviceRoleKey
    ? getSupabaseObjectUrl(movie.video_url, supabaseUrl, bucket, filename)
    : movie.video_url;
  const headers = {};
  const range = req.get('range');
  const ifRange = req.get('if-range');
  if (range) headers.Range = range;
  if (ifRange) headers['If-Range'] = ifRange;
  if (serviceRoleKey) {
    headers.apikey = serviceRoleKey;
    headers.Authorization = `Bearer ${serviceRoleKey}`;
  }

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  let upstream;
  try {
    upstream = await fetchImpl(upstreamUrl, {
      headers,
      redirect: 'error',
      signal: controller.signal
    });
  } catch (error) {
    if (controller.signal.aborted) return;
    return res.status(502).send('The movie file could not be reached. Please try again later.');
  }

  if (upstream.status === 416) {
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    return res.status(416).end();
  }
  if (!upstream.ok) {
    return res.status(upstream.status === 404 ? 404 : 502).send('The movie file is unavailable.');
  }

  res.status(upstream.status);
  res.attachment(filename);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
  for (const header of ['content-length', 'content-range']) {
    const value = upstream.headers.get(header);
    if (value) res.setHeader(header, value);
  }

  if (!upstream.body) return res.end();
  await pipeline(Readable.fromWeb(upstream.body), res);
}

module.exports = { createMovieDownloadHandler, getDownloadFilename, getSupabaseObjectUrl, isSupabaseVideoUrl };