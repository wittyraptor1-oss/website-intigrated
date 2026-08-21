/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Express app definition, shared by the local dev server (server/index.js)
// and the Netlify Function wrapper (netlify/functions/api.js). Kept separate
// from app.listen()/static-file serving so the same route logic can run in
// both environments unmodified.

import 'dotenv/config';
import express from 'express';
import nodemailer from 'nodemailer';
import { recordDonationPledge } from './store.js';

const MIN_DONATION_INR = 10;
const MAX_DONATION_INR = 1000000;

// Donations are paid directly via UPI QR / bank transfer (see /donate), so
// no payment-gateway credentials are required here.
const UPI_ID = process.env.UPI_ID || 'MSPATIDARFOUNDATION.eazypay@icici';
const UPI_PAYEE_NAME = process.env.UPI_PAYEE_NAME || 'Patidar Foundation';

const smtpUser = process.env.SMTP_USER;
const smtpAppPassword = process.env.SMTP_APP_PASSWORD;
const mailTo = process.env.MAIL_TO || 'patidarfoundation1@gmail.com';

if (!smtpUser || !smtpAppPassword) {
  console.warn(
    '[mail] SMTP_USER / SMTP_APP_PASSWORD are not set. ' +
      'Volunteer application and contact form emails will not be sent until these are configured.',
  );
}

const mailer =
  smtpUser && smtpAppPassword
    ? nodemailer.createTransport({
        service: 'gmail',
        auth: { user: smtpUser, pass: smtpAppPassword },
      })
    : null;

async function sendNotificationEmail({ subject, text, replyTo }) {
  if (!mailer) {
    throw new Error('Email is not configured on the server yet.');
  }
  await mailer.sendMail({
    from: `Patidar Foundation Website <${smtpUser}>`,
    to: mailTo,
    replyTo,
    subject,
    text,
  });
}

const app = express();

// Safe configuration diagnostic — presence only, never the actual values.
// Useful for confirming the server process can see the right env vars
// without ever risking a secret ending up in a response body or log.
app.get('/api/config/status', (_req, res) => {
  res.json({
    upiConfigured: Boolean(UPI_ID),
    smtpConfigured: Boolean(smtpUser && smtpAppPassword),
  });
});

app.use(express.json());

// Hand back the UPI payee details so the client can build the "Scan & Pay"
// QR code / deep link without hardcoding them in two places.
app.get('/api/donations/upi-details', (_req, res) => {
  res.json({ upiId: UPI_ID, payeeName: UPI_PAYEE_NAME, minAmount: MIN_DONATION_INR, maxAmount: MAX_DONATION_INR });
});

// Donations are paid directly to the foundation's bank account via the UPI
// QR code / deep link rendered on the client — there is no payment gateway
// in the loop, so nothing here processes money. This just records the
// donor's self-reported pledge and emails the office so they can match the
// incoming bank transfer and send an 80G receipt.
app.post('/api/donations/pledge', async (req, res) => {
  const amountInr = Number(req.body?.amount);
  const name = String(req.body?.name || '').trim().slice(0, 200);
  const email = String(req.body?.email || '').trim().slice(0, 200);
  const phone = String(req.body?.phone || '').trim().slice(0, 20);

  if (!Number.isFinite(amountInr) || !Number.isInteger(amountInr)) {
    return res.status(400).json({ error: 'A whole-number donation amount is required.' });
  }
  if (amountInr < MIN_DONATION_INR || amountInr > MAX_DONATION_INR) {
    return res.status(400).json({
      error: `Donation amount must be between ₹${MIN_DONATION_INR} and ₹${MAX_DONATION_INR}.`,
    });
  }
  if (!name || !email || !phone) {
    return res.status(400).json({ error: 'Please fill in your name, email, and phone number.' });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  const pledge = recordDonationPledge({ amount: amountInr, currency: 'INR', donorName: name, donorEmail: email, donorPhone: phone });

  try {
    await sendNotificationEmail({
      subject: `New UPI Donation Pledge - ₹${amountInr.toLocaleString('en-IN')} from ${name}`,
      text: [
        'A donor reported completing a UPI payment on the Patidar Foundation website.',
        `Reference: ${pledge.referenceId}`,
        '',
        `Amount: ₹${amountInr.toLocaleString('en-IN')}`,
        `Donor Name: ${name}`,
        `Email Address: ${email}`,
        `Contact Number: ${phone}`,
        '',
        `Please confirm the matching credit to ${UPI_ID} / the foundation's bank account before issuing the 80G receipt.`,
      ].join('\n'),
      replyTo: email,
    });
  } catch (err) {
    // The pledge is already saved to disk; email is best-effort so the donor
    // still gets a confirmation even if SMTP isn't configured yet.
    console.error('[mail] donation pledge notification email failed:', err);
  }

  res.json({ success: true, referenceId: pledge.referenceId });
});

// Simple field validators shared by the volunteer and contact endpoints.
function requireString(value, maxLen) {
  const str = typeof value === 'string' ? value.trim() : '';
  return str ? str.slice(0, maxLen) : '';
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Volunteer application -> notify patidarfoundation1@gmail.com by email.
app.post('/api/volunteers/apply', async (req, res) => {
  const name = requireString(req.body?.name, 200);
  const phone = requireString(req.body?.phone, 20);
  const email = requireString(req.body?.email, 200);
  const program = requireString(req.body?.program, 200);
  const note = requireString(req.body?.note, 2000);

  if (!name || !phone || !email || !program) {
    return res.status(400).json({ error: 'Name, phone, email, and preferred focus are required.' });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  try {
    await sendNotificationEmail({
      subject: `New Volunteer Application - ${name}`,
      text: [
        'A new volunteer application was submitted on the Patidar Foundation website.',
        '',
        `Full Name: ${name}`,
        `Contact Number: ${phone}`,
        `Email Address: ${email}`,
        `Preferred Focus: ${program}`,
        '',
        'Notes:',
        note || 'None provided',
      ].join('\n'),
      replyTo: email,
    });
    res.json({ success: true });
  } catch (err) {
    console.error('[mail] volunteer application email failed:', err);
    res.status(502).json({ error: 'Could not send your application right now. Please try again shortly.' });
  }
});

// Contact form -> notify patidarfoundation1@gmail.com by email.
app.post('/api/contact', async (req, res) => {
  const name = requireString(req.body?.name, 200);
  const email = requireString(req.body?.email, 200);
  const phone = requireString(req.body?.phone, 20);
  const message = requireString(req.body?.message, 5000);

  if (!name || !email || !message) {
    return res.status(400).json({ error: 'Name, email, and message are required.' });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  try {
    await sendNotificationEmail({
      subject: `New Contact Message - ${name}`,
      text: [
        'A new contact message was submitted on the Patidar Foundation website.',
        '',
        `Name: ${name}`,
        `Email: ${email}`,
        `Phone: ${phone || 'Not provided'}`,
        '',
        'Message:',
        message,
      ].join('\n'),
      replyTo: email,
    });
    res.json({ success: true });
  } catch (err) {
    console.error('[mail] contact form email failed:', err);
    res.status(502).json({ error: 'Could not send your message right now. Please try again shortly.' });
  }
});

// Newsletter signup -> notify patidarfoundation1@gmail.com by email.
app.post('/api/newsletter/subscribe', async (req, res) => {
  const email = requireString(req.body?.email, 200);

  if (!email || !EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  try {
    await sendNotificationEmail({
      subject: `New Newsletter Subscriber - ${email}`,
      text: `A new subscriber signed up for the Patidar Foundation trust newsletter.\n\nEmail: ${email}`,
      replyTo: email,
    });
    res.json({ success: true });
  } catch (err) {
    console.error('[mail] newsletter subscription email failed:', err);
    res.status(502).json({ error: 'Could not process your subscription right now. Please try again shortly.' });
  }
});

export default app;
