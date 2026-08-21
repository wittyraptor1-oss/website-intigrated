/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Vercel serverless function wrapping the shared Express app (server/app.js).
// Vercel's Node.js runtime accepts an Express app directly as the default
// export (it's a valid (req, res) handler), so no extra adapter package is
// needed here (unlike the Netlify Functions version, which uses
// serverless-http). vercel.json rewrites /api/* to this single function.

import app from '../server/app.js';

export default app;
