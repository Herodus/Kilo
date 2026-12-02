require('dotenv').config();
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { initDB, query, execute } = require('./database/init');
const { getVideoLinks } = require('./video-links');
const { createMovieDownloadHandler } = require('./movie-download');
const { uploadFileToStorage, removeStorageObject } = require('./storage');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const SESSION_SECRET = process.env.SESSION_SECRET || 'kilo-movies-secret';

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Static files
app.use(express.static('public'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Serve uploaded files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Session
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// Temporary upload staging; files are removed after they reach Supabase Storage.
const uploadTempDir = path.join(os.tmpdir(), 'kilo-movies-uploads');
fs.mkdirSync(uploadTempDir, { recursive: true });

const MAX_VIDEO_UPLOAD_SIZE = 3000 * 1024 * 1024;
const MAX_POSTER_UPLOAD_SIZE = 5 * 1024 * 1024;
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.ogg', '.ogv', '.mov', '.avi', '.mkv']);
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

// Multer stages files temporarily so large videos can be streamed to Supabase.
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadTempDir,
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
  }),
  limits: { fileSize: MAX_VIDEO_UPLOAD_SIZE, files: 2 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().slice(1);
    const extension = `.${ext}`;

    if ((file.fieldname === 'video' && VIDEO_EXTENSIONS.has(extension)) ||
        (file.fieldname === 'poster' && IMAGE_EXTENSIONS.has(extension))) {
      cb(null, true);
    } else {
      cb(new Error('Choose a supported video file and an optional JPG, PNG, GIF, or WEBP poster.'));
    }
  }
});

async function cleanupUploadFiles(files) {
  const filePaths = Object.values(files || {}).flat().map(file => file.path);
  await Promise.all(filePaths.map(filePath => fs.promises.unlink(filePath).catch(() => {})));
}

// Admin middleware
function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) {
    return next();
  }
  res.redirect('/admin/login');
}

// Home page - movie gallery
app.get('/', async (req, res) => {
  const search = req.query.search || '';
  let movies;
  if (search.trim()) {
    movies = await query(`
      SELECT id, title, description, video_url, poster_url, poster_filename,
        (poster_url IS NOT NULL OR poster_mime_type IS NOT NULL OR poster_filename IS NOT NULL) AS has_poster, uploaded_at
      FROM movies WHERE LOWER(title) LIKE LOWER(?) ORDER BY uploaded_at DESC
    `, [`%${search}%`]);
  } else {
    movies = await query(`
      SELECT id, title, description, video_url, poster_url, poster_filename,
        (poster_url IS NOT NULL OR poster_mime_type IS NOT NULL OR poster_filename IS NOT NULL) AS has_poster, uploaded_at
      FROM movies ORDER BY uploaded_at DESC
    `);
  }
  movies = movies.map(movie => ({ ...movie, ...getVideoLinks(movie.video_url) }));
  res.render('index', { movies, search, title: 'Kilo MOVIES' });
});

// Movie detail page
app.get('/movie/:id', async (req, res) => {
  const movieId = req.params.id;
  const movies = await query(`
    SELECT id, title, description, video_url, poster_url, poster_filename,
      (poster_url IS NOT NULL OR poster_mime_type IS NOT NULL OR poster_filename IS NOT NULL) AS has_poster, uploaded_at
    FROM movies WHERE id = ?
  `, [movieId]);
  
  if (movies.length === 0) {
    return res.status(404).send('Movie not found');
  }

  const movie = { ...movies[0], ...getVideoLinks(movies[0].video_url) };
  const comments = await query('SELECT * FROM comments WHERE movie_id = ? ORDER BY created_at DESC', [movieId]);

  res.render('movie', { movie, comments, title: movie.title + ' - Kilo MOVIES' });
});

// Stream Supabase videos with download headers; preserve legacy provider download links.
app.get('/movie/:id/download', createMovieDownloadHandler({ query }));

// Serve poster images stored in the database
app.get('/movie/:id/poster', async (req, res) => {
  const posters = await query('SELECT poster_url, poster_data, poster_mime_type FROM movies WHERE id = ?', [req.params.id]);
  if (posters.length === 0) {
    return res.status(404).send('Poster not found');
  }
  if (posters[0].poster_url) return res.redirect(posters[0].poster_url);
  if (!posters[0].poster_data) return res.status(404).send('Poster not found');

  res.type(posters[0].poster_mime_type || 'application/octet-stream');
  res.send(Buffer.from(posters[0].poster_data));
});

// Add comment
app.post('/movie/:id/comment', async (req, res) => {
  const movieId = req.params.id;
  const { name, comment } = req.body;

  if (!name || !comment) {
    return res.status(400).send('Name and comment are required');
  }

  await execute('INSERT INTO comments (movie_id, name, comment) VALUES (?, ?, ?)', [movieId, name, comment]);
  res.redirect(`/movie/${movieId}`);
});

// Admin login page
app.get('/admin/login', (req, res) => {
  if (req.session && req.session.isAdmin) {
    return res.redirect('/admin/dashboard');
  }
  res.render('admin/login', { error: null, title: 'Admin Login - Kilo MOVIES' });
});

// Admin login POST
app.post('/admin/login', async (req, res) => {
  const { password } = req.body;
  
  if (password === ADMIN_PASSWORD) {
    req.session.isAdmin = true;
    res.redirect('/admin/dashboard');
  } else {
    res.render('admin/login', { error: 'Invalid password', title: 'Admin Login - Kilo MOVIES' });
  }
});

// Admin logout
app.get('/admin/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/admin/login');
});

// Admin dashboard
app.get('/admin/dashboard', requireAdmin, async (req, res) => {
  const movies = await query(`
    SELECT id, title, description, video_url, poster_url, poster_filename,
      (poster_url IS NOT NULL OR poster_mime_type IS NOT NULL OR poster_filename IS NOT NULL) AS has_poster, uploaded_at
    FROM movies ORDER BY uploaded_at DESC
  `);
  res.render('admin/dashboard', { movies, title: 'Admin Dashboard - Kilo MOVIES' });
});

// Upload movie and optional poster to Supabase Storage.
app.post('/admin/upload', requireAdmin, (req, res) => {
  upload.fields([{ name: 'video', maxCount: 1 }, { name: 'poster', maxCount: 1 }])(req, res, async error => {
    if (error) {
      await cleanupUploadFiles(req.files);
      const status = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return res.status(status).send(error.message);
    }

    const uploadedPaths = [];
    try {
      const title = req.body.title && req.body.title.trim();
      const description = req.body.description || '';
      const videoFile = req.files.video && req.files.video[0];
      const posterFile = req.files.poster && req.files.poster[0];

      if (!title || !videoFile) {
        return res.status(400).send('Movie title and video file are required.');
      }
      if (posterFile && posterFile.size > MAX_POSTER_UPLOAD_SIZE) {
        return res.status(413).send('Poster images must be 5MB or smaller.');
      }

      const video = await uploadFileToStorage(videoFile, 'videos');
      uploadedPaths.push(video.objectPath);

      let posterUrl = null;
      if (posterFile) {
        const poster = await uploadFileToStorage(posterFile, 'posters');
        uploadedPaths.push(poster.objectPath);
        posterUrl = poster.publicUrl;
      }

      await execute(
        'INSERT INTO movies (title, description, video_url, poster_url) VALUES (?, ?, ?, ?)',
        [title, description, video.publicUrl, posterUrl]
      );

      return res.status(201).send('Movie added successfully.');
    } catch (uploadError) {
      await Promise.all(uploadedPaths.map(objectPath => removeStorageObject(objectPath).catch(() => {})));
      console.error('Movie upload failed:', uploadError.message);
      const errorMessage = uploadError.message || 'Movie upload failed. Check Supabase Storage settings and try again.';
      const status = errorMessage.includes('Supabase Storage is not configured') ? 503 : 500;
      return res.status(status).send(errorMessage);
    } finally {
      await cleanupUploadFiles(req.files);
    }
  });
});

// Delete movie
app.post('/admin/delete/:id', requireAdmin, async (req, res) => {
  const movieId = req.params.id;
  const movies = await query('SELECT poster_filename FROM movies WHERE id = ?', [movieId]);

  if (movies.length > 0) {
    const movie = movies[0];
    
    // Delete poster file if exists
    if (movie.poster_filename) {
      const posterPath = path.join(__dirname, 'uploads', 'posters', movie.poster_filename);
      if (fs.existsSync(posterPath)) fs.unlinkSync(posterPath);
    }

    await execute('DELETE FROM comments WHERE movie_id = ?', [movieId]);
    await execute('DELETE FROM movies WHERE id = ?', [movieId]);
  }

  res.redirect('/admin/dashboard');
});

// 404 handler
app.use((req, res) => {
  res.status(404).send('Page not found');
});

// Start server
initDB().then(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kilo MOVIES server running at http://0.0.0.0:${PORT}`);
    console.log(`Admin panel: http://0.0.0.0:${PORT}/admin/login`);
  });
}).catch(err => {
  console.error('Failed to initialize database:', err);
  process.exit(1);
});
