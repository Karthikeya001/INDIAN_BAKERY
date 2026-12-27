import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Calendar, Camera, Edit3, Megaphone, Plus, Trash2, UtensilsCrossed, X } from 'lucide-react';
import { EASE_OUT } from '../utils/motion';

function toLocalInputValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 16);
}

export default function AdminOffersTab({ offers = [], savingKey, onRunAction }) {
  const prefersReduced = useReducedMotion();
  const [editor, setEditor] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [formErr, setFormErr] = useState('');
  const [pushTitle, setPushTitle] = useState('Fresh Evening Batch at Indian Bakery!');
  const [pushMsg, setPushMsg] = useState('Hot puffs, rolls & pastries fresh from the oven now.');

  const openCreate = (kind) => {
    setFormErr('');
    setEditor({
      offerId: '',
      kind,
      title: '',
      subtitle: '',
      badgeText: kind === 'combo' ? 'Combo Deal' : 'Today Special',
      price: kind === 'combo' ? '169' : '',
      veg: true,
      active: true,
      startsAt: '',
      endsAt: '',
    });
  };

  const openEdit = (off) => {
    setFormErr('');
    setEditor({
      offerId: off.id,
      kind: off.kind,
      title: off.title,
      subtitle: off.subtitle || '',
      badgeText: off.badge_text || 'Offer',
      price: off.price ? String(off.price) : '',
      veg: off.veg !== false,
      active: Boolean(off.active),
      startsAt: toLocalInputValue(off.starts_at),
      endsAt: toLocalInputValue(off.ends_at),
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!editor) return;
    if (!editor.title.trim() || editor.title.trim().length < 3) {
      setFormErr('Please enter a title (at least 3 characters).');
      return;
    }
    if (editor.kind === 'combo') {
      const p = Math.round(Number(editor.price));
      if (!Number.isInteger(p) || p < 10) {
        setFormErr('Combo price must be at least ₹10.');
        return;
      }
    }

    const ok = await onRunAction(
      {
        action: 'save_offer',
        offerId: editor.offerId || undefined,
        kind: editor.kind,
        title: editor.title.trim(),
        subtitle: editor.subtitle.trim(),
        badgeText: editor.badgeText.trim() || 'Offer',
        price: editor.kind === 'combo' ? Math.round(Number(editor.price)) : undefined,
        veg: editor.veg,
        active: editor.active,
        startsAt: editor.startsAt ? new Date(editor.startsAt).toISOString() : null,
        endsAt: editor.endsAt ? new Date(editor.endsAt).toISOString() : null,
      },
      `Saved ${editor.kind}: "${editor.title.trim()}"`,
      null,
      'save_offer'
    );
    if (ok) setEditor(null);
  };

  const banners = offers.filter((o) => o.kind === 'banner');
  const combos = offers.filter((o) => o.kind === 'combo');

  return (
    <div className="space-y-5">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-white p-4 soft-card-shadow">
        <div>
          <p className="text-[11px] font-extrabold text-[#A05D29] uppercase">
            Live Storefront Promotions
          </p>
          <h2 className="font-display text-xl uppercase text-[#17120F]">Banners &amp; Combos</h2>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openCreate('banner')}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#17120F] px-4 text-xs font-extrabold text-[#F2B400]"
          >
            <Megaphone className="h-4 w-4" />
            <span>+ Banner</span>
          </button>
          <button
            type="button"
            onClick={() => openCreate('combo')}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#F2B400] px-4 text-xs font-extrabold text-[#17120F]"
          >
            <Plus className="h-4 w-4" />
            <span>+ Combo</span>
          </button>
        </div>
      </div>

      {/* Free Phone Push Notification Broadcast to Subscribed Customers */}
      <div className="rounded-[22px] bg-[#17120F] p-4 text-white shadow-lg">
        <p className="text-[11px] font-extrabold text-[#F2B400] uppercase">
          Free Customer Phone Notification (No Per-Message Fee)
        </p>
        <p className="mt-0.5 text-xs text-white/75">
          Send an instant notification to customers who tapped &ldquo;Allow Offers&rdquo; on their phone.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-5">
          <input
            type="text"
            maxLength={80}
            value={pushTitle}
            onChange={(e) => setPushTitle(e.target.value)}
            placeholder="Notification title..."
            className="min-h-[42px] rounded-[12px] bg-white/10 px-3 text-xs font-bold text-white placeholder:text-white/50 sm:col-span-2"
          />
          <input
            type="text"
            maxLength={180}
            value={pushMsg}
            onChange={(e) => setPushMsg(e.target.value)}
            placeholder="Offer message..."
            className="min-h-[42px] rounded-[12px] bg-white/10 px-3 text-xs font-bold text-white placeholder:text-white/50 sm:col-span-2"
          />
          <button
            type="button"
            disabled={savingKey === 'send_customer_push'}
            onClick={() =>
              onRunAction(
                { action: 'send_customer_push', title: pushTitle, body: pushMsg },
                'Sent offer notification to subscribed customer phones!',
                null,
                'send_customer_push'
              )
            }
            className="min-h-[42px] rounded-full bg-[#F2B400] px-4 text-xs font-extrabold text-[#17120F] disabled:opacity-50"
          >
            {savingKey === 'send_customer_push' ? 'Sending...' : 'Send Push'}
          </button>
        </div>
      </div>

      {offers.length === 0 ? (
        <div className="rounded-[24px] bg-white p-8 text-center soft-card-shadow">
          <UtensilsCrossed className="mx-auto h-9 w-9 text-[#A05D29]" />
          <p className="mt-2 text-sm font-extrabold text-[#17120F]">
            No custom banners or combos active yet
          </p>
          <p className="mt-1 text-xs text-[#665B54]">
            Create a scheduled evening snack banner or special festival combo — customers see it live on their phones.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {[
            { heading: 'Storefront Top Banners', items: banners },
            { heading: 'Custom Meal Combos', items: combos },
          ]
            .filter((grp) => grp.items.length > 0)
            .map((grp) => (
              <section key={grp.heading} className="space-y-2.5">
                <h3 className="text-xs font-extrabold tracking-wider text-[#665B54] uppercase">
                  {grp.heading} ({grp.items.length})
                </h3>
                <div className="grid gap-3 md:grid-cols-2">
                  {grp.items.map((off) => (
                    <div
                      key={off.id}
                      className={`rounded-[22px] bg-white p-4 soft-card-shadow ${
                        off.active ? 'ring-1 ring-black/5' : 'opacity-65'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full bg-[#F2B400] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
                              {off.badge_text}
                            </span>
                            {off.kind === 'combo' && (
                              <span className="font-display text-sm text-[#17120F]">
                                ₹{off.price}
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 text-sm font-extrabold text-[#17120F]">
                            {off.title}
                          </p>
                          {off.subtitle && (
                            <p className="mt-0.5 text-xs text-[#665B54]">{off.subtitle}</p>
                          )}
                          {(off.starts_at || off.ends_at) && (
                            <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#A05D29]">
                              <Calendar className="h-3 w-3" />
                              <span>
                                {off.starts_at
                                  ? new Date(off.starts_at).toLocaleDateString('en-IN')
                                  : 'Now'}{' '}
                                →{' '}
                                {off.ends_at
                                  ? new Date(off.ends_at).toLocaleDateString('en-IN')
                                  : 'Ongoing'}
                              </span>
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={savingKey === off.id}
                          onClick={() =>
                            onRunAction(
                              {
                                action: 'save_offer',
                                offerId: off.id,
                                kind: off.kind,
                                title: off.title,
                                subtitle: off.subtitle,
                                badgeText: off.badge_text,
                                price: off.price,
                                veg: off.veg,
                                active: !off.active,
                                startsAt: off.starts_at,
                                endsAt: off.ends_at,
                              },
                              `${off.title} switched ${!off.active ? 'ON' : 'OFF'}`,
                              null,
                              off.id
                            )
                          }
                          className={`min-h-[36px] shrink-0 rounded-full px-3.5 text-xs font-extrabold text-white ${
                            off.active ? 'bg-emerald-600' : 'bg-neutral-600'
                          }`}
                        >
                          {off.active ? 'Active' : 'Paused'}
                        </button>
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-black/8 pt-2.5">
                        <button
                          type="button"
                          onClick={() => openEdit(off)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[#F6F2EB] px-3 text-xs font-bold text-[#17120F]"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-[#A05D29]" />
                          <span>Edit</span>
                        </button>

                        {confirmDeleteId === off.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId('')}
                              className="rounded-full bg-[#F6F2EB] px-3 py-1 text-xs font-bold"
                            >
                              Keep
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId('');
                                onRunAction(
                                  { action: 'delete_offer', offerId: off.id },
                                  `Deleted "${off.title}"`,
                                  null,
                                  off.id
                                );
                              }}
                              className="rounded-full bg-red-600 px-3 py-1 text-xs font-extrabold text-white"
                            >
                              Confirm Delete
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(off.id)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-red-700 hover:underline"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
        </div>
      )}

      {/* Create / Edit Offer Modal */}
      <AnimatePresence>
        {editor && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setEditor(null)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
          >
            <motion.form
              onSubmit={handleSubmit}
              initial={prefersReduced ? { opacity: 0 } : { y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { y: 20, opacity: 0 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white p-5 text-[#17120F] shadow-2xl sm:rounded-[28px]"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-extrabold text-[#A05D29] uppercase">
                    {editor.kind === 'combo' ? 'Meal Combo Deal' : 'Promotional Banner'}
                  </p>
                  <h3 className="font-display text-2xl uppercase">
                    {editor.offerId ? 'Edit Offer' : `Create ${editor.kind}`}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F6F2EB]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {formErr && (
                <p className="mt-3 rounded-[12px] bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                  {formErr}
                </p>
              )}

              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-extrabold">Title *</label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={editor.title}
                    onChange={(e) => setEditor((p) => ({ ...p, title: e.target.value }))}
                    placeholder={
                      editor.kind === 'combo'
                        ? 'e.g. Evening Burger + Fries + Mojito'
                        : 'e.g. Fresh Eggless Kunafa Cakes Ready Tonight!'
                    }
                    className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-bold"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-extrabold">
                    {editor.kind === 'combo' ? 'What Is Included' : 'Subtitle'}
                  </label>
                  <input
                    type="text"
                    maxLength={180}
                    value={editor.subtitle}
                    onChange={(e) => setEditor((p) => ({ ...p, subtitle: e.target.value }))}
                    placeholder="Short clear details for customers..."
                    className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-semibold"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-extrabold">Badge Text</label>
                    <input
                      type="text"
                      maxLength={30}
                      value={editor.badgeText}
                      onChange={(e) => setEditor((p) => ({ ...p, badgeText: e.target.value }))}
                      className="min-h-[42px] w-full rounded-[14px] bg-[#F6F2EB] px-3 text-xs font-bold"
                    />
                  </div>
                  {editor.kind === 'combo' && (
                    <div>
                      <label className="mb-1 block text-xs font-extrabold">Combo Price (₹) *</label>
                      <input
                        type="number"
                        required
                        min={10}
                        max={25000}
                        value={editor.price}
                        onChange={(e) => setEditor((p) => ({ ...p, price: e.target.value }))}
                        className="min-h-[42px] w-full rounded-[14px] bg-[#F6F2EB] px-3 text-sm font-extrabold"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-extrabold">
                      Schedule Start (Optional)
                    </label>
                    <input
                      type="datetime-local"
                      value={editor.startsAt}
                      onChange={(e) => setEditor((p) => ({ ...p, startsAt: e.target.value }))}
                      className="min-h-[40px] w-full rounded-[12px] bg-[#F6F2EB] px-2.5 text-[11px] font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-extrabold">
                      Schedule End (Optional)
                    </label>
                    <input
                      type="datetime-local"
                      value={editor.endsAt}
                      onChange={(e) => setEditor((p) => ({ ...p, endsAt: e.target.value }))}
                      className="min-h-[40px] w-full rounded-[12px] bg-[#F6F2EB] px-2.5 text-[11px] font-bold"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  className="min-h-[44px] flex-1 rounded-full bg-[#F6F2EB] text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(savingKey)}
                  className="min-h-[44px] flex-1 rounded-full bg-[#17120F] text-xs font-extrabold text-[#F2B400]"
                >
                  Publish Live
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
