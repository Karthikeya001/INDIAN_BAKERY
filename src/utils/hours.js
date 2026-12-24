/**
 * Checks whether INDIAN BAKERY is currently open in Mahbubnagar (IST / Asia/Kolkata).
 * Respects live owner overrides (`manualOpenOverride`, `deliveryEnabled`) when provided.
 */
export function getStoreOpenStatus(now = new Date(), settings = null) {
  const manual = settings?.manualOpenOverride || 'auto';
  const deliveryFlag = settings?.deliveryEnabled !== false;
  try {
    const parts = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: 'numeric',
      hour12: false,
    }).formatToParts(now);

    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 12);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const totalMins = hour * 60 + minute;

    // 10:00 AM (600) through 11:59 PM (1439)
    const scheduledOpen = totalMins >= 600 && totalMins <= 1439;
    const scheduledDelivery = totalMins >= 480 && totalMins <= 1260; // 8 AM - 9 PM web delivery

    const isOpen = manual === 'open' ? true : manual === 'closed' ? false : scheduledOpen;
    const isDeliveryOpen = isOpen && deliveryFlag && (manual === 'open' || scheduledDelivery);

    let shortStatus = isOpen ? 'Open till 12 AM' : 'Opens 10 AM';
    let statusText = isOpen ? 'Open Now · Till 12:00 AM' : 'Closed Now · Opens 10:00 AM';
    if (manual === 'closed') {
      shortStatus = 'Closed by Counter';
      statusText = 'Temporarily Closed by Counter';
    } else if (manual === 'open' && !scheduledOpen) {
      shortStatus = 'Open Now (Special)';
      statusText = 'Open Now · Extended Counter Hours';
    }

    return {
      isOpen,
      isDeliveryOpen,
      manualOverride: manual,
      statusText,
      shortStatus,
    };
  } catch {
    const closed = manual === 'closed';
    return {
      isOpen: !closed,
      isDeliveryOpen: !closed && deliveryFlag,
      manualOverride: manual,
      statusText: closed ? 'Temporarily Closed by Counter' : 'Open Daily · 10:00 AM – 12:00 AM',
      shortStatus: closed ? 'Closed by Counter' : 'Open till 12 AM',
    };
  }
}
