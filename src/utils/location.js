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
          reject(new Error('Location permission denied. Delivery requires GPS within 15 km; Counter Pickup is paid at counter.'));
        } else {
          reject(new Error('Could not detect GPS right now. Delivery requires GPS; Counter Pickup works at the counter.'));
        }
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 }
    );
  });
}

export function computeClientZone({ orderMode, viaTableQr, gps, settings }) {
  const prepayRadius = Number(settings?.prepayRadiusKm ?? 15);
  const shopLat = Number(settings?.shopLat ?? 16.753488);
  const shopLng = Number(settings?.shopLng ?? 78.022172);
  const isDelivery = orderMode === '5km Delivery';
  const isCustomCake = orderMode === 'Custom Cake';
  const isCounterMode = orderMode === 'Dine-In' || orderMode === 'Counter Pickup';
  const deliveryEnabled = Boolean(settings?.deliveryEnabled ?? true);

  const hasValidGps =
    gps &&
    typeof gps.lat === 'number' &&
    typeof gps.lng === 'number' &&
    Number.isFinite(gps.lat) &&
    Number.isFinite(gps.lng);

  const distanceKm = hasValidGps ? haversineKm(shopLat, shopLng, gps.lat, gps.lng) : null;

  if (orderMode === 'Dine-In' && viaTableQr) {
    return {
      zone: 'table_qr',
      distanceKm: distanceKm ?? 0,
      codAllowed: true,
      deliveryAllowed: false,
      prepayRequired: false,
      label: 'Table QR Claimed · Pay at Counter after staff confirmation',
    };
  }

  if (isCounterMode) {
    return {
      zone: distanceKm !== null ? (distanceKm <= 5 ? 'local_cod' : 'counter_pickup') : 'counter_pickup',
      distanceKm,
      codAllowed: true,
      deliveryAllowed: false,
      prepayRequired: false,
      label:
        distanceKm !== null
          ? `GPS claim ${distanceKm} km · Pay at Counter after staff confirm your order`
          : 'Counter Order · Pay at Counter after staff confirm your order',
    };
  }

  if (distanceKm === null) {
    return {
      zone: 'gps_denied',
      distanceKm: null,
      codAllowed: false,
      deliveryAllowed: false,
      prepayRequired: true,
      label: isDelivery
        ? `Share GPS to check ${prepayRadius} km delivery zone · Advance UPI required`
        : 'Custom Cake · Advance UPI required before baking',
    };
  }

  if (distanceKm <= prepayRadius) {
    return {
      zone: 'prepay_15km',
      distanceKm,
      codAllowed: false,
      deliveryAllowed: deliveryEnabled && !isCustomCake,
      prepayRequired: true,
      label: isCustomCake
        ? `GPS claim ${distanceKm} km · Custom Cake advance via UPI required`
        : `GPS claim ${distanceKm} km (within ${prepayRadius} km) · Advance UPI payment required`,
    };
  }

  return {
    zone: 'out_of_area',
    distanceKm,
    codAllowed: false,
    deliveryAllowed: false,
    prepayRequired: true,
    label: `GPS claim ${distanceKm} km (> ${prepayRadius} km) · Delivery unavailable; use Counter Pickup`,
  };
}
