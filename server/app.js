/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Express app definition, shared by the local dev server (server/index.js)
// and the serverless function wrappers (netlify/functions/api.js, api/index.js).
// Kept separate from app.listen()/static-file serving so the same route
// logic can run in every environment unmodified.

import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import Razorpay from 'razorpay';
import nodemailer from 'nodemailer';
import { upsertDonation } from './store.js';

const MIN_DONATION_INR = 10;
const MAX_DONATION_INR = 1000000;

const keyId = process.env.RAZORPAY_KEY_ID;
const keySecret = process.env.RAZORPAY_KEY_SECRET;

// Report which half of the credential pair is missing without ever logging
// the values themselves, so a misconfigured KEY_ID vs. a misconfigured
// KEY_SECRET aren't indistinguishable from the server logs.
if (!keyId && !keySecret) {
  console.warn('[razorpay] RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are both missing from .env. Donations are disabled.');
} else if (!keyId) {
  console.warn('[razorpay] RAZORPAY_KEY_ID is missing from .env (RAZORPAY_KEY_SECRET is set). Donations are disabled.');
} else if (!keySecret) {
  console.warn('[razorpay] RAZORPAY_KEY_SECRET is missing from .env (RAZORPAY_KEY_ID is set). Donations are disabled.');
}

const razorpay = keyId && keySecret ? new Razorpay({ key_id: keyId, key_secret: keySecret }) : null;

const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
if (!webhookSecret) {
  console.warn(
    '[razorpay] RAZORPAY_WEBHOOK_SECRET is not set. Configure the same secret in the ' +
      'Razorpay Dashboard webhook settings and in .env to enable async payment confirmation.',
  );
}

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
    razorpayKeyIdConfigured: Boolean(keyId),
    razorpaySecretConfigured: Boolean(keySecret),
    razorpayWebhookSecretConfigured: Boolean(webhookSecret),
    smtpConfigured: Boolean(smtpUser && smtpAppPassword),
  });
});

// Razorpay webhook: must read the raw request body (not JSON-parsed) because
// the signature is computed over the exact bytes Razorpay sent. Registered
// before the global express.json() below so this route never gets its body
// pre-parsed. Confirms payments asynchronously even if the browser closes
// before the client-side /verify call completes.
app.post('/api/webhooks/razorpay', express.raw({ type: 'application/json' }), (req, res) => {
  if (!webhookSecret) {
    return res.status(503).json({ error: 'Webhook secret is not configured on the server yet.' });
  }

  const signature = req.headers['x-razorpay-signature'];
  if (!signature) {
    return res.status(400).json({ error: 'Missing webhook signature.' });
  }

  const expectedSignature = crypto.createHmac('sha256', webhookSecret).update(req.body).digest('hex');

  const isValid =
    expectedSignature.length === signature.length &&
    crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(signature));

  if (!isValid) {
    return res.status(400).json({ error: 'Invalid webhook signature.' });
  }

  // Acknowledge receipt immediately; Razorpay retries on non-2xx responses,
  // so processing errors below are logged but still answered with 200 once
  // the signature itself is confirmed authentic.
  let event;
  try {
    event = JSON.parse(req.body.toString('utf8'));
  } catch (err) {
    console.error('[razorpay webhook] could not parse payload:', err);
    return res.status(200).json({ received: true });
  }

  try {
    const payment = event?.payload?.payment?.entity;
    if (payment?.id) {
      const { record, wasNew } = upsertDonation({
        razorpayOrderId: payment.order_id || null,
        razorpayPaymentId: payment.id,
        status: event.event === 'payment.captured' ? 'captured' : payment.status,
        amount: typeof payment.amount === 'number' ? payment.amount / 100 : null,
        currency: payment.currency || 'INR',
        donorName: payment.notes?.name || '',
        donorEmail: payment.email || payment.notes?.email || '',
        donorPhone: payment.contact || payment.notes?.phone || '',
        failureReason: event.event === 'payment.failed' ? payment.error_description || null : null,
        source: 'webhook',
        webhookEvent: event.event,
      });
      console.log(`[razorpay webhook] ${event.event} for ${payment.id} (${wasNew ? 'new' : 'duplicate delivery'})`);
      void record;
    }
  } catch (err) {
    console.error('[razorpay webhook] failed to persist donation record:', err);
  }

  res.status(200).json({ received: true });
});

app.use(express.json());

// Create a Razorpay order for the requested donation amount.
app.post('/api/donations/order', async (req, res) => {
  if (!razorpay) {
    return res.status(503).json({ error: 'Payment gateway is not configured on the server yet.' });
  }

  const amountInr = Number(req.body?.amount);
  const name = String(req.body?.name || '').slice(0, 200);
  const email = String(req.body?.email || '').slice(0, 200);
  const phone = String(req.body?.phone || '').slice(0, 20);

  if (!Number.isFinite(amountInr) || !Number.isInteger(amountInr)) {
    return res.status(400).json({ error: 'A whole-number donation amount is required.' });
  }
  if (amountInr < MIN_DONATION_INR || amountInr > MAX_DONATION_INR) {
    return res.status(400).json({
      error: `Donation amount must be between ₹${MIN_DONATION_INR} and ₹${MAX_DONATION_INR}.`,
    });
  }

  try {
    const order = await razorpay.orders.create({
      amount: amountInr * 100, // paise
      currency: 'INR',
      receipt: `pf_${Date.now()}`,
      notes: { name, email, phone },
    });

    res.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
    });
  } catch (err) {
    console.error('[razorpay] order creation failed:', err);
    res.status(502).json({ error: 'Could not start the payment. Please try again shortly.' });
  }
});

// Verify the payment signature Razorpay Checkout returns after a successful charge.
app.post('/api/donations/verify', async (req, res) => {
  if (!razorpay || !keySecret) {
    return res.status(503).json({ error: 'Payment gateway is not configured on the server yet.' });
  }

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ verified: false, error: 'Missing payment verification fields.' });
  }

  const expectedSignature = crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  const isValid =
    expectedSignature.length === razorpay_signature.length &&
    crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(razorpay_signature));

  if (!isValid) {
    return res.status(400).json({ verified: false, error: 'Payment signature could not be verified.' });
  }

  // Persist the donation record, deduped by payment id so this call and the
  // async webhook can never create two entries for the same payment. The
  // amount/currency/status are re-fetched from Razorpay directly rather than
  // trusted from the client.
  try {
    const payment = await razorpay.payments.fetch(razorpay_payment_id);
    upsertDonation({
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      status: payment.status,
      amount: typeof payment.amount === 'number' ? payment.amount / 100 : null,
      currency: payment.currency || 'INR',
      donorName: payment.notes?.name || '',
      donorEmail: payment.email || payment.notes?.email || '',
      donorPhone: payment.contact || payment.notes?.phone || '',
      source: 'client-verify',
    });
  } catch (err) {
    // Signature is already confirmed valid at this point, so still tell the
    // donor their payment succeeded; the webhook will backfill the record.
    console.error('[razorpay] failed to persist donation after verification:', err);
  }

  res.json({ verified: true, paymentId: razorpay_payment_id, orderId: razorpay_order_id });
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
