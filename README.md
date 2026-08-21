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
   - `UPI_ID` / `UPI_PAYEE_NAME` — optional overrides for the foundation's UPI VPA used in the donation QR code (defaults to `MSPATIDARFOUNDATION.eazypay@icici`). No payment-gateway account is needed.
   - `SMTP_USER` / `SMTP_APP_PASSWORD` — a Gmail account + [App Password](https://myaccount.google.com/apppasswords) used to send volunteer-application, contact-form, and donation-pledge notifications. `MAIL_TO` is the inbox that receives them (defaults to patidarfoundation1@gmail.com).
   - `GEMINI_API_KEY` if you use the Gemini-powered features.
3. Run the app (starts the Vite dev server on :3000 and the API on :8787 together):
   `npm run dev`

## Donations / UPI Scan & Pay

The "Donate" section on the homepage collects the donor's name, email, phone and amount, then renders a UPI QR code (generated client-side in [`src/donation-qr.ts`](src/donation-qr.ts) with the `qrcode` package) encoding a `upi://pay` deep link to the foundation's bank account — no payment gateway, no processing fees, funds land directly in the account. On mobile, donors get a "Pay in UPI App Instead" button that opens Google Pay / PhonePe / Paytm / BHIM directly. There is no way to verify a UPI transfer from the browser, so after paying the donor clicks "I've Completed the Payment", which POSTs to `/api/donations/pledge` in [`server/app.js`](server/app.js): it saves a pledge record ([`server/store.js`](server/store.js)) and emails the office so they can match the incoming bank credit and send the 80G receipt.

## Volunteer & contact notifications

Submitting the "Become a Volunteer" or "Send Us a Message" forms POSTs to `/api/volunteers/apply` / `/api/contact` in [`server/app.js`](server/app.js), which emails the details to `MAIL_TO` (patidarfoundation1@gmail.com by default) via Gmail SMTP, with the submitter set as the reply-to address. Nothing is sent until `SMTP_USER` / `SMTP_APP_PASSWORD` are configured.
