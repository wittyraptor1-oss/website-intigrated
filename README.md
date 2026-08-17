<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/e3b9ac6b-82c7-47ec-8c91-6e44b7295e60

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Copy `.env.example` to `.env` (the server reads `.env` via `dotenv/config`) and fill in:
   - `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` — from the [Razorpay dashboard](https://dashboard.razorpay.com/app/keys) (use Test keys for development). Required for the donation flow.
   - `SMTP_USER` / `SMTP_APP_PASSWORD` — a Gmail account + [App Password](https://myaccount.google.com/apppasswords) used to send volunteer-application and contact-form notifications. `MAIL_TO` is the inbox that receives them (defaults to patidarfoundation1@gmail.com).
   - `GEMINI_API_KEY` if you use the Gemini-powered features.
3. Run the app (starts the Vite dev server on :3000 and the API on :8787 together):
   `npm run dev`

## Donations / Razorpay

The "Donate" section on the homepage collects the donor's name, email, phone and amount, then opens Razorpay's hosted Checkout. Payments are created and verified server-side in [`server/index.js`](server/index.js) — the secret key never reaches the browser. In production, run `npm run build` then `npm start`, which serves the built site and the API from the same Express process.

## Volunteer & contact notifications

Submitting the "Become a Volunteer" or "Send Us a Message" forms POSTs to `/api/volunteers/apply` / `/api/contact` in [`server/index.js`](server/index.js), which emails the details to `MAIL_TO` (patidarfoundation1@gmail.com by default) via Gmail SMTP, with the submitter set as the reply-to address. Nothing is sent until `SMTP_USER` / `SMTP_APP_PASSWORD` are configured.
