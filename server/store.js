/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Minimal file-backed donation ledger. The project has no database, so this
// keeps a JSON array on disk instead of adding a new dependency. Records are
// deduped by Razorpay payment id, which is what makes both the client-side
// verify call and the async webhook safe to call more than once for the
// same payment (Razorpay retries webhooks on non-2xx / timeout).

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const DONATIONS_FILE = path.join(DATA_DIR, 'donations.json');

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DONATIONS_FILE)) fs.writeFileSync(DONATIONS_FILE, '[]');
}

function readDonations() {
  ensureStore();
  try {
    return JSON.parse(fs.readFileSync(DONATIONS_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function writeDonations(list) {
  ensureStore();
  fs.writeFileSync(DONATIONS_FILE, JSON.stringify(list, null, 2));
}

// Insert or update a donation record, deduped by razorpayPaymentId.
// Returns { record, wasNew } so callers can tell a duplicate delivery apart
// from a first-time write.
export function upsertDonation(record) {
  const donations = readDonations();
  const idx = donations.findIndex((d) => d.razorpayPaymentId === record.razorpayPaymentId);
  const now = new Date().toISOString();

  if (idx >= 0) {
    donations[idx] = { ...donations[idx], ...record, updatedAt: now };
    writeDonations(donations);
    return { record: donations[idx], wasNew: false };
  }

  const stored = { ...record, createdAt: now, updatedAt: now };
  donations.push(stored);
  writeDonations(donations);
  return { record: stored, wasNew: true };
}

export function listDonations() {
  return readDonations();
}
