export function getIstTodayDateString(now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    const ist = new Date(now.getTime() + 330 * 60 * 1000);
    return ist.toISOString().slice(0, 10);
  }
}

export function formatPaymentLineForOrder(order) {
  if (!order) return 'Payment: Unconfirmed';
  if (order.payment_method === 'UPI_UTR') {
    const amt = Number(order.advance_due) > 0 ? Number(order.advance_due) : Number(order.subtotal || 0);
    if (order.payment_status === 'paid') {
      return `Payment: PREPAID UPI Confirmed (₹${amt} · UTR: ${order.upi_utr})`;
    }
    if (order.payment_status === 'pending_upi_verification') {
      return `Payment: UPI UTR Submitted — UNVERIFIED (₹${amt} · UTR: ${order.upi_utr || 'Pending'} · awaiting bank check)`;
    }
    if (order.payment_status === 'rejected') {
      return `Payment: UPI Payment Declined — Contact Counter`;
    }
    return `Payment: Awaiting UPI Payment (₹${amt} due — unpaid)`;
  }
  return 'Payment: Pay at Counter (Cash / UPI at counter after confirmation)';
}

export function buildWhatsAppOrderMessage({
  order,
  cart = [],
  customerName = '',
  customerPhone = '',
  orderNote = '',
  tableNumber = '',
  deliveryAddress = '',
  locationClaim = '',
}) {
  const mode = order?.order_mode || 'Counter Pickup';
  const linesSource = Array.isArray(order?.items) && order.items.length > 0 ? order.items : cart;
  const total = Number(order?.subtotal ?? linesSource.reduce((s, c) => s + Number(c.unitPrice || 0) * Number(c.qty || 1), 0));
  const hasEggless =
    Boolean(order?.is_eggless_order) ||
    linesSource.some((c) => /eggless/i.test(c.selectedVariant || '') || /eggless/i.test(c.personalNote || '')) ||
    /eggless/i.test(orderNote);

  const addr = order?.delivery_address || deliveryAddress;
  const tbl = order?.table_number || tableNumber;
  const locationLine =
    mode === 'Dine-In'
      ? `Table / Counter #: ${tbl || 'Counter'}`
      : mode === '5km Delivery'
        ? `Delivery Address: ${addr || 'Mahbubnagar'}`
        : mode === 'Custom Cake'
          ? `Pickup Slot: ${order?.pickup_date || ''} · ${order?.pickup_slot || ''}`
          : 'Pickup: INDIAN BAKERY Counter (Padmavathi Colony)';

  const lines = linesSource.map(
    (c) =>
      `• ${c.qty}× ${c.name} (${c.selectedSize}, ${c.selectedVariant}) — ₹${
        c.lineTotal ?? Number(c.unitPrice || 0) * Number(c.qty || 1)
      }${c.personalNote ? ` [Note: ${c.personalNote}]` : ''}`
  );

  const egglessAlert = hasEggless ? '⚠️ 100% EGGLESS ORDER REQUESTED\n\n' : '';
  const claimLine = locationClaim ? `Location Claim: ${locationClaim}\n` : '';
  const payLine = formatPaymentLineForOrder(order);
  const headerTag = order?.payment_status === 'paid' ? 'Paid Order' : 'Order Request';

  return `${egglessAlert}Hi INDIAN BAKERY! ${headerTag} *${order?.id || ''}*\nMode: *${mode}*\nCustomer: *${
    order?.customer_name || customerName || 'Customer'
  }* (${order?.customer_phone || customerPhone || 'No phone'})\n${claimLine}${payLine}\n\n${lines.join(
    '\n'
  )}\n\n*Total: ₹${total}*\n${locationLine}${
    orderNote || order?.notes ? `\nNote: ${orderNote || order?.notes}` : ''
  }`;
}

export function buildDraftCopyMessage({ cart = [], subtotal = 0, orderMode = 'Counter Pickup' }) {
  const lines = (cart || []).map(
    (c) => `• ${c.qty}× ${c.name} (${c.selectedSize}, ${c.selectedVariant}) — ₹${c.unitPrice * c.qty}`
  );
  return `[TRAY ESTIMATE — NOT A REAL ORDER]\nMode Preview: ${orderMode}\n${lines.join(
    '\n'
  )}\n\nEstimated Subtotal: ₹${subtotal}\nNote: Draft list only. Place your order on the website to generate an Order ID.`;
}
