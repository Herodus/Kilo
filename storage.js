const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
const tus = require('tus-js-client');

const CONTENT_TYPES = {
  '.avi': 'video/x-msvideo',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.mp4': 'video/mp4',
  '.ogg': 'video/ogg',
  '.ogv': 'video/ogg',
  '.png': 'image/png',
  '.webm': 'video/webm',
  '.webp': 'image/webp'
};

let cachedClient;
let cachedConfig;

function getStorageConfig() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'kilo-movies';

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Supabase Storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(supabaseUrl);
  } catch (error) {
    throw new Error('SUPABASE_URL must be a valid URL.');
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('SUPABASE_URL must use HTTP or HTTPS.');
  }

  return { supabaseUrl: parsedUrl.origin, serviceRoleKey, bucket };
}

function getStorageClient(config) {
  const cacheKey = `${config.supabaseUrl}:${config.bucket}:${config.serviceRoleKey}`;
  if (!cachedClient || cachedConfig !== cacheKey) {
    cachedClient = createClient(config.supabaseUrl, config.serviceRoleKey, {
      auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false }
    });
    cachedConfig = cacheKey;
  }
  return cachedClient;
}

function getContentType(fileName) {
  const extension = path.extname(fileName).toLowerCase();
  const contentType = CONTENT_TYPES[extension];
  if (!contentType) throw new Error('Unsupported file type.');
  return contentType;
}

function createStorageObjectPath(folder, fileName) {
  if (!['posters', 'videos'].includes(folder)) throw new Error('Unsupported storage folder.');
  const extension = path.extname(fileName).toLowerCase();
  if (!CONTENT_TYPES[extension]) throw new Error('Unsupported file type.');
  return `${folder}/${crypto.randomUUID()}${extension}`;
}

function getResumableUploadEndpoint(supabaseUrl) {
  const url = new URL(supabaseUrl);
  const projectMatch = url.hostname.match(/^([^.]+)\.supabase\.co$/);
  if (projectMatch) url.hostname = `${projectMatch[1]}.storage.supabase.co`;
  url.pathname = '/storage/v1/upload/resumable';
  url.search = '';
  return url.toString();
}

function uploadFileToStorage(file, folder) {
  const config = getStorageConfig();
  const supabase = getStorageClient(config);
  const objectPath = createStorageObjectPath(folder, file.originalname);
  const contentType = getContentType(file.originalname);

  return new Promise((resolve, reject) => {
    const upload = new tus.Upload(fs.createReadStream(file.path), {
      endpoint: getResumableUploadEndpoint(config.supabaseUrl),
      headers: {
        apikey: config.serviceRoleKey,
        authorization: `Bearer ${config.serviceRoleKey}`
      },
      metadata: {
        bucketName: config.bucket,
        objectName: objectPath,
        contentType,
        cacheControl: '3600'
      },
      chunkSize: 6 * 1024 * 1024,
      uploadSize: fs.statSync(file.path).size,
      retryDelays: [0, 1000, 3000, 5000, 10000],
      onError: reject,
      onSuccess: () => {
        const { data } = supabase.storage.from(config.bucket).getPublicUrl(objectPath);
        resolve({ objectPath, publicUrl: data.publicUrl });
      }
    });

    upload.start();
  });
}

async function removeStorageObject(objectPath) {
  const config = getStorageConfig();
  const { error } = await getStorageClient(config).storage.from(config.bucket).remove([objectPath]);
  if (error) throw error;
}

module.exports = {
  createStorageObjectPath,
  getContentType,
  getResumableUploadEndpoint,
  removeStorageObject,
  uploadFileToStorage
};