/**
 * Orders that require active counter confirmation and should trigger the repeating alarm.
 * Excludes unpaid orders still waiting on the customer to enter a UPI UTR.
 */
export function getConfirmableNewOrders(orders = []) {
  if (!Array.isArray(orders)) return [];
  return orders.filter(
    (ord) =>
      ord &&
      ord.order_status === 'new' &&
      ord.payment_status !== 'awaiting_upi_payment' &&
      ord.payment_status !== 'rejected'
  );
}

export function shouldAlarmRingForOrders(orders = []) {
  return getConfirmableNewOrders(orders).length > 0;
}

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
