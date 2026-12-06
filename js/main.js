/* ============ TOP MEDIA ============ */
(() => {
  'use strict';

  /* ---------- small helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const wrap = (v, n) => ((v % n) + n) % n;

  const root = document.documentElement;
  const body = document.body;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  const mayAutoplay = !reduceMotion && !saveData;
  const fmt = (s) => { s = Math.max(0, s || 0); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  /** a slow or metered connection gets the lighter file of every video */
  const slow = () => { const c = navigator.connection; return !!c && (c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || '') || (c.downlink > 0 && c.downlink < 1)); };

  // every video on the site is listed in data/projects.json; ask for it straight away
  const catalog = fetch('data/projects.json?v=22').then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  let wheel = null, theatre = null;

  /* ---------- two languages: English is written in the page, Kurdish (Sorani) comes from data/ku.json ----------
     Elements with data-i18n="key" (text) or data-i18n-label="key" (aria-label) swap by themselves.
     Parts that main.js draws (chapters, cards, viewer, marquee, About sentence) redraw through i18n.on(). */
  const i18n = (() => {
    const btn = $('#langBtn'), en = new Map(), enLabel = new Map(), subs = [];
    const enTitle = document.title, descTag = $('meta[name="description"]'), enDesc = descTag ? descTag.content : '';
    let lang = 'en', dict = null, asked = null;
    const load = () => asked || (asked = fetch('data/ku.json?v=1').then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((d) => (dict = d)));
    const ku = () => lang === 'ku' && !!dict;
    /** a text main.js writes itself: Kurdish when chosen, else the English given here. {name} slots are filled from vars */
    const t = (key, english, vars) => {
      const s = ku() && dict.js[key] != null ? dict.js[key] : english;
      return vars ? s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? vars[k] : '')) : s;
    };
    const page = (key, english) => (ku() && dict.page[key] != null ? dict.page[key] : english);
    /** a field of a video or chapter from projects.json, in the chosen language */
    const pick = (o, field) => (ku() && o.ku && o.ku[field]) || o[field] || '';
    const paint = () => {
      root.lang = ku() ? 'ckb' : 'en';
      root.dir = ku() ? 'rtl' : 'ltr';
      $$('[data-i18n]').forEach((el) => {
        if (!en.has(el)) en.set(el, el.innerHTML);
        const html = page(el.dataset.i18n, en.get(el));
        if (el.innerHTML !== html) el.innerHTML = html;
      });
      $$('[data-i18n-label]').forEach((el) => {
        if (!enLabel.has(el)) enLabel.set(el, el.getAttribute('aria-label'));
        el.setAttribute('aria-label', page(el.dataset.i18nLabel, enLabel.get(el)));
      });
      document.title = t('title', enTitle);
      if (descTag) descTag.content = t('desc', enDesc);
      btn.innerHTML = ku() ? '<span lang="en">EN</span>' : '<span lang="ckb">کوردی</span>';
      btn.setAttribute('aria-label', ku() ? t('switchTo', 'English') : 'کوردی — Kurdish version');
    };
    const set = (l, chosen) => {
      if (chosen) {
        try { localStorage.setItem('tm-lang', l); } catch { /* private mode: just not remembered */ }
        const u = new URL(location.href);
        if (l === 'ku') u.searchParams.set('lang', 'ku'); else u.searchParams.delete('lang');
        history.replaceState(history.state, '', u);
      }
      const go = () => {
        // keep the reader on the same part of the page while the text changes length
        const keep = chosen ? $$('main > section, main > .band, .footer').find((x) => x.getBoundingClientRect().bottom > 90) : null;
        const was = keep ? keep.getBoundingClientRect().top : 0;
        lang = l;
        paint();
        root.classList.remove('lang-wait');
        subs.forEach((fn) => fn(lang));
        measure();
        if (keep) {
          const y = scrollY + keep.getBoundingClientRect().top - was;
          if (window.__lenis) window.__lenis.scrollTo(y, { immediate: true, force: true }); else scrollTo(0, y);
        }
      };
      if (l === 'ku') load().then(go, () => { lang = 'en'; paint(); root.classList.remove('lang-wait'); });
      else go();
    };
    btn.addEventListener('click', () => set(lang === 'ku' ? 'en' : 'ku', true));
    setTimeout(() => root.classList.remove('lang-wait'), 3000);   // never keep the page hidden if something goes wrong
    return { get lang() { return lang; }, t, page, pick, set, on: (fn) => subs.push(fn) };
  })();

  // always start at the hero — the logo animation plays on every load
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  scrollTo(0, 0);

  /* ---------- one shared clock ----------
     Everything that moves uses real time (dt, in seconds), so it looks the same on 60 Hz and 144 Hz screens. */
  const ticker = (() => {
    const subs = new Set();
    let id = 0, last = 0;
    const run = (t) => {
      const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000));
      last = t;
      subs.forEach((fn) => fn(t, dt));
      id = subs.size ? requestAnimationFrame(run) : 0;
    };
    return {
      add(fn) { subs.add(fn); if (!id) { last = performance.now(); id = requestAnimationFrame(run); } },
      remove(fn) { subs.delete(fn); },
    };
  })();

  /** Run fn every frame, but only while el is on (or near) the screen. */
  const whileVisible = (el, fn, margin = '0px') => {
    new IntersectionObserver((en) => {
      if (en[en.length - 1].isIntersecting) ticker.add(fn); else ticker.remove(fn);
    }, { rootMargin: margin }).observe(el);
  };

  /* ---------- scrolling ---------- */
  const lenis = window.Lenis && finePointer && !reduceMotion ? new window.Lenis({ lerp: 0.11, wheelMultiplier: 1 }) : null;
  if (lenis) { ticker.add((t) => lenis.raf(t)); window.__lenis = lenis; }

  let vh = innerHeight, lastW = innerWidth, docH = root.scrollHeight;
  const tracked = [];
  /** Call fn(y, box) on every scroll, with the element's page position already measured. */
  const onScroll = (el, fn) => { const b = { el, fn, top: 0, h: 0 }; tracked.push(b); return b; };

  const render = () => {
    const y = scrollY;
    tracked.forEach((b) => b.fn(y, b));
  };
  const measure = () => {
    // phones change innerHeight while their toolbars slide; ignore that, react to real resizes
    if (finePointer || innerWidth !== lastW || Math.abs(innerHeight - vh) > 140) vh = innerHeight;
    lastW = innerWidth;
    docH = root.scrollHeight;
    const y = scrollY;
    tracked.forEach((b) => { const r = b.el.getBoundingClientRect(); b.top = r.top + y; b.h = r.height; });
    render();
  };
  let queued = 0;
  const queue = (fn) => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; fn(); }); };
  if (lenis) lenis.on('scroll', render);
  else addEventListener('scroll', () => queue(render), { passive: true });
  addEventListener('resize', () => requestAnimationFrame(measure));
  new ResizeObserver(() => requestAnimationFrame(measure)).observe(body);

  const lock = (on) => {
    root.classList.toggle('is-locked', on);
    if (lenis) { if (on) lenis.stop(); else lenis.start(); }
  };

  /** Smooth scroll that reports when it has arrived; any touch or wheel cancels it. */
  const glideTo = (y, seconds = 1.3, done = () => {}) => {
    y = clamp(y, 0, root.scrollHeight - innerHeight);
    if (reduceMotion || Math.abs(y - scrollY) < 2) { scrollTo(0, y); done(); return; }
    if (lenis) { lenis.scrollTo(y, { duration: seconds, force: true, onComplete: done }); return; }
    const from = scrollY, t0 = performance.now();
    let live = true;
    const stop = () => { live = false; };
    addEventListener('touchstart', stop, { passive: true, once: true });
    addEventListener('wheel', stop, { passive: true, once: true });
    const step = (t) => {
      if (!live) return;
      const p = clamp((t - t0) / (seconds * 1000));
      scrollTo(0, mix(from, y, p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2));
      if (p < 1) requestAnimationFrame(step); else { removeEventListener('touchstart', stop); removeEventListener('wheel', stop); done(); }
    };
    requestAnimationFrame(step);
  };

  /* ---------- logo animation on load ---------- */
  const preloader = $('#preloader');
  const counterEl = $('#plCounter');
  const finishLoad = () => {
    if (body.classList.contains('is-loaded')) return;
    preloader.classList.add('is-done');
    body.classList.add('is-loaded');
    lock(false);
    setTimeout(() => preloader.remove(), 1200);
  };
  lock(true);
  if (reduceMotion) {
    finishLoad();
  } else {
    requestAnimationFrame(() => requestAnimationFrame(() => preloader.classList.add('is-in')));
    // eased 0 → 100, purely timed: it never waits on the network
    const t0 = performance.now() + 300;
    (function count() {
      const p = clamp((performance.now() - t0) / 1900);
      counterEl.textContent = Math.round((1 - Math.pow(1 - p, 3)) * 100) + '%';
      if (p < 1) requestAnimationFrame(count);
    })();
    setTimeout(() => preloader.classList.add('is-exit'), 2500);
    setTimeout(finishLoad, 2800);
  }

  /* ---------- top bar ---------- */
  const nav = $('#nav');
  const navProgress = $('#navProgress');
  const themeColor = $('#themeColor');
  const aboutBox = onScroll($('#aboutBody'), () => {});
  onScroll(body, (y) => {
    nav.classList.toggle('is-stuck', y > 70);
    const gold = y + 42 > aboutBox.top && y + 42 < aboutBox.top + aboutBox.h;
    if (gold !== nav.classList.contains('on-gold')) {
      nav.classList.toggle('on-gold', gold);
      themeColor.content = gold ? '#ffcf0c' : '#0a0a0c';
    }
    navProgress.style.transform = `scaleX(${clamp(y / Math.max(1, docH - vh))})`;
  });

  /* ---------- hero drifts back as you leave ---------- */
  const heroContent = $('.hero__content');
  const heroBg = $('.hero__bg');
  const heroCue = $('.hero__scroll');
  if (!reduceMotion) onScroll($('.hero'), (y) => {
    if (y > vh * 1.2) return;
    heroContent.style.transform = `translateY(${y * 0.22}px)`;
    // stays fully visible for the first stretch, then fades late
    const op = y <= vh * 0.35 ? 1 : clamp(1 - (y - vh * 0.35) / (vh * 0.6));
    heroContent.style.opacity = op;
    heroContent.style.pointerEvents = op < 0.3 ? 'none' : '';
    heroBg.style.transform = `translateY(${y * 0.14}px)`;
    heroCue.style.opacity = y > 4 ? clamp(1 - y / (vh * 0.22)) : '';
  });

  /* ---------- side bar (PC): the arrow always lines up with the section you are in; the top bar's links follow too ---------- */
  const rail = $('#rail');
  const railProgress = $('#railProgress');
  const railThumb = $('#railThumb');
  const railItems = $$('.rail__item', rail);
  const navLinks = $$('.nav__links a');
  const railWide = matchMedia('(min-width: 1200px)');
  const railBoxes = railItems.map((a) => { const h = a.getAttribute('href'); return h === '#top' ? { top: 0 } : onScroll($(h), () => {}); });
  let shownAt = -1;
  onScroll(body, (y) => {
    const end = Math.max(1, docH - vh);
    const stops = railBoxes.map((b, i) => (i === railBoxes.length - 1 ? end : Math.min(end, Math.max(0, b.top - (i ? vh * 0.42 : 0)))));
    let i = 0;
    while (i < stops.length - 2 && y >= stops[i + 1]) i++;
    const active = y >= railBoxes[railBoxes.length - 1].top - vh * 0.5 ? railItems.length - 1 : i;
    if (active !== shownAt) {
      shownAt = active;
      railItems.forEach((a, n) => a.classList.toggle('is-active', n === active));
      const id = railItems[active].getAttribute('href');
      navLinks.forEach((a) => a.classList.toggle('is-on', a.getAttribute('href') === id));
    }
    if (!railWide.matches) return;
    const f = clamp((y - stops[i]) / Math.max(1, stops[i + 1] - stops[i]));
    const pos = ((i + f) / (stops.length - 1)) * 100;
    railProgress.style.height = pos + '%';
    railThumb.style.top = pos + '%';
  });

  /* ---------- full-screen menu ---------- */
  const burger = $('#burger');
  const menu = $('#menu');
  const main = $('main');
  const toggleMenu = (open = !body.classList.contains('menu-open')) => {
    body.classList.toggle('menu-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    burger.setAttribute('aria-expanded', String(open));
    burger.setAttribute('aria-label', open ? i18n.t('menuClose', 'Close menu') : i18n.t('menuOpen', 'Open menu'));
    main.inert = open;
    lock(open);
  };
  burger.addEventListener('click', () => toggleMenu());
  i18n.on(() => burger.setAttribute('aria-label', body.classList.contains('menu-open') ? i18n.t('menuClose', 'Close menu') : i18n.t('menuOpen', 'Open menu')));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && body.classList.contains('menu-open')) { toggleMenu(false); burger.focus(); } });

  /* ---------- links inside the page ---------- */
  const landing = {                                   // where each link should actually land
    '#top': () => 0,
    '#meet': () => intro.landAt(),
    '#contact': (b) => {                              // heading and all three ways to reach us in view
      const list = $('.contact__list').getBoundingClientRect();
      return Math.max(b.top, list.bottom + scrollY - innerHeight + 28);
    },
  };
  $$('[data-scroll]').forEach((a) => a.addEventListener('click', (e) => {
    const id = a.getAttribute('href');
    e.preventDefault();
    if (body.classList.contains('menu-open')) toggleMenu(false);
    const box = tracked.find((b) => b.el === $(id)) || { el: $(id), top: 0 };
    const heading = () => $('h2', box.el).getBoundingClientRect().top + scrollY - 116;   // just below the top bar
    const y = (landing[id] || heading)(box);
    requestAnimationFrame(() => glideTo(y, 1.4));
  }));

  /* ---------- square cursor (mouse only) ---------- */
  let refreshCursor = () => {};
  if (finePointer && !reduceMotion) {
    root.classList.add('has-cursor');
    const cursor = $('#cursor'), dot = $('#cursorDot'), ring = $('#cursorRing'), label = $('#cursorLabel');
    const words = { drag: 'DRAG', play: 'PLAY', pause: 'PAUSE', watch: 'WATCH' };
    let mx = -100, my = -100, rx = -100, ry = -100, over = null;
    addEventListener('pointermove', (e) => { if (rx < -50) { rx = e.clientX; ry = e.clientY; } mx = e.clientX; my = e.clientY; }, { passive: true });
    ticker.add((t, dt) => {
      const k = 1 - Math.pow(0.84, dt * 60);
      rx += (mx - rx) * k; ry += (my - ry) * k;
      dot.style.transform = `translate(${mx}px, ${my}px)`;
      ring.style.transform = `translate(${rx}px, ${ry}px)`;
    });
    refreshCursor = () => {
      const hit = (s) => (over && over.closest ? over.closest(s) : null);
      const press = hit('a, button, input');
      const zone = hit('[data-cursor]');
      const word = zone && (!press || press.hasAttribute('data-cursor') || press.classList.contains('card')) ? words[press && press.classList.contains('card') && !(wheel && wheel.dragging()) ? 'watch' : zone.dataset.cursor] : '';
      label.textContent = word || label.textContent;
      cursor.classList.toggle('has-label', !!word);
      cursor.classList.toggle('is-hover', !!press && !word);
      cursor.classList.toggle('on-gold', !!hit('.about__body, .peak--ink, .svc, .btn, .nav__cta, .contact__item, .pbtn, .theatre__ask'));
    };
    document.addEventListener('pointerover', (e) => { over = e.target; refreshCursor(); });
  }

  /* ---------- headings rise out of their mask ---------- */
  const titleIo = new IntersectionObserver((en) => en.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); titleIo.unobserve(x.target); } }), { threshold: 0.35 });
  $$('[data-title]').forEach((el) => titleIo.observe(el));

  /* ---------- marquee: drifts on its own, leans into your scroll ---------- */
  {
    const band = $('#band');
    const rows = $$('.band__track', band).map((el, k) => ({ el, html: el.innerHTML, en: el.innerHTML, key: ['band.a', 'band.b'][k], dir: +el.dataset.dir, x: 0, unit: 1 }));
    const build = () => rows.forEach((r) => {
      r.el.innerHTML = r.html;
      r.unit = r.el.scrollWidth;
      r.el.innerHTML = r.html.repeat(Math.ceil(innerWidth / r.unit) + 1);
    });
    build();
    document.fonts.ready.then(build);
    if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', build);
    i18n.on(() => { rows.forEach((r) => { r.html = i18n.page(r.key, r.en); }); build(); });
    let w = innerWidth;
    addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; build(); } });
    if (!reduceMotion) {
      let lastY = scrollY, push = 0;
      whileVisible(band, (t, dt) => {
        const v = (scrollY - lastY) / dt; lastY = scrollY;
        push += (clamp(v, -2600, 2600) - push) * (1 - Math.pow(0.9, dt * 60));
        rows.forEach((r) => {
          r.x = wrap(r.x + r.dir * (52 + Math.abs(push) * 0.42) * dt, r.unit);
          r.el.style.transform = `translate3d(${r.x - r.unit}px, 0, 0) skewX(${clamp(push * -0.0035, -9, 9)}deg)`;
        });
      }, '80px');
    }
  }

  /* ---------- players: the same controls, full screen and loading rules for the intro and the project viewer ---------- */
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  const canFs = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const icon = (b, id, name) => { $('use', b).setAttribute('href', '#ui-' + id); b.setAttribute('aria-label', name); };
  /** Full screen keeps our own controls where the browser allows it; an iPhone hands the video to its own player. */
  const toggleFull = (box, v) => {
    if (fsEl()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    const req = box.requestFullscreen || box.webkitRequestFullscreen;
    const native = () => { if (v.webkitEnterFullscreen) try { v.webkitEnterFullscreen(); } catch { /* nothing else to try */ } };
    if (canFs && req) {
      try { const p = req.call(box); if (p && p.catch) p.catch(native); } catch { native(); }
    } else native();
  };
  const onFs = () => {
    const f = fsEl();
    $$('[data-act="full"]').forEach((b) => { const on = !!f && f.contains(b); icon(b, on ? 'shrink' : 'full', on ? i18n.t('exitFull', 'Exit full screen') : i18n.t('full', 'Full screen')); });
  };
  document.addEventListener('fullscreenchange', onFs);
  document.addEventListener('webkitfullscreenchange', onFs);
  i18n.on(onFs);

  /** Picks the file to play and quietly falls back to the other size if one fails or stalls. */
  const sourcer = (v) => {
    let list = [], i = 0, timer = 0;
    const next = () => {
      if (i + 1 >= list.length) return;
      const t = v.currentTime || 0, play = !v.paused;
      i++; v.src = list[i];
      if (t > 0.2) v.addEventListener('loadedmetadata', () => { try { v.currentTime = t; } catch { /* starts from the top */ } }, { once: true });
      if (play) v.play().catch(() => {});
    };
    v.addEventListener('error', () => { if (list.length && v.getAttribute('src')) next(); });
    v.addEventListener('waiting', () => { clearTimeout(timer); timer = setTimeout(() => { if (!v.paused && v.readyState < 3) next(); }, 7000); });
    v.addEventListener('playing', () => clearTimeout(timer));
    return {
      set(files) { list = files.filter(Boolean); i = 0; clearTimeout(timer); v.src = list[0]; },
    };
  };

  /** State classes every player shares: paused, buffering, and controls that fade away while it plays. */
  const wirePlayer = (box, v) => {
    let t = 0;
    const wake = () => {
      box.classList.remove('is-idle');
      clearTimeout(t);
      t = setTimeout(() => { if (!v.paused && !box.querySelector(':focus-visible')) box.classList.add('is-idle'); }, 2600);
    };
    ['pointermove', 'pointerdown', 'keydown'].forEach((n) => box.addEventListener(n, wake, { passive: true }));
    v.addEventListener('play', () => { box.classList.remove('is-paused'); wake(); });
    v.addEventListener('pause', () => { clearTimeout(t); box.classList.remove('is-idle'); box.classList.add('is-paused'); });
    v.addEventListener('playing', () => { box.classList.remove('is-waiting'); box.classList.add('is-ready'); });
    v.addEventListener('waiting', () => box.classList.add('is-waiting'));
    ['canplay', 'error', 'ended'].forEach((n) => v.addEventListener(n, () => box.classList.remove('is-waiting')));
    return { wake };
  };

  /** Play/pause, timeline with what has loaded, time, sound, full screen. */
  const makeControls = (bar, v, o) => {
    const q = (s) => $(s, bar);
    const btn = q('[data-act="toggle"]'), mute = q('[data-act="mute"]'), full = q('[data-act="full"]');
    const seek = q('.pc__seek'), fill = q('.pc__fill'), buf = q('.pc__buf'), knob = q('.pc__knob'), ticks = q('.pc__ticks');
    const now = q('[data-now]'), dur = q('[data-dur]');
    let dragging = false, said = '', total = o.duration || 0, marks = o.chapters || [];
    const length = () => (v.duration && isFinite(v.duration) ? v.duration : total);
    const sync = () => {
      icon(btn, v.paused ? 'play' : 'pause', v.paused ? i18n.t('play', 'Play') : i18n.t('pause', 'Pause'));
      icon(mute, v.muted ? 'mute' : 'sound', v.muted ? i18n.t('unmute', 'Turn the sound on') : i18n.t('mute', 'Mute'));
    };
    const paint = () => {
      const d = length();
      if (!d) return;
      const t = dragging ? (seek.value / 1000) * d : v.currentTime, f = clamp(t / d);
      fill.style.transform = `scaleX(${f.toFixed(4)})`;
      knob.style.left = (f * 100).toFixed(2) + '%';
      if (!dragging) seek.value = Math.round(f * 1000);
      const s = fmt(t);
      if (s !== said) { now.textContent = said = s; seek.setAttribute('aria-valuetext', i18n.t('of', '{a} of {b}', { a: s, b: fmt(d) })); }
      if (v.buffered.length) buf.style.transform = `scaleX(${clamp(v.buffered.end(v.buffered.length - 1) / d).toFixed(4)})`;
    };
    const drawTicks = () => {
      const d = length();
      ticks.innerHTML = d ? marks.slice(1).map((c) => `<i style="left:${((c.t / d) * 100).toFixed(2)}%"></i>`).join('') : '';
    };
    const setDur = () => { dur.textContent = fmt(length()); drawTicks(); paint(); };
    seek.addEventListener('input', () => {
      dragging = true;
      const d = length();
      if (d) v.currentTime = Math.min(d - 0.05, (seek.value / 1000) * d);
      paint();
    });
    seek.addEventListener('change', () => { dragging = false; });
    seek.addEventListener('click', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => { e.stopPropagation(); o.onToggle(); });
    mute.addEventListener('click', (e) => { e.stopPropagation(); v.muted = !v.muted; if (!v.muted && !v.volume) v.volume = 1; });
    full.addEventListener('click', (e) => { e.stopPropagation(); toggleFull(o.fsTarget, v); });
    ['play', 'pause', 'volumechange'].forEach((n) => v.addEventListener(n, sync));
    ['loadedmetadata', 'durationchange'].forEach((n) => v.addEventListener(n, setDur));
    v.addEventListener('progress', paint);
    v.addEventListener('seeked', paint);
    setDur(); sync();
    i18n.on(sync);
    return {
      paint, sync,
      reset(d, chapters) {
        total = d || 0; if (chapters) marks = chapters; said = '';
        fill.style.transform = buf.style.transform = 'scaleX(0)'; knob.style.left = '0%'; seek.value = 0; now.textContent = '0:00';
        setDur();
      },
    };
  };

  /* ---------- MEET: Bahroz introduces the studio, in a screen that never takes over the page ---------- */
  const intro = (() => {
    const box = $('#meetPlayer'), screen = $('#screen'), loop = $('#introLoop'), v = $('#introVideo');
    const tc = $('#introTc'), glow = $('#screenGlow'), meter = $('#meter'), list = $('#chapters');
    let I = {   // replaced by data/projects.json as soon as it arrives
      duration: 24.59, loop: 'assets/intro/intro-loop.mp4', chapters: [{ t: 0, label: 'Meet Top Media' }],
      src: { hd: 'assets/intro/intro-1080.mp4', full: 'assets/intro/intro-720.mp4', lite: 'assets/intro/intro-540.mp4' },
    };
    let state = 'idle', near = false, chBtns = [], chBars = [], cur = -1;
    const src = sourcer(v);
    const ui = wirePlayer(box, v);
    const bars = finePointer && innerWidth >= 1000 ? Array.from({ length: 28 }, () => meter.appendChild(document.createElement('i'))) : [];

    const toggle = () => {
      if (state !== 'live') return goLive(0);
      if (v.paused) v.play().catch(() => {}); else v.pause();
    };
    const bar = makeControls($('#introBar'), v, { onToggle: toggle, fsTarget: box, duration: I.duration });

    const setData = (d) => {
      I = d;
      $('#introLen').textContent = fmt(I.duration);
      list.innerHTML = I.chapters.map((c) => `<li><button class="ch" type="button"><span class="ch__t">${fmt(c.t)}</span><span class="ch__l">${esc(i18n.pick(c, 'label'))}</span><i class="ch__bar"></i></button></li>`).join('');
      chBtns = $$('.ch', list); chBars = chBtns.map((b) => $('.ch__bar', b)); cur = -1;
      chBtns.forEach((b, k) => b.addEventListener('click', () => jump(I.chapters[k].t)));
      bar.reset(I.duration, I.chapters);
    };
    i18n.on(() => chBtns.forEach((b, k) => { $('.ch__l', b).textContent = i18n.pick(I.chapters[k], 'label'); }));

    const sources = () => {
      const s = I.src, sharp = innerWidth >= 1000 && box.offsetHeight * (devicePixelRatio || 1) > 1000;
      return slow() ? [s.lite, s.full] : [sharp ? s.hd : s.full, s.lite];
    };
    const load = () => { if (!v.getAttribute('src')) { src.set(sources()); v.preload = 'auto'; } };
    const mark = () => {
      const playing = state === 'live' && !v.paused;
      box.dataset.cursor = playing ? 'pause' : 'play';
      screen.classList.toggle('is-live', playing);
      refreshCursor();
    };
    const set = (s) => {
      state = s;
      box.classList.toggle('is-live', s === 'live' || s === 'ended');
      box.classList.toggle('is-ended', s === 'ended');
      mark();
    };
    const at = (t) => {
      const go = () => { try { v.currentTime = t; } catch { /* starts from the top */ } };
      if (v.readyState >= 1) go(); else v.addEventListener('loadedmetadata', go, { once: true });
    };

    /* light that answers his voice (PC). Phones skip it: there the sound must stay on the plain path. */
    let ac = null, an = null, freq = null, level = 0;
    const hookAudio = () => {
      if (!bars.length) return;
      if (!ac) {
        try {
          ac = new (window.AudioContext || window.webkitAudioContext)();
          an = ac.createAnalyser(); an.fftSize = 128; an.smoothingTimeConstant = 0.75;
          ac.createMediaElementSource(v).connect(an); an.connect(ac.destination);
          freq = new Uint8Array(an.frequencyBinCount);
        } catch { ac = null; an = null; return; }
      }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    };
    const meterFrame = (t) => {
      const live = an && state === 'live' && !v.paused;
      if (live) an.getByteFrequencyData(freq);
      let sum = 0;
      for (let k = 0; k < bars.length; k++) {
        let h;
        if (live) { h = freq[1 + Math.floor(Math.pow(k / bars.length, 1.5) * 38)] / 255; sum += h; }
        else h = 0.07 + 0.05 * Math.sin(t / 460 + k * 0.55);
        bars[k].style.transform = `scaleY(${Math.max(0.04, h).toFixed(3)})`;
      }
      level += ((live ? clamp((sum / bars.length) * 1.7) : 0) - level) * 0.12;
      glow.style.opacity = live ? (0.45 + level * 0.55).toFixed(3) : '';
    };

    const goLive = (t = 0) => {
      load(); hookAudio(); loop.pause();
      v.muted = false; v.volume = 1;
      at(t);
      set('live');
      v.play().catch((err) => { if (err.name === 'NotAllowedError') { v.muted = true; v.play().catch(() => {}); } });
    };
    const jump = (t) => {
      if (state !== 'live') return goLive(t);
      at(t);
      if (v.paused) v.play().catch(() => {});
      ui.wake();
    };
    const preview = () => {                            // a quiet loop of the film while you look at it
      if (!mayAutoplay || state !== 'idle') return;
      if (!loop.getAttribute('src')) loop.src = I.loop;
      loop.play().catch(() => {});
    };
    loop.addEventListener('playing', () => box.classList.add('has-loop'));

    v.addEventListener('play', mark);
    v.addEventListener('pause', mark);
    v.addEventListener('ended', () => { set('ended'); chBtns.forEach((b) => { b.classList.remove('is-on'); b.classList.add('is-done'); }); cur = -1; });
    $('#introPlay').addEventListener('click', (e) => { e.stopPropagation(); goLive(0); });
    $('#introAgain').addEventListener('click', (e) => { e.stopPropagation(); goLive(0); });
    box.addEventListener('click', (e) => {
      if (e.target.closest('.pc, .player__start, .player__end')) return;
      toggle();
    });

    // chapters follow the film; on phones the row slides so the current one stays in view
    const paintCh = () => {
      const C = I.chapters;
      if (!chBtns.length) return;
      const t = v.currentTime, d = v.duration || I.duration;
      let k = 0;
      while (k < C.length - 1 && t >= C[k + 1].t) k++;
      if (k !== cur) {
        cur = k;
        chBtns.forEach((b, n) => { b.classList.toggle('is-on', n === k); b.classList.toggle('is-done', n < k); if (n !== k) chBars[n].style.transform = ''; });
        if (list.scrollWidth > list.clientWidth + 4) list.scrollTo({ left: Math.max(0, chBtns[k].parentElement.offsetLeft - 20), behavior: reduceMotion ? 'auto' : 'smooth' });
      }
      const a = C[k].t, b = k + 1 < C.length ? C[k + 1].t : d;
      chBars[k].style.transform = `scaleX(${clamp((t - a) / Math.max(0.1, b - a)).toFixed(4)})`;
    };
    let said = '';
    whileVisible(screen, (t) => {
      if (state === 'live') {
        bar.paint(); paintCh();
        const s = v.currentTime, txt = `00:${String(Math.floor(s)).padStart(2, '0')}:${String(Math.floor((s % 1) * 30)).padStart(2, '0')}`;
        if (txt !== said) tc.textContent = said = txt;
      }
      if (bars.length && !reduceMotion) meterFrame(t);
    }, '80px');

    new IntersectionObserver((en) => {
      const r = en[en.length - 1];
      near = r.isIntersecting;
      if (near) preview(); else loop.pause();
      if (r.intersectionRatio < 0.3 && state === 'live' && !v.paused && !fsEl() && !v.webkitDisplayingFullscreen) v.pause();
    }, { threshold: [0, 0.3, 0.6] }).observe(box);
    document.addEventListener('visibilitychange', () => { if (document.hidden && !v.paused) v.pause(); });

    /** where the page stops so the whole screen sits in view, just under the top bar */
    const landAt = () => {
      const r = screen.getBoundingClientRect(), top = r.top + scrollY, bar = 66;
      return top - bar - Math.max(24, (innerHeight - bar - r.height) / 2);
    };
    /** "Watch intro": unlock the sound inside the tap itself, glide down, then start from the beginning. */
    const watch = () => {
      load(); hookAudio(); v.muted = false;
      v.play().catch(() => {}); v.pause();
      glideTo(landAt(), 1.5, () => setTimeout(() => goLive(0), 120));
    };
    $('#watchIntro').addEventListener('click', (e) => { e.preventDefault(); watch(); });

    return { setData, landAt, hush: () => { if (!v.paused) v.pause(); } };
  })();

  /* ---------- SERVICES ---------- */
  {
    const rows = $$('.svc');
    let shown = null;
    // drawings only move while their row is open and on the screen
    const io = new IntersectionObserver((en) => en.forEach((x) => {
      const row = x.target.closest('.svc');
      row.classList.toggle('is-live', x.isIntersecting && row.classList.contains('open'));
    }), { threshold: 0.15 });
    rows.forEach((r) => io.observe($('.viz', r)));

    const open = (row) => {
      rows.forEach((r) => {
        const on = r === row;
        r.classList.toggle('open', on);
        $('.svc__head', r).setAttribute('aria-expanded', String(on));
        if (!on) r.classList.remove('is-live');
      });
      shown = row;
      if (row) { const z = $('.viz', row); io.unobserve(z); io.observe(z); }   // ask again now that it has a size
    };
    rows.forEach((row) => $('.svc__head', row).addEventListener('click', () => {
      const opening = !row.classList.contains('open');
      const above = shown && opening && rows.indexOf(shown) < rows.indexOf(row);
      open(opening ? row : null);
      // when a taller row above closes, keep the tapped title on the screen
      if (above) setTimeout(() => {
        const top = row.getBoundingClientRect().top;
        if (top < 90) glideTo(scrollY + top - 100, 0.6);
      }, 620);
    }));
    open(rows[0]);

    // talking head: the camera's timecode runs
    const talk = rows[0], talkTc = $('.vt-tc', talk);
    let tt = 0, said = '';
    if (!reduceMotion) whileVisible(talk, (t, dt) => {
      if (!talk.classList.contains('is-live')) return;
      tt += dt;
      const s = `00:${String(Math.floor(tt) % 60).padStart(2, '0')}:${String(Math.floor((tt % 1) * 25)).padStart(2, '0')}`;
      if (s !== said) talkTc.textContent = said = s;
    });

    // speed ramp: a playhead rides the curve and reads out the speed under it
    const ramp = rows[4], curve = $('.vr-curve', ramp), head = $('.vr-head', ramp), dot = $('.vr-dot', ramp), xText = $('.vr-x', ramp);
    const len = curve.getTotalLength(), pts = Array.from({ length: 161 }, (_, k) => curve.getPointAtLength((len * k) / 160));
    const yAt = (x) => { let k = 1; while (k < 160 && pts[k].x < x) k++; const a = pts[k - 1], b = pts[k]; return mix(a.y, b.y, clamp((x - a.x) / (b.x - a.x || 1))); };
    let u = 0, txt = '';
    const setHead = () => {
      const x = mix(40, 400, u), y = yAt(x), speed = mix(1, 4, clamp((238 - y) / 176));
      head.setAttribute('transform', `translate(${x.toFixed(1)} 0)`);
      dot.setAttribute('cy', y.toFixed(1));
      const s = speed.toFixed(1) + '×';
      if (s !== txt) xText.textContent = txt = s;
    };
    setHead();
    if (!reduceMotion) whileVisible(ramp, (t, dt) => {
      if (!ramp.classList.contains('is-live')) return;
      u += dt / 4.2;
      if (u > 1) u = 0;
      setHead();
    });
  }

  /* ---------- WORK: the wheel. Cards sit on a real circle and the circle turns. Built from data/projects.json ---------- */
  const makeWheel = (projects) => {
    const el = $('#wheel'), holder = $('#wheelCards');
    const cardLabel = (p, k) => i18n.t('watchCard', 'Watch {t}, {k} ({i} of {n})', { t: i18n.pick(p, 'title'), k: i18n.pick(p, 'kind'), i: k + 1, n: projects.length });
    holder.innerHTML = projects.map((p, k) => `<button class="card" type="button" data-id="${esc(p.id)}" aria-label="${esc(cardLabel(p, k))}">
      <img src="assets/work/poster/${esc(p.id)}.jpg" width="480" height="854" alt="" loading="lazy" decoding="async" draggable="false" />
      <video muted loop playsinline preload="none" data-src="assets/work/loop/${esc(p.id)}.mp4"></video>
      <i class="card__dim"></i><span class="card__len">${fmt(p.duration)}</span><span class="card__play"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#ui-play"/></svg></span>
    </button>`).join('');
    const cards = $$('.card', el), n = cards.length, vids = cards.map((c) => $('video', c));
    i18n.on(() => cards.forEach((c, k) => c.setAttribute('aria-label', cardLabel(projects[k], k))));
    let vw = 0, cw = 0, step = 1, total = 1, R = 1;
    let pos = 0, vel = 0, target = null, rest = 0, frozen = false, onScreen = false;
    let drag = null, moved = 0;
    const playing = new Array(n).fill(false);
    const was = cards.map((c) => ({ away: null, z: null, dim: null, shade: $('.card__dim', c), badge: $('.card__play', c), len: $('.card__len', c) }));   // only touch the page when something changed

    const layout = () => {
      vw = el.clientWidth; cw = cards[0].offsetWidth;
      step = cw + Math.max(14, cw * 0.06);
      total = step * n;
      R = Math.max(1300, vw * 2.4);
      const a = Math.min(0.6, vw / 2 / R);
      el.style.height = cards[0].offsetHeight + R * (1 - Math.cos(a)) + Math.sin(a) * cw * 0.5 + 24 + 'px';
    };
    const offset = (i) => wrap(i * step - pos + total / 2, total) - total / 2;   // signed distance from the middle

    const setPlaying = (i, on) => {
      if (playing[i] === on) return;
      playing[i] = on;
      const v = vids[i];
      if (on) {
        if (!v.getAttribute('src')) v.src = v.dataset.src;
        v.play().catch(() => {});
      } else { v.pause(); cards[i].classList.remove('is-playing'); }
    };
    vids.forEach((v, i) => v.addEventListener('playing', () => { if (playing[i]) cards[i].classList.add('is-playing'); }));

    const reach = finePointer ? 1.1 : 0.5;              // phones play only the card in the middle
    const draw = () => {
      for (let i = 0; i < n; i++) {
        const d = offset(i), c = cards[i], o = was[i], far = Math.abs(d) > vw / 2 + cw * 1.2;
        if (far !== o.away) { o.away = far; c.classList.toggle('is-away', far); }
        if (!far) {
          const a = d / R, near = clamp(1 - Math.abs(d) / step), z = near > 0.5 ? 2 : 1;
          const dim = Math.round(clamp((Math.abs(d) / step - 0.5) * 0.2, 0, 0.5) * 60) / 60;
          c.style.transform = `translate3d(${(R * Math.sin(a)).toFixed(2)}px, ${(R * (1 - Math.cos(a))).toFixed(2)}px, 0) rotate(${a.toFixed(5)}rad) scale(${(1 + near * 0.045).toFixed(4)})`;
          if (z !== o.z) { o.z = z; c.style.zIndex = z; }
          if (dim !== o.dim) { o.dim = dim; o.shade.style.opacity = dim; o.badge.style.opacity = o.len.style.opacity = clamp(1 - dim * 2.2); }
        }
        if (mayAutoplay) setPlaying(i, onScreen && !frozen && Math.abs(d) < step * reach);
      }
    };
    const tick = (t, dt) => {
      if (frozen) return;
      const k = dt * 60;
      if (target !== null) {
        pos += (target - pos) * (1 - Math.pow(0.87, k));
        if (Math.abs(target - pos) < 0.4) { pos = target; target = null; }
      } else if (!drag) {
        vel *= Math.pow(0.95, k);
        if (Math.abs(vel) < 3) vel = 0;
        rest = Math.max(0, rest - dt);
        pos += (vel + (reduceMotion || rest > 0 ? 0 : 30)) * dt;
      }
      draw();
    };
    layout(); draw();
    new IntersectionObserver((en) => {
      onScreen = en[en.length - 1].isIntersecting;
      if (onScreen) ticker.add(tick); else { ticker.remove(tick); cards.forEach((c, i) => setPlaying(i, false)); }
    }, { rootMargin: '60px' }).observe(el);
    addEventListener('resize', () => { if (el.clientWidth !== vw || finePointer) { const at = pos / step; layout(); pos = at * step; draw(); } });

    /* drag with a finger or the mouse; vertical swipes still scroll the page */
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      drag = { x: e.clientX, t: e.timeStamp, id: e.pointerId, on: false };
      moved = 0; vel = 0; target = null;
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dt = Math.max(1, e.timeStamp - drag.t);
      moved += Math.abs(dx);
      if (!drag.on && moved > 6) { drag.on = true; el.setPointerCapture(e.pointerId); refreshCursor(); }
      if (drag.on) { pos -= dx; vel = mix(vel, (-dx / dt) * 1000, 0.45); }
      drag.x = e.clientX; drag.t = e.timeStamp;
    });
    const drop = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (e.timeStamp - drag.t > 90) vel = 0;          // held still before letting go
      vel = clamp(vel, -3200, 3200); drag = null; rest = 1.4; refreshCursor();
    };
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
    el.addEventListener('dragstart', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => {              // sideways trackpad swipes
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault(); pos += e.deltaX; rest = 1.4; target = null;
    }, { passive: false });

    const centre = (i, now) => { const to = pos + offset(i); if (now) { pos = to; target = null; draw(); } else target = to; rest = 3; };
    cards.forEach((c, i) => {
      c.addEventListener('click', (e) => { if (moved > 6 && e.detail) return; if (theatre) theatre.open(i); });
      c.addEventListener('focus', () => { if (c.matches(':focus-visible')) centre(i); });
      c.addEventListener('keydown', (e) => {
        const go = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (go) { e.preventDefault(); const j = wrap(i + go, n); cards[j].classList.remove('is-away'); cards[j].focus(); }
      });
    });

    return {
      cards, centre, dragging: () => !!(drag && drag.on),
      freeze: (on) => { frozen = on; draw(); },
      /** where card i is right now, for the fly-in */
      spot: (i) => { const a = offset(i) / R, c = cards[i], r = el.getBoundingClientRect(); return { x: r.left + vw / 2 + R * Math.sin(a), y: r.top + 10 + c.offsetHeight / 2 + R * (1 - Math.cos(a)), a, w: c.offsetWidth, away: was[i].away }; },
    };
  };

  /* ---------- THEATRE: the project viewer. The card flies up to become the screen ---------- */
  const makeTheatre = (projects, wheel) => {
    const el = $('#theatre'), frame = $('#thFrame'), back = $('#thBack'), backPic = $('#thBackPic'), poster = $('#thPoster'), v = $('#thVideo');
    const list = $('#thList'), segsEl = $('#thSegs');
    const cards = wheel.cards, n = projects.length, outside = [$('.nav'), $('#menu'), rail, main, $('.footer')];
    const EASE = 'cubic-bezier(0.22, 0.9, 0.25, 1)';
    const P = (k) => projects[wrap(k, n)];
    const pic = (p) => `assets/work/poster/${p.id}.jpg`;
    const two = (k) => String(k).padStart(2, '0');
    const ask = (p) => `https://wa.me/9647512279867?text=${encodeURIComponent(i18n.t('wa', 'Hi Top Media! I watched "{t}" on your website and I\'d like a video like it.', { t: i18n.pick(p, 'title') }))}`;
    const text = (id, s) => { $(id).textContent = s; };
    let i = 0, on = false, busy = false, auto = 0, muted = false;

    $('#thAll').textContent = two(n);
    list.innerHTML = projects.map((p) => `<button type="button" aria-label="${esc(i18n.pick(p, 'title'))}, ${esc(i18n.pick(p, 'kind'))}"><img src="${pic(p)}" alt="" loading="lazy" decoding="async" /></button>`).join('');
    segsEl.innerHTML = projects.map(() => '<i><b></b></i>').join('');
    const thumbs = $$('button', list), segs = $$('i', segsEl), segFill = segs.map((s) => $('b', s));

    const src = sourcer(v);
    wirePlayer(frame, v);
    const toggle = () => { if (v.paused) v.play().catch(() => {}); else v.pause(); };
    const bar = makeControls($('#thBar'), v, { onToggle: toggle, fsTarget: frame });
    const mark = () => { frame.dataset.cursor = v.paused ? 'play' : 'pause'; refreshCursor(); };
    v.addEventListener('play', () => { mark(); frame.classList.remove('is-ended'); clearTimeout(auto); });
    v.addEventListener('pause', mark);
    v.addEventListener('volumechange', () => { if (on) muted = v.muted; });
    v.addEventListener('ended', () => {                // the next one is announced, then starts by itself
      if (!on) return;
      frame.classList.add('is-ended');
      clearTimeout(auto);
      auto = setTimeout(() => { if (on && frame.classList.contains('is-ended')) turn(1); }, 5000);
    });
    const paint = () => {
      bar.paint();
      const d = v.duration || P(i).duration;
      if (d) segFill[i].style.transform = `scaleX(${clamp(v.currentTime / d).toFixed(4)})`;
    };

    /** every word in the viewer for the current video, in the chosen language */
    const label = () => {
      const p = P(i), nx = P(i + 1), L = (o, f) => i18n.pick(o, f);
      text('#thNow', two(i + 1)); text('#thTitle', L(p, 'title')); text('#thKind', L(p, 'kind'));
      text('#thLen', fmt(p.duration)); text('#thClient', L(p, 'client')); $('#thClient').parentElement.hidden = !p.client;
      text('#thCapTitle', L(p, 'title')); text('#thCapKind', `${L(p, 'kind')} · ${fmt(p.duration)}`);
      $('#thCta').href = $('#thCapCta').href = $('#thEndCta').href = ask(p);
      text('#thUpTitle', L(nx, 'title')); text('#thEndTitle', L(nx, 'title')); text('#thUpKind', L(nx, 'kind')); text('#thEndKind', L(nx, 'kind'));
    };
    i18n.on(() => {
      label();
      thumbs.forEach((b, m) => b.setAttribute('aria-label', `${i18n.pick(projects[m], 'title')}, ${i18n.pick(projects[m], 'kind')}`));
    });

    const show = (k) => {
      i = wrap(k, n);
      const p = P(i), nx = P(i + 1);
      clearTimeout(auto);
      frame.classList.remove('is-ready', 'is-paused', 'is-ended', 'is-idle'); frame.classList.add('is-waiting');
      poster.src = pic(p);
      backPic.style.setProperty('--poster', `url("${new URL(pic(p), document.baseURI)}")`);
      label();
      $('#thUpPic').src = $('#thEndPic').src = pic(nx);
      thumbs.forEach((b, m) => { b.classList.toggle('is-on', m === i); if (m === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
      segs.forEach((s, m) => s.classList.toggle('is-done', m < i));
      segFill.forEach((f) => { f.style.transform = ''; });
      bar.reset(p.duration);
      const full = `assets/work/full/${p.id}.mp4`, lite = `assets/work/lite/${p.id}.mp4`;
      src.set(slow() ? [lite, full] : [full, lite]);
      v.muted = muted;
      v.play().catch((err) => {                        // if a phone refuses sound, start muted instead of not at all
        if (err.name === 'NotAllowedError') { v.muted = true; v.play().catch(() => frame.classList.remove('is-waiting')); }
      });
      new Image().src = pic(P(i + 1));
    };
    const flight = () => {                             // transform that puts the frame exactly on top of its card
      const s = wheel.spot(i), cx = frame.offsetLeft + frame.offsetWidth / 2, cy = frame.offsetTop + frame.offsetHeight / 2;
      if (s.away || s.y < -200 || s.y > innerHeight + 200) return 'translateY(60px) scale(0.9)';
      return `translate(${s.x - cx}px, ${s.y - cy}px) rotate(${s.a}rad) scale(${s.w / frame.offsetWidth})`;
    };

    const open = (k) => {
      if (on) return;
      on = true; busy = true; i = k;
      intro.hush(); lock(true); wheel.freeze(true);
      el.hidden = false;
      outside.forEach((o) => { if (o) o.inert = true; });
      history.pushState({ theatre: true }, '');        // so the phone's back button closes the player
      show(k);
      ticker.add(paint);
      cards[i].style.opacity = 0;
      frame.animate([{ transform: flight() }, { transform: 'none' }], { duration: reduceMotion ? 0 : 620, easing: EASE }).finished.then(() => { busy = false; }).catch(() => { busy = false; });
      requestAnimationFrame(() => el.classList.add('is-on'));
      $('#thClose').focus({ preventScroll: true });
    };
    const shut = () => {
      if (!on) return;
      if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      on = false; busy = true;
      clearTimeout(auto);
      v.pause(); ticker.remove(paint);
      cards.forEach((c) => { c.style.opacity = ''; });
      wheel.centre(i, true); cards[i].style.opacity = 0;
      el.classList.remove('is-on');
      const done = () => {
        el.hidden = true; frame.style.transform = ''; frame.style.opacity = ''; busy = false;
        frame.classList.remove('is-ended');
        v.removeAttribute('src'); v.load();
        cards[i].style.opacity = '';
        outside.forEach((o) => { if (o) o.inert = false; });
        lock(false); wheel.freeze(false);
        cards[i].focus({ preventScroll: true });
      };
      frame.animate([{ transform: frame.style.transform || 'none' }, { transform: flight() }], { duration: reduceMotion ? 0 : 460, easing: EASE, fill: 'forwards' }).finished.then((a) => { done(); a.cancel(); }).catch(done);
    };
    const close = () => { if (history.state && history.state.theatre) history.back(); else shut(); };
    addEventListener('popstate', shut);

    /** slide to another project: dir says which way the screens move */
    const turn = (dir, to = i + dir) => {
      if (busy || !on) return;
      busy = true;
      const w = innerWidth * 0.5 + frame.offsetWidth * 0.5, at = frame.style.transform || 'none';
      const ms = reduceMotion ? 0 : 230;
      frame.animate([{ transform: at, opacity: 1 }, { transform: `translateX(${-dir * w * 0.6}px) rotate(${-dir * 4}deg)`, opacity: 0 }], { duration: ms, easing: 'ease-in' }).finished.then(() => {
        frame.style.transform = '';
        show(to);
        return frame.animate([{ transform: `translateX(${dir * w * 0.5}px) rotate(${dir * 4}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: ms * 1.7, easing: EASE }).finished;
      }).then(() => { busy = false; }).catch(() => { busy = false; });
    };

    /* one finger does it all: tap pauses, sideways changes video, down closes */
    let g = null;
    frame.addEventListener('pointerdown', (e) => {
      if (e.button || busy || e.target.closest('.pc, .theatre__end, .theatre__cap, a, button') || fsEl()) return;
      g = { x: e.clientX, y: e.clientY, id: e.pointerId, axis: '' };
    });
    frame.addEventListener('pointermove', (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.axis && Math.hypot(dx, dy) > 9) { g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; frame.setPointerCapture(e.pointerId); }
      if (g.axis === 'x') frame.style.transform = `translateX(${dx}px) rotate(${dx * 0.012}deg)`;
      if (g.axis === 'y') { const d = Math.max(0, dy); frame.style.transform = `translateY(${d}px) scale(${1 - d / 2400})`; }
    });
    const lift = (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y, axis = g.axis;
      g = null;
      if (e.type !== 'pointercancel') {
        if (!axis) return toggle();
        if (axis === 'x' && Math.abs(dx) > 56) return turn(dx < 0 ? 1 : -1);
        if (axis === 'y' && dy > 90) return close();
      }
      const at = frame.style.transform; frame.style.transform = '';
      if (at) frame.animate([{ transform: at }, { transform: 'none' }], { duration: 320, easing: EASE });
    };
    frame.addEventListener('pointerup', lift);
    frame.addEventListener('pointercancel', lift);
    back.addEventListener('click', close);
    $('#thClose').addEventListener('click', close);
    $('#thNext').addEventListener('click', () => turn(1));
    $('#thPrev').addEventListener('click', () => turn(-1));
    $('#thUp').addEventListener('click', () => turn(1));
    $('#thEndNext').addEventListener('click', (e) => { e.stopPropagation(); turn(1); });
    $('#thAgain').addEventListener('click', (e) => { e.stopPropagation(); v.currentTime = 0; v.play().catch(() => {}); });
    thumbs.forEach((b, k) => b.addEventListener('click', () => { if (k !== i) turn(k > i ? 1 : -1, k); }));
    addEventListener('keydown', (e) => {
      if (!on) return;
      const seeking = e.target.matches && e.target.matches('.pc__seek');
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight' && !seeking) turn(1);
      else if (e.key === 'ArrowLeft' && !seeking) turn(-1);
      else if (e.key === ' ' && !e.target.closest('button, a')) { e.preventDefault(); toggle(); }
      else if (e.key === 'f' || e.key === 'F') toggleFull(frame, v);
      else if (e.key === 'm' || e.key === 'M') v.muted = !v.muted;
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && on) v.pause(); });
    return { open };
  };

  /* ---------- the catalogue: every video on the site comes from data/projects.json ---------- */
  catalog.then((data) => {
    intro.setData(data.intro);
    wheel = makeWheel(data.projects);
    theatre = makeTheatre(data.projects, wheel);
    measure();
  }).catch(() => {
    const hint = $('.work__hint');
    if (hint) hint.textContent = i18n.t('workError', 'The videos could not load right now. You can watch them on Instagram, @top.media.krd.');
  });

  /* ---------- arrowheads: each new colour pushes up into the last one, then flattens out ---------- */
  if (!reduceMotion) $$('[data-peak]').forEach((p) => {
    const art = $('.peak__art', p);
    onScroll(p, (y, b) => {
      const q = (b.top + b.h - y) / vh;                // 1: the new colour is just arriving at the bottom, 0: it has reached the top
      if (q > 1.6 || q < -0.2) return;
      const k = smooth(clamp((q - 0.2) / 0.8));
      art.style.transform = `scaleY(${k.toFixed(4)})`;
      art.style.visibility = k < 0.004 ? 'hidden' : '';
    });
  });

  /* ---------- ABOUT: the sentence fills in as you read down it ---------- */
  {
    const about = $('#aboutBody'), text = $('#aboutStatement'), mark = $('#aboutMark'), dash = $('#aboutDash');
    const enText = text.textContent.trim();
    let words = [];
    const split = (str) => {
      if (reduceMotion) { text.textContent = str; return; }
      words = str.split(/\s+/).map((w) => { const s = document.createElement('span'); s.className = 'w'; s.textContent = w; return s; });
      text.textContent = '';
      words.forEach((s) => text.append(s, ' '));
    };
    split(enText);
    i18n.on(() => { split(i18n.page('about.statement', enText)); render(); });
    if (!reduceMotion) {
      onScroll(text, (y, b) => {
        if (y + vh < b.top || y > b.top + b.h) return;
        const p = clamp((y + vh * 0.86 - b.top) / (b.h + vh * 0.3)) * (words.length + 5);
        words.forEach((s, i) => { s.style.opacity = mix(0.13, 1, smooth(clamp((p - i) / 5))); });
      });
      onScroll(about, (y, b) => {
        if (y + vh < b.top || y > b.top + b.h) return;
        const p = clamp((y + vh - b.top) / (vh + b.h));
        mark.style.transform = `translateY(${mix(26, -22, p)}%) rotate(-8deg)`;
        dash.style.clipPath = `inset(0 ${100 - clamp(p * 1.9) * 100}% 0 0)`;
      });
    }

    /* a field of the logo's arrow, all pointing the same way; light runs up through it */
    const cv = $('#arrowField'), ctx = cv.getContext('2d');
    const D = Math.min(finePointer ? 2 : 1.5, devicePixelRatio || 1);
    const stamp = document.createElement('canvas'), AW = 8, AH = 22;
    stamp.width = AW * 3; stamp.height = AH * 3;
    const sc = stamp.getContext('2d');
    sc.setTransform((AW * 3) / 44, 0, 0, (AH * 3) / 123, 0, 0);
    sc.fillStyle = '#0a0a0c';
    sc.fill(new Path2D('M44 33H37V123H7V33H0L22 0Z'));
    let w = 0, h = 0, cols = 0, rowsN = 0, gx = 46, gy = 54, time = 0, quiet = [], acc = 0;
    const m = { x: -999, y: -999, k: 0, on: 0 };
    const size = () => {
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = Math.round(w * D); cv.height = Math.round(h * D);
      gx = w < 700 ? 38 : 50; gy = w < 700 ? 46 : 58;
      cols = Math.ceil(w / gx) + 1; rowsN = Math.ceil(h / gy) + 1;
      const o = cv.getBoundingClientRect();
      quiet = [$('#aboutTitle'), text].map((el) => { const r = el.getBoundingClientRect(); return [r.left - o.left - 14, r.top - o.top - 16, r.right - o.left + 14, r.bottom - o.top + 18]; });
    };
    const field = () => {
      ctx.setTransform(D, 0, 0, D, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (let r = 0; r < rowsN; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * gx + (r % 2 ? gx / 2 : 0), y = r * gy;
          const n = Math.sin(x * 0.0074 + time * 0.31) * 1.9 + Math.cos(x * 0.0031 - time * 0.17) * 1.3;
          const wave = Math.pow(0.5 + 0.5 * Math.sin(y * 0.0135 + time * 1.15 + n), 4);
          const d = Math.hypot(x - m.x, y - m.y), near = m.k * smooth(clamp(1 - d / 190));
          const calm = quiet.some((q) => x > q[0] && x < q[2] && y > q[1] && y < q[3]) ? 0.4 : 1;   // softer behind the words
          const a = (0.055 + wave * 0.2) * calm + near * 0.6 * calm;
          const s = 0.8 + wave * 0.35 + near * 0.55;
          ctx.globalAlpha = a;
          ctx.drawImage(stamp, x - (AW * s) / 2, y - (AH * s) / 2 - wave * 7 - near * 12, AW * s, AH * s);
        }
      }
      ctx.globalAlpha = 1;
    };
    size(); field();
    new ResizeObserver(() => { size(); field(); }).observe(cv);
    if (!reduceMotion) {
      about.addEventListener('pointermove', (e) => { const r = cv.getBoundingClientRect(); m.x = e.clientX - r.left; m.y = e.clientY - r.top; m.on = 1; }, { passive: true });
      ['pointerleave', 'pointerup', 'pointercancel'].forEach((n) => about.addEventListener(n, (e) => { if (n === 'pointerleave' || e.pointerType !== 'mouse') m.on = 0; }));
      whileVisible(about, (t, dt) => {
        time += dt; acc += dt;
        m.k += (m.on - m.k) * (1 - Math.pow(0.9, dt * 60));
        if (!finePointer && acc < 1 / 31) return;      // phones: 30 drawings a second is plenty for a slow wave
        acc = 0; field();
      });
    }
  }

  /* ---------- FOOTER: the name fills with gold and is full exactly at the end of the page ---------- */
  if (!reduceMotion) {
    const fill = $('.word__fill');
    onScroll($('#word'), (y, b) => {
      const p = clamp((y + vh - b.top) / Math.max(1, docH - b.top));
      fill.style.clipPath = `inset(${(1 - p) * 100}% 0 -20% 0)`;
    });
  }

  /* ---------- HERO (PC): the mark drawn in living particles ---------- */
  {
    const cv = $('#vizCanvas'), hero = $('.hero');
    const wide = matchMedia('(min-width: 1100px)');
    const ctx = cv.getContext('2d');
    const D = Math.min(1.5, devicePixelRatio || 1);
    const halo = $('#heroHalo');
    let w = 0, h = 0, pts = [], amb = [], px = 0, py = 0, time = 0, S = 1, OX = 0, OY = 0;
    const mouse = { x: -9999, y: -9999 };
    // atoms are drawn in groups that share a colour (brightness x heat); far cheaper than one colour per atom
    const AL = 14, HL = 10;
    const inks = Array.from({ length: AL * HL }, (_, i) => { const a = ((i % AL) + 1) / AL, g = Math.floor(i / AL) / (HL - 1); return `rgba(255, ${Math.round(207 + 36 * g)}, ${Math.round(12 + 150 * g)}, ${a.toFixed(3)})`; });
    const threads = Array.from({ length: 8 }, (_, i) => `rgba(255, 207, 12, ${((0.16 * (i + 1)) / 8).toFixed(3)})`);
    let groups = [];

    const build = () => {
      pts = []; amb = [];
      w = cv.clientWidth; h = cv.clientHeight;
      if (!wide.matches || !w || !h) return;
      cv.width = w * D; cv.height = h * D;
      // draw the logo off-screen and turn its pixels into atoms
      const off = document.createElement('canvas');
      off.width = w; off.height = h;
      const o = off.getContext('2d', { willReadFrequently: true });
      const scale = Math.min((w * 0.84) / 160, (h * 0.84) / 123);
      const ox = (w - 160 * scale) / 2, oy = (h - 123 * scale) / 2;
      S = scale; OX = ox; OY = oy;
      o.setTransform(scale, 0, 0, scale, ox, oy);
      o.lineWidth = 2; o.lineJoin = 'round';
      ['M0 0H74L51.742 33H0V0Z', 'M160 0H86L108.258 33H160V0Z', 'M102 33H95V123H65V33H58L80 0L102 33Z']
        .forEach((d) => { const path = new Path2D(d); o.fill(path); o.stroke(path); });
      // carve the arrow's notches back out, wide and crisp: it must never read as a plain T
      o.globalCompositeOperation = 'destination-out';
      o.lineWidth = 8; o.lineCap = 'round';
      o.beginPath(); o.moveTo(79, -4); o.lineTo(52, 38); o.moveTo(81, -4); o.lineTo(108, 38); o.stroke();
      const data = o.getImageData(0, 0, w, h).data;
      for (let y = 0; y < h; y += 5) for (let x = 0; x < w; x += 5) {
        if (data[(y * w + x) * 4 + 3] <= 128) continue;
        const lx = (x - ox) / scale, ly = (y - oy) / scale;
        pts.push({
          tx: x + (Math.random() - 0.5) * 4, ty: y + (Math.random() - 0.5) * 4,
          x: Math.random() * w, y: Math.random() * h, vx: 0, vy: 0,
          r: 1 + Math.random() * 1.2, ph: Math.random() * 6.283, tw: 0.5 + Math.random() * 1.1, lx, ly,
          arrow: (ly >= 31 && lx >= 63 && lx <= 97) || (ly < 33 && Math.abs(lx - 80) <= (22 * ly) / 33 + 3),
        });
      }
      amb = Array.from({ length: 64 }, () => ({
        x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.35,
        r: 0.8 + Math.random() * 1.6, ph: Math.random() * 6.283, tw: 0.4 + Math.random(),
      }));
      groups = inks.map(() => []);
    };
    hero.addEventListener('pointermove', (e) => { const r = cv.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; }, { passive: true });
    hero.addEventListener('pointerleave', () => { mouse.x = -9999; mouse.y = -9999; });

    // the 15-second light story: it climbs the arrow, hands over instantly to a rounded ripple
    // across the other shapes, and every atom cools down about 2.5 s after the light has passed
    const CLIMB = 3.2, RIPPLE = 120 / 2.8, HANDOVER = ((128 - 8) / 140) * CLIMB;
    const frame = (t, dt) => {
      if (!pts.length) return;
      time += dt;
      const k = dt * 60, damp = Math.pow(0.86, k), on = mouse.x > -1000;
      px += ((on ? (mouse.x - w / 2) * 0.045 : 0) - px) * (1 - Math.pow(0.96, k));
      py += ((on ? (mouse.y - h / 2) * 0.045 : 0) - py) * (1 - Math.pow(0.96, k));
      ctx.setTransform(D, 0, 0, D, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.translate(px, py);
      for (const p of amb) {
        p.x = wrap(p.x + p.vx * k + 6, w + 12) - 6;
        p.y = wrap(p.y + p.vy * k + 6, h + 12) - 6;
      }
      ctx.lineWidth = 1;
      for (let i = 0; i < amb.length; i++) for (let j = i + 1; j < amb.length; j++) {
        const dx = amb[i].x - amb[j].x, dy = amb[i].y - amb[j].y, d2 = dx * dx + dy * dy;
        if (d2 >= 5600) continue;
        ctx.strokeStyle = threads[Math.floor((1 - d2 / 5600) * 7.99)];
        ctx.beginPath(); ctx.moveTo(amb[i].x, amb[i].y); ctx.lineTo(amb[j].x, amb[j].y); ctx.stroke();
      }
      for (const g of groups) g.length = 0;
      const put = (a, g, x, y, s) => groups[Math.min(AL - 1, Math.floor(a * AL)) + AL * Math.round(g * (HL - 1))].push(x, y, s);
      for (const p of amb) put(0.16 + 0.35 * Math.abs(Math.sin(time * p.tw + p.ph)), 0, p.x, p.y, p.r / 2);
      const story = time % 15;
      // a soft glow rides the light up the arrow, then opens out with the ripple and fades
      if (halo) {
        let hy = 8, sc = 0.5, op;
        if (story < HANDOVER) { hy = 128 - (140 * story) / CLIMB; op = 0.62 * smooth(clamp(story / 0.5)); }
        else { sc = Math.max(0.5, ((14 + (story - HANDOVER) * RIPPLE) * S) / 100); op = 0.62 * Math.pow(clamp(1 - (story - HANDOVER) / 2.4), 1.5); }
        halo.style.transform = `translate3d(${(OX + 80 * S + px).toFixed(1)}px, ${(OY + hy * S + py).toFixed(1)}px, 0) scale(${sc.toFixed(3)})`;
        halo.style.opacity = op.toFixed(3);
      }
      for (const p of pts) {
        let ax = (p.tx + Math.sin(time * p.tw + p.ph) * 1.3 - p.x) * 0.045;
        let ay = (p.ty + Math.cos(time * p.tw * 0.9 + p.ph) * 1.3 - p.y) * 0.045;
        const dx = p.x - mouse.x, dy = p.y - mouse.y, d2 = dx * dx + dy * dy;
        if (d2 < 8100) { const d = Math.sqrt(d2) || 1, f = ((90 - d) / 90) * 2.8; ax += (dx / d) * f; ay += (dy / d) * f; }
        p.vx = (p.vx + ax * k) * damp; p.vy = (p.vy + ay * k) * damp;
        p.x += p.vx * k; p.y += p.vy * k;
        const hit = p.arrow ? ((128 - p.ly) / 140) * CLIMB : HANDOVER + Math.max(0, Math.hypot(p.lx - 80, p.ly - 8) - 14) / RIPPLE;
        const s = story - hit;
        let g = 0;
        if (s > -0.45 && s < 0) g = smooth((s + 0.45) / 0.45);
        else if (s >= 0 && s < 2.6) g = (1 - s / 2.6) ** 2;
        const a = Math.min(1, 0.32 + 0.45 * Math.abs(Math.sin(time * p.tw + p.ph)) + g * 0.5), z = p.r * (1 + g * 0.85);
        put(a, g, p.x, p.y, z);
      }
      groups.forEach((g, n) => {
        if (!g.length) return;
        ctx.fillStyle = inks[n];
        for (let q = 0; q < g.length; q += 3) ctx.fillRect(g[q] - g[q + 2], g[q + 1] - g[q + 2], g[q + 2] * 2, g[q + 2] * 2);
      });
    };
    if (!reduceMotion) {
      build();
      new ResizeObserver(build).observe(cv);
      whileVisible(hero, frame);
    }
  }

  /* ---------- HERO: dust in the light ---------- */
  if (!reduceMotion) {
    const cv = $('#dust'), ctx = cv.getContext('2d');
    const D = Math.min(finePointer ? 2 : 1.25, devicePixelRatio || 1);   // soft specks: phones do not need a sharper canvas
    let w = 0, h = 0, time = 0, acc = 0, parts = [];
    const size = () => {
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = w * D; cv.height = h * D;
      const n = Math.min(46, Math.floor(w / 12));
      if (parts.length !== n) parts = Array.from({ length: n }, () => ({
        x: Math.random() * w, y: Math.random() * h, r: 0.6 + Math.random() * 1.7, sy: 5 + Math.random() * 18, sx: (Math.random() - 0.5) * 9,
        ph: Math.random() * 6.283, tw: 0.4 + Math.random() * 0.7,
      }));
    };
    size();
    new ResizeObserver(size).observe(cv);
    whileVisible($('.hero'), (t, dt) => {
      acc += dt;
      if (!finePointer && acc < 1 / 31) return;          // phones: 30 drawings a second is plenty for drifting dust
      dt = acc; acc = 0;
      time += dt;
      ctx.setTransform(D, 0, 0, D, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        p.y = wrap(p.y - p.sy * dt + 4, h + 8) - 4;
        p.x = wrap(p.x + (p.sx + Math.sin(time * 0.7 + p.ph) * 7) * dt + 4, w + 8) - 4;
        ctx.fillStyle = `rgba(255, 220, 90, ${(0.25 + 0.55 * Math.abs(Math.sin(time * p.tw + p.ph))) * 0.5})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      }
    });
  }

  /* ---------- sections off the screen pause their CSS animations (style.css: .is-away) ---------- */
  {
    const away = new IntersectionObserver((en) => en.forEach((x) => x.target.classList.toggle('is-away', !x.isIntersecting)), { rootMargin: '120px 0px' });
    $$('.hero, #meet, #band, #services, #work, #about, #contact, .footer').forEach((s) => away.observe(s));
  }

  if (root.lang === 'ckb') i18n.set('ku');
  measure();
  document.fonts.ready.then(measure);
  if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => requestAnimationFrame(measure));
  addEventListener('load', measure);
})();
