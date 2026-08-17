/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Wraps the shared Express app (server/app.js) as a single Netlify Function.
// netlify.toml redirects /api/* here, so every route defined in app.js
// (donations, volunteer/contact forms, newsletter) runs unmodified on Netlify.

import serverless from 'serverless-http';
import app from '../../server/app.js';

export const handler = serverless(app);
