/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Minimal file-backed donation ledger. The project has no database, so this
// keeps a JSON array on disk instead of adding a new dependency. Records are
// deduped by Razorpay payment id so the client-side /verify call and the
// async webhook can never create two entries for the same payment.
//
// Serverless hosts (Vercel, Netlify Functions) run with a read-only
// filesystem and no state shared between invocations, so persistence here
// is best-effort only — Razorpay's own dashboard is the real source of
// truth for payment status. Failures to read/write are swallowed rather
// than thrown so a donor's confirmation never 500s just because the disk
// isn't writable.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const DONATIONS_FILE = path.join(DATA_DIR, 'donations.json');

let warnedReadOnly = false;
function warnReadOnlyOnce(err) {
  if (warnedReadOnly) return;
  warnedReadOnly = true;
  console.warn('[store] donations.json is not persistable in this environment (read-only filesystem?). Razorpay Dashboard remains the source of truth. Details:', err.message);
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

// Insert or update a donation record, deduped by Razorpay payment id.
// Returns the stored record plus whether it was newly created (useful for
// telling a duplicate webhook delivery apart from a genuinely new payment).
export function upsertDonation(record) {
  const donations = readDonations();
  const idx = record.razorpayPaymentId
    ? donations.findIndex((d) => d.razorpayPaymentId === record.razorpayPaymentId)
    : -1;

  const stored = {
    ...(idx >= 0 ? donations[idx] : {}),
    ...record,
    updatedAt: new Date().toISOString(),
    createdAt: idx >= 0 ? donations[idx].createdAt : new Date().toISOString(),
  };

  const wasNew = idx < 0;
  if (idx >= 0) {
    donations[idx] = stored;
  } else {
    donations.push(stored);
  }
  writeDonations(donations);
  return { record: stored, wasNew };
}

export function listDonations() {
  return readDonations();
}
