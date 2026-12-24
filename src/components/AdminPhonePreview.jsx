import React from 'react';
import { CheckCircle2, Clock, MapPin, ShieldCheck, Smartphone, Truck, XCircle } from 'lucide-react';
import { PRODUCTS, STORE_INFO } from '../data/bakeryData';

/**
 * Live customer-phone preview rendered strictly from confirmed server settings,
 * server status, and live menu items.
 */
export default function AdminPhonePreview({ settings, status, menuItems = [], offers = [] }) {
  const isOpen = status?.isOpen !== false;
  const isDeliveryOpen = status?.isDeliveryOpen !== false;
  const codRadius = Number(settings?.cod_radius_km ?? 5);
  const prepayRadius = Number(settings?.prepay_radius_km ?? 15);
  const hasUpi = Boolean(settings?.upi_id && settings.upi_id.trim());
  const hasFssai = Boolean(settings?.fssai_number && settings.fssai_number.trim());

  const nowMs = Date.now();
  const activeBanner = (offers || []).find(
    (o) =>
      o.kind === 'banner' &&
      o.active &&
      (!o.starts_at || new Date(o.starts_at).getTime() <= nowMs) &&
      (!o.ends_at || new Date(o.ends_at).getTime() >= nowMs)
  );

  // Build top 4 spotlight items combining server price/stock/image with storefront thumbnails
  const productImgById = new Map(PRODUCTS.map((p) => [p.id, p.sceneImage]));
  const visibleItems = (menuItems || []).filter((m) => !m.is_hidden && !m.is_deleted);
  const previewDishes = visibleItems
    .filter((m) => m.is_featured)
    .slice(0, 4)
    .map((m) => ({
      ...m,
      image:
        (m.image_url && m.image_url.trim()) ||
        productImgById.get(m.id) ||
        '/assets/scenes/chicken-tikka-roll.webp',
    }));

  const statusLine =
    status?.shortStatus || (isOpen ? 'Open till 12 AM' : 'Closed now · Opens 10 AM');

  return (
    <div className="mx-auto w-full max-w-[310px] rounded-[34px] border-[6px] border-[#17120F] bg-[#F6F2EB] text-[#17120F] shadow-2xl overflow-hidden">
      {/* Phone Speaker Notch */}
      <div className="flex items-center justify-between bg-[#17120F] px-4 py-2 text-[10px] font-bold text-white/80">
        <span className="inline-flex items-center gap-1">
          <Smartphone className="h-3 w-3 text-[#F2B400]" />
          Customer Phone View
        </span>
        <span className="rounded-full bg-white/12 px-2 py-0.5 text-[9px] text-[#F2B400]">
          LIVE SYNC
        </span>
      </div>

      {/* Simulated Customer Header */}
      <div className="flex items-center justify-between border-b border-black/10 bg-[#F6F2EB] px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <img
            src="/assets/cinematic/chef-badge.webp"
            alt=""
            className="h-7 w-7 shrink-0 rounded-full bg-white p-0.5 object-contain ring-1 ring-black/10"
          />
          <div className="min-w-0">
            <p className="font-display truncate text-xs font-extrabold uppercase">
              {settings?.shop_name || STORE_INFO.name}
            </p>
            <p className="flex items-center gap-1 text-[10px] font-semibold text-[#665B54]">
              <span
                className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                  isOpen ? 'bg-emerald-600' : 'bg-red-600'
                }`}
              />
              <span className="truncate">{statusLine}</span>
            </p>
          </div>
        </div>
        <span className="rounded-full bg-[#17120F] px-2.5 py-1 text-[10px] font-bold text-white">
          Tray
        </span>
      </div>

      {/* Simulated Hero Status Banner */}
      <div className="space-y-2.5 p-3">
        {activeBanner && (
          <div className="rounded-[14px] bg-[#17120F] px-3 py-2 text-white">
            <span className="rounded-full bg-[#F2B400] px-2 py-0.5 text-[8px] font-extrabold text-[#17120F] uppercase">
              {activeBanner.badge_text || 'Offer'}
            </span>
            <p className="mt-1 truncate text-[11px] font-extrabold">{activeBanner.title}</p>
          </div>
        )}
        <div
          className={`rounded-[20px] p-3 text-white transition-colors duration-200 ${
            isOpen ? 'bg-[#1F4D37]' : 'bg-[#3D1D1A]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[9px] font-extrabold tracking-wide uppercase">
              {isOpen ? (
                <>
                  <CheckCircle2 className="h-3 w-3 text-emerald-300" />
                  Counter Open
                </>
              ) : (
                <>
                  <XCircle className="h-3 w-3 text-amber-300" />
                  Counter Closed
                </>
              )}
            </span>
            <span className="text-[9px] font-bold text-white/75 uppercase">
              {settings?.manual_open_override === 'auto'
                ? 'Auto Hours'
                : settings?.manual_open_override === 'open'
                  ? 'Forced Open'
                  : 'Forced Closed'}
            </span>
          </div>

          <p className="font-display mt-2 text-base leading-tight uppercase">
            {isOpen ? 'Fresh Bakes & Hot Bites Ready' : 'Counter Paused · Custom Cake Booking Open'}
          </p>

          <div className="mt-2.5 flex flex-wrap gap-1.5 text-[9px] font-bold">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${
                isDeliveryOpen
                  ? 'bg-emerald-500/25 text-emerald-100'
                  : 'bg-red-500/30 text-red-100'
              }`}
            >
              <Truck className="h-2.5 w-2.5" />
              {isDeliveryOpen ? `Delivery ON (${codRadius}km COD)` : 'Delivery Paused'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/12 px-2 py-0.5 text-white/90">
              <MapPin className="h-2.5 w-2.5 text-[#F2B400]" />
              Prepay ≤ {prepayRadius} km
            </span>
          </div>
        </div>

        {/* Mini Visual Counter Grid */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-[10px] font-extrabold tracking-wider text-[#665B54] uppercase">
              Menu On Phones
            </p>
            <span className="text-[9px] font-bold text-[#A05D29]">
              {visibleItems.filter((m) => !m.in_stock).length} sold out
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {previewDishes.map((dish) => (
              <div
                key={dish.id}
                className="relative overflow-hidden rounded-[14px] bg-white p-1.5 shadow-sm ring-1 ring-black/5"
              >
                <div className="relative aspect-video overflow-hidden rounded-[10px] bg-[#EBE4D8]">
                  <img src={dish.image} alt="" className="h-full w-full object-cover" />
                  {!dish.in_stock && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/65">
                      <span className="rounded-full bg-white px-2 py-0.5 text-[8px] font-extrabold text-[#17120F] uppercase">
                        Sold Out
                      </span>
                    </div>
                  )}
                </div>
                <p className="mt-1 truncate text-[10px] font-bold">{dish.name}</p>
                <p className="text-[10px] font-extrabold text-[#17120F]">₹{dish.price}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Checkout & Legal Footer Strip */}
        <div className="rounded-[14px] bg-white p-2.5 text-[10px] shadow-sm ring-1 ring-black/5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 font-bold text-[#665B54]">
              <ShieldCheck className="h-3 w-3 text-[#A05D29]" />
              UPI Prepay
            </span>
            <span className={`font-extrabold ${hasUpi ? 'text-emerald-700' : 'text-amber-700'}`}>
              {hasUpi ? settings.upi_id : 'Not Set Yet'}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 font-bold text-[#665B54]">
              <Clock className="h-3 w-3 text-[#A05D29]" />
              FSSAI Footer
            </span>
            <span className={`font-bold ${hasFssai ? 'text-[#17120F]' : 'text-amber-700'}`}>
              {hasFssai ? settings.fssai_number : 'Missing'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
