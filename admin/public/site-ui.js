// Public interactions: tabs, dialogs, lightbox, site search and toasts.
// Static file, no inline code, so it runs under the site's Content-Security-Policy.
// Native <dialog> provides focus trapping, Escape to close and focus return.
(function () {
  'use strict';

  var LANG = document.documentElement.lang === 'hi' ? 'hi' : 'en';
  var STR = {
    en: { prev: 'Previous image', next: 'Next image', close: 'Close', viewer: 'Image viewer', zoom: 'Click to zoom', noResults: 'No matching pages', results: 'results' },
    hi: { prev: 'पिछली छवि', next: 'अगली छवि', close: 'बंद करें', viewer: 'छवि दर्शक', zoom: 'ज़ूम करने के लिए क्लिक करें', noResults: 'कोई मेल खाता पृष्ठ नहीं', results: 'परिणाम' }
  }[LANG];

  // ---------- Media slider: fade, keyboard, swipe and consent-safe public media ----------
  function initMediaSlider(root) {
    var slides = Array.prototype.slice.call(root.querySelectorAll('.media-slider__slide'));
    var dots = Array.prototype.slice.call(root.querySelectorAll('[data-slide]'));
    var prev = root.querySelector('[data-slider-prev]');
    var next = root.querySelector('[data-slider-next]');
    if (!slides.length) return;
    var index = 0;
    var timer = null;
    var hover = false;
    var focusInside = false;
    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var autoplay = root.getAttribute('data-autoplay') === 'true';
    var interval = Math.max(3, Math.min(15, Number(root.getAttribute('data-interval')) || 5)) * 1000;

    function stopTimer() {
      if (timer) { window.clearTimeout(timer); timer = null; }
    }
    function pauseVideos() {
      slides.forEach(function (slide) {
        var video = slide.querySelector('video');
        if (video) video.pause();
      });
    }
    function syncSlide(playVideo) {
      slides.forEach(function (slide, i) {
        var active = i === index;
        slide.classList.toggle('is-active', active);
        slide.setAttribute('aria-hidden', active ? 'false' : 'true');
        var video = slide.querySelector('video');
        if (video) {
          if (active && playVideo && autoplay && !reduceMotion) {
            video.play().catch(function () {});
          } else {
            video.pause();
          }
        }
      });
      dots.forEach(function (dot, i) {
        var active = i === index;
        dot.setAttribute('aria-selected', active ? 'true' : 'false');
        dot.tabIndex = active ? 0 : -1;
      });
    }
    function schedule() {
      stopTimer();
      if (!autoplay || reduceMotion || hover || focusInside || document.hidden) return;
      var active = slides[index];
      var video = active ? active.querySelector('video') : null;
      if (!video) timer = window.setTimeout(function () { go(index + 1); }, interval);
    }
    function go(nextIndex) {
      if (!slides.length) return;
      index = (nextIndex + slides.length) % slides.length;
      stopTimer();
      syncSlide(true);
      schedule();
    }
    slides.forEach(function (slide, i) {
      if (i !== 0) slide.setAttribute('aria-hidden', 'true');
      var video = slide.querySelector('video');
      if (video) video.addEventListener('ended', function () { if (i === index) go(index + 1); });
    });
    syncSlide(true);
    if (prev) prev.addEventListener('click', function () { go(index - 1); });
    if (next) next.addEventListener('click', function () { go(index + 1); });
    dots.forEach(function (dot, i) { dot.addEventListener('click', function () { go(i); }); });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
    });
    root.addEventListener('mouseenter', function () { hover = true; stopTimer(); pauseVideos(); });
    root.addEventListener('mouseleave', function () { hover = false; syncSlide(true); schedule(); });
    root.addEventListener('focusin', function () { focusInside = true; stopTimer(); });
    root.addEventListener('focusout', function () {
      window.setTimeout(function () {
        focusInside = root.contains(document.activeElement);
        if (!focusInside) schedule();
      }, 0);
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { stopTimer(); pauseVideos(); }
      else { syncSlide(true); schedule(); }
    });
    var startX = null;
    root.addEventListener('touchstart', function (e) { startX = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : null; }, { passive: true });
    root.addEventListener('touchend', function (e) {
      if (startX === null || !e.changedTouches || !e.changedTouches[0]) return;
      var dx = e.changedTouches[0].clientX - startX;
      startX = null;
      if (Math.abs(dx) > 40) go(dx < 0 ? index + 1 : index - 1);
    }, { passive: true });
    schedule();
  }
  document.querySelectorAll('[data-media-slider]').forEach(initMediaSlider);

  // ---------- Tabs: arrow keys, Home and End, roving tabindex ----------
  function initTabs(root) {
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
    if (!tabs.length) return;
    var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
    var start = 0;
    tabs.forEach(function (t, i) { if (t.getAttribute('aria-selected') === 'true') start = i; });

    function select(i, focus) {
      tabs.forEach(function (t, j) {
        var on = j === i;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        if (panels[j]) panels[j].hidden = !on;
      });
      if (focus) tabs[i].focus();
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(i, false); });
      t.addEventListener('keydown', function (e) {
        var n = null;
        if (e.key === 'ArrowRight') n = (i + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') n = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') n = 0;
        else if (e.key === 'End') n = tabs.length - 1;
        if (n !== null) { e.preventDefault(); select(n, true); }
      });
    });
    select(start, false);
  }
  document.querySelectorAll('[data-tabs]').forEach(initTabs);

  // ---------- Site search: indexes the site navigation ----------
  var search = document.getElementById('site-search');
  var sInput = document.getElementById('site-search-input');
  var sList = document.getElementById('site-search-results');
  var sStatus = document.getElementById('site-search-status');
  var entries = [];
  var matches = [];
  var active = -1;
  var searchSeq = 0;

  function collectEntries() {
    var seen = {};
    entries = [];
    document.querySelectorAll('#site-nav a[href]').forEach(function (a) {
      var href = a.getAttribute('href');
      if (!href || seen[href]) return;
      seen[href] = true;
      var label = (a.textContent || '').replace(/\s+/g, ' ').trim();
      if (label) entries.push({ label: label, href: href });
    });
  }

  function setActive(i) {
    active = i;
    var opts = sList.querySelectorAll('[role="option"]');
    opts.forEach(function (o, j) { o.setAttribute('aria-selected', j === i ? 'true' : 'false'); });
    if (i >= 0 && opts[i]) {
      sInput.setAttribute('aria-activedescendant', opts[i].id);
      opts[i].scrollIntoView({ block: 'nearest' });
    } else {
      sInput.removeAttribute('aria-activedescendant');
    }
  }

  function displayMatches(items) {
    matches = items;
    sList.textContent = '';
    matches.forEach(function (m, i) {
      var li = document.createElement('li');
      li.id = 'site-search-opt-' + i;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.className = 'search-result';
      var name = document.createElement('span');
      name.textContent = m.label;
      var path = document.createElement('small');
      path.textContent = m.href;
      if (m.type) {
        var kind = document.createElement('span');
        kind.className = 'search-result__type';
        kind.textContent = m.type;
        li.insertBefore(kind, name);
      }
      li.appendChild(name);
      li.appendChild(path);
      li.addEventListener('click', function () { window.location.href = m.href; });
      sList.appendChild(li);
    });
    sStatus.textContent = matches.length ? matches.length + ' ' + STR.results : STR.noResults;
    setActive(-1);
  }

  function renderResults(q) {
    q = q.trim();
    var seq = ++searchSeq;
    var lower = q.toLowerCase();
    var navMatches = lower
      ? entries.filter(function (en) { return en.label.toLowerCase().indexOf(lower) !== -1; })
      : entries.slice(0, 12);
    displayMatches(navMatches);
    if (q.length < 2) return;

    var lang = document.documentElement.lang === 'hi' ? 'hi' : 'en';
    fetch('/api/public/search?q=' + encodeURIComponent(q) + '&lang=' + lang, { credentials: 'same-origin' })
      .then(function (response) { return response.ok ? response.json() : { results: [] }; })
      .then(function (data) {
        if (seq !== searchSeq) return;
        var seen = {};
        var merged = navMatches.slice();
        (data.results || []).forEach(function (item) {
          if (!seen[item.href]) {
            seen[item.href] = true;
            merged.push({ label: item.label, href: item.href, type: item.type });
          }
        });
        navMatches.forEach(function (item) { seen[item.href] = true; });
        displayMatches(merged.slice(0, 24));
      })
      .catch(function () {
        if (seq === searchSeq) displayMatches(navMatches);
      });
  }

  function openSearch() {
    if (!search || search.open) return;
    collectEntries();
    sInput.value = '';
    renderResults('');
    search.showModal();
    sInput.focus();
  }

  if (search && sInput && sList) {
    sInput.addEventListener('input', function () { renderResults(sInput.value); });
    sInput.addEventListener('keydown', function (e) {
      var n = matches.length;
      if (e.key === 'ArrowDown') { e.preventDefault(); if (n) setActive(active < n - 1 ? active + 1 : 0); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (n) setActive(active > 0 ? active - 1 : n - 1); }
      else if (e.key === 'Enter') {
        var pick = active >= 0 ? matches[active] : matches[0];
        if (pick) { e.preventDefault(); window.location.href = pick.href; }
      }
    });
  }

  // "/" opens search from anywhere that is not a text field
  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (search && !search.open) { e.preventDefault(); openSearch(); }
  });

  // ---------- Lightbox: keyboard, swipe, click to zoom ----------
  var lightbox = null;
  var lbItems = [];
  var lbIndex = 0;
  var lbImg, lbCap, lbCount;

  function makeButton(cls, label, text, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.setAttribute('aria-label', label);
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  function buildLightbox() {
    lightbox = document.createElement('dialog');
    lightbox.className = 'lightbox';
    lightbox.setAttribute('data-dismissable', '');
    lightbox.setAttribute('aria-label', STR.viewer);

    var bar = document.createElement('div');
    bar.className = 'lightbox__bar';
    lbCount = document.createElement('span');
    lbCount.className = 'lightbox__count';
    lbCount.setAttribute('aria-live', 'polite');
    bar.appendChild(lbCount);
    bar.appendChild(makeButton('lightbox__btn', STR.close, '×', function () { lightbox.close(); }));

    var stage = document.createElement('div');
    stage.className = 'lightbox__stage';
    var figure = document.createElement('figure');
    figure.className = 'lightbox__figure';
    lbImg = document.createElement('img');
    lbImg.title = STR.zoom;
    lbImg.addEventListener('click', function () { lbImg.classList.toggle('is-zoomed'); });
    lbCap = document.createElement('figcaption');
    figure.appendChild(lbImg);
    figure.appendChild(lbCap);

    stage.appendChild(makeButton('lightbox__btn', STR.prev, '‹', function () { step(-1); }));
    stage.appendChild(figure);
    stage.appendChild(makeButton('lightbox__btn', STR.next, '›', function () { step(1); }));

    lightbox.appendChild(bar);
    lightbox.appendChild(stage);

    lightbox.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
    });
    lightbox.addEventListener('close', function () { lbImg.classList.remove('is-zoomed'); });

    var startX = null;
    lightbox.addEventListener('touchstart', function (e) { startX = e.changedTouches[0].clientX; }, { passive: true });
    lightbox.addEventListener('touchend', function (e) {
      if (startX === null) return;
      var dx = e.changedTouches[0].clientX - startX;
      startX = null;
      if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
    }, { passive: true });

    document.body.appendChild(lightbox);
  }

  function showItem(i) {
    lbIndex = (i + lbItems.length) % lbItems.length;
    var item = lbItems[lbIndex];
    lbImg.src = item.href;
    lbImg.alt = item.alt;
    lbCap.textContent = item.caption;
    lbCount.textContent = (lbIndex + 1) + ' / ' + lbItems.length;
    lbImg.classList.remove('is-zoomed');
  }

  function step(d) { if (lbItems.length > 1) showItem(lbIndex + d); }

  function openLightbox(anchor, anchors) {
    if (!lightbox) buildLightbox();
    lbItems = anchors.map(function (a) {
      var img = a.querySelector('img');
      return {
        href: a.getAttribute('href'),
        alt: img ? (img.getAttribute('alt') || '') : (a.getAttribute('data-alt') || ''),
        caption: a.getAttribute('data-caption') || ''
      };
    });
    var idx = anchors.indexOf(anchor);
    showItem(idx < 0 ? 0 : idx);
    lightbox.showModal();
  }

  // ---------- One click handler for every interactive control ----------
  document.addEventListener('click', function (e) {
    var target = e.target;
    if (!target || !target.closest) return;

    var lb = target.closest('a[data-lightbox]');
    if (lb) {
      e.preventDefault();
      var group = lb.closest('[data-lightbox-group]');
      var anchors = group
        ? Array.prototype.slice.call(group.querySelectorAll('a[data-lightbox]'))
        : [lb];
      openLightbox(lb, anchors);
      return;
    }

    var opener = target.closest('[data-dialog-open]');
    if (opener) {
      var dlg = document.getElementById(opener.getAttribute('data-dialog-open'));
      if (dlg === search) openSearch();
      else if (dlg && typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
      return;
    }

    var closer = target.closest('[data-dialog-close]');
    if (closer) {
      var parent = closer.closest('dialog');
      if (parent) parent.close();
      return;
    }

    // A click on the backdrop lands on the dialog element itself.
    if (target.tagName === 'DIALOG' && target.open && target.hasAttribute('data-dismissable')) {
      target.close();
    }
  });

  // ---------- Toasts: window.aasToast(message, tone) ----------
  window.aasToast = function (message, tone) {
    var region = document.querySelector('.toast-region');
    if (!region) {
      region = document.createElement('div');
      region.className = 'toast-region';
      region.setAttribute('role', 'status');
      region.setAttribute('aria-live', 'polite');
      document.body.appendChild(region);
    }
    var t = document.createElement('div');
    t.className = 'toast' + (tone ? ' toast--' + tone : '');
    t.textContent = String(message);
    region.appendChild(t);
    setTimeout(function () { t.remove(); }, 5000);
  };
})();

// Privacy-preserving aggregate page views. No cookies, identifiers, IP retention or third-party calls.
(() => {
  const match = window.location.pathname.match(/^\/s\/(en|hi)(?:\/(.+?))?\/?$/);
  if (!match) return;
  const locale = match[1];
  const slug = (match[2] || 'home').replaceAll('/', '-').toLowerCase();
  try {
    fetch('/api/public/analytics/view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, locale }),
      credentials: 'omit',
      keepalive: true,
    }).catch(() => {});
  } catch { /* Analytics must never interfere with page rendering. */ }
})();

// ---------- Theme toggle: dark ↔ light, icon ☀ / ☾ ----------
(function () {
  'use strict';
  var KEY = 'aas-theme';
  var root = document.documentElement;

  function stored() {
    try { return localStorage.getItem(KEY); }
    catch (e) { return null; }
  }

  function effective() {
    var s = stored();
    if (s === 'dark' || s === 'light') return s;
    if (root.getAttribute('data-theme') === 'dark') return 'dark';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function apply(mode) {
    root.setAttribute('data-theme', mode);
    update(mode);
  }

  function update(mode) {
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      var isDark = mode === 'dark';
      btn.textContent = isDark ? '☀' : '☾';
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      btn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      btn.setAttribute('title', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    });
  }

  var mode = effective();
  if (stored()) apply(mode); else update(mode);

  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-theme-toggle]') : null;
    if (!btn) return;
    var next = effective() === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, next); } catch (err) {}
    apply(next);
  });
})();

// ---------- Visitor colour palettes ----------
(function () {
  'use strict';
  var KEY = 'aas-palette';
  var root = document.documentElement;
  var dialog = document.getElementById('site-palette');
  var choices = Array.prototype.slice.call(document.querySelectorAll('[data-palette-choice]'));
  var paletteIds = (root.getAttribute('data-palette-ids') || '').split(',').filter(Boolean);

  function isPalette(value) {
    return paletteIds.indexOf(value) !== -1;
  }

  function update(palette) {
    root.setAttribute('data-palette', palette);
    choices.forEach(function (button) {
      button.setAttribute('aria-pressed', button.getAttribute('data-palette-choice') === palette ? 'true' : 'false');
    });
  }

  var palette = root.getAttribute('data-palette') || root.getAttribute('data-default-palette') || paletteIds[0] || '';
  try {
    var saved = localStorage.getItem(KEY);
    if (isPalette(saved)) palette = saved;
  } catch (error) {
  }
  if (isPalette(palette)) update(palette);

  document.addEventListener('click', function (e) {
    var target = e.target;
    if (!target || !target.closest) return;
    if (target.closest('[data-palette-open]')) {
      if (dialog && !dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
      return;
    }
    var choice = target.closest('[data-palette-choice]');
    if (!choice) return;
    var next = choice.getAttribute('data-palette-choice');
    if (!isPalette(next)) return;
    update(next);
    try { localStorage.setItem(KEY, next); } catch (error) {}
    if (dialog && dialog.open) dialog.close();
  });
})();
