require('dotenv').config();
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const { initDB, query, execute } = require('./database/init');
const { getVideoLinks } = require('./video-links');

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

// Multer storage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB for poster only
  fileFilter: (req, file, cb) => {
    const allowedImage = /jpg|jpeg|png|gif|webp/;
    const ext = path.extname(file.originalname).toLowerCase().slice(1);

    if (file.fieldname === 'poster' && allowedImage.test(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type'));
    }
  }
});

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
      SELECT id, title, description, video_url, poster_filename,
        poster_mime_type IS NOT NULL AS has_poster, uploaded_at
      FROM movies WHERE LOWER(title) LIKE LOWER(?) ORDER BY uploaded_at DESC
    `, [`%${search}%`]);
  } else {
    movies = await query(`
      SELECT id, title, description, video_url, poster_filename,
        poster_mime_type IS NOT NULL AS has_poster, uploaded_at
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
    SELECT id, title, description, video_url, poster_filename,
      poster_mime_type IS NOT NULL AS has_poster, uploaded_at
    FROM movies WHERE id = ?
  `, [movieId]);
  
  if (movies.length === 0) {
    return res.status(404).send('Movie not found');
  }

  const movie = movies[0];
  const comments = await query('SELECT * FROM comments WHERE movie_id = ? ORDER BY created_at DESC', [movieId]);

  res.render('movie', { movie, comments, title: movie.title + ' - Kilo MOVIES' });
});

// Serve poster images stored in the database
app.get('/movie/:id/poster', async (req, res) => {
  const posters = await query('SELECT poster_data, poster_mime_type FROM movies WHERE id = ?', [req.params.id]);
  if (posters.length === 0 || !posters[0].poster_data) {
    return res.status(404).send('Poster not found');
  }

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
    SELECT id, title, description, video_url, poster_filename,
      poster_mime_type IS NOT NULL AS has_poster, uploaded_at
    FROM movies ORDER BY uploaded_at DESC
  `);
  res.render('admin/dashboard', { movies, title: 'Admin Dashboard - Kilo MOVIES' });
});

// Upload movie
app.post('/admin/upload', requireAdmin, upload.single('poster'), async (req, res) => {
  const { title, description, videoUrl } = req.body;
  const posterFile = req.file;

  if (!title || !videoUrl) {
    return res.status(400).send('Title and video URL are required');
  }

  await execute(
    'INSERT INTO movies (title, description, video_url, poster_filename, poster_data, poster_mime_type) VALUES (?, ?, ?, ?, ?, ?)',
    [
      title,
      description || '',
      videoUrl.trim(),
      null,
      posterFile ? posterFile.buffer : null,
      posterFile ? posterFile.mimetype : null
    ]
  );

  res.redirect('/admin/dashboard');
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
