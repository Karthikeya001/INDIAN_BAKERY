/**
 * Checks whether INDIAN BAKERY is currently open in Mahbubnagar (IST / Asia/Kolkata).
 * Fails closed if server status reports ordering paused / offline.
 */
export function getStoreOpenStatus(now = new Date(), settings = null) {
  if (settings === null) {
    return {
      isOpen: false,
      isDeliveryOpen: false,
      orderingPaused: true,
      counterOffline: false,
      manualOverride: 'closed',
      statusText: 'Checking counter status...',
      shortStatus: 'Connecting...',
    };
  }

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

    // 10:00 AM (600) through 11:59 PM (1439); delivery 10:00 AM (600) through 9:00 PM (1260)
    const scheduledOpen = totalMins >= 600 && totalMins <= 1439;
    const scheduledDelivery = totalMins >= 600 && totalMins <= 1260;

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
      orderingPaused: false,
      counterOffline: false,
      manualOverride: manual,
      statusText,
      shortStatus,
    };
  } catch {
    return {
      isOpen: false,
      isDeliveryOpen: false,
      orderingPaused: true,
      counterOffline: false,
      manualOverride: 'closed',
      statusText: 'Ordering Paused · Call Counter',
      shortStatus: 'Ordering Paused',
    };
  }
}
