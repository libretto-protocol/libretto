(function () {
  var KEY = 'libretto.theme';

  function current() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function syncButtons(theme) {
    var isDark = theme === 'dark';
    var label = isDark ? 'Switch to light theme' : 'Switch to dark theme';
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute('aria-label', label);
      buttons[i].setAttribute('title', label);
      buttons[i].setAttribute('aria-pressed', isDark ? 'true' : 'false');
    }
  }

  function syncFrames(theme) {
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) {
      if (frames[i].id === 'terminal-preview') continue;
      try {
        var doc = frames[i].contentDocument;
        if (doc && doc.documentElement) {
          doc.documentElement.dataset.theme = theme;
        }
      } catch {}
    }
  }

  function apply(theme) {
    var next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    syncButtons(next);
    syncFrames(next);
  }

  var initial = 'light';
  try {
    if (localStorage.getItem(KEY) === 'dark') initial = 'dark';
  } catch {}
  document.documentElement.dataset.theme = initial;

  document.addEventListener('DOMContentLoaded', function () {
    syncButtons(current());
    syncFrames(current());
  });

  document.addEventListener('click', function (event) {
    var target = event.target;
    var btn = target && target.closest ? target.closest('[data-theme-toggle]') : null;
    if (!btn) return;
    var next = current() === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, next);
    } catch {}
    apply(next);
  });

  window.addEventListener('storage', function (event) {
    if (event.key === KEY) apply(event.newValue === 'dark' ? 'dark' : 'light');
  });
})();
