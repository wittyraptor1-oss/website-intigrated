/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Local dev / traditional Node hosting entry point. Route logic lives in
// server/app.js so it can be shared with the Netlify Function wrapper
// (netlify/functions/api.js) without duplication.

import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import app from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8787;

// In production (non-Netlify Node hosting), this server also serves the
// built static site.
const distDir = path.resolve(__dirname, '..', 'dist');
app.use(express.static(distDir));
app.get(/^(?!\/api).*/, (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) res.status(404).send('Not found. Run "npm run build" first.');
  });
});

app.listen(PORT, () => {
  console.log(`[api] donation server listening on http://localhost:${PORT}`);
});
