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

function readPositionOnce(options) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 0),
        });
      },
      (err) => reject(err),
      options
    );
  });
}

export async function requestCustomerLocation() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Location is not supported in this browser.');
  }

  // Pass 1: high-accuracy GPS (short timeout so indoors/desktop doesn't stall forever)
  try {
    const pos = await readPositionOnce({
      enableHighAccuracy: true,
      timeout: 6500,
      maximumAge: 60000,
    });
    return { ...pos, source: 'gps' };
  } catch (err) {
    if (err?.code === 1) {
      throw new Error(
        'Location permission denied. Allow Location in your browser bar (lock icon) or scan a Table QR inside Indian Bakery.'
      );
    }
  }

  // Pass 2: fast Wi-Fi / IP-assisted browser location fallback (fixes laptops & indoor concrete roofs)
  try {
    const pos = await readPositionOnce({
      enableHighAccuracy: false,
      timeout: 7500,
      maximumAge: 180000,
    });
    return { ...pos, source: 'network' };
  } catch (err2) {
    if (err2?.code === 1) {
      throw new Error(
        'Location permission denied. Allow Location in your browser bar or scan a Table QR inside Indian Bakery.'
      );
    }
    throw new Error(
      'Your device did not return a GPS fix (common on desktop PCs without Wi-Fi location). Try on your phone or scan a Table QR inside the bakery.'
    );
  }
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
