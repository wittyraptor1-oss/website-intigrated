/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Drives the "Scan & Pay via UPI" donation flow on the homepage. Donations
// go straight to the foundation's bank account through a UPI QR code / deep
// link — there is no payment gateway in the loop. This module renders the
// QR (via the `qrcode` package), exposes a "Pay in UPI App" link for mobile
// donors, and best-effort notifies the office once a donor confirms they've
// paid so the reference can be matched to the incoming bank transfer.

import QRCode from 'qrcode';

const UPI_ID = 'MSPATIDARFOUNDATION.eazypay@icici';
const UPI_PAYEE_NAME = 'Patidar Foundation';
const MIN_DONATION_INR = 10;

function buildUpiUri(amount: number, donorName: string): string {
  const params = new URLSearchParams({
    pa: UPI_ID,
    pn: UPI_PAYEE_NAME,
    am: String(amount),
    cu: 'INR',
    tn: `Donation${donorName ? ' by ' + donorName : ''}`.slice(0, 50),
  });
  return `upi://pay?${params.toString()}`;
}

function showFeedbackPopup(heading: string, desc: string, payment?: { amount: number; referenceId: string } | null) {
  const win = window as unknown as {
    showFeedbackPopup?: (heading: string, desc: string, payment?: { amount: number; paymentId: string } | null) => void;
  };
  if (typeof win.showFeedbackPopup === 'function') {
    win.showFeedbackPopup(heading, desc, payment ? { amount: payment.amount, paymentId: payment.referenceId } : null);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const donationForm = document.getElementById('donationForm') as HTMLFormElement | null;
  const calcInput = document.getElementById('calcInput') as HTMLInputElement | null;
  const donationSubmitBtn = document.getElementById('openDonationSubmitBtn') as HTMLButtonElement | null;
  const donationErrorEl = document.getElementById('donationError');
  const qrPanel = document.getElementById('upiQrPanel');
  const qrCanvas = document.getElementById('upiQrCanvas') as HTMLCanvasElement | null;
  const qrAmountLabel = document.getElementById('upiQrAmountLabel');
  const payAppLink = document.getElementById('upiPayAppLink') as HTMLAnchorElement | null;
  const confirmPaidBtn = document.getElementById('upiConfirmPaidBtn') as HTMLButtonElement | null;

  if (!donationForm || !calcInput || !donationSubmitBtn || !qrPanel || !qrCanvas) return;

  function setDonationError(message: string | null) {
    if (!donationErrorEl) return;
    if (!message) {
      donationErrorEl.style.display = 'none';
      donationErrorEl.textContent = '';
      return;
    }
    donationErrorEl.textContent = message;
    donationErrorEl.style.display = 'block';
  }

  let pendingAmount = 0;
  let pendingName = '';
  let pendingEmail = '';
  let pendingPhone = '';

  donationForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setDonationError(null);

    const parsedAmount = parseInt(calcInput.value, 10);
    if (!Number.isFinite(parsedAmount) || parsedAmount < MIN_DONATION_INR) {
      setDonationError(`Please enter a valid donation amount (minimum ₹${MIN_DONATION_INR}).`);
      return;
    }

    const donorName = (document.getElementById('donorName') as HTMLInputElement | null)?.value.trim() ?? '';
    const donorEmail = (document.getElementById('donorEmail') as HTMLInputElement | null)?.value.trim() ?? '';
    const donorPhone = (document.getElementById('donorPhone') as HTMLInputElement | null)?.value.trim() ?? '';

    if (!donorName || !donorEmail || !donorPhone) {
      setDonationError('Please fill in your name, email, and phone number.');
      return;
    }

    pendingAmount = parsedAmount;
    pendingName = donorName;
    pendingEmail = donorEmail;
    pendingPhone = donorPhone;

    const upiUri = buildUpiUri(parsedAmount, donorName);

    try {
      await QRCode.toCanvas(qrCanvas, upiUri, { width: 220, margin: 1, color: { dark: '#2a1142', light: '#ffffff' } });
    } catch (err) {
      setDonationError('Could not generate the payment QR code. Please try again.');
      console.error('[upi-qr] QR generation failed:', err);
      return;
    }

    if (qrAmountLabel) {
      qrAmountLabel.textContent = `Scan with any UPI app to pay ₹${parsedAmount.toLocaleString('en-IN')}`;
    }
    if (payAppLink) {
      payAppLink.href = upiUri;
      // upi:// deep links only resolve to an installed app on a phone; on
      // desktop the QR code above is the only usable option.
      const isMobile = window.matchMedia('(pointer: coarse), (max-width: 768px)').matches;
      payAppLink.style.display = isMobile ? 'flex' : 'none';
    }

    qrPanel.style.display = 'block';
    qrPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  confirmPaidBtn?.addEventListener('click', async () => {
    if (!pendingAmount) return;

    confirmPaidBtn.disabled = true;
    confirmPaidBtn.textContent = 'Notifying our team…';

    let referenceId = `PF-${Date.now().toString(36).toUpperCase()}`;
    try {
      const res = await fetch('/api/donations/pledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: pendingAmount, name: pendingName, email: pendingEmail, phone: pendingPhone }),
      });
      const data = await res.json();
      if (res.ok && data.referenceId) referenceId = data.referenceId;
    } catch (err) {
      console.error('[upi-qr] pledge notification failed:', err);
    } finally {
      confirmPaidBtn.disabled = false;
      confirmPaidBtn.textContent = "I've Completed the Payment";
    }

    qrPanel.style.display = 'none';
    donationForm.reset();
    showFeedbackPopup(
      'Thank You For Your Donation!',
      `Your generous contribution to Patidar Foundation is confirmed on our end. Our team will verify the ₹${pendingAmount.toLocaleString('en-IN')} bank credit and email your 80G tax-exemption receipt to ${pendingEmail} shortly.`,
      { amount: pendingAmount, referenceId },
    );
  });
});
