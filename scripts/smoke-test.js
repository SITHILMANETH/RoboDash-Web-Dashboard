'use strict';
// End-to-end check of the API and its security controls.  Run:  npm test
// Uses a throwaway data directory, so your real data is never touched.
const os = require('os');
const fs = require('fs');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'robodash-test-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'development';

const bcrypt = require('bcryptjs');
const { strToU8, zipSync } = require('fflate');
const store = require('../lib/store');
store.saveUsers([{ username: 'tester', hash: bcrypt.hashSync('correct horse battery', 10), role: 'admin' }]);

const app = require('../server');
const { parseStreamUrl } = require('../lib/embed');

let pass = 0, failed = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name); } };

function makeTeamWorkbook(headers, rows) {
  const allRows = [headers, ...rows];
  const strings = [...new Set(allRows.flat())];
  const stringIndex = new Map(strings.map((value, index) => [value, index]));
  const escapeXml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const columnName = (index) => {
    let name = '';
    for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
    return name;
  };
  const sheetRows = allRows.map((values, rowIndex) => {
    const cells = values.map((value, columnIndex) =>
      `<c r="${columnName(columnIndex)}${rowIndex + 1}" t="s"><v>${stringIndex.get(value)}</v></c>`).join('');
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join('');
  const files = {
    'xl/workbook.xml': `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Teams" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst>${strings.map((value) => `<si><t>${escapeXml(value)}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, value]) => [name, strToU8(value)])));
}

(async () => {
  const { parseTeamWorkbook } = await import('../lib/xlsx.mjs');
  const { mapTeamImportRows } = await import('../lib/team-import.mjs');
  const templatePath = path.join(__dirname, '..', 'public', 'templates', 'team-import-template.xlsx');
  const templateTeams = mapTeamImportRows(parseTeamWorkbook(new Uint8Array(fs.readFileSync(templatePath))));
  ok(templateTeams.length === 1 && templateTeams[0].team.status === 'waiting' &&
    templateTeams[0].team.photoUrl === 'https://example.com/team-photo.jpg',
  'sample Excel template has valid import headers, links, and status');

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '', csrf = '';
  const call = async (method, url, body, extra = {}) => {
    const headers = { ...(cookie ? { cookie } : {}), ...extra };
    if (body !== undefined && !(body instanceof FormData)) headers['content-type'] = 'application/json';
    const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body), redirect: 'manual' });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    let data = null; try { data = await r.json(); } catch { /* not json */ }
    return { r, data };
  };

  console.log('Public access');
  let x = await call('GET', '/api/public/state');
  ok(x.r.status === 200 && x.data.teams.length >= 1, 'public state is readable without login');
  ok(!('users' in x.data) && !JSON.stringify(x.data).includes('hash'), 'public state leaks no secrets');
  x = await call('GET', '/api/admin/state'); ok(x.r.status === 401, 'admin API rejects anonymous requests');
  x = await call('GET', '/api/admin/audit'); ok(x.r.status === 401, 'audit log rejects anonymous requests');
  x = await call('GET', '/admin'); ok(x.r.status === 302, '/admin redirects anonymous users to login');
  x = await call('GET', '/admin/admin.html'); ok(x.r.status === 302, 'direct admin HTML access redirects anonymous users');
  x = await call('GET', '/admin/admin.js'); ok(x.r.status === 302, 'direct admin script access redirects anonymous users');
  x = await call('POST', '/api/admin/teams', { name: 'x' }); ok(x.r.status === 401, 'anonymous write is rejected');

  console.log('Headers');
  x = await call('GET', '/');
  const csp = x.r.headers.get('content-security-policy') || '';
  ok(/script-src 'self'/.test(csp) && !/unsafe-inline/.test(csp), 'CSP forbids inline scripts');
  const frameAncestors = csp.match(/(?:^|;)frame-ancestors ([^;]+)/)?.[1]?.split(' ') || [];
  ok(frameAncestors.includes("'self'") &&
    frameAncestors.includes('https://robodash.tech') &&
    frameAncestors.includes('https://*.robodash.tech') &&
    frameAncestors.includes('https://rd.beliwaththa.web.lk') &&
    !frameAncestors.includes('*') &&
    !frameAncestors.includes('https://evil.example'), 'CSP restricts framing to trusted origins');
  ok((csp.match(/(?:^|;)img-src ([^;]+)/)?.[1] || '').includes('https:'), 'CSP permits HTTPS team photo links');
  ok(x.r.headers.get('x-content-type-options') === 'nosniff', 'nosniff set');
  ok(!x.r.headers.get('x-powered-by'), 'X-Powered-By hidden');

  console.log('Login');
  x = await call('POST', '/api/auth/login', { username: 'tester', password: 'wrong' }); ok(x.r.status === 401, 'wrong password rejected');
  x = await call('POST', '/api/auth/login', { username: 'nobody', password: 'wrong' }); ok(x.r.status === 401 && x.data.error === 'Invalid username or password.', 'unknown user gives the same message');
  x = await call('POST', '/api/auth/login', { username: 'tester', password: 'correct horse battery' }); ok(x.r.status === 200, 'correct password accepted');
  const flags = x.r.headers.get('set-cookie') || '';
  ok(/HttpOnly/i.test(flags) && /SameSite=Strict/i.test(flags), 'session cookie is HttpOnly + SameSite=Strict');
  x = await call('GET', '/api/auth/me'); csrf = x.data.csrf; ok(!!csrf, 'signed in, csrf token issued');
  x = await call('GET', '/api/admin/audit'); ok(x.r.status === 200 && x.data.entries.some((entry) => entry.action === 'login_ok'), 'admin can view recent audit activity');

  console.log('CSRF & validation');
  x = await call('POST', '/api/admin/ticker', { text: 'hi', active: true }); ok(x.r.status === 403, 'write without CSRF token is rejected');
  x = await call('POST', '/api/admin/ticker', { text: 'hi', active: true }, { 'x-csrf-token': csrf, origin: 'https://evil.example' }); ok(x.r.status === 403, 'write from a foreign Origin is rejected');
  const H = { 'x-csrf-token': csrf };
  x = await call('POST', '/api/admin/ticker', { text: '<img src=x onerror=alert(1)>', active: true }, H); ok(x.r.status === 200, 'valid write accepted');
  x = await call('POST', '/api/admin/ads', { title: 'Sponsor', label: 'Partner', image: '', active: true }, H);
  const adId = x.data.ads[0] && x.data.ads[0].id;
  ok(x.r.status === 200 && adId && x.data.ads[0].title === 'Sponsor', 'admin can add dashboard ads');
  x = await call('PUT', `/api/admin/ads/${adId}`, { title: 'Updated sponsor', label: 'Main partner', image: '', active: true }, H);
  ok(x.r.status === 200 && x.data.ads[0].title === 'Updated sponsor', 'admin can edit dashboard ad content');
  x = await call('DELETE', `/api/admin/ads/${adId}`, undefined, H);
  ok(x.r.status === 200 && x.data.ads.length === 0, 'admin can delete dashboard ads');
  x = await call('POST', '/api/admin/ads', { title: 'Video sponsor', mediaType: 'youtube', videoUrl: 'https://evil.example/watch?v=dQw4w9WgXcQ', active: true }, H);
  ok(x.r.status === 400, 'video ads reject untrusted YouTube hosts');
  x = await call('POST', '/api/admin/ads', { title: 'Video sponsor', mediaType: 'youtube', videoUrl: 'https://youtu.be/dQw4w9WgXcQ', active: true }, H);
  const videoAd = x.data.ads[0];
  ok(x.r.status === 200 && videoAd.videoEmbedUrl.includes('/embed/dQw4w9WgXcQ'), 'YouTube video ads receive a safe public player URL');
  x = await call('GET', '/api/public/state');
  ok(x.data.ads[0].videoEmbedUrl.includes('/embed/dQw4w9WgXcQ'), 'public dashboard receives video ads');
  await call('DELETE', `/api/admin/ads/${videoAd.id}`, undefined, H);
  x = await call('POST', '/api/admin/users', { username: 'second-admin', password: 'a-strong-password-123' }, H);
  ok(x.r.status === 201, 'admin can create an additional local admin account');
  x = await call('GET', '/api/admin/users');
  ok(x.r.status === 200 && x.data.users.some((user) => user.username === 'second-admin' && !user.hash), 'admin list does not expose password hashes');
  x = await call('DELETE', '/api/admin/users/second-admin', undefined, H);
  ok(x.r.status === 200, 'admin can revoke another local admin');
  x = await call('POST', '/api/auth/login', { username: 'second-admin', password: 'a-strong-password-123' });
  ok(x.r.status === 401, 'revoked admin cannot log in');
  let teamResult;
  for (let i = 0; i < 80; i++) {
    teamResult = await call('POST', '/api/admin/teams', { name: `Expanded team ${i + 1}`, active: true }, H);
  }
  ok(teamResult.r.status === 200 && teamResult.data.teams.length === 81, 'team list is no longer capped at 80 entries');
  const selectedTeamIds = teamResult.data.teams.slice(-2).map((team) => team.id);
  x = await call('PUT', '/api/admin/teams/bulk', { ids: selectedTeamIds, updates: { active: false, status: 'live' } }, H);
  ok(x.r.status === 200 && selectedTeamIds.every((id) => x.data.teams.find((team) => team.id === id && !team.active && team.status === 'live')), 'admin can bulk update team visibility and status');
  const existingTeamId = teamResult.data.teams.find((team) => team.name === 'Team Alpha').id;
  const headers = ['Name', 'University', 'CountryCode', 'Members', 'Robot', 'Description', 'Photo URL', 'Video URL', 'Status', 'Active'];
  const workbook = makeTeamWorkbook(headers, [
    ['Team Alpha', 'Sample University', 'LK', 'Asha; Nimal', 'Alpha Bot', 'Updated from spreadsheet', 'https://images.example.test/team.png', 'https://youtu.be/dQw4w9WgXcQ', 'Now', 'yes'],
    ['Imported Team', 'Example Institute', 'US', 'Riley | Sam', 'Import Bot', 'New team row', '', '', 'Be ready', 'true']
  ]);
  const importForm = new FormData();
  importForm.append('file', new Blob([workbook], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'teams.xlsx');
  x = await call('POST', '/api/admin/teams/import', importForm, H);
  const importedAlpha = x.data.teams && x.data.teams.find((team) => team.id === existingTeamId);
  ok(x.r.status === 200 && x.data.imported.created === 1 && x.data.imported.updated === 1 &&
    x.data.teams.length === 82 && importedAlpha.videoUrl === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' &&
    importedAlpha.photoUrl === 'https://images.example.test/team.png' && importedAlpha.members.length === 2 &&
    importedAlpha.status === 'live' && x.data.teams.find((team) => team.name === 'Imported Team').status === 'ready',
  'Excel import updates matching teams, adds new teams and accepts HTTPS photo/YouTube links');
  x = await call('GET', '/api/public/state');
  ok(x.data.teams.some((team) => team.id === existingTeamId &&
    team.videoUrl === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' &&
    team.photoUrl === 'https://images.example.test/team.png'),
  'public dashboard receives imported team photo and video links');
  x = await call('POST', '/api/admin/teams', { name: 'Unsafe photo team', photoUrl: 'http://images.example.test/photo.png' }, H);
  ok(x.r.status === 400, 'team photo links reject non-HTTPS URLs');
  const invalidWorkbook = makeTeamWorkbook(headers, [
    ['Should Not Be Added', 'Example Institute', '', '', '', '', '', 'https://evil.example/watch?v=dQw4w9WgXcQ', 'waiting', 'yes']
  ]);
  const invalidImportForm = new FormData();
  invalidImportForm.append('file', new Blob([invalidWorkbook]), 'invalid.xlsx');
  x = await call('POST', '/api/admin/teams/import', invalidImportForm, H);
  ok(x.r.status === 400 && x.data.error.includes('Row 2') && store.getState().teams.length === 82,
    'invalid Excel rows reject the entire import without partial changes');
  x = await call('PUT', '/api/admin/teams/bulk', { ids: selectedTeamIds, updates: { status: 'ready' } }, H);
  ok(x.r.status === 200 && selectedTeamIds.every((id) => x.data.teams.find((team) => team.id === id && team.status === 'ready')),
    'bulk team status supports Be ready');
  x = await call('PUT', '/api/admin/teams/bulk', { ids: selectedTeamIds, updates: { status: 'invalid' } }, H);
  ok(x.r.status === 400, 'bulk team updates reject invalid status values');
  x = await call('GET', '/api/admin/audit');
  ok(x.data.entries.some((entry) => entry.action === 'teams_bulk_updated'), 'bulk team changes are recorded in the audit log');
  x = await call('PUT', '/api/admin/settings', {
    timezone: 'Asia/Colombo', teamSeconds: 9, orgSeconds: 10, adSeconds: 12, tickerSeconds: 8, theme: 'light'
  }, H);
  ok(x.r.status === 200 && x.data.settings.theme === 'light', 'admin can set the shared light theme');
  x = await call('GET', '/api/public/state');
  ok(x.data.settings.theme === 'light', 'public dashboard receives the shared light theme');
  x = await call('PUT', '/api/admin/settings', {
    timezone: 'Asia/Colombo', teamSeconds: 9, orgSeconds: 10, adSeconds: 12, tickerSeconds: 8
  }, H);
  ok(x.data.settings.theme === 'light', 'saving timing settings preserves the shared theme');
  x = await call('PUT', '/api/admin/settings', {
    timezone: 'Asia/Colombo', teamSeconds: 9, orgSeconds: 10, adSeconds: 12, tickerSeconds: 8, theme: 'neon'
  }, H);
  ok(x.r.status === 400, 'unsupported dashboard themes are rejected');
  x = await call('PUT', '/api/admin/event', { title: 'Updated event', subtitle: 'New text', venue: 'Main hall', startsAt: '2026-12-16T03:30:00.000Z', logo: '' }, H);
  ok(x.r.status === 200 && x.data.event.title === 'Updated event', 'admin can update dashboard event text');
  const streamEnabledBeforeReset = x.data.stream.enabled;
  x = await call('PUT', '/api/admin/event/reset', {}, H);
  ok(x.r.status === 200 && x.data.event.title === 'IET RoboDash V1' &&
    x.data.settings.timezone === 'Asia/Colombo' && x.data.settings.teamSeconds === 9 &&
    x.data.settings.theme === 'light' && x.data.teams.length === 82 && x.data.stream.enabled === streamEnabledBeforeReset,
  'admin can restore event and timing defaults without resetting teams or stream');
  x = await call('GET', '/api/admin/audit');
  ok(x.data.entries.some((entry) => entry.action === 'event_and_timing_reset'), 'event reset is recorded in the audit log');
  x = await call('POST', '/api/admin/nope', { text: 'x' }, H); ok(x.r.status === 404, 'unknown collection rejected');
  x = await call('POST', '/api/admin/teams', { name: '' }, H); ok(x.r.status === 400, 'empty team name rejected');
  x = await call('POST', '/api/admin/ads', { title: 'bad', image: 'https://evil.example/x.png' }, H); ok(x.r.status === 400, 'external image URL rejected');
  x = await call('POST', '/api/admin/ads', { title: 'bad', image: '/uploads/../../etc/passwd' }, H); ok(x.r.status === 400, 'path-traversal image rejected');

  console.log('Stream links');
  x = await call('PUT', '/api/admin/stream', { url: 'https://evil.example/watch?v=dQw4w9WgXcQ', enabled: true }, H); ok(x.r.status === 400, 'unknown host rejected');
  x = await call('PUT', '/api/admin/stream', { url: 'http://www.youtube.com/watch?v=dQw4w9WgXcQ', enabled: true }, H); ok(x.r.status === 400, 'non-https link rejected');
  x = await call('PUT', '/api/admin/stream', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&x="><script>', enabled: true, title: 'T' }, H);
  ok(x.r.status === 200 && x.data.stream.embedUrl === 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&mute=1&rel=0&modestbranding=1&playsinline=1', 'YouTube link becomes a clean nocookie embed URL');
  x = await call('GET', '/api/public/state'); ok(x.data.stream.enabled && x.data.stream.embedUrl.startsWith('https://www.youtube-nocookie.com/embed/'), 'public screens receive the embed URL');
  ok(parseStreamUrl('https://youtu.be/dQw4w9WgXcQ').id === 'dQw4w9WgXcQ', 'youtu.be short link parsed');
  ok(parseStreamUrl('https://www.twitch.tv/somechannel').channel === 'somechannel', 'twitch link parsed');
  let threw = false; try { parseStreamUrl('https://www.instagram.com/someuser/'); } catch { threw = true; } ok(threw, 'instagram profile/live link explained as unsupported');

  console.log('Emergency video');
  x = await call('PUT', '/api/admin/emergency-video', { type: 'youtube', url: 'https://evil.example/video', enabled: true }, H);
  ok(x.r.status === 400, 'emergency video rejects untrusted hosts');
  x = await call('PUT', '/api/admin/emergency-video', { type: 'youtube', url: 'https://youtu.be/dQw4w9WgXcQ', enabled: true }, H);
  ok(x.r.status === 200 && x.data.emergencyVideo.enabled, 'YouTube emergency video can be activated');
  x = await call('GET', '/api/public/state');
  ok(x.data.emergencyVideo.enabled && x.data.emergencyVideo.embedUrl.includes('/embed/dQw4w9WgXcQ'), 'public dashboard receives emergency override');
  x = await call('PUT', '/api/admin/secondary-video', { type: 'youtube', url: 'https://evil.example/video', enabled: true }, H);
  ok(x.r.status === 400, 'secondary video rejects untrusted hosts');
  x = await call('PUT', '/api/admin/secondary-video', { type: 'youtube', url: 'https://youtu.be/dQw4w9WgXcQ', enabled: true }, H);
  ok(x.r.status === 200 && x.data.secondaryVideo.enabled, 'admin can enable the secondary video independently');
  x = await call('GET', '/api/public/state');
  ok(x.data.emergencyVideo.enabled && x.data.secondaryVideo.enabled && x.data.secondaryVideo.embedUrl.includes('/embed/dQw4w9WgXcQ'), 'public dashboard receives the independent secondary video');

  console.log('Uploads');
  const fakeSvg = new FormData(); fakeSvg.append('file', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/png' }), 'a.png');
  x = await call('POST', '/api/admin/upload/image', fakeSvg, H); ok(x.r.status === 400, 'SVG disguised as PNG is rejected (magic-byte check)');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const good = new FormData(); good.append('file', new Blob([png], { type: 'image/png' }), 'evil.php');
  x = await call('POST', '/api/admin/upload/image', good, H); ok(x.r.status === 200 && /^\/uploads\/[a-f0-9]{32}\.png$/.test(x.data.path), 'real PNG accepted and renamed to a random .png name');
  const up = await fetch(base + x.data.path); ok(up.status === 200 && /sandbox/.test(up.headers.get('content-security-policy') || ''), 'uploads are served sandboxed');
  const fakeVideo = new FormData(); fakeVideo.append('file', new Blob(['not a video'], { type: 'video/mp4' }), 'fake.mp4');
  x = await call('POST', '/api/admin/upload/emergency-video', fakeVideo, H); ok(x.r.status === 400, 'invalid emergency video upload is rejected');
  const mp4 = Buffer.alloc(16); mp4.write('....ftypisom', 0, 'latin1');
  const videoForm = new FormData(); videoForm.append('file', new Blob([mp4], { type: 'video/mp4' }), 'clip.mp4');
  x = await call('POST', '/api/admin/upload/emergency-video', videoForm, H);
  const videoPath = x.data && x.data.path;
  ok(x.r.status === 200 && /^\/uploads\/[a-f0-9]{32}\.mp4$/.test(videoPath || ''), 'valid MP4 upload is stored under a random name');
  if (videoPath) {
    const videoResponse = await fetch(base + videoPath);
    ok(videoResponse.status === 200 && (videoResponse.headers.get('content-type') || '').startsWith('video/mp4'), 'uploaded MP4 is served as video');
    fs.unlinkSync(path.join(__dirname, '..', videoPath.slice(1)));
  }
  const adVideoForm = new FormData(); adVideoForm.append('file', new Blob([mp4], { type: 'video/mp4' }), 'sponsor.mp4');
  x = await call('POST', '/api/admin/upload/video', adVideoForm, H);
  const adVideoPath = x.data && x.data.path;
  ok(x.r.status === 200 && /^\/uploads\/[a-f0-9]{32}\.mp4$/.test(adVideoPath || ''), 'generic video upload supports video advertisements');
  x = await call('POST', '/api/admin/ads', { title: 'Uploaded sponsor', mediaType: 'upload', videoPath: adVideoPath, active: true }, H);
  const uploadedAd = x.data.ads[0];
  ok(x.r.status === 200 && uploadedAd.videoPath === adVideoPath, 'uploaded MP4 can be attached to a video ad');
  x = await call('PUT', '/api/admin/secondary-video', { type: 'upload', videoPath: adVideoPath, enabled: true }, H);
  ok(x.r.status === 200 && x.data.secondaryVideo.videoPath === adVideoPath, 'admin can configure an uploaded MP4 for the secondary player');
  x = await call('GET', '/api/public/state');
  ok(x.data.secondaryVideo.enabled && x.data.secondaryVideo.videoPath === adVideoPath, 'public dashboard receives the secondary MP4');
  await call('DELETE', `/api/admin/ads/${uploadedAd.id}`, undefined, H);
  const adVideoFile = path.join(__dirname, '..', adVideoPath.slice(1));
  if (fs.existsSync(adVideoFile)) fs.unlinkSync(adVideoFile);

  console.log('Rate limit & lockout');
  cookie = '';
  let last = 0; for (let i = 0; i < 7; i++) { last = (await call('POST', '/api/auth/login', { username: 'tester', password: 'nope' + i })).r.status; }
  ok(last === 429, 'repeated failures lock the account/IP');
  x = await call('POST', '/api/auth/login', { username: 'tester', password: 'correct horse battery' }); ok(x.r.status === 429, 'even the right password is refused during lockout');

  console.log(`\n${pass} passed, ${failed} failed`);
  server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
