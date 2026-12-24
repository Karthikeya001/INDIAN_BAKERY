import { STORE_INFO } from '../data/bakeryData';

/**
 * Resolves live owner-editable storefront identity, copy, WhatsApp, phone & Maps links,
 * falling back cleanly to STORE_INFO defaults before live settings load.
 */
export function resolveStoreMeta(storeSettings = null) {
  const s = storeSettings || {};
  const shopName = s.shopName || STORE_INFO.name;
  const shopTagline = s.shopTagline || STORE_INFO.tagline;
  const heroHeadline = s.heroHeadline || STORE_INFO.heroHeadline;
  const shopAddress = s.shopAddress || STORE_INFO.address;
  const shortAddress = s.shortAddress || STORE_INFO.shortAddress;
  const hoursCounter = s.hoursCounter || STORE_INFO.hoursCounter;
  const hoursDelivery = s.hoursDelivery || STORE_INFO.hoursDelivery;

  const rawWaDigits = String(s.whatsappNumber || STORE_INFO.whatsappNumber).replace(/\D/g, '');
  const whatsappNumber =
    rawWaDigits.length === 10
      ? `91${rawWaDigits}`
      : rawWaDigits.length === 12 && rawWaDigits.startsWith('91')
        ? rawWaDigits
        : STORE_INFO.whatsappNumber;

  const phoneDisplay = s.phoneDisplay || STORE_INFO.phoneDisplay;
  const telDigits = String(phoneDisplay).replace(/\D/g, '');
  const telHref =
    telDigits.length === 10
      ? `tel:+91${telDigits}`
      : telDigits.length === 11 && telDigits.startsWith('0')
        ? `tel:+91${telDigits.slice(1)}`
        : telDigits.length >= 10
          ? `tel:+${telDigits}`
          : `tel:+${STORE_INFO.phoneRaw}`;

  const lat = Number.isFinite(Number(s.shopLat)) ? Number(s.shopLat) : STORE_INFO.shopLat;
  const lng = Number.isFinite(Number(s.shopLng)) ? Number(s.shopLng) : STORE_INFO.shopLng;
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${lat},${lng}`
  )}`;

  const waDisplay =
    whatsappNumber.length === 12 && whatsappNumber.startsWith('91')
      ? `+91 ${whatsappNumber.slice(2, 7)} ${whatsappNumber.slice(7)}`
      : `+${whatsappNumber}`;

  return {
    shopName,
    shopTagline,
    heroHeadline,
    shopAddress,
    shortAddress,
    hoursCounter,
    hoursDelivery,
    whatsappNumber,
    waDisplay,
    phoneDisplay,
    telHref,
    mapsUrl,
    fssaiNumber: s.fssaiNumber || STORE_INFO.fssaiNumber,
    inShopRadiusKm: Number(s.inShopRadiusKm ?? s.codRadiusKm ?? 0.5),
    loyaltyEnabled: Boolean(s.loyaltyEnabled),
    loyaltyTargetVisits: Number(s.loyaltyTargetVisits || 5),
    loyaltyRewardText: s.loyaltyRewardText || 'Free Pastry of your choice at the Counter',
    googleReviewUrl: s.googleReviewUrl || mapsUrl,
    googleReviewHeadline:
      s.googleReviewHeadline || 'Loved our bakes at Indian Bakery? Share an honest Google Review!',
  };
}
