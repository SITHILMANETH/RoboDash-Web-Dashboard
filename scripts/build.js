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
