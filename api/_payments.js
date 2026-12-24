export function normalizeUtr(raw) {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{10,22}$/.test(clean)) return '';
  // Reject repeated single-char dummy strings (e.g. 000000000000, AAAAAAAAAAAA) and obvious test sequences
  if (/^([A-Z0-9])\1+$/.test(clean)) return '';
  if (/^(012345678901|123456789012|1234567890|987654321012|ABCDEFGHIJ)$/.test(clean)) return '';
  return clean;
}

export function getExpectedPaymentAmount(order) {
  if (!order || order.payment_method !== 'UPI_UTR') return 0;
  const adv = Number(order.advance_due || 0);
  const sub = Number(order.subtotal || 0);
  return adv > 0 ? Math.round(adv) : Math.max(0, Math.round(sub));
}

export function buildServerUpiQr({ upiId = '', upiName = 'INDIAN BAKERY', amount = 0, orderId = '', orderMode = '' }) {
  const cleanUpi = String(upiId || '').trim();
  const safeAmount = Math.max(1, Math.round(Number(amount) || 0));
  const note = orderId ? `IB ${orderId}` : `IB ${orderMode || 'Order'}`;
  const upiUri = cleanUpi
    ? `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(
        upiName || 'INDIAN BAKERY'
      )}&am=${safeAmount}&cu=INR&tn=${encodeURIComponent(note.slice(0, 45))}`
    : '';
  return {
    upiId: cleanUpi,
    upiName: upiName || 'INDIAN BAKERY',
    amount: safeAmount,
    note: note.slice(0, 45),
    upiUri,
  };
}

/**
 * Isolated manual bank-app confirmation step.
 * Keeps manual staff confirmation separate so a gateway webhook can swap in cleanly later.
 */
export function verifyManualUpiPayment({ order, enteredAmount, enteredUtr, actorEmail = 'owner' }) {
  if (!order) return { ok: false, error: 'Order not found.' };
  if (order.payment_method !== 'UPI_UTR') {
    return { ok: false, error: 'Only UPI orders require bank-app UTR verification.' };
  }
  if (order.payment_status === 'paid') {
    return { ok: false, error: 'This UPI payment is already verified and marked paid.' };
  }
  if (order.order_status === 'cancelled') {
    return { ok: false, error: 'Cannot verify payment on a cancelled order.' };
  }

  const submittedUtr = normalizeUtr(order.upi_utr);
  const cleanEnteredUtr = normalizeUtr(enteredUtr);
  if (!cleanEnteredUtr) {
    return { ok: false, error: 'Enter the full 10–22 character UTR shown in your bank/UPI app.' };
  }
  if (!submittedUtr) {
    return { ok: false, error: 'Customer has not submitted a UTR yet.' };
  }
  if (cleanEnteredUtr !== submittedUtr) {
    return {
      ok: false,
      error: `Bank UTR mismatch: entered ${cleanEnteredUtr} does not match customer UTR ${submittedUtr}.`,
    };
  }

  const expectedAmount = getExpectedPaymentAmount(order);
  const parsedAmount = Number(enteredAmount);
  if (!Number.isFinite(parsedAmount) || Math.round(parsedAmount) !== parsedAmount || parsedAmount <= 0) {
    return { ok: false, error: 'Enter the exact ₹ amount received in your bank app.' };
  }
  if (parsedAmount !== expectedAmount) {
    return {
      ok: false,
      error: `Amount mismatch: bank app ₹${parsedAmount} does not match expected ₹${expectedAmount}.`,
    };
  }

  const nowIso = new Date().toISOString();
  return {
    ok: true,
    patch: {
      payment_status: 'paid',
      order_status: order.order_status === 'new' ? 'accepted' : order.order_status,
      verified_amount: parsedAmount,
      verified_utr: cleanEnteredUtr,
      verification_source: 'manual_staff',
      verified_by: String(actorEmail || 'owner').slice(0, 120),
      verified_at: nowIso,
      reject_reason: '',
      updated_at: nowIso,
    },
  };
}

/**
 * Cash receipt recording at the counter (COD or remaining Custom Cake balance).
 */
export function recordCashPayment({ order, enteredAmount, actorEmail = 'staff' }) {
  if (!order) return { ok: false, error: 'Order not found.' };
  if (order.order_status === 'cancelled') {
    return { ok: false, error: 'Cannot record cash on a cancelled order.' };
  }
  if (order.payment_status === 'rejected') {
    return { ok: false, error: 'Cannot record cash on a rejected payment order.' };
  }

  const parsedAmount = Number(enteredAmount);
  if (!Number.isFinite(parsedAmount) || Math.round(parsedAmount) !== parsedAmount || parsedAmount <= 0) {
    return { ok: false, error: 'Enter the exact integer ₹ cash amount received.' };
  }

  const subtotal = Math.round(Number(order.subtotal || 0));
  const alreadyCollected =
    order.payment_status === 'paid'
      ? Math.round(Number(order.verified_amount || order.advance_due || subtotal))
      : 0;

  if (order.payment_status === 'paid' && alreadyCollected >= subtotal) {
    return { ok: false, error: 'Full payment for this order is already recorded.' };
  }

  const expectedRemaining = Math.max(0, subtotal - alreadyCollected);
  if (parsedAmount !== expectedRemaining) {
    return {
      ok: false,
      error: `Cash amount mismatch: expected ₹${expectedRemaining} remaining (entered ₹${parsedAmount}).`,
    };
  }

  const nowIso = new Date().toISOString();
  return {
    ok: true,
    patch: {
      payment_status: 'paid',
      verified_amount: alreadyCollected + parsedAmount,
      verification_source: alreadyCollected > 0 ? 'upi_plus_cash' : 'cash_counter',
      verified_by: String(actorEmail || 'staff').slice(0, 120),
      verified_at: nowIso,
      updated_at: nowIso,
    },
  };
}

/**
 * Webhook extension point for automated payment gateway verification (e.g. Razorpay / Cashfree).
 */
export function applyGatewayWebhookPayment({ order, gatewayPaymentId, paidAmount, utr = '', provider = 'gateway_webhook' }) {
  if (!order) return { ok: false, error: 'Order not found.' };
  if (!gatewayPaymentId) return { ok: false, error: 'Missing gateway payment ID.' };
  const expectedAmount = getExpectedPaymentAmount(order);
  if (Math.round(Number(paidAmount)) !== expectedAmount) {
    return { ok: false, error: `Gateway amount mismatch: expected ₹${expectedAmount}.` };
  }
  const nowIso = new Date().toISOString();
  return {
    ok: true,
    patch: {
      payment_status: 'paid',
      order_status: order.order_status === 'new' ? 'accepted' : order.order_status,
      verified_amount: expectedAmount,
      verified_utr: normalizeUtr(utr) || normalizeUtr(order.upi_utr),
      verification_source: String(provider || 'gateway_webhook').slice(0, 40),
      verified_by: String(provider || 'gateway_webhook').slice(0, 120),
      verified_at: nowIso,
      gateway_payment_id: String(gatewayPaymentId).slice(0, 80),
      reject_reason: '',
      updated_at: nowIso,
    },
  };
}
