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
          reject(new Error('Location permission denied. UPI Prepay will be used to confirm.'));
        } else {
          reject(new Error('Could not detect GPS right now. UPI Prepay can still confirm your order.'));
        }
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 }
    );
  });
}

export function computeClientZone({ orderMode, viaTableQr, gps, settings }) {
  const codRadius = Number(settings?.codRadiusKm ?? 5);
  const prepayRadius = Number(settings?.prepayRadiusKm ?? 15);
  const shopLat = Number(settings?.shopLat ?? 16.753488);
  const shopLng = Number(settings?.shopLng ?? 78.022172);
  const isCustomCake = orderMode === 'Custom Cake';

  if (viaTableQr && orderMode === 'Dine-In') {
    return {
      zone: 'table_qr',
      distanceKm: 0,
      codAllowed: true,
      deliveryAllowed: true,
      prepayRequired: false,
      label: 'In-Shop Table QR Verified · Pay at Counter or UPI',
    };
  }

  if (!gps || !Number.isFinite(gps.lat) || !Number.isFinite(gps.lng)) {
    return {
      zone: 'gps_denied',
      distanceKm: null,
      codAllowed: false,
      deliveryAllowed: false,
      prepayRequired: true,
      label: `Share GPS to unlock ${codRadius} km COD / delivery, or prepay UPI for Pickup`,
    };
  }

  const distanceKm = haversineKm(shopLat, shopLng, gps.lat, gps.lng);

  if (distanceKm <= codRadius) {
    return {
      zone: 'local_cod',
      distanceKm,
      codAllowed: !isCustomCake,
      deliveryAllowed: Boolean(settings?.deliveryEnabled ?? true),
      prepayRequired: isCustomCake,
      label: isCustomCake
        ? `${distanceKm} km away · Custom Cakes require UPI advance`
        : `${distanceKm} km away (within ${codRadius} km) · COD & Pickup Unlocked`,
    };
  }

  if (distanceKm <= prepayRadius) {
    return {
      zone: 'prepay_15km',
      distanceKm,
      codAllowed: false,
      deliveryAllowed: Boolean(settings?.deliveryEnabled ?? true),
      prepayRequired: true,
      label: `${distanceKm} km away (${codRadius}–${prepayRadius} km zone) · UPI Prepay Required`,
    };
  }

  return {
    zone: 'out_of_area',
    distanceKm,
    codAllowed: false,
    deliveryAllowed: false,
    prepayRequired: true,
    label: `${distanceKm} km away (> ${prepayRadius} km) · Delivery blocked; Prepay for Local Pickup only`,
  };
}
