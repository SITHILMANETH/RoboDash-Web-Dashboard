(() => {
  'use strict';
  // Everything from the server is rendered with textContent / property assignment, never innerHTML,
  // so content typed into the admin panel can never inject script into the public screen.

  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const pad = (n) => String(n).padStart(2, '0');
  const CACHE_KEY = 'robodash.state.v1';
  const SYNC_KEY = 'robodash.syncedAt.v1';
  const DEFAULT_LOGO = './images/robodash-logo.png';
  // Start the fade-in: force a reflow so the browser registers the "enter" style first.
  // (requestAnimationFrame is paused in background tabs and some kiosk setups, so it is not used.)
  const reveal = (node) => { void node.offsetWidth; node.classList.remove('enter'); };

  let state = null;

  /* ---------------- reusable slideshow ---------------- */
  function Slideshow(stage, bar, counter, build, emptyText) {
    let items = [], idx = 0, timer = 0, sig = '', secs = 10;
    function show() {
      clearTimeout(timer);
      if (!items.length) {
        stage.replaceChildren(el('div', 'empty', emptyText));
        counter.textContent = ''; bar.style.animation = 'none';
        return;
      }
      stage.querySelectorAll('.empty').forEach((n) => n.remove());
      const old = stage.querySelector('.slide:not(.leave)');
      const slide = build(items[idx]);
      slide.classList.add('slide', 'enter');
      stage.append(slide);
      reveal(slide);
      if (old) { old.classList.add('leave'); setTimeout(() => old.remove(), 1200); }
      counter.textContent = `${pad(idx + 1)} / ${pad(items.length)}`;
      bar.style.animation = 'none'; void bar.offsetWidth;
      if (items.length > 1) {
        bar.style.animation = `fill ${secs}s linear forwards`;
        timer = setTimeout(() => { idx = (idx + 1) % items.length; show(); }, secs * 1000);
      } else { bar.style.animation = 'none'; }
    }
    return {
      set(list, seconds) {
        const next = JSON.stringify(list) + '|' + seconds;
        if (next === sig) return;       // nothing changed: don't restart the slideshow
        sig = next; items = list; secs = seconds;
        if (idx >= items.length) idx = 0;
        show();
      }
    };
  }

  /* ---------------- builders ---------------- */
  const countryCode = (cc) => /^[A-Z]{2}$/.test(cc || '') ? cc : '';
  const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const STATUS = { waiting: 'Upcoming', ready: 'Be ready', live: 'Now', done: 'Finished' };

  function img(src) { const i = new Image(); i.alt = ''; i.decoding = 'async'; i.src = src; return i; }

  function safeTeamVideoUrl(value) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:') return '';
      const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
      const segments = url.pathname.split('/').filter(Boolean);
      if (host === 'youtu.be') {
        return /^[A-Za-z0-9_-]{11}$/.test(segments[0] || '') ? `https://www.youtube.com/watch?v=${segments[0]}` : '';
      }
      if (!['youtube.com', 'youtube-nocookie.com'].includes(host)) return '';
      const id = segments[0] === 'watch'
        ? url.searchParams.get('v')
        : ['live', 'embed', 'shorts'].includes(segments[0]) ? segments[1] : '';
      if (!/^[A-Za-z0-9_-]{11}$/.test(id || '')) return '';
      return `https://www.youtube.com/watch?v=${id}`;
    } catch { return ''; }
  }

  function buildTeam(t) {
    const s = el('article');
    const photo = el('div', 'team-photo');
    const photoSource = t.photoUrl || t.photo;
    if (photoSource) {
      const teamPhoto = img(photoSource);
      teamPhoto.alt = `${t.name} team photo`;
      photo.append(teamPhoto);
    } else { photo.classList.add('noimg'); photo.append(el('span', 'initials', initials(t.name))); }
    s.append(photo, el('span', `status ${t.status}`, STATUS[t.status] || ''));
    const body = el('div', 'team-body');
    body.append(el('h3', 'team-name', t.name));
    const meta = el('p', 'team-meta');
    const code = countryCode(t.countryCode); if (code) meta.append(el('span', 'country-code', code));
    if (t.country) meta.append(el('span', '', t.country));
    if (t.university) meta.append(el('span', 'uni', t.university));
    body.append(meta);
    if (t.robot) {
      const robot = el('div', 'team-robot');
      robot.append(img(DEFAULT_LOGO), el('span', '', t.robot));
      body.append(robot);
    }
    if (t.members && t.members.length) { const m = el('div', 'members'); t.members.forEach((n) => m.append(el('span', '', n))); body.append(m); }
    if (t.blurb) body.append(el('p', 'blurb', t.blurb));
    const videoUrl = safeTeamVideoUrl(t.videoUrl);
    if (videoUrl) {
      const videoLink = el('a', 'team-video-link', 'Watch team video');
      videoLink.href = videoUrl;
      videoLink.target = '_blank';
      videoLink.rel = 'noopener noreferrer';
      body.append(videoLink);
    }
    s.append(body);
    return s;
  }

  const KIND = { campus: 'Campus', course: 'Courses', news: 'Breaking news', photo: 'Gallery' };
  function buildOrg(o) {
    const s = el('article', 'org-slide' + (o.image ? '' : ' plain'));
    if (o.image) { const b = el('div', 'bgimg'); b.append(img(o.image)); s.append(b); }
    s.append(el('span', `kind ${o.kind}`, KIND[o.kind] || 'Info'), el('h3', '', o.title));
    if (o.body) s.append(el('p', '', o.body));
    return s;
  }

  const teams = Slideshow($('#teamStage'), $('#teamBar'), $('#teamCount'), buildTeam, 'Teams will appear here');
  const org = Slideshow($('#orgStage'), $('#orgBar'), $('#orgCount'), buildOrg, 'Organisation updates will appear here');

  function renderSecondaryVideo(config) {
    const frame = $('#secondaryVideoFrame');
    const video = $('#secondaryVideo');
    const placeholder = $('#secondaryVideoPlaceholder');
    const enabled = config && config.enabled === true;
    const embedUrl = enabled && config.embedUrl ? config.embedUrl : '';
    const videoPath = enabled && config.videoPath ? config.videoPath : '';

    if (embedUrl) {
      video.pause();
      video.removeAttribute('src');
      video.hidden = true;
      if (frame.getAttribute('src') !== embedUrl) frame.src = embedUrl;
      frame.hidden = false;
    } else if (videoPath) {
      frame.removeAttribute('src');
      frame.hidden = true;
      if (video.getAttribute('src') !== videoPath) video.src = videoPath;
      video.hidden = false;
      const playback = video.play();
      if (playback && typeof playback.catch === 'function') playback.catch(() => {});
    } else {
      frame.removeAttribute('src');
      frame.hidden = true;
      video.pause();
      video.removeAttribute('src');
      video.hidden = true;
    }
    placeholder.hidden = !!(embedUrl || videoPath);
  }

  /* ---------------- stream ---------------- */
  function renderStream(st) {
    const frame = $('#streamFrame');
    const emergencyFrame = $('#emergencyFrame');
    const emergencyVideo = $('#emergencyVideo');
    const want = st.stream.enabled && st.stream.embedUrl ? st.stream.embedUrl : '';
    const emergency = st.emergencyVideo || {};
    const emergencyUrl = emergency.enabled && emergency.embedUrl ? emergency.embedUrl : '';
    const emergencyPath = emergency.enabled && emergency.videoPath ? emergency.videoPath : '';
    const emergencyOn = !!(emergencyUrl || emergencyPath);

    if (want && !emergencyOn) {
      if (frame.getAttribute('src') !== want) frame.src = want;
      frame.hidden = false;
    } else {
      frame.removeAttribute('src');
      frame.hidden = true;
    }

    if (emergencyOn && emergencyUrl) {
      emergencyVideo.pause();
      emergencyVideo.removeAttribute('src');
      emergencyVideo.hidden = true;
      if (emergencyFrame.getAttribute('src') !== emergencyUrl) emergencyFrame.src = emergencyUrl;
      emergencyFrame.hidden = false;
    } else if (emergencyOn && emergencyPath) {
      emergencyFrame.removeAttribute('src');
      emergencyFrame.hidden = true;
      if (emergencyVideo.getAttribute('src') !== emergencyPath) emergencyVideo.src = emergencyPath;
      emergencyVideo.hidden = false;
      const playback = emergencyVideo.play();
      if (playback && typeof playback.catch === 'function') playback.catch(() => {});
    } else {
      emergencyFrame.removeAttribute('src');
      emergencyFrame.hidden = true;
      emergencyVideo.pause();
      emergencyVideo.removeAttribute('src');
      emergencyVideo.hidden = true;
    }
    $('#standby').hidden = !!(want || emergencyOn);
    const badge = $('#liveBadge');
    badge.hidden = !(want || emergencyOn);
    badge.classList.toggle('emergency', emergencyOn);
    badge.querySelector('span').textContent = emergencyOn ? 'EMERGENCY' : 'LIVE';
    $('#standbyTitle').textContent = st.event.title || 'RoboDash';
    $('#standbyMsg').textContent = st.stream.standbyMessage || 'Live stream starting soon';
  }

  /* ---------------- header / event ---------------- */
  function renderEvent(st) {
    document.title = `${st.event.title || 'RoboDash'} Live`;
    $('#title').textContent = st.event.title || 'RoboDash';
    $('#subtitle').textContent = st.event.subtitle || '';
    const venue = $('#venueChip');
    venue.textContent = st.event.venue ? `VENUE · ${st.event.venue}` : ''; venue.hidden = !st.event.venue;
    const mark = $('#mark');
    const existing = mark.querySelector('img');
    const logo = st.event.logo || DEFAULT_LOGO;
    if (!existing || existing.getAttribute('src') !== logo) mark.replaceChildren(img(logo));
  }

  /* ---------------- ticker strip ---------------- */
  let tickTimer = 0, tickIdx = 0, tickSig = '';
  function renderTicker(st) {
    const live = st.teams.filter((t) => t.status === 'live');
    const tag = $('#tickTag');
    if (live.length) {
      tag.classList.remove('idle');
      $('#tickTagText').textContent = 'Now: ' + live.map((t) => t.name).join(' · ');
    } else { tag.classList.add('idle'); $('#tickTagText').textContent = 'Did you know'; }

    const msgs = st.ticker.map((m) => m.text);
    const sig = JSON.stringify(msgs) + st.settings.tickerSeconds;
    if (sig === tickSig) return;
    tickSig = sig; clearInterval(tickTimer); tickIdx = 0;
    const box = $('#tickMsg');
    const put = () => {
      if (!msgs.length) { box.replaceChildren(); return; }
      const old = box.querySelector('span:not(.leave)');
      const s = el('span', 'enter', msgs[tickIdx % msgs.length]);
      box.append(s);
      reveal(s);
      if (old) { old.classList.add('leave'); setTimeout(() => old.remove(), 900); }
      tickIdx++;
    };
    put();
    if (msgs.length > 1) tickTimer = setInterval(put, st.settings.tickerSeconds * 1000);
  }

  /* ---------------- ads (3 slots, rotating pages) ---------------- */
  let adTimer = 0, adPage = 0, adSig = '';
  function setAd(slot, ad) {
    const s = el('div', 'ad-slide enter');
    if (!ad) {
      s.classList.add('house');
      const b = el('b', '', $('#title').textContent); s.append(b, document.createTextNode('Live robotics competition'));
    } else if (ad.mediaType === 'youtube' && ad.videoEmbedUrl) {
      const frame = el('iframe');
      frame.src = ad.videoEmbedUrl;
      frame.title = ad.title || 'Advertisement video';
      frame.allow = 'autoplay; encrypted-media; picture-in-picture';
      frame.loading = 'lazy';
      s.append(frame);
    } else if (ad.mediaType === 'upload' && ad.videoPath) {
      const video = el('video');
      video.src = ad.videoPath;
      video.autoplay = true;
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.controls = true;
      s.append(video);
      const playback = video.play();
      if (playback && typeof playback.catch === 'function') playback.catch(() => {});
    } else if (ad.mediaType === 'image' || (!ad.mediaType && ad.image)) {
      s.append(img(ad.image));
      if (ad.title || ad.label) { const c = el('div', 'cap'); if (ad.label) c.append(el('small', '', ad.label)); c.append(document.createTextNode(ad.title || '')); s.append(c); }
    } else {
      s.classList.add('text');
      const w = el('div'); if (ad.label) w.append(el('small', '', ad.label)); w.append(document.createTextNode(ad.title)); s.append(w);
    }
    const old = slot.querySelector('.ad-slide');
    slot.append(s);
    reveal(s);
    if (old) { old.classList.add('leave'); setTimeout(() => old.remove(), 1100); }
  }
  function showAdPage(ads) {
    const slots = [...document.querySelectorAll('#ads .ad')];
    slots.forEach((slot, i) => setTimeout(() => setAd(slot, ads.length ? (ads.length <= 3 ? ads[i] : ads[(adPage * 3 + i) % ads.length]) : null), i * 250));
  }
  function renderAds(st) {
    const sig = JSON.stringify(st.ads) + st.settings.adSeconds;
    if (sig === adSig) return;
    adSig = sig; clearInterval(adTimer); adPage = 0;
    showAdPage(st.ads);
    if (st.ads.length > 3) {
      const pages = Math.ceil(st.ads.length / 3);
      adTimer = setInterval(() => { adPage = (adPage + 1) % pages; showAdPage(st.ads); }, st.settings.adSeconds * 1000);
    }
  }

  /* ---------------- clock + countdown ---------------- */
  let fmtTime, fmtDate, fmtTz = '';
  function ensureFormatters(tz) {
    if (tz === fmtTz && fmtTime) return;
    try {
      fmtTime = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      fmtDate = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
    } catch { fmtTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); fmtDate = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }); }
    fmtTz = tz;
  }
  function tick() {
    const now = new Date();
    ensureFormatters(state ? state.settings.timezone : 'Asia/Colombo');
    const [hm, ss] = [fmtTime.format(now).slice(0, 5), fmtTime.format(now).slice(6)];
    $('#clkT').textContent = hm; $('#clkS').textContent = ss; $('#clkD').textContent = fmtDate.format(now);
    if (!state) return;
    const diff = new Date(state.event.startsAt).getTime() - now.getTime();
    const chip = $('#countdownChip'), count = $('#standbyCount');
    if (diff > 0) {
      const d = Math.floor(diff / 864e5), h = Math.floor(diff % 864e5 / 36e5), m = Math.floor(diff % 36e5 / 6e4), s = Math.floor(diff % 6e4 / 1e3);
      $('#countdown').textContent = d > 0 ? `${d}d ${pad(h)}h ${pad(m)}m` : `${pad(h)}:${pad(m)}:${pad(s)}`;
      chip.hidden = false; count.hidden = false;
      $('#cd-d').textContent = d; $('#cd-h').textContent = pad(h); $('#cd-m').textContent = pad(m); $('#cd-s').textContent = pad(s);
    } else { chip.hidden = true; count.hidden = true; }
  }
  setInterval(tick, 1000); tick();

  /* ---------------- data loading ---------------- */
  const fullscreenBtn = $('#fullscreenBtn');
  let lastSuccessAt = 0;
  try { lastSuccessAt = Number(localStorage.getItem(SYNC_KEY)) || 0; } catch { /* storage may be blocked */ }
  let lastPollOk = false;
  function setConn(ok) {
    lastPollOk = ok;
    $('#conn').classList.toggle('off', !ok);
    $('#connText').textContent = ok ? 'LIVE DATA' : 'OFFLINE · RETRYING';
    const updated = $('#lastUpdated');
    updated.textContent = lastSuccessAt
      ? `Updated ${new Date(lastSuccessAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : 'No sync yet';
    updated.title = lastSuccessAt ? `Last successful sync: ${new Date(lastSuccessAt).toLocaleString()}` : 'Waiting for the first successful sync';
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    } catch (error) {
      console.warn('Fullscreen request failed.', error);
    }
  }
  function updateFullscreenButton() {
    const active = !!document.fullscreenElement;
    fullscreenBtn.title = active ? 'Exit fullscreen' : 'Enter fullscreen';
    fullscreenBtn.setAttribute('aria-label', fullscreenBtn.title);
  }
  fullscreenBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', updateFullscreenButton);
  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const isEditing = target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
    if (event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey && !event.altKey && !isEditing) toggleFullscreen();
  });
  updateFullscreenButton();

  function apply(st) {
    state = st;
    document.body.classList.toggle('light-mode', st.settings && st.settings.theme === 'light');
    renderEvent(st); renderStream(st); renderSecondaryVideo(st.secondaryVideo);
    teams.set(st.teams, st.settings.teamSeconds);
    org.set(st.org, st.settings.orgSeconds);
    renderTicker(st); renderAds(st); tick();
  }
  const FIRESTORE_BASE = 'https://firestore.googleapis.com/v1/projects/voteee-cba93/databases/(default)/documents';
  function fsVal(v) {
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return Boolean(v.booleanValue);
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsVal);
    if ('mapValue' in v) {
      const out = {};
      const fields = v.mapValue.fields || {};
      for (const k of Object.keys(fields)) out[k] = fsVal(fields[k]);
      return out;
    }
    return null;
  }

  async function loadFromFirestore() {
    const [settingsRes, teamsRes] = await Promise.all([
      fetch(`${FIRESTORE_BASE}/settings/competition`, { cache: 'no-store' }),
      fetch(`${FIRESTORE_BASE}/teams?pageSize=200`, { cache: 'no-store' }),
    ]);
    if (!teamsRes.ok) throw new Error('Firestore teams unavailable');
    const settingsDoc = settingsRes.ok ? fsVal({ mapValue: { fields: (await settingsRes.json()).fields || {} } }) : {};
    const teamsJson = await teamsRes.json();
    const docs = teamsJson.documents || [];
    const raceEntries = Array.isArray(settingsDoc.raceEntries) ? settingsDoc.raceEntries : [];
    const raceMap = new Map(raceEntries.map((r) => [r.teamId, r]));

    const mappedTeams = docs.map((d) => {
      const id = d.name.split('/').pop();
      const t = fsVal({ mapValue: { fields: d.fields || {} } }) || {};
      const race = raceMap.get(id);
      const rs = race ? race.runStatus : 'pending';
      const status = rs === 'on-track' ? 'live' : (rs === 'completed-pass' || rs === 'completed-fail' || rs === 'dnf') ? 'done' : 'waiting';
      const memberNames = Array.isArray(t.members) ? t.members.map((m) => m && m.name).filter(Boolean) : [];
      return {
        id,
        name: t.name || 'Team',
        university: t.university || 'University Squad',
        country: 'Sri Lanka',
        countryCode: 'LK',
        members: memberNames,
        robot: t.robotName || '',
        blurb: race && race.score !== undefined ? `Score: ${race.score} pts${race.time !== undefined ? ` · ${race.time}s` : ''}` : (t.description || ''),
        photo: t.logoUrl || '',
        status,
        active: true,
      };
    });

    const orgList = Array.isArray(settingsDoc.organizers) && settingsDoc.organizers.length
      ? settingsDoc.organizers.map((o) => ({
          id: o.id || o.name,
          kind: 'campus',
          title: o.name || 'Organizer',
          body: o.subtitle || o.tag || '',
          image: o.logoUrl || '',
          active: true,
        }))
      : [
          { id: 'org-1', kind: 'campus', title: 'SLTMobitel Nebula Institute of Technology', body: 'Official Host Campus · Welisara', image: '', active: true },
          { id: 'org-2', kind: 'news', title: 'IET On Campus SLTMNIT & IETYP Sri Lanka', body: 'Inter-University Line-Following Challenge', image: '', active: true },
        ];

    const onTrackNames = mappedTeams.filter((t) => t.status === 'live').map((t) => t.name);
    const tickerList = onTrackNames.length
      ? [{ id: 'live-now', text: `NOW ON ARENA: ${onTrackNames.join(' vs ')}`, active: true }]
      : [
          { id: 'fact-1', text: 'IET RoboDash V1 · 100-Point Scoring Matrix · 6 Checkpoints + 180s Speed Bonus', active: true },
          { id: 'fact-2', text: `Total Teams Registered: ${mappedTeams.length} · SLTMNIT Welisara`, active: true },
        ];

    return {
      rev: Date.now(),
      event: {
        title: 'IET RoboDash V1',
        subtitle: 'Inter-University Autonomous Line Following Robot Competition',
        venue: settingsDoc.venue || 'SLTMobitel Nebula Institute of Technology (SLTMNIT), Welisara',
        startsAt: '2026-12-16T08:30:00+05:30',
        logo: '',
      },
      settings: { timezone: 'Asia/Colombo', teamSeconds: 7, orgSeconds: 9, adSeconds: 10, tickerSeconds: 7, theme: 'dark' },
      stream: { enabled: false, muted: true, embedUrl: '', title: 'RoboDash Live', standbyMessage: 'Live Arena Telemetry & Teams Feed' },
      emergencyVideo: { enabled: false, type: 'youtube', embedUrl: '', videoPath: '' },
      secondaryVideo: { enabled: false, type: 'youtube', embedUrl: '', videoPath: '' },
      ticker: tickerList,
      ads: [],
      teams: mappedTeams,
      org: orgList,
    };
  }

  let lastRev = -1, loading = false, staticMode = false;
  async function load() {
    if (loading) return; loading = true;
    try {
      let st = null;
      if (!staticMode) {
        const r = await fetch('/api/public/state', { cache: 'no-store' });
        const ct = r.headers.get('content-type') || '';
        if (r.status === 404 || r.status === 405 || (r.ok && !ct.includes('application/json'))) {
          staticMode = true;
        } else if (!r.ok) {
          throw new Error(`Dashboard data request failed (${r.status}).`);
        } else {
          st = await r.json();
        }
      }
      if (!st) {
        st = await loadFromFirestore();
        try {
          const ovRaw = localStorage.getItem('robodash.live.override.v1');
          if (ovRaw) {
            const ov = JSON.parse(ovRaw);
            if (ov.event) st.event = { ...st.event, ...ov.event };
            if (ov.settings) st.settings = { ...st.settings, ...ov.settings };
            if (ov.stream) st.stream = { ...st.stream, ...ov.stream };
            if (ov.emergencyVideo) st.emergencyVideo = { ...st.emergencyVideo, ...ov.emergencyVideo };
            if (ov.secondaryVideo) st.secondaryVideo = { ...st.secondaryVideo, ...ov.secondaryVideo };
            if (Array.isArray(ov.ticker) && ov.ticker.length) st.ticker = ov.ticker.filter((x) => x.active !== false);
            if (Array.isArray(ov.ads) && ov.ads.length) st.ads = ov.ads.filter((x) => x.active !== false);
            if (Array.isArray(ov.org) && ov.org.length) st.org = ov.org.filter((x) => x.active !== false);
            if (Array.isArray(ov.teams) && ov.teams.length) st.teams = [...ov.teams.filter((x) => x.active !== false), ...st.teams];
          }
        } catch { /* ignore override parse error */ }
      }
      lastSuccessAt = Date.now();
      try { localStorage.setItem(SYNC_KEY, String(lastSuccessAt)); } catch { /* storage may be blocked */ }
      setConn(true);
      if (st.rev !== lastRev) { lastRev = st.rev; apply(st); try { localStorage.setItem(CACHE_KEY, JSON.stringify(st)); } catch { /* storage may be blocked */ } }
    } catch { setConn(false); }
    finally { loading = false; }
  }

  // Show the last known content instantly (and keep working if the network drops).
  try { const c = localStorage.getItem(CACHE_KEY); if (c) apply(JSON.parse(c)); } catch { /* ignore */ }

  setConn(false);
  load();
  setInterval(load, 5_000);
  window.addEventListener('online', load);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  if ('EventSource' in window) {
    const es = new EventSource('/api/public/events');
    es.addEventListener('update', load);
    es.onerror = () => { if (!lastPollOk) setConn(false); };
  }
})();
