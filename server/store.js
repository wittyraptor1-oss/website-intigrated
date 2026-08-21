/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Minimal file-backed donation pledge ledger. The project has no database,
// so this keeps a JSON array on disk instead of adding a new dependency.
// Donations are paid directly to the foundation's bank account via UPI QR
// (see /donate), so these records are self-reported "I've paid" pledges the
// office uses to match incoming bank transfers and send 80G receipts.
//
// Serverless hosts (Vercel, Netlify Functions) run with a read-only
// filesystem and no state shared between invocations, so persistence here
// is best-effort only — the office's real source of truth is the pledge
// notification email sent alongside recordDonationPledge() in server/app.js.
// Failures to read/write are swallowed rather than thrown so a donor's
// confirmation never 500s just because the disk isn't writable.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const DONATIONS_FILE = path.join(DATA_DIR, 'donations.json');

let warnedReadOnly = false;
function warnReadOnlyOnce(err) {
  if (warnedReadOnly) return;
  warnedReadOnly = true;
  console.warn('[store] donations.json is not persistable in this environment (read-only filesystem?). Pledge emails still send. Details:', err.message);
}

function readDonations() {
  try {
    if (!fs.existsSync(DONATIONS_FILE)) return [];
    return JSON.parse(fs.readFileSync(DONATIONS_FILE, 'utf8'));
  } catch (err) {
    warnReadOnlyOnce(err);
    return [];
  }
}

function writeDonations(list) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DONATIONS_FILE, JSON.stringify(list, null, 2));
  } catch (err) {
    warnReadOnlyOnce(err);
  }
}

// Append a new donation pledge and return the stored record (with its
// generated reference id and timestamp). Always succeeds, even if the
// on-disk ledger can't be written in this environment.
export function recordDonationPledge(record) {
  const stored = {
    referenceId: `PF-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    ...record,
    createdAt: new Date().toISOString(),
  };
  const donations = readDonations();
  donations.push(stored);
  writeDonations(donations);
  return stored;
}

export function listDonations() {
  return readDonations();
}
