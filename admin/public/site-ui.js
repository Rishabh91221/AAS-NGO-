// Public interactions: tabs, dialogs, lightbox, site search and toasts.
// Static file, no inline code, so it runs under the site's Content-Security-Policy.
// Native <dialog> provides focus trapping, Escape to close and focus return.
(function () {
  'use strict';

  var LANG = document.documentElement.lang === 'hi' ? 'hi' : 'en';
  var STR = {
    en: { prev: 'Previous image', next: 'Next image', close: 'Close', viewer: 'Image viewer', zoom: 'Click to zoom', noResults: 'No matching pages', results: 'results', pause: 'Pause slideshow', play: 'Play slideshow' },
    hi: { prev: 'पिछली छवि', next: 'अगली छवि', close: 'बंद करें', viewer: 'छवि दर्शक', zoom: 'ज़ूम करने के लिए क्लिक करें', noResults: 'कोई मेल खाता पृष्ठ नहीं', results: 'परिणाम', pause: 'स्लाइडशो रोकें', play: 'स्लाइडशो चलाएँ' }
  }[LANG];

  // ---------- Media slider: fade, keyboard, swipe and consent-safe public media ----------
  function initMediaSlider(root) {
    var slides = Array.prototype.slice.call(root.querySelectorAll('.media-slider__slide'));
    var dots = Array.prototype.slice.call(root.querySelectorAll('[data-slide]'));
    var prev = root.querySelector('[data-slider-prev]');
    var next = root.querySelector('[data-slider-next]');
    var toggle = root.querySelector('[data-slider-toggle]');
    if (!slides.length) return;
    var index = 0;
    var timer = null;
    var hover = false;
    var focusInside = false;
    var userPaused = false;
    var pointerActivation = false;
    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var autoplay = root.getAttribute('data-autoplay') === 'true';
    var interval = Math.max(3, Math.min(15, Number(root.getAttribute('data-interval')) || 5)) * 1000;
    if (toggle && (!autoplay || reduceMotion)) toggle.hidden = true;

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
          if (active && playVideo && autoplay && !reduceMotion && !userPaused) {
            video.play().catch(function () {});
          } else {
            video.pause();
          }
        }
      });
      dots.forEach(function (dot, i) {
        var active = i === index;
        dot.setAttribute('aria-pressed', active ? 'true' : 'false');
        dot.tabIndex = active ? 0 : -1;
      });
    }
    function syncToggle() {
      if (!toggle) return;
      var label = userPaused ? STR.play : STR.pause;
      toggle.textContent = userPaused ? '▶' : 'Ⅱ';
      toggle.setAttribute('aria-pressed', userPaused ? 'true' : 'false');
      toggle.setAttribute('aria-label', label);
      toggle.title = label;
    }
    function schedule() {
      stopTimer();
      if (!autoplay || userPaused || slides.length < 2 || reduceMotion || hover || focusInside || document.hidden) return;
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
    dots.forEach(function (dot, i) {
      dot.addEventListener('click', function () { go(i); });
      dot.addEventListener('keydown', function (e) {
        var target = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') target = (i + 1) % dots.length;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') target = (i - 1 + dots.length) % dots.length;
        else if (e.key === 'Home') target = 0;
        else if (e.key === 'End') target = dots.length - 1;
        if (target === null) return;
        e.preventDefault();
        e.stopPropagation();
        go(target);
        dots[target].focus();
      });
    });
    root.addEventListener('pointerdown', function () { pointerActivation = true; }, true);
    root.addEventListener('pointerup', function () {
      window.setTimeout(function () { pointerActivation = false; }, 0);
    }, true);
    root.addEventListener('pointercancel', function () { pointerActivation = false; }, true);
    if (toggle) toggle.addEventListener('click', function () {
      userPaused = !userPaused;
      if (userPaused) {
        stopTimer();
        pauseVideos();
      } else {
        hover = false;
        focusInside = false;
        syncSlide(true);
        schedule();
      }
      syncToggle();
    });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
    });
    root.addEventListener('mouseenter', function () { hover = true; stopTimer(); pauseVideos(); });
    root.addEventListener('mouseleave', function () { hover = false; syncSlide(true); schedule(); });
    root.addEventListener('focusin', function () {
      if (pointerActivation) return;
      focusInside = true;
      stopTimer();
      pauseVideos();
      if (autoplay && !userPaused) {
        userPaused = true;
        syncToggle();
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { stopTimer(); pauseVideos(); }
      else { syncSlide(true); schedule(); }
    });
    var startX = null;
    var startY = null;
    root.addEventListener('touchstart', function (e) {
      var touch = e.changedTouches && e.changedTouches[0];
      if (!touch || (e.target.closest && e.target.closest('button'))) {
        startX = null;
        startY = null;
        return;
      }
      startX = touch.clientX;
      startY = touch.clientY;
    }, { passive: true });
    root.addEventListener('touchend', function (e) {
      var touch = e.changedTouches && e.changedTouches[0];
      if (startX === null || startY === null || !touch) return;
      var dx = touch.clientX - startX;
      var dy = touch.clientY - startY;
      startX = null;
      startY = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.25) go(dx < 0 ? index + 1 : index - 1);
    }, { passive: true });
    root.addEventListener('touchcancel', function () { startX = null; startY = null; }, { passive: true });
    syncToggle();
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
    var startY = null;
    lightbox.addEventListener('touchstart', function (e) {
      var touch = e.changedTouches && e.changedTouches[0];
      if (!touch) return;
      startX = touch.clientX;
      startY = touch.clientY;
    }, { passive: true });
    lightbox.addEventListener('touchend', function (e) {
      var touch = e.changedTouches && e.changedTouches[0];
      if (startX === null || startY === null || !touch) return;
      var dx = touch.clientX - startX;
      var dy = touch.clientY - startY;
      startX = null;
      startY = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.25) step(dx < 0 ? 1 : -1);
    }, { passive: true });
    lightbox.addEventListener('touchcancel', function () { startX = null; startY = null; }, { passive: true });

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

// ---------- Theme preference: system → dark → light → system ----------
(function () {
  'use strict';
  var KEY = 'aas-theme';
  var root = document.documentElement;

  function stored() {
    try { return localStorage.getItem(KEY); }
    catch (e) { return null; }
  }

  function readPreference() {
    var value = stored();
    return value === 'dark' || value === 'light' ? value : 'system';
  }

  var selectedPreference = readPreference();
  function preference() { return selectedPreference; }
  var systemTheme = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function effective(value) {
    if (value === 'dark' || value === 'light') return value;
    return systemTheme && systemTheme.matches ? 'dark' : 'light';
  }

  function update() {
    var selected = preference();
    var mode = effective(selected);
    var labels = {
      en: {
        system: 'Theme set to system. Switch to dark mode.',
        dark: 'Theme set to dark. Switch to light mode.',
        light: 'Theme set to light. Switch to system mode.'
      },
      hi: {
        system: 'थीम सिस्टम के अनुसार है। गहरे मोड पर जाएँ।',
        dark: 'गहरा मोड चालू है। हल्के मोड पर जाएँ।',
        light: 'हल्का मोड चालू है। सिस्टम थीम पर जाएँ।'
      }
    };
    var lang = root.lang === 'hi' ? 'hi' : 'en';
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.removeAttribute('aria-pressed');
      btn.setAttribute('aria-label', labels[lang][selected]);
      btn.setAttribute('title', labels[lang][selected]);
      btn.setAttribute('data-theme-mode', selected);
    });
  }

  function apply(nextPreference) {
    if (nextPreference) selectedPreference = nextPreference;
    var selected = preference();
    if (selected === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', selected);
    update();
  }

  apply();
  if (systemTheme) {
    if (systemTheme.addEventListener) systemTheme.addEventListener('change', update);
    else if (systemTheme.addListener) systemTheme.addListener(update);
  }
  window.addEventListener('storage', function (event) {
    if (event.key === KEY) {
      selectedPreference = readPreference();
      apply();
    }
  });

  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-theme-toggle]') : null;
    if (!btn) return;
    var selected = preference();
    var next = selected === 'system' ? 'dark' : selected === 'dark' ? 'light' : 'system';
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

// Message strip and pop-up. Dismissals last for the browser session.
(function () {
  'use strict';
  var strip = document.querySelector('[data-engage-strip]');
  var popup = document.querySelector('[data-engage-popup]');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function seen(key) { try { return sessionStorage.getItem(key) === '1'; } catch (e) { return false; } }
  function mark(key) { try { sessionStorage.setItem(key, '1'); } catch (e) {} }

  if (strip && !seen('aas-strip-closed')) {
    var messages = [];
    try { messages = JSON.parse(strip.getAttribute('data-messages') || '[]'); } catch (e) {}
    var text = strip.querySelector('[data-engage-text]');
    var index = 0;
    var timer = null;
    var paused = false;
    function show(i) {
      if (!messages.length) return;
      index = (i + messages.length) % messages.length;
      text.classList.add('is-fading');
      setTimeout(function () {
        text.textContent = messages[index];
        text.classList.remove('is-fading');
      }, reduce ? 0 : 260);
    }
    function start() {
      if (reduce || messages.length < 2) return;
      stop();
      timer = setInterval(function () { if (!paused) show(index + 1); }, 7000);
    }
    function stop() { if (timer) clearInterval(timer); timer = null; }
    show(0);
    strip.hidden = false;
    start();
    strip.addEventListener('mouseenter', function () { paused = true; });
    strip.addEventListener('mouseleave', function () { paused = false; });
    strip.addEventListener('focusin', function () { paused = true; });
    strip.addEventListener('focusout', function () { paused = false; });
    strip.querySelector('[data-engage-strip-close]').addEventListener('click', function () {
      stop();
      strip.hidden = true;
      mark('aas-strip-closed');
    });
  }

  if (popup && !seen('aas-popup-shown')) {
    var popupTimer = setTimeout(function () {
      popup.hidden = false;
      mark('aas-popup-shown');
    }, reduce ? 0 : 20000);
    function closePopup() {
      clearTimeout(popupTimer);
      popup.hidden = true;
    }
    popup.querySelector('[data-engage-popup-close]').addEventListener('click', closePopup);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !popup.hidden) closePopup();
    });
  }
})();

// Homepage: activity filter, count-up figures and scroll reveal. Reduced-motion visitors get no animation.
(function () {
  'use strict';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.add('js');

  var chips = document.querySelectorAll('[data-activity-filter]');
  var list = document.querySelector('[data-activity-list]');
  if (chips.length && list) {
    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        var key = chip.getAttribute('data-activity-filter');
        chips.forEach(function (c) {
          var on = c === chip;
          c.classList.toggle('is-active', on);
          c.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        list.querySelectorAll('[data-category]').forEach(function (item) {
          item.hidden = key !== 'all' && item.getAttribute('data-category') !== key;
        });
      });
    });
  }

  function countUp(el) {
    var target = parseInt(el.getAttribute('data-count-to'), 10) || 0;
    var suffix = el.getAttribute('data-suffix') || '';
    if (reduce) { el.textContent = target + suffix; return; }
    var start = null;
    var duration = 1400;
    function frame(ts) {
      if (start === null) start = ts;
      var p = Math.min((ts - start) / duration, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased) + suffix;
      if (p < 1) window.requestAnimationFrame(frame);
    }
    window.requestAnimationFrame(frame);
  }

  var counters = document.querySelectorAll('[data-count-to]');
  var revealItems = document.querySelectorAll('.reveal');

  if (!('IntersectionObserver' in window) || reduce) {
    counters.forEach(function (el) { el.textContent = el.getAttribute('data-count-to') + (el.getAttribute('data-suffix') || ''); });
    return;
  }

  revealItems.forEach(function (el) { el.classList.add('will-reveal'); });
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      entry.target.querySelectorAll('[data-count-to]').forEach(countUp);
      if (entry.target.hasAttribute('data-count-to')) countUp(entry.target);
      io.unobserve(entry.target);
    });
  }, { threshold: 0.15 });
  revealItems.forEach(function (el) { io.observe(el); });
  counters.forEach(function (el) { if (!el.closest('.reveal')) countUp(el); });
})();

// Homepage v2: hero slides, map pins, countdown, gallery filter and lightbox, newsletter consent.
(function () {
  'use strict';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Hero slides: auto-advance, dots, pause on hover or focus. Reduced-motion visitors advance by hand only.
  var hero = document.querySelector('[data-slider]');
  if (hero) {
    var slides = hero.querySelectorAll('[data-slide]');
    var dots = hero.querySelectorAll('[data-slide-dot]');
    var current = 0, paused = false, timer = null;
    var show = function (i) {
      current = (i + slides.length) % slides.length;
      slides.forEach(function (s, n) { s.classList.toggle('is-active', n === current); s.setAttribute('aria-hidden', n === current ? 'false' : 'true'); });
      dots.forEach(function (d, n) { d.classList.toggle('is-active', n === current); });
    };
    dots.forEach(function (d, n) { d.addEventListener('click', function () { show(n); }); });
    var start = function () { if (!reduce && slides.length > 1) timer = setInterval(function () { if (!paused) show(current + 1); }, 7000); };
    hero.addEventListener('mouseenter', function () { paused = true; });
    hero.addEventListener('mouseleave', function () { paused = false; });
    hero.addEventListener('focusin', function () { paused = true; });
    hero.addEventListener('focusout', function () { paused = false; });
    start();
  }

  // Geography: pins are placed from data attributes (inline style attributes are blocked by the content security policy)
  document.querySelectorAll('[data-pin][data-x]').forEach(function (pin) {
    pin.style.left = pin.getAttribute('data-x') + '%';
    pin.style.top = pin.getAttribute('data-y') + '%';
  });
  // Geography: pins switch the place card
  var pins = document.querySelectorAll('[data-pin]');
  var cards = document.querySelectorAll('[data-place]');
  pins.forEach(function (pin) {
    pin.addEventListener('click', function () {
      var i = pin.getAttribute('data-pin');
      pins.forEach(function (p) { var on = p === pin; p.classList.toggle('is-active', on); p.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      cards.forEach(function (c) { var on = c.getAttribute('data-place') === i; c.hidden = !on; c.classList.toggle('is-active', on); });
    });
  });

  // Upcoming session countdown: uses the next event's start time, otherwise the next Sunday at 8 a.m. IST
  var count = document.querySelector('[data-countdown]');
  if (count) {
    var target = count.getAttribute('data-starts');
    var when = target ? parseInt(target, 10) : null;
    if (!when) {
      var now = new Date();
      var ist = new Date(now.getTime() + (5.5 * 60 + now.getTimezoneOffset()) * 60000);
      var add = (7 - ist.getDay()) % 7 || 7;
      var nextSun = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + add, 2, 30);
      when = nextSun;
    }
    var set = function (k, v) { var el = count.querySelector('[data-cd="' + k + '"]'); if (el) el.textContent = v; };
    var tick = function () {
      var diff = Math.max(0, when - Date.now());
      set('d', Math.floor(diff / 86400000));
      set('h', Math.floor(diff / 3600000) % 24);
      set('m', Math.floor(diff / 60000) % 60);
    };
    tick();
    setInterval(tick, 30000);
  }

  // Gallery: filter and lightbox with keyboard navigation
  var gfilters = document.querySelectorAll('[data-gallery-filter]');
  var tiles = Array.prototype.slice.call(document.querySelectorAll('[data-gallery-item]'));
  gfilters.forEach(function (chip) {
    chip.addEventListener('click', function () {
      var key = chip.getAttribute('data-gallery-filter');
      gfilters.forEach(function (c) { var on = c === chip; c.classList.toggle('is-active', on); c.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      tiles.forEach(function (t) { t.hidden = key !== 'all' && t.getAttribute('data-category') !== key; });
    });
  });
  var box = document.querySelector('[data-lightbox]');
  if (box && tiles.length) {
    var stage = box.querySelector('[data-lightbox-stage]');
    var cap = box.querySelector('[data-lightbox-cap]');
    var idx = 0, opener = null;
    var visible = function () { return tiles.filter(function (t) { return !t.hidden; }); };
    var openAt = function (i) {
      var list = visible();
      idx = (i + list.length) % list.length;
      stage.innerHTML = list[idx].querySelector('svg').outerHTML;
      cap.textContent = list[idx].getAttribute('data-caption') || '';
    };
    tiles.forEach(function (t) {
      t.addEventListener('click', function () {
        opener = t;
        openAt(visible().indexOf(t));
        if (box.showModal) box.showModal(); else box.setAttribute('open', '');
      });
    });
    box.querySelector('[data-lightbox-prev]').addEventListener('click', function () { openAt(idx - 1); });
    box.querySelector('[data-lightbox-next]').addEventListener('click', function () { openAt(idx + 1); });
    box.querySelector('[data-lightbox-close]').addEventListener('click', function () { box.close(); });
    box.addEventListener('close', function () { if (opener) opener.focus(); });
    box.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') openAt(idx + 1);
      if (e.key === 'ArrowLeft') openAt(idx - 1);
    });
  }

  // Film play buttons: films are not yet published, so the button says so
  document.querySelectorAll('[data-play]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var card = btn.closest('.hp-film');
      var note = card && card.querySelector('p.muted');
      if (note) note.textContent = note.getAttribute('data-soon') || 'Coming soon';
      if (note && !note.getAttribute('data-soon')) note.setAttribute('data-soon', 'Coming soon');
    });
  });

  // Newsletter: the button stays disabled until consent is ticked
  var nl = document.querySelector('[data-newsletter]');
  if (nl) {
    nl.addEventListener('submit', function (e) { e.preventDefault(); });
    var consent = nl.querySelector('input[name="consent"]');
    var submit = nl.querySelector('button[type="submit"]');
    consent.addEventListener('change', function () { submit.disabled = !consent.checked; });
  }
})();

