require('dotenv').config();
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const { initDB, query, execute, getLastID, saveDB } = require('./database/init');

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
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    let dest = 'uploads/';
    if (file.fieldname === 'poster') {
      dest = 'uploads/posters/';
    }
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    cb(null, dest);
  },
  filename: (req, file, cb) => {
    const uniqueName = Date.now() + '-' + path.extname(file.originalname);
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 3000 * 1024 * 1024 }, // 3GB
  fileFilter: (req, file, cb) => {
    const allowedVideo = /mp4|webm|ogg|mov|avi|mkv/;
    const allowedImage = /jpg|jpeg|png|gif|webp/;
    const ext = path.extname(file.originalname).toLowerCase().slice(1);

    if (file.fieldname === 'poster' && allowedImage.test(ext)) {
      cb(null, true);
    } else if (file.fieldname === 'video' && allowedVideo.test(ext)) {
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
    movies = query('SELECT * FROM movies WHERE title LIKE ? ORDER BY uploaded_at DESC', [`%${search}%`]);
  } else {
    movies = query('SELECT * FROM movies ORDER BY uploaded_at DESC');
  }
  res.render('index', { movies, search, title: 'Kilo MOVIES' });
});

// Movie detail page
app.get('/movie/:id', async (req, res) => {
  const movieId = req.params.id;
  const movies = query('SELECT * FROM movies WHERE id = ?', [movieId]);
  
  if (movies.length === 0) {
    return res.status(404).send('Movie not found');
  }

  const movie = movies[0];
  const comments = query('SELECT * FROM comments WHERE movie_id = ? ORDER BY created_at DESC', [movieId]);

  res.render('movie', { movie, comments, title: movie.title + ' - Kilo MOVIES' });
});

// Add comment
app.post('/movie/:id/comment', async (req, res) => {
  const movieId = req.params.id;
  const { name, comment } = req.body;

  if (!name || !comment) {
    return res.status(400).send('Name and comment are required');
  }

  execute('INSERT INTO comments (movie_id, name, comment) VALUES (?, ?, ?)', [movieId, name, comment]);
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
  const movies = query('SELECT * FROM movies ORDER BY uploaded_at DESC');
  res.render('admin/dashboard', { movies, title: 'Admin Dashboard - Kilo MOVIES' });
});

// Upload movie
app.post('/admin/upload', requireAdmin, upload.fields([
  { name: 'video', maxCount: 1 },
  { name: 'poster', maxCount: 1 }
]), async (req, res) => {
  const { title, description } = req.body;
  const videoFile = req.files['video'];
  const posterFile = req.files['poster'];

  if (!title || !videoFile) {
    return res.status(400).send('Title and video file are required');
  }

  const filename = videoFile[0].filename;
  const posterFilename = posterFile ? posterFile[0].filename : null;

  execute(
    'INSERT INTO movies (title, description, filename, poster_filename) VALUES (?, ?, ?, ?)',
    [title, description || '', filename, posterFilename]
  );

  res.redirect('/admin/dashboard');
});

// Delete movie
app.post('/admin/delete/:id', requireAdmin, async (req, res) => {
  const movieId = req.params.id;
  const movies = query('SELECT * FROM movies WHERE id = ?', [movieId]);

  if (movies.length > 0) {
    const movie = movies[0];
    
    // Delete files
    const videoPath = path.join(__dirname, 'uploads', movie.filename);
    if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);

    if (movie.poster_filename) {
      const posterPath = path.join(__dirname, 'uploads', 'posters', movie.poster_filename);
      if (fs.existsSync(posterPath)) fs.unlinkSync(posterPath);
    }

    execute('DELETE FROM comments WHERE movie_id = ?', [movieId]);
    execute('DELETE FROM movies WHERE id = ?', [movieId]);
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
