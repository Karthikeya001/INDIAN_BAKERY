export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function requestCustomerLocation() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Location is not supported in this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 0),
        });
      },
      (err) => {
        if (err.code === 1) {
          reject(new Error('Location permission denied. Ordering requires being inside Indian Bakery (scan a Table/Counter QR or allow GPS).'));
        } else {
          reject(new Error('Could not detect GPS right now. Scan a Table/Counter QR inside the bakery to order cleanly.'));
        }
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 }
    );
  });
}

export function computeClientZone({ orderMode, viaTableQr, tableVerified = false, gps, settings }) {
  const inShopRadius = Math.max(0.2, Number(settings?.inShopRadiusKm ?? settings?.codRadiusKm ?? 0.5));
  const shopLat = Number(settings?.shopLat ?? 16.753488);
  const shopLng = Number(settings?.shopLng ?? 78.022172);
  const isDelivery = orderMode === '5km Delivery';
  const isCustomCake = orderMode === 'Custom Cake';

  const hasValidGps =
    gps &&
    typeof gps.lat === 'number' &&
    typeof gps.lng === 'number' &&
    Number.isFinite(gps.lat) &&
    Number.isFinite(gps.lng);

  const distanceKm = hasValidGps ? haversineKm(shopLat, shopLng, gps.lat, gps.lng) : null;

  if (isDelivery) {
    return {
      zone: 'out_of_area',
      distanceKm,
      codAllowed: false,
      deliveryAllowed: false,
      inShopAllowed: false,
      prepayRequired: true,
      label: 'Home delivery is disabled. Ordering is Dine-In & At-Counter only.',
    };
  }

  if (viaTableQr && tableVerified) {
    return {
      zone: 'table_qr',
      distanceKm: distanceKm ?? 0,
      codAllowed: !isCustomCake,
      deliveryAllowed: false,
      inShopAllowed: true,
      prepayRequired: isCustomCake,
      label: 'Verified Table / Counter QR · Inside Indian Bakery ✓',
    };
  }

  if (distanceKm !== null && distanceKm <= inShopRadius) {
    return {
      zone: 'local_cod',
      distanceKm,
      codAllowed: !isCustomCake,
      deliveryAllowed: false,
      inShopAllowed: true,
      prepayRequired: isCustomCake,
      label: `At the Shop (${distanceKm} km ≤ ${inShopRadius} km) · Ready to Order ✓`,
    };
  }

  if (distanceKm !== null) {
    return {
      zone: 'out_of_area',
      distanceKm,
      codAllowed: false,
      deliveryAllowed: false,
      inShopAllowed: false,
      prepayRequired: isCustomCake,
      label: `You are ${distanceKm} km away. Anyone can browse the menu, but orders can only be placed at Dine-In or the Counter (within ${inShopRadius} km).`,
    };
  }

  return {
    zone: 'gps_denied',
    distanceKm: null,
    codAllowed: false,
    deliveryAllowed: false,
    inShopAllowed: false,
    prepayRequired: isCustomCake,
    label: 'Menu open for everyone. Scan a Table/Counter QR inside the bakery (or verify GPS) to order.',
  };
}
