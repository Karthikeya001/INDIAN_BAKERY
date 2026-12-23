/**
 * Checks whether INDIAN BAKERY is currently open in Mahbubnagar (IST / Asia/Kolkata).
 * Operating hours: 10:00 AM – 12:00 AM (10:00 to 23:59 IST) Monday–Sunday.
 */
export function getStoreOpenStatus(now = new Date()) {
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
    const isOpen = totalMins >= 600 && totalMins <= 1439;
    const isDeliveryOpen = totalMins >= 480 && totalMins <= 1260; // 8 AM - 9 PM web delivery

    return {
      isOpen,
      isDeliveryOpen,
      statusText: isOpen ? 'Open Now · Till 12:00 AM' : 'Closed Now · Opens 10:00 AM',
      shortStatus: isOpen ? 'Open till 12 AM' : 'Opens 10 AM',
    };
  } catch {
    return {
      isOpen: true,
      isDeliveryOpen: true,
      statusText: 'Open Daily · 10:00 AM – 12:00 AM',
      shortStatus: 'Open till 12 AM',
    };
  }
}
