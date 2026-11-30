function getVideoLinks(videoUrl) {
  if (!videoUrl) {
    return { video_type: 'link', player_url: null, source_url: null, download_url: null };
  }

  let url;
  try {
    url = new URL(videoUrl);
  } catch (error) {
    return { video_type: 'link', player_url: null, source_url: null, download_url: null };
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    return { video_type: 'link', player_url: null, source_url: null, download_url: null };
  }

  const sourceUrl = url.href;
  const host = url.hostname.toLowerCase();
  if (host === 'drive.google.com') {
    const pathId = url.pathname.match(/^\/file\/d\/([^/]+)/);
    const fileId = pathId ? pathId[1] : url.searchParams.get('id');
    if (fileId && /^[A-Za-z0-9_-]+$/.test(fileId)) {
      return {
        video_type: 'embed',
        player_url: `https://drive.google.com/file/d/${fileId}/preview`,
        source_url: url.href,
        download_url: `https://drive.google.com/uc?export=download&id=${fileId}`
      };
    }
  }

  const youtubeHosts = [
    'youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be',
    'youtube-nocookie.com', 'www.youtube-nocookie.com'
  ];
  if (youtubeHosts.includes(host)) {
    let videoId = host === 'youtu.be' ? url.pathname.slice(1).split('/')[0] : url.searchParams.get('v');
    if (!videoId) {
      const pathMatch = url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/);
      videoId = pathMatch && pathMatch[1];
    }

    if (videoId && /^[A-Za-z0-9_-]+$/.test(videoId)) {
      return {
        video_type: 'embed',
        player_url: `https://www.youtube-nocookie.com/embed/${videoId}`,
        source_url: url.href,
        download_url: null
      };
    }

    return { video_type: 'link', player_url: null, source_url: url.href, download_url: null };
  }

  let downloadUrl = sourceUrl;
  if (host === 'res.cloudinary.com' && !url.searchParams.has('signature')) {
    const uploadPath = '/video/upload/';
    const uploadIndex = url.pathname.indexOf(uploadPath);
    if (uploadIndex !== -1) {
      const afterUpload = url.pathname.slice(uploadIndex + uploadPath.length);
      const firstSegment = afterUpload.split('/')[0];
      if (!firstSegment.split(',').includes('fl_attachment')) {
        url.pathname = `${url.pathname.slice(0, uploadIndex + uploadPath.length)}fl_attachment/${afterUpload}`;
        downloadUrl = url.href;
      }
    }
  }

  return {
    video_type: 'video',
    player_url: sourceUrl,
    source_url: sourceUrl,
    download_url: downloadUrl
  };
}

module.exports = { getVideoLinks };