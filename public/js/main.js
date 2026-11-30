// Kilo MOVIES - Main JavaScript

document.addEventListener('DOMContentLoaded', function() {
  // Auto-hide alerts after 5 seconds
  const alerts = document.querySelectorAll('.alert');
  alerts.forEach(function(alert) {
    setTimeout(function() {
      const bsAlert = new bootstrap.Alert(alert);
      bsAlert.close();
    }, 5000);
  });

  // Confirm delete actions
  const deleteForms = document.querySelectorAll('form[onsubmit*="confirm"]');
  deleteForms.forEach(function(form) {
    form.addEventListener('submit', function(e) {
      if (!confirm('Are you sure you want to delete this movie? This action cannot be undone.')) {
        e.preventDefault();
      }
    });
  });

  // Video player enhancements
  const video = document.querySelector('video');
  if (video) {
    // Keyboard shortcuts
    document.addEventListener('keydown', function(e) {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      
      switch(e.key) {
        case ' ':
          e.preventDefault();
          video.paused ? video.play() : video.pause();
          break;
        case 'ArrowRight':
          video.currentTime += 10;
          break;
        case 'ArrowLeft':
          video.currentTime -= 10;
          break;
        case 'f':
          if (document.fullscreenElement) {
            document.exitFullscreen();
          } else if (video.requestFullscreen) {
            video.requestFullscreen();
          }
          break;
        case 'm':
          video.muted = !video.muted;
          break;
      }
    });
  }

  // Form validation feedback
  const forms = document.querySelectorAll('form');
  forms.forEach(function(form) {
    form.addEventListener('submit', function(e) {
      const requiredFields = form.querySelectorAll('[required]');
      let valid = true;
      
      requiredFields.forEach(function(field) {
        if (!field.value.trim()) {
          valid = false;
          field.classList.add('is-invalid');
        } else {
          field.classList.remove('is-invalid');
        }
      });

      if (!valid) {
        e.preventDefault();
      }
    });
  });

  // Clear validation on input
  const inputs = document.querySelectorAll('input, textarea');
  inputs.forEach(function(input) {
    input.addEventListener('input', function() {
      if (this.value.trim()) {
        this.classList.remove('is-invalid');
      }
    });
  });

  // Add Movie form - submit via AJAX without leaving the page
  const addMovieForm = document.getElementById('addMovieForm');
  if (addMovieForm) {
    addMovieForm.addEventListener('submit', function(e) {
      e.preventDefault();
      
      const title = document.getElementById('title').value.trim();
      const videoFile = document.getElementById('videoFile').files[0];
      const alertDiv = document.getElementById('addMovieAlert');
      const btn = document.getElementById('addMovieBtn');

      if (!title || !videoFile) {
        alertDiv.innerHTML = '<div class="alert alert-danger alert-dismissible fade show"><i class="bi bi-exclamation-triangle me-1"></i>Movie title and video file are required.<button type="button" class="btn-close" data-bs-dismiss="alert"></button></div>';
        return;
      }

      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Adding...';
      alertDiv.innerHTML = '';

      const formData = new FormData(addMovieForm);

      fetch('/admin/upload', {
        method: 'POST',
        body: formData
      })
      .then(response => {
        if (response.redirected) {
          window.location.reload();
        } else if (response.ok) {
          alertDiv.innerHTML = '<div class="alert alert-success alert-dismissible fade show"><i class="bi bi-check-circle me-1"></i>Movie added successfully!<button type="button" class="btn-close" data-bs-dismiss="alert"></button></div>';
          addMovieForm.reset();
          setTimeout(() => window.location.reload(), 1000);
        } else {
          return response.text().then(text => { throw new Error(text); });
        }
      })
      .catch(error => {
        alertDiv.innerHTML = '<div class="alert alert-danger alert-dismissible fade show"><i class="bi bi-exclamation-triangle me-1"></i>' + error.message + '<button type="button" class="btn-close" data-bs-dismiss="alert"></button></div>';
      })
      .finally(() => {
        btn.disabled = false;
        btn.innerHTML = '<i class="bi bi-plus-lg me-1"></i> Add Movie';
      });
    });
  }
});
