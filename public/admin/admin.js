(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const panel = $("#panel");
  let state = null;
  let me = null;
  let staticMode = false;
  let nextFieldId = 0;
  let lastAdminSyncAt = 0;
  const OVERRIDE_KEY = "robodash.live.override.v1";
  const PRESETS_KEY = "robodash.event.presets.v1";

  function toEmbedUrl(rawUrl, muted = true) {
    if (!rawUrl) return "";
    try {
      const u = new URL(rawUrl.trim());
      let id = "";
      if (u.hostname.includes("youtu.be")) id = u.pathname.slice(1);
      else if (u.pathname.includes("/live/")) id = u.pathname.split("/live/")[1].split("/")[0];
      else if (u.pathname.includes("/embed/")) id = u.pathname.split("/embed/")[1].split("/")[0];
      else id = u.searchParams.get("v") || "";
      if (id) {
        return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=${muted ? 1 : 0}&rel=0`;
      }
      return rawUrl.trim();
    } catch {
      return rawUrl.trim();
    }
  }

  function loadStaticState() {
    try {
      const raw = localStorage.getItem(OVERRIDE_KEY);
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
    return {
      rev: Date.now(),
      event: {
        title: "IET RoboDash V1",
        subtitle: "Inter-University Autonomous Line Following Robot Competition",
        venue: "SLTMobitel Nebula Institute of Technology (SLTMNIT), Welisara",
        startsAt: "2026-12-16T08:30:00+05:30",
        logo: ""
      },
      settings: { timezone: "Asia/Colombo", teamSeconds: 7, orgSeconds: 9, adSeconds: 10, tickerSeconds: 7, theme: "dark" },
      stream: { enabled: false, muted: true, url: "", embedUrl: "", title: "RoboDash Live", standbyMessage: "Live Arena Telemetry & Teams Feed" },
      emergencyVideo: { enabled: false, type: "youtube", url: "", embedUrl: "", videoPath: "" },
      secondaryVideo: { enabled: false, type: "youtube", url: "", embedUrl: "", videoPath: "" },
      ticker: [{ id: "t-1", text: "IET RoboDash V1 · 100-Point Scoring Matrix · SLTMNIT Welisara", active: true }],
      ads: [],
      teams: [],
      org: [
        { id: "org-1", kind: "campus", title: "SLTMobitel Nebula Institute of Technology", body: "Official Host Campus · Welisara", image: "", active: true }
      ]
    };
  }

  function saveStaticState(next) {
    next.rev = Date.now();
    try { localStorage.setItem(OVERRIDE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  }

  async function staticApi(method, path, body) {
    if (sessionStorage.getItem("rd_live_admin") !== "1") {
      location.href = "./login.html";
      throw new Error("Unauthorized");
    }
    if (path === "/api/auth/me") return { username: "admin", role: "super_admin", provider: "static" };
    if (path === "/api/auth/logout") {
      sessionStorage.removeItem("rd_live_admin");
      return { ok: true };
    }
    if (path === "/api/admin/teams/import") throw new Error("Spreadsheet import requires a connected dashboard server.");
    if (path === "/api/admin/audit") return { entries: [] };
    if (path === "/api/admin/users") return [{ id: "static-admin", username: "admin", role: "super_admin" }];

    let st = loadStaticState();
    if (path === "/api/admin/state" && method === "GET") return st;
    if (path === "/api/admin/stream" && method === "PUT") {
      st.stream = { ...st.stream, ...body, embedUrl: toEmbedUrl(body.url, body.muted !== false) };
      return saveStaticState(st);
    }
    if (path === "/api/admin/emergency-video" && method === "PUT") {
      st.emergencyVideo = { ...st.emergencyVideo, ...body, embedUrl: body.type === "youtube" ? toEmbedUrl(body.url, true) : "" };
      return saveStaticState(st);
    }
    if (path === "/api/admin/secondary-video" && method === "PUT") {
      st.secondaryVideo = { ...st.secondaryVideo, ...body, embedUrl: body.type === "youtube" ? toEmbedUrl(body.url, true) : "" };
      return saveStaticState(st);
    }
    if (path === "/api/admin/event" && method === "PUT") {
      st.event = { ...st.event, ...body };
      return saveStaticState(st);
    }
    if (path === "/api/admin/settings" && method === "PUT") {
      st.settings = { ...st.settings, ...body };
      return saveStaticState(st);
    }
    if (path === "/api/admin/event/reset" && method === "PUT") {
      st.event = {
        ...st.event,
        title: "IET RoboDash V1",
        subtitle: "Inter-University Autonomous Line Following Robot Competition",
        venue: "SLTMobitel Nebula Institute of Technology (SLTMNIT), Welisara",
        startsAt: "2026-12-16T08:30:00+05:30"
      };
      st.settings = {
        timezone: "Asia/Colombo",
        teamSeconds: 9,
        orgSeconds: 10,
        adSeconds: 12,
        tickerSeconds: 8,
        theme: st.settings.theme || "dark"
      };
      return saveStaticState(st);
    }
    if (path === "/api/admin/teams/bulk" && method === "PUT") {
      const selected = new Set(body.ids || []);
      st.teams = st.teams.map((team) => selected.has(team.id) ? { ...team, ...body.updates } : team);
      return saveStaticState(st);
    }
    const match = path.match(/^\/api\/admin\/(teams|org|ads|ticker)(?:\/([^/]+))?$/);
    if (match) {
      const col = match[1];
      const itemId = match[2];
      st[col] = Array.isArray(st[col]) ? st[col] : [];
      if (method === "POST") {
        st[col].push({ ...body, id: `${col}-${Date.now()}`, active: body.active !== false });
      } else if (method === "PUT" && itemId) {
        st[col] = st[col].map((x) => (x.id === itemId ? { ...x, ...body } : x));
      } else if (method === "DELETE" && itemId) {
        st[col] = st[col].filter((x) => x.id !== itemId);
      }
      return saveStaticState(st);
    }
    return st;
  }

  async function api(method, path, body) {
    if (staticMode) return staticApi(method, path, body);
    const options = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
    if (me && me.csrf) options.headers["X-CSRF-Token"] = me.csrf;
    if (body !== undefined) {
      if (body instanceof FormData) options.body = body;
      else {
        options.headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
      }
    }
    const response = await fetch(path, options);
    const ct = response.headers.get("content-type") || "";
    if (response.status === 404 || response.status === 405 || !ct.includes("application/json")) {
      staticMode = true;
      return staticApi(method, path, body);
    }
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) location.href = "/login";
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  }

  function toast(message, bad = false) {
    const node = $("#toast");
    node.textContent = message;
    node.className = "toast" + (bad ? " bad" : "");
    node.hidden = false;
    clearTimeout(node.timer);
    node.timer = setTimeout(() => { node.hidden = true; }, 3000);
  }

  function applyTheme() {
    const light = state && state.settings && state.settings.theme === "light";
    document.body.classList.toggle("light-mode", !!light);
    const button = $("#theme-toggle");
    if (!button) return;
    button.textContent = light ? "Switch to dark mode" : "Switch to light mode";
    button.setAttribute("aria-label", `Switch admin panel and dashboard to ${light ? "dark" : "light"} mode`);
    button.setAttribute("aria-pressed", String(!!light));
  }

  async function toggleTheme() {
    const button = $("#theme-toggle");
    const theme = state.settings.theme === "light" ? "dark" : "light";
    button.disabled = true;
    try {
      state = await api("PUT", "/api/admin/settings", { ...state.settings, theme });
      applyTheme();
      toast(`Admin panel and dashboard switched to ${theme} mode`);
    } catch (error) {
      toast(error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  function field(label, value, type = "text") {
    const wrap = document.createElement("div");
    wrap.className = "field";
    const id = `admin-field-${++nextFieldId}`;
    const name = document.createElement("label");
    name.textContent = label;
    name.htmlFor = id;
    const input = document.createElement("input");
    input.id = id;
    input.type = type;
    input.value = value == null ? "" : value;
    wrap.append(name, input);
    return { wrap, input };
  }

  function areaField(label, value) {
    const wrap = document.createElement("div");
    wrap.className = "field";
    const id = `admin-field-${++nextFieldId}`;
    const name = document.createElement("label");
    name.textContent = label;
    name.htmlFor = id;
    const input = document.createElement("textarea");
    input.id = id;
    input.value = value == null ? "" : value;
    wrap.append(name, input);
    return { wrap, input };
  }

  function selectField(label, value, choices) {
    const wrap = document.createElement("div");
    wrap.className = "field";
    const id = `admin-field-${++nextFieldId}`;
    const name = document.createElement("label");
    name.textContent = label;
    name.htmlFor = id;
    const input = document.createElement("select");
    input.id = id;
    choices.forEach(([optionValue, optionLabel]) => {
      const option = document.createElement("option");
      option.value = optionValue;
      option.textContent = optionLabel;
      input.append(option);
    });
    input.value = value || choices[0][0];
    wrap.append(name, input);
    return { wrap, input };
  }

  function localDateTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const offset = date.getTimezoneOffset() * 60_000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 16);
  }

  async function optimizeImage(file) {
    if (file.type === "image/gif" || file.type === "image/webp" || !window.createImageBitmap || typeof File === "undefined") {
      return { file, optimized: false };
    }
    const header = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer());
    if (String.fromCharCode(...header.slice(0, 4)) === "GIF8") return { file, optimized: false };
    if (file.type === "image/png" && new TextDecoder().decode(header).includes("acTL")) return { file, optimized: false };

    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 1600 / bitmap.width, 1600 / bitmap.height);
      if (scale === 1 && file.size <= 512 * 1024) return { file, optimized: false };
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Image optimization is unavailable in this browser.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not optimize this image.")), "image/webp", 0.82);
      });
      if (blob.type !== "image/webp" || blob.size >= file.size) return { file, optimized: false };
      const name = file.name.replace(/\.[^.]+$/, "") || "image";
      return { file: new File([blob], `${name}.webp`, { type: "image/webp", lastModified: Date.now() }), optimized: true };
    } finally {
      bitmap.close();
    }
  }

  async function uploadFile(endpoint, file) {
    let upload = file;
    let optimized = false;
    if (endpoint === "/api/admin/upload/image") {
      const result = await optimizeImage(file);
      upload = result.file;
      optimized = result.optimized;
    }
    const form = new FormData();
    form.append("file", upload);
    const headers = {};
    if (me && me.csrf) headers["X-CSRF-Token"] = me.csrf;
    const response = await fetch(endpoint, { method: "POST", credentials: "same-origin", headers, body: form });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) location.href = "/login";
    if (!response.ok) throw new Error(data.error || `Upload failed (${response.status})`);
    return { path: data.path, optimized, originalBytes: file.size, uploadedBytes: upload.size };
  }

  function addFilePicker(grid, label, accept, endpoint, target) {
    const wrap = document.createElement("div");
    wrap.className = "field";
    const name = document.createElement("label");
    name.textContent = label;
    const input = document.createElement("input");
    input.id = `admin-file-${++nextFieldId}`;
    name.htmlFor = input.id;
    input.type = "file";
    input.accept = accept;
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        const result = await uploadFile(endpoint, file);
        target.value = result.path;
        target.dispatchEvent(new Event("input", { bubbles: true }));
        toast(result.optimized
          ? `Image optimized (${Math.round(result.originalBytes / 1024)} KB → ${Math.round(result.uploadedBytes / 1024)} KB) and uploaded`
          : "Upload complete");
      } catch (error) {
        toast(error.message, true);
      } finally {
        input.value = "";
      }
    });
    const hint = document.createElement("p");
    hint.className = "admin-help";
    hint.textContent = endpoint === "/api/admin/upload/image"
      ? "Maximum 4 MB after optimization. Large still images are resized to 1600 px and converted to WebP when smaller; animated GIF, PNG and WebP files keep their original format."
      : "Maximum file size: 50 MB.";
    wrap.append(name, input, hint);
    grid.append(wrap);
  }

  function safeMediaUrl(value, kind) {
    if (!value) return "";
    try {
      const url = new URL(value, location.origin);
      const ext = kind === "video" ? "mp4" : "png|jpe?g|webp|gif";
      if (url.origin === location.origin && new RegExp(`^/uploads/[a-f0-9]{32}\\.(${ext})$`, "i").test(url.pathname)) return url.href;
      if (url.protocol === "https:" && /^[a-z0-9-]+\.supabase\.co$/i.test(url.hostname)
        && new RegExp(`^/storage/v1/object/public/dashboard-media/[a-f0-9]{64}\\.(${ext})$`, "i").test(url.pathname)) return url.href;
      if (kind === "image" && url.protocol === "https:" && !url.username && !url.password) return url.href;
    } catch { return ""; }
    return "";
  }

  function youtubeEmbedUrl(value) {
    try {
      const url = new URL(value);
      if (url.protocol !== "https:") return "";
      const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
      const parts = url.pathname.split("/").filter(Boolean);
      const id = host === "youtu.be" ? parts[0] : url.searchParams.get("v") || parts[1];
      if (!["youtube.com", "youtube-nocookie.com", "youtu.be"].includes(host) || !/^[A-Za-z0-9_-]{11}$/.test(id || "")) return "";
      return `https://www.youtube-nocookie.com/embed/${id}?autoplay=0&mute=1&rel=0&playsinline=1`;
    } catch { return ""; }
  }

  function preview(type, source) {
    const box = document.createElement("div");
    box.className = "media-preview";
    const update = (kind, value) => {
      box.replaceChildren();
      box.hidden = true;
      if (kind === "image") {
        const src = safeMediaUrl(value, "image");
        if (src) {
          const image = document.createElement("img");
          image.src = src;
          image.alt = "Media preview";
          box.append(image);
          box.hidden = false;
          return;
        }
      } else if (kind === "upload") {
        const src = safeMediaUrl(value, "video");
        if (src) {
          const video = document.createElement("video");
          video.src = src;
          video.controls = true;
          video.muted = true;
          video.playsInline = true;
          box.append(video);
          box.hidden = false;
          return;
        }
      } else if (kind === "youtube") {
        const src = youtubeEmbedUrl(value);
        if (src) {
          const frame = document.createElement("iframe");
          frame.src = src;
          frame.title = "YouTube video preview";
          frame.allow = "encrypted-media; picture-in-picture";
          frame.referrerPolicy = "strict-origin-when-cross-origin";
          box.append(frame);
          box.hidden = false;
          return;
        }
      }
    };
    update(type, source);
    return { box, update };
  }

  function toggle(label, checked) {
    const wrap = document.createElement("label");
    wrap.className = "check";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = !!checked;
    wrap.append(input, document.createTextNode(label));
    return { wrap, input };
  }

  function card(title, subtitle) {
    const section = document.createElement("section");
    section.className = "panel item action-block";
    section.dataset.block = title;
    const ids = {
      "Live stream": "live-stream",
      "Emergency video": "emergency-video",
      "Secondary video": "secondary-video",
      "Event & timing": "event-timing",
      "Advertisements": "advertisements",
      "Teams": "teams",
      "Messages": "messages",
      "Organisation & news": "organisation-news",
      "Audit log": "audit-log",
      "Admin users": "admin-users"
    };
    section.id = ids[title] || "";
    const header = document.createElement("header");
    const heading = document.createElement("strong");
    heading.textContent = title;
    header.append(heading);
    section.append(header);
    if (subtitle) {
      const lead = document.createElement("p");
      lead.className = "lead";
      lead.textContent = subtitle;
      section.append(lead);
    }
    return section;
  }

  function makeGrid(...nodes) {
    const grid = document.createElement("div");
    grid.className = "grid";
    nodes.forEach((node) => grid.append(node.wrap || node));
    return grid;
  }

  function renderStream() {
    const block = card("Live stream", "Enable the stream and update the public player.");
    const grid = makeGrid(
      field("Stream link", state.stream.url, "url"),
      field("Standby title", state.stream.title),
      field("Standby message", state.stream.standbyMessage)
    );
    const url = grid.children[0].querySelector("input");
    const title = grid.children[1].querySelector("input");
    const standby = grid.children[2].querySelector("input");
    const enabled = toggle("Stream is ON", state.stream.enabled);
    block.append(grid, enabled.wrap);
    const save = document.createElement("button");
    save.type = "button";
    save.className = "btn primary";
    save.textContent = "Save";
    save.addEventListener("click", async () => {
      state.stream = { ...state.stream, url: url.value, title: title.value, standbyMessage: standby.value, enabled: enabled.input.checked };
      try {
        state = await api("PUT", "/api/admin/stream", {
          url: state.stream.url,
          title: state.stream.title,
          standbyMessage: state.stream.standbyMessage,
          enabled: state.stream.enabled,
          muted: state.stream.muted
        });
        toast("Saved");
      } catch (error) { toast(error.message, true); }
    });
    block.append(save);
    panel.append(block);
  }

  function renderEmergencyVideo() {
    const config = state.emergencyVideo || { type: "youtube", enabled: false, url: "", videoPath: "" };
    const block = card("Emergency video", "Configure the video here, then use the prominent emergency button above to take over the public player.");
    const type = selectField("Video source", config.type, [["youtube", "YouTube link"], ["upload", "Uploaded MP4"]]);
    const url = field("YouTube video link", config.url || "", "url");
    const videoPath = field("Uploaded MP4 path", config.videoPath || "");
    const urlGrid = makeGrid(url);
    const uploadGrid = makeGrid(videoPath);
    const videoPreview = preview(config.type, config.type === "upload" ? config.videoPath : config.url);
    addFilePicker(uploadGrid, "Upload MP4 (maximum 50 MB)", "video/mp4,.mp4", "/api/admin/upload/video", videoPath.input);
    const save = document.createElement("button");
    save.type = "button";
    save.className = "btn primary";
    save.textContent = "Save video setup";
    const updateSourceVisibility = () => {
      urlGrid.hidden = type.input.value !== "youtube";
      uploadGrid.hidden = type.input.value !== "upload";
      videoPreview.update(type.input.value, type.input.value === "upload" ? videoPath.input.value : url.input.value);
    };
    type.input.addEventListener("change", updateSourceVisibility);
    url.input.addEventListener("input", updateSourceVisibility);
    videoPath.input.addEventListener("input", updateSourceVisibility);
    updateSourceVisibility();
    save.addEventListener("click", async () => {
      try {
        state = await api("PUT", "/api/admin/emergency-video", {
          type: type.input.value,
          url: url.input.value,
          videoPath: videoPath.input.value,
          enabled: !!(state.emergencyVideo && state.emergencyVideo.enabled)
        });
        updateEmergencyButton();
        toast("Emergency video setup saved");
      } catch (error) { toast(error.message, true); }
    });
    block.append(type.wrap, urlGrid, uploadGrid, videoPreview.box, save);
    panel.append(block);
  }

  function renderSecondaryVideo() {
    const config = state.secondaryVideo || { type: "youtube", enabled: false, url: "", videoPath: "" };
    const block = card("Secondary video", "Manage the bottom-right player independently of the live stream and emergency override.");
    const enabled = toggle("Show on public dashboard", config.enabled);
    const type = selectField("Video source", config.type, [["youtube", "YouTube link"], ["upload", "Uploaded MP4"]]);
    const url = field("YouTube video link", config.url || "", "url");
    const videoPath = field("Uploaded MP4 path", config.videoPath || "");
    const urlGrid = makeGrid(url);
    const uploadGrid = makeGrid(videoPath);
    const videoPreview = preview(config.type, config.type === "upload" ? config.videoPath : config.url);
    addFilePicker(uploadGrid, "Upload MP4 (maximum 50 MB)", "video/mp4,.mp4", "/api/admin/upload/video", videoPath.input);
    const updateSourceVisibility = () => {
      urlGrid.hidden = type.input.value !== "youtube";
      uploadGrid.hidden = type.input.value !== "upload";
      videoPreview.update(type.input.value, type.input.value === "upload" ? videoPath.input.value : url.input.value);
    };
    type.input.addEventListener("change", updateSourceVisibility);
    url.input.addEventListener("input", updateSourceVisibility);
    videoPath.input.addEventListener("input", updateSourceVisibility);
    updateSourceVisibility();
    const save = document.createElement("button");
    save.type = "button";
    save.className = "btn primary";
    save.textContent = "Save secondary video";
    save.addEventListener("click", async () => {
      try {
        state = await api("PUT", "/api/admin/secondary-video", {
          type: type.input.value,
          url: url.input.value,
          videoPath: videoPath.input.value,
          enabled: enabled.input.checked
        });
        toast("Secondary video saved");
      } catch (error) { toast(error.message, true); }
    });
    block.append(enabled.wrap, type.wrap, urlGrid, uploadGrid, videoPreview.box, save);
    panel.append(block);
  }

  function readEventPresets() {
    try {
      const presets = JSON.parse(localStorage.getItem(PRESETS_KEY) || "[]");
      return Array.isArray(presets) ? presets.filter((preset) => preset && typeof preset.name === "string" && preset.event && preset.settings) : [];
    } catch { return []; }
  }

  function renderEvent() {
    const block = card("Event & timing", "Control the countdown and dashboard settings.");
    const title = field("Event title", state.event.title);
    const subtitle = field("Subtitle", state.event.subtitle);
    const venue = field("Venue", state.event.venue);
    const startsAt = field("Event start time", localDateTime(state.event.startsAt), "datetime-local");
    const logo = field("Dashboard logo path", state.event.logo || "");
    const logoPreview = preview("image", logo.input.value);
    logo.input.addEventListener("input", () => logoPreview.update("image", logo.input.value));
    const timezone = field("Time zone", state.settings.timezone);
    const teamSeconds = field("Team rotation (seconds)", state.settings.teamSeconds, "number");
    const orgSeconds = field("Organisation rotation (seconds)", state.settings.orgSeconds, "number");
    const adSeconds = field("Ad rotation (seconds)", state.settings.adSeconds, "number");
    const tickerSeconds = field("Message rotation (seconds)", state.settings.tickerSeconds, "number");
    const presets = readEventPresets();
    const preset = selectField("Event preset (saved in this browser)", "", [
      ["", "Choose a saved preset"],
      ...presets.map((saved, index) => [String(index), saved.name])
    ]);
    const refreshPresetOptions = (selectedValue = "") => {
      preset.input.replaceChildren();
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "Choose a saved preset";
      preset.input.append(empty);
      readEventPresets().forEach((saved, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = saved.name;
        preset.input.append(option);
      });
      preset.input.value = selectedValue;
      preset.input.dispatchEvent(new Event("change"));
    };
    const presetActions = document.createElement("div");
    presetActions.className = "row";
    const savePreset = document.createElement("button");
    savePreset.type = "button";
    savePreset.className = "btn";
    savePreset.textContent = "Save current as preset";
    const applyPreset = document.createElement("button");
    applyPreset.type = "button";
    applyPreset.className = "btn";
    applyPreset.textContent = "Apply preset";
    applyPreset.disabled = true;
    const deletePreset = document.createElement("button");
    deletePreset.type = "button";
    deletePreset.className = "btn danger";
    deletePreset.textContent = "Delete preset";
    deletePreset.disabled = true;
    preset.input.addEventListener("change", () => {
      const selected = preset.input.value !== "";
      applyPreset.disabled = !selected;
      deletePreset.disabled = !selected;
    });
    const readCurrentPreset = (name) => ({
      name,
      event: {
        title: title.input.value,
        subtitle: subtitle.input.value,
        venue: venue.input.value,
        startsAt: startsAt.input.value ? new Date(startsAt.input.value).toISOString() : state.event.startsAt,
        logo: logo.input.value
      },
      settings: {
        timezone: timezone.input.value,
        teamSeconds: teamSeconds.input.value,
        orgSeconds: orgSeconds.input.value,
        adSeconds: adSeconds.input.value,
        tickerSeconds: tickerSeconds.input.value
      }
    });
    savePreset.addEventListener("click", () => {
      const name = window.prompt("Name this event preset (saved only in this browser):", title.input.value.trim());
      if (!name || !name.trim()) return;
      const cleanName = name.trim().slice(0, 50);
      const next = readEventPresets();
      const existing = next.findIndex((saved) => saved.name.toLowerCase() === cleanName.toLowerCase());
      if (existing >= 0 && !window.confirm(`Replace the "${next[existing].name}" preset?`)) return;
      const saved = readCurrentPreset(cleanName);
      if (existing >= 0) next[existing] = saved;
      else next.unshift(saved);
      try {
        localStorage.setItem(PRESETS_KEY, JSON.stringify(next.slice(0, 10)));
        refreshPresetOptions(String(existing >= 0 ? existing : 0));
        toast("Event preset saved in this browser");
      } catch (error) { toast(`Could not save event preset: ${error.message}`, true); }
    });
    applyPreset.addEventListener("click", () => {
      const saved = readEventPresets()[Number(preset.input.value)];
      if (!saved) return;
      title.input.value = saved.event.title || "";
      subtitle.input.value = saved.event.subtitle || "";
      venue.input.value = saved.event.venue || "";
      startsAt.input.value = localDateTime(saved.event.startsAt);
      logo.input.value = saved.event.logo || "";
      logoPreview.update("image", logo.input.value);
      timezone.input.value = saved.settings.timezone || "Asia/Colombo";
      teamSeconds.input.value = saved.settings.teamSeconds ?? state.settings.teamSeconds;
      orgSeconds.input.value = saved.settings.orgSeconds ?? state.settings.orgSeconds;
      adSeconds.input.value = saved.settings.adSeconds ?? state.settings.adSeconds;
      tickerSeconds.input.value = saved.settings.tickerSeconds ?? state.settings.tickerSeconds;
      toast(`Applied preset: ${saved.name}. Save the event to publish it.`);
    });
    deletePreset.addEventListener("click", () => {
      const selected = Number(preset.input.value);
      const next = readEventPresets();
      const saved = next[selected];
      if (!saved || !window.confirm(`Delete the "${saved.name}" preset from this browser?`)) return;
      next.splice(selected, 1);
      try {
        localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
        refreshPresetOptions();
        toast("Preset deleted");
      } catch (error) { toast(`Could not delete event preset: ${error.message}`, true); }
    });
    presetActions.append(savePreset, applyPreset, deletePreset);
    block.append(preset.wrap, presetActions);
    const grid = makeGrid(title, subtitle, venue, startsAt, logo, timezone, teamSeconds, orgSeconds, adSeconds, tickerSeconds);
    addFilePicker(grid, "Upload dashboard logo", "image/png,image/jpeg,image/webp,image/gif", "/api/admin/upload/image", logo.input);
    block.append(grid, logoPreview.box);
    const save = document.createElement("button");
    save.type = "button";
    save.className = "btn primary";
    save.textContent = "Save";
    save.addEventListener("click", async () => {
      try {
        state = await api("PUT", "/api/admin/event", {
          ...state.event,
          title: title.input.value,
          subtitle: subtitle.input.value,
          venue: venue.input.value,
          startsAt: new Date(startsAt.input.value).toISOString(),
          logo: logo.input.value
        });
        state = await api("PUT", "/api/admin/settings", {
          timezone: timezone.input.value,
          teamSeconds: teamSeconds.input.value,
          orgSeconds: orgSeconds.input.value,
          adSeconds: adSeconds.input.value,
          tickerSeconds: tickerSeconds.input.value
        });
        toast("Saved");
      } catch (error) { toast(error.message, true); }
    });
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "btn danger";
    reset.textContent = "Restore event & timing defaults";
    reset.addEventListener("click", async () => {
      if (!window.confirm("Restore the default event title, subtitle, venue, start time, time zone and rotation timings? This will not change teams, media, stream settings or the uploaded logo.")) return;
      try {
        state = await api("PUT", "/api/admin/event/reset", {});
        title.input.value = state.event.title;
        subtitle.input.value = state.event.subtitle;
        venue.input.value = state.event.venue;
        startsAt.input.value = localDateTime(state.event.startsAt);
        timezone.input.value = state.settings.timezone;
        teamSeconds.input.value = state.settings.teamSeconds;
        orgSeconds.input.value = state.settings.orgSeconds;
        adSeconds.input.value = state.settings.adSeconds;
        tickerSeconds.input.value = state.settings.tickerSeconds;
        toast("Event and timing defaults restored");
      } catch (error) { toast(error.message, true); }
    });
    block.append(save, reset);
    panel.append(block);
  }

  function renderCollections() {
    const configs = [
      { key: "teams", title: "Teams", fields: [
        { key: "name", label: "Team name" }, { key: "university", label: "University" },
        { key: "country", label: "Country" }, { key: "countryCode", label: "Country code" },
        { key: "members", label: "Members (one per line)", type: "area", convert: (value) => Array.isArray(value) ? value.join("\n") : value },
        { key: "robot", label: "Robot" }, { key: "blurb", label: "Description", type: "area" },
        { key: "photo", label: "Uploaded team photo path" },
        { key: "photoUrl", label: "Public HTTPS photo URL (takes priority over uploaded photo)" },
        { key: "videoUrl", label: "YouTube team video URL" },
        { key: "status", label: "Status", type: "select", choices: [["waiting", "Upcoming"], ["ready", "Be ready"], ["live", "Now"], ["done", "Finished"]] }
      ] },
      { key: "ticker", title: "Messages", fields: [{ key: "text", label: "Message", type: "area" }] },
      { key: "org", title: "Organisation & news", fields: [
        { key: "kind", label: "Category", type: "select", choices: [["campus", "Campus"], ["course", "Course"], ["news", "News"], ["photo", "Photo"]] },
        { key: "title", label: "Title" }, { key: "body", label: "Description", type: "area" }, { key: "image", label: "Image path" }
      ] }
    ];

    renderAdsManager();
    configs.forEach(({ key, title, fields }) => {
      const list = state[key] || [];
      const block = card(title, key === "teams"
        ? "Add as many teams as the event needs. Active teams appear automatically on the public display."
        : "Add, edit and choose which messages or organisation updates appear on the public display.");
      const add = document.createElement("button");
      add.type = "button";
      add.className = "btn";
      add.textContent = `Add ${key === "ticker" ? "message" : key === "org" ? "item" : "team"}`;
      const newEditor = createCollectionEditor(key, fields, null);
      newEditor.hidden = true;
      add.addEventListener("click", () => { newEditor.hidden = !newEditor.hidden; });
      block.append(add, newEditor);
      if (key === "teams") {
        const importPanel = document.createElement("section");
        importPanel.className = "team-import panel";
        const importHeading = document.createElement("strong");
        importHeading.textContent = "Import teams from Excel";
        const importHelp = document.createElement("p");
        importHelp.className = "admin-help";
        importHelp.textContent = [
          "Upload an .xlsx workbook (up to 5 MB, 200 teams) with columns for Name, University, Country, CountryCode, Members, Robot, Description, Photo URL, Video URL, Status, and Active.",
          "Status values: Upcoming, Be ready, Now, or Finished.",
          "Separate members with semicolons or |. Matching name + university updates that team; other teams are added, and omitted teams are kept.",
          "Any invalid row cancels the entire import."
        ].join(" ");
        const importPicker = document.createElement("div");
        importPicker.className = "field";
        const importFile = document.createElement("input");
        importFile.type = "file";
        importFile.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        importFile.id = `team-import-file-${++nextFieldId}`;
        const importLabel = document.createElement("label");
        importLabel.htmlFor = importFile.id;
        importLabel.textContent = "Excel workbook (.xlsx)";
        importPicker.append(importLabel, importFile);
        const importButton = document.createElement("button");
        importButton.type = "button";
        importButton.className = "btn primary";
        importButton.textContent = "Import spreadsheet";
        importButton.disabled = true;
        importFile.addEventListener("change", () => {
          const file = importFile.files && importFile.files[0];
          importButton.disabled = !file;
          if (file && file.size > 5 * 1024 * 1024) {
            importFile.value = "";
            importButton.disabled = true;
            toast("Excel workbook must be 5 MB or smaller.", true);
          }
        });
        importButton.addEventListener("click", async () => {
          const file = importFile.files && importFile.files[0];
          if (!file) return;
          if (!window.confirm(`Import "${file.name}"? Matching teams will be updated, new teams added, and teams not in the file kept. The import is all-or-nothing.`)) return;
          importButton.disabled = true;
          try {
            const form = new FormData();
            form.append("file", file);
            const result = await api("POST", "/api/admin/teams/import", form);
            state = result;
            const imported = result.imported || { created: 0, updated: 0 };
            toast(`Imported ${imported.created} new and updated ${imported.updated} team${imported.created + imported.updated === 1 ? "" : "s"}`);
            renderPanel();
          } catch (error) {
            importButton.disabled = false;
            toast(error.message, true);
          }
        });
        const templateLink = document.createElement("a");
        templateLink.href = "../templates/team-import-template.xlsx";
        templateLink.download = "team-import-template.xlsx";
        templateLink.textContent = "Download sample Excel workbook";
        importPanel.append(importHeading, importHelp, templateLink, importPicker, importButton);
        block.append(importPanel);
        const toolbar = document.createElement("div");
        toolbar.className = "team-bulk-toolbar panel";
        const selection = document.createElement("div");
        selection.className = "row";
        const selectAll = toggle("Select all teams", false);
        const selectedCount = document.createElement("span");
        selectedCount.className = "admin-help";
        selectedCount.setAttribute("aria-live", "polite");
        const bulkStatus = selectField("Set selected status", "", [
          ["", "Keep current status"],
          ["waiting", "Upcoming"],
          ["ready", "Be ready"],
          ["live", "Now"],
          ["done", "Finished"]
        ]);
        const applyStatus = document.createElement("button");
        applyStatus.type = "button";
        applyStatus.className = "btn";
        applyStatus.textContent = "Apply status";
        const showSelected = document.createElement("button");
        showSelected.type = "button";
        showSelected.className = "btn";
        showSelected.textContent = "Show selected";
        const hideSelected = document.createElement("button");
        hideSelected.type = "button";
        hideSelected.className = "btn";
        hideSelected.textContent = "Hide selected";
        const selectedIds = () => Array.from(block.querySelectorAll(".team-select:checked"), (input) => input.dataset.teamId);
        const updateSelection = () => {
          const count = selectedIds().length;
          selectedCount.textContent = `${count} selected`;
          const all = block.querySelectorAll(".team-select");
          selectAll.input.checked = all.length > 0 && count === all.length;
          selectAll.input.indeterminate = count > 0 && count < all.length;
          applyStatus.disabled = !count || !bulkStatus.input.value;
          showSelected.disabled = hideSelected.disabled = !count;
        };
        const applyBulk = async (updates) => {
          const ids = selectedIds();
          if (!ids.length) return;
          try {
            state = await api("PUT", "/api/admin/teams/bulk", { ids, updates });
            toast(`Updated ${ids.length} team${ids.length === 1 ? "" : "s"}`);
            renderPanel();
          } catch (error) { toast(error.message, true); }
        };
        selectAll.input.addEventListener("change", () => {
          block.querySelectorAll(".team-select").forEach((input) => { input.checked = selectAll.input.checked; });
          updateSelection();
        });
        bulkStatus.input.addEventListener("change", updateSelection);
        applyStatus.addEventListener("click", () => {
          if (bulkStatus.input.value) applyBulk({ status: bulkStatus.input.value });
        });
        showSelected.addEventListener("click", () => applyBulk({ active: true }));
        hideSelected.addEventListener("click", () => applyBulk({ active: false }));
        block.addEventListener("change", (event) => {
          if (event.target.classList.contains("team-select")) updateSelection();
        });
        selection.append(selectAll.wrap, selectedCount);
        toolbar.append(selection, bulkStatus.wrap, applyStatus, showSelected, hideSelected);
        block.append(toolbar);
        updateSelection();
      }
      list.forEach((item) => block.append(createCollectionEditor(key, fields, item)));
      panel.append(block);
    });
  }

  function createCollectionEditor(key, fields, item) {
    const editor = document.createElement("section");
    editor.className = "panel item";
    let teamSelection = null;
    if (key === "teams" && item) {
      teamSelection = toggle(`Select ${item.name} for bulk changes`, false);
      teamSelection.input.className = "team-select";
      teamSelection.input.dataset.teamId = item.id;
      editor.append(teamSelection.wrap);
    }
    const grid = document.createElement("div");
    grid.className = "grid";
    const controls = {};
    fields.forEach((spec) => {
      const value = spec.convert ? spec.convert(item && item[spec.key]) : item && item[spec.key];
      const control = spec.type === "area"
        ? areaField(spec.label, value)
        : spec.type === "select"
          ? selectField(spec.label, value, spec.choices)
          : field(spec.label, value);
      controls[spec.key] = control.input;
      grid.append(control.wrap);
      if (spec.key === "image" || spec.key === "photo" || spec.key === "photoUrl") {
        const mediaPreview = preview("image", control.input.value);
        control.input.addEventListener("input", () => mediaPreview.update("image", control.input.value));
        grid.append(mediaPreview.box);
        if (spec.key === "image" || spec.key === "photo") {
          addFilePicker(grid, `Upload ${spec.key === "photo" ? "team photo" : "image or GIF"}`, "image/png,image/jpeg,image/webp,image/gif", "/api/admin/upload/image", control.input);
        }
      }
    });
    const enabled = toggle("Show on dashboard", item ? item.active !== false : true);
    const actions = document.createElement("div");
    actions.className = "row";
    const save = document.createElement("button");
    save.type = "button";
    save.className = "btn primary";
    save.textContent = item ? "Save changes" : "Create";
    save.addEventListener("click", async () => {
      const body = { active: enabled.input.checked };
      fields.forEach(({ key: fieldKey }) => {
        const value = controls[fieldKey].value;
        body[fieldKey] = fieldKey === "members" ? value.split("\n") : value;
      });
      try {
        state = await api(item ? "PUT" : "POST", `/api/admin/${key}${item ? `/${encodeURIComponent(item.id)}` : ""}`, body);
        toast(item ? "Changes saved" : "Item added");
        renderPanel();
      } catch (error) { toast(error.message, true); }
    });
    actions.append(save);
    if (item) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn danger";
      remove.textContent = "Delete";
      remove.addEventListener("click", async () => {
        if (!window.confirm("Delete this item?")) return;
        try {
          state = await api("DELETE", `/api/admin/${key}/${encodeURIComponent(item.id)}`);
          toast("Item deleted");
          renderPanel();
        } catch (error) { toast(error.message, true); }
      });
      actions.append(remove);
    }
    editor.append(grid, enabled.wrap, actions);
    return editor;
  }

  function renderAdsManager() {
    const ads = state.ads || [];
    const block = card("Advertisements", "Manage all sponsors from one place. Enable, reorder, preview, replace or remove each ad directly from its card.");
    const add = document.createElement("button");
    add.type = "button";
    add.className = "btn";
    add.textContent = "Add advertisement";
    const newEditor = createAdEditor(null, -1);
    newEditor.hidden = true;
    add.addEventListener("click", () => { newEditor.hidden = !newEditor.hidden; });
    block.append(add, newEditor);
    ads.forEach((item, index) => block.append(createAdEditor(item, index)));
    panel.append(block);
  }

  function createAdEditor(item, index) {
    const editor = document.createElement("section");
    editor.className = "panel item ad-editor";
    const title = field("Ad title", item && item.title || "");
    const label = field("Small label", item && item.label || "");
    const initialType = item && item.mediaType || (item && item.image ? "image" : "text");
    const mediaType = selectField("Ad media", initialType, [
      ["text", "Text only"], ["image", "Image or GIF"], ["upload", "Uploaded video"], ["youtube", "YouTube video"]
    ]);
    const imagePath = field("Image path", item && item.image || "");
    const videoPath = field("MP4 path", item && item.videoPath || "");
    const videoUrl = field("YouTube link", item && item.videoUrl || "", "url");
    const imageGrid = makeGrid(imagePath);
    const uploadGrid = makeGrid(videoPath);
    const youtubeGrid = makeGrid(videoUrl);
    const mediaPreview = preview(initialType, initialType === "image" ? imagePath.input.value
      : initialType === "upload" ? videoPath.input.value : videoUrl.input.value);
    addFilePicker(imageGrid, "Upload image or GIF", "image/png,image/jpeg,image/webp,image/gif", "/api/admin/upload/image", imagePath.input);
    addFilePicker(uploadGrid, "Upload MP4 (maximum 50 MB)", "video/mp4,.mp4", "/api/admin/upload/video", videoPath.input);
    const updateMedia = () => {
      const type = mediaType.input.value;
      imageGrid.hidden = type !== "image";
      uploadGrid.hidden = type !== "upload";
      youtubeGrid.hidden = type !== "youtube";
      mediaPreview.update(type, type === "image" ? imagePath.input.value
        : type === "upload" ? videoPath.input.value : videoUrl.input.value);
    };
    mediaType.input.addEventListener("change", updateMedia);
    imagePath.input.addEventListener("input", updateMedia);
    videoPath.input.addEventListener("input", updateMedia);
    videoUrl.input.addEventListener("input", updateMedia);
    updateMedia();
    const enabled = toggle("Enabled on dashboard", item ? item.active !== false : true);
    const actions = document.createElement("div");
    actions.className = "row";
    if (item) {
      const order = document.createElement("div");
      order.className = "order-controls";
      const move = (delta) => {
        const next = index + delta;
        if (next < 0 || next >= (state.ads || []).length) return;
        const ids = state.ads.map((ad) => ad.id);
        [ids[index], ids[next]] = [ids[next], ids[index]];
        api("PUT", "/api/admin/ads/order", { ids })
          .then((nextState) => { state = nextState; renderPanel(); toast("Ad order updated"); })
          .catch((error) => toast(error.message, true));
      };
      [["Move up", -1], ["Move down", 1]].forEach(([text, delta]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn sm";
        button.textContent = text;
        button.disabled = index + delta < 0 || index + delta >= adsLength();
        button.addEventListener("click", () => move(delta));
        order.append(button);
      });
      actions.append(order);
    }
    const save = document.createElement("button");
    save.type = "button";
    save.className = "btn primary";
    save.textContent = item ? "Save ad" : "Create ad";
    save.addEventListener("click", async () => {
      const body = {
        title: title.input.value,
        label: label.input.value,
        mediaType: mediaType.input.value,
        image: imagePath.input.value,
        videoPath: videoPath.input.value,
        videoUrl: videoUrl.input.value,
        active: enabled.input.checked
      };
      try {
        state = await api(item ? "PUT" : "POST", `/api/admin/ads${item ? `/${encodeURIComponent(item.id)}` : ""}`, body);
        toast(item ? "Ad saved" : "Ad added");
        renderPanel();
      } catch (error) { toast(error.message, true); }
    });
    actions.append(save);
    if (item) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn danger";
      remove.textContent = "Delete";
      remove.addEventListener("click", async () => {
        if (!window.confirm("Remove this advertisement?")) return;
        try {
          state = await api("DELETE", `/api/admin/ads/${encodeURIComponent(item.id)}`);
          toast("Advertisement removed");
          renderPanel();
        } catch (error) { toast(error.message, true); }
      });
      actions.append(remove);
    }
    editor.append(title.wrap, label.wrap, mediaType.wrap, imageGrid, uploadGrid, youtubeGrid, mediaPreview.box, enabled.wrap, actions);
    return editor;
  }

  function adsLength() {
    return (state.ads || []).length;
  }

  async function renderUsers() {
    const nav = $("#users-nav");
    const allowed = me.provider !== "supabase" || me.role === "super_admin";
    nav.hidden = !allowed;
    if (!allowed) return;

    const block = card("Admin users", me.provider === "supabase"
      ? "Invite additional administrators by email. Supabase sends each person a secure setup link."
      : "Create and revoke local administrator accounts.");
    const form = document.createElement("div");
    form.className = "grid";
    const identity = field(me.provider === "supabase" ? "Admin email" : "Username", "", me.provider === "supabase" ? "email" : "text");
    const password = me.provider === "supabase" ? null : field("Password (12+ characters)", "", "password");
    if (password) {
      password.input.minLength = 12;
      password.input.autocomplete = "new-password";
      password.input.placeholder = "At least 12 characters";
    }
    form.append(identity.wrap);
    if (password) form.append(password.wrap);
    const create = document.createElement("button");
    create.type = "button";
    create.className = "btn primary";
    create.textContent = me.provider === "supabase" ? "Send invitation" : "Create admin";
    const help = document.createElement("p");
    help.className = "admin-help";
    help.textContent = me.provider === "supabase"
      ? "Invited admins set their own password through Supabase Auth."
      : "Each local admin has a separate username and password. Removed accounts have their active sessions revoked.";
    const users = document.createElement("div");
    users.className = "admin-users-list";
    block.append(form, create, help, users);
    panel.append(block);

    const renderList = async () => {
      users.replaceChildren(document.createTextNode("Loading admin accounts…"));
      try {
        const result = await api("GET", "/api/admin/users");
        users.replaceChildren();
        (result.users || []).forEach((user) => {
          const identityText = user.email || user.username || user.user_id;
          const row = document.createElement("div");
          row.className = "admin-user";
          const label = document.createElement("div");
          const name = document.createElement("strong");
          name.textContent = identityText;
          const role = document.createElement("small");
          role.textContent = String(user.role || "admin").replaceAll("_", " ");
          label.append(name, role);
          row.append(label);
          const isOwner = user.role === "super_admin" || (me.provider !== "supabase" && user.username === me.username);
          if (!isOwner) {
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "btn danger sm";
            remove.textContent = "Revoke access";
            remove.addEventListener("click", async () => {
              if (!window.confirm(`Revoke admin access for ${identityText}?`)) return;
              try {
                const identifier = user.user_id || user.username;
                await api("DELETE", `/api/admin/users/${encodeURIComponent(identifier)}`);
                toast("Admin access revoked");
                await renderList();
              } catch (error) { toast(error.message, true); }
            });
            row.append(remove);
          }
          users.append(row);
        });
        if (!(result.users || []).length) users.append(document.createTextNode("No admin accounts found."));
      } catch (error) {
        users.replaceChildren();
        const notice = document.createElement("p");
        notice.className = "admin-help";
        notice.textContent = error.message;
        users.append(notice);
      }
    };

    create.addEventListener("click", async () => {
      const body = me.provider === "supabase"
        ? { email: identity.input.value }
        : { username: identity.input.value, password: password.input.value };
      try {
        await api("POST", "/api/admin/users", body);
        identity.input.value = "";
        if (password) password.input.value = "";
        toast(me.provider === "supabase" ? "Invitation sent" : "Admin account created");
        await renderList();
      } catch (error) { toast(error.message, true); }
    });
    await renderList();
  }

  async function renderAudit() {
    const block = card("Audit log", "Recent administrator activity. This view shows up to the latest 100 entries.");
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.className = "btn";
    refresh.textContent = "Refresh audit log";
    const content = document.createElement("div");
    content.className = "audit-table-wrap";
    block.append(refresh, content);
    panel.append(block);

    const load = async () => {
      content.replaceChildren(document.createTextNode("Loading audit entries…"));
      try {
        const result = await api("GET", "/api/admin/audit");
        const entries = Array.isArray(result.entries) ? result.entries : [];
        content.replaceChildren();
        if (!entries.length) {
          content.append(document.createTextNode("No audit entries are available."));
          return;
        }
        const table = document.createElement("table");
        const caption = document.createElement("caption");
        caption.textContent = "Most recent administrator activity";
        const head = document.createElement("thead");
        const headerRow = document.createElement("tr");
        ["Time", "Administrator", "Action", "Details"].forEach((label) => {
          const th = document.createElement("th");
          th.scope = "col";
          th.textContent = label;
          headerRow.append(th);
        });
        head.append(headerRow);
        const body = document.createElement("tbody");
        entries.forEach((entry) => {
          const row = document.createElement("tr");
          const date = new Date(entry.t);
          const values = [
            Number.isNaN(date.getTime()) ? String(entry.t || "") : date.toLocaleString(),
            entry.user || "",
            entry.action || "",
            [entry.detail, entry.ip ? `IP: ${entry.ip}` : ""].filter(Boolean).join(" · ")
          ];
          values.forEach((value) => {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.append(cell);
          });
          body.append(row);
        });
        table.append(caption, head, body);
        content.append(table);
      } catch (error) {
        content.replaceChildren(document.createTextNode(`Could not load audit entries: ${error.message}`));
      }
    };
    refresh.addEventListener("click", load);
    await load();
  }

  function setAdminConnection(connected, changed = false) {
    const indicator = $("#admin-connection");
    const updated = lastAdminSyncAt ? new Date(lastAdminSyncAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    indicator.replaceChildren();
    const dot = document.createElement("i");
    dot.setAttribute("aria-hidden", "true");
    indicator.append(dot, document.createTextNode(connected
      ? `${changed ? "Connected · dashboard changes detected" : "Connected · synced"}${updated ? ` ${updated}` : ""}`
      : `Offline · retrying${updated ? ` · last sync ${updated}` : ""}`));
    indicator.classList.toggle("offline", !connected);
    $("#refresh-panel").hidden = !changed;
  }

  async function checkAdminConnection() {
    try {
      const current = await api("GET", "/api/admin/state");
      const changed = Number(current.rev) !== Number(state.rev);
      lastAdminSyncAt = Date.now();
      setAdminConnection(true, changed);
    } catch {
      setAdminConnection(false);
    }
  }

  function updateEmergencyButton() {
    const button = $("#quick-emergency");
    const config = state && state.emergencyVideo || {};
    const active = config.enabled === true;
    const ready = config.type === "upload" ? !!config.videoPath : !!config.url;
    button.textContent = active ? "Stop emergency video" : "Start emergency video";
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    button.disabled = !active && !ready;
  }

  async function toggleEmergencyVideo() {
    const config = state.emergencyVideo || {};
    try {
      state = await api("PUT", "/api/admin/emergency-video", {
        type: config.type || "youtube",
        url: config.url || "",
        videoPath: config.videoPath || "",
        enabled: !config.enabled
      });
      updateEmergencyButton();
      toast(config.enabled ? "Emergency video stopped" : "Emergency video is now live");
    } catch (error) { toast(error.message, true); }
  }

  function renderPanel() {
    applyTheme();
    panel.replaceChildren();
    renderStream();
    renderEmergencyVideo();
    renderSecondaryVideo();
    renderEvent();
    renderCollections();
    renderUsers();
    renderAudit();
    updateEmergencyButton();
  }

  async function init() {
    me = await api("GET", "/api/auth/me");
    const identity = me.username || me.email || "Administrator";
    const level = (me.role || "admin").replaceAll("_", " ");
    const who = $("#who");
    const access = document.createElement("span");
    access.className = "access-level";
    access.textContent = level;
    who.replaceChildren(document.createTextNode(`Signed in as ${identity}`), document.createElement("br"), access);
    state = await api("GET", "/api/admin/state");
    if (!state.settings.theme) state.settings.theme = "dark";
    renderPanel();
    lastAdminSyncAt = Date.now();
    setAdminConnection(true);
    setInterval(checkAdminConnection, 15_000);
    window.addEventListener("online", checkAdminConnection);
    $("#refresh-panel").addEventListener("click", async () => {
      if (!window.confirm("Reload dashboard changes? Unsaved edits in open form fields will be discarded.")) return;
      try {
        state = await api("GET", "/api/admin/state");
        lastAdminSyncAt = Date.now();
        renderPanel();
        setAdminConnection(true);
        toast("Dashboard changes loaded");
      } catch (error) { toast(error.message, true); }
    });
    $("#quick-emergency").addEventListener("click", toggleEmergencyVideo);
    $("#theme-toggle").addEventListener("click", toggleTheme);
    $("#logout").addEventListener("click", async () => {
      await api("POST", "/api/auth/logout");
      location.href = staticMode ? "./login.html" : "/login";
    });
  }

  init().catch((error) => toast(error.message, true));
})();
