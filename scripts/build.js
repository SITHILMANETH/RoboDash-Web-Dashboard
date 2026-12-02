'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');

fs.mkdirSync(dist, { recursive: true });

// Copy static frontend files directly to dist/ root for zero-command static/cPanel/VPS upload
const publicDir = path.join(root, 'public');
if (fs.existsSync(publicDir)) {
  fs.cpSync(publicDir, dist, { recursive: true });
  const loginSrc = path.join(publicDir, 'admin', 'login.html');
  if (fs.existsSync(loginSrc)) {
    fs.mkdirSync(path.join(dist, 'login'), { recursive: true });
    fs.writeFileSync(
      path.join(dist, 'login', 'index.html'),
      '<!doctype html><html><head><meta http-equiv="refresh" content="0;url=../admin/login.html"><script>location.replace("../admin/login.html")</script></head><body></body></html>'
    );
  }
  const adminSrc = path.join(publicDir, 'admin', 'admin.html');
  if (fs.existsSync(adminSrc)) {
    fs.mkdirSync(path.join(dist, 'admin'), { recursive: true });
    fs.copyFileSync(adminSrc, path.join(dist, 'admin', 'index.html'));
  }
}

for (const dir of ['public', 'lib', 'src', 'migrations']) {
  const src = path.join(root, dir);
  if (fs.existsSync(src)) {
    fs.cpSync(src, path.join(dist, dir), { recursive: true });
  }
}

for (const file of [
  'server.js',
  'package.json',
  'package-lock.json',
  'wrangler.toml',
  '.env.example',
  'ecosystem.config.cjs',
]) {
  const src = path.join(root, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(dist, file));
  }
}

console.log('Built deployment-ready dist/ for RoboDash-Web-Dashboard');
