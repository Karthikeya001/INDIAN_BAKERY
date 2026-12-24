import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  CheckSquare,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Search,
  Square,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PRODUCTS } from '../data/bakeryData';
import { EASE_OUT } from '../utils/motion';

const MENU_CATEGORIES = [
  'Celebration Cakes',
  'Pastries & Jars',
  'Rolls & Cafe Bites',
  'Shakes & Coolers',
  '1 kg & Specialty Cakes',
  'Pizza & Burgers',
  'Combos',
];

const PRODUCT_IMG_MAP = new Map(PRODUCTS.map((p) => [p.id, p.sceneImage]));

async function compressImageFile(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.readAsDataURL(file);
  });

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 900;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      let out = canvas.toDataURL('image/webp', 0.85);
      if (!out.startsWith('data:image/webp')) {
        out = canvas.toDataURL('image/jpeg', 0.85);
      }
      resolve(out);
    };
    img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    img.src = dataUrl;
  });
}

export default function AdminMenuTab({ menuItems = [], isOwner = true, savingKey, onRunAction }) {
  const prefersReduced = useReducedMotion();
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState('All'); // 'All' | 'Sold Out' | 'Hidden' | 'Popular' | category
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [editorState, setEditorState] = useState(null); // null | { mode: 'add' | 'edit', item: {...} }
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');

  const availableFilters = useMemo(() => {
    const cats = Array.from(new Set(menuItems.map((m) => m.category))).filter(Boolean);
    return ['All', 'Sold Out', 'Hidden', 'Popular', ...cats];
  }, [menuItems]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (filterMode === 'Sold Out' && item.in_stock) return false;
      if (filterMode === 'Hidden' && !item.is_hidden) return false;
      if (filterMode === 'Popular' && !item.bestseller) return false;
      if (
        !['All', 'Sold Out', 'Hidden', 'Popular'].includes(filterMode) &&
        item.category !== filterMode
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q)
      );
    });
  }, [menuItems, query, filterMode]);

  const openAddModal = () => {
    setConfirmDelete(false);
    setPhotoError('');
    setEditorState({
      mode: 'add',
      form: {
        name: '',
        category: 'Pastries & Jars',
        price: '120',
        veg: true,
        egglessOption: true,
        bestseller: false,
        inStock: true,
        isFeatured: true,
        isHidden: false,
        badge: 'Fresh Counter',
        description: '',
        imageUrl: '',
      },
    });
  };

  const openEditModal = (item) => {
    setConfirmDelete(false);
    setPhotoError('');
    setEditorState({
      mode: 'edit',
      itemId: item.id,
      form: {
        name: item.name || '',
        category: item.category || 'Pastries & Jars',
        price: String(item.price ?? 50),
        veg: Boolean(item.veg),
        egglessOption: Boolean(item.eggless_option),
        bestseller: Boolean(item.bestseller),
        inStock: Boolean(item.in_stock),
        isFeatured: Boolean(item.is_featured),
        isHidden: Boolean(item.is_hidden),
        badge: item.badge || 'Fresh Counter',
        description: item.description || '',
        imageUrl: item.image_url || PRODUCT_IMG_MAP.get(item.id) || '',
      },
    });
  };

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError('');
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressImageFile(file);
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'upload_media', folder: 'menu', dataUrl }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.url) {
        setPhotoError(json.error || 'Could not upload photo.');
        return;
      }
      setEditorState((prev) =>
        prev ? { ...prev, form: { ...prev.form, imageUrl: json.url } } : prev
      );
    } catch (err) {
      setPhotoError(err.message || 'Image upload failed.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSaveEditor = async (e) => {
    e.preventDefault();
    if (!editorState) return;
    const f = editorState.form;
    const priceInt = Math.round(Number(f.price));
    if (!f.name.trim() || f.name.trim().length < 2) {
      setPhotoError('Please enter a valid dish name.');
      return;
    }
    if (!Number.isInteger(priceInt) || priceInt < 10 || priceInt > 25000) {
      setPhotoError('Price must be between ₹10 and ₹25,000.');
      return;
    }

    if (editorState.mode === 'add') {
      const ok = await onRunAction(
        {
          action: 'create_menu_item',
          name: f.name.trim(),
          category: f.category,
          price: priceInt,
          veg: f.veg,
          egglessOption: f.egglessOption,
          bestseller: f.bestseller,
          inStock: f.inStock,
          isFeatured: f.isFeatured,
          isHidden: f.isHidden,
          badge: f.badge,
          description: f.description,
          imageUrl: f.imageUrl,
        },
        `Added "${f.name.trim()}" to menu`,
        null,
        'create_menu'
      );
      if (ok) setEditorState(null);
    } else {
      const ok = await onRunAction(
        {
          action: 'update_menu_item',
          itemId: editorState.itemId,
          name: f.name.trim(),
          category: f.category,
          price: priceInt,
          veg: f.veg,
          egglessOption: f.egglessOption,
          bestseller: f.bestseller,
          inStock: f.inStock,
          isFeatured: f.isFeatured,
          isHidden: f.isHidden,
          badge: f.badge,
          description: f.description,
          imageUrl: f.imageUrl,
        },
        `Updated "${f.name.trim()}"`,
        null,
        editorState.itemId
      );
      if (ok) setEditorState(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!editorState?.itemId) return;
    const itemId = editorState.itemId;
    const itemName = editorState.form.name;
    const ok = await onRunAction(
      { action: 'delete_menu_item', itemId },
      `Deleted "${itemName}" from menu`,
      null,
      itemId
    );
    if (ok) setEditorState(null);
  };

  const toggleSelectId = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const runBulk = async (patch, label) => {
    if (selectedIds.length === 0) return;
    const ok = await onRunAction(
      { action: 'bulk_update_menu', itemIds: selectedIds, patch },
      `${label} (${selectedIds.length} items)`,
      null,
      'bulk_menu'
    );
    if (ok) {
      setSelectedIds([]);
      setBulkMode(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Search + Add Dish + Bulk Mode */}
      <div className="rounded-[22px] bg-white p-3.5 soft-card-shadow">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#665B54]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search cakes, pastries, rolls, shakes..."
              className="min-h-[44px] w-full rounded-full bg-[#F6F2EB] pr-4 pl-10 text-xs font-bold text-[#17120F]"
            />
          </div>

          {isOwner && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#F2B400] px-4 text-xs font-extrabold text-[#17120F] shadow-sm hover:brightness-105"
            >
              <Plus className="h-4 w-4" />
              <span>Add Dish</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setBulkMode((b) => !b);
              setSelectedIds([]);
            }}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-extrabold transition ${
              bulkMode
                ? 'bg-[#17120F] text-[#F2B400]'
                : 'bg-[#F6F2EB] text-[#17120F] hover:bg-[#EBE4D8]'
            }`}
          >
            <CheckSquare className="h-4 w-4" />
            <span>{bulkMode ? 'Done Selecting' : 'Bulk Edit'}</span>
          </button>
        </div>

        {/* Category & Status Filter Pills */}
        <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-0.5">
          {availableFilters.map((cat) => {
            const active = filterMode === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterMode(cat)}
                className={`min-h-[36px] shrink-0 rounded-full px-3.5 text-xs font-bold transition ${
                  active
                    ? 'bg-[#17120F] text-[#F2B400]'
                    : 'bg-[#F6F2EB] text-[#17120F] hover:bg-[#EBE4D8]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bulk Action Bar */}
      <AnimatePresence>
        {bulkMode && (
          <motion.div
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] bg-[#17120F] p-3 text-white shadow-lg"
          >
            <span className="text-xs font-extrabold text-[#F2B400]">
              {selectedIds.length} selected
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={selectedIds.length === 0 || savingKey === 'bulk_menu'}
                onClick={() => runBulk({ inStock: true }, 'Marked In Stock')}
                className="min-h-[36px] rounded-full bg-emerald-600 px-3 text-[11px] font-extrabold text-white disabled:opacity-40"
              >
                In Stock
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0 || savingKey === 'bulk_menu'}
                onClick={() => runBulk({ inStock: false }, 'Marked Sold Out')}
                className="min-h-[36px] rounded-full bg-red-600 px-3 text-[11px] font-extrabold text-white disabled:opacity-40"
              >
                Sold Out
              </button>
              {isOwner && (
                <>
                  <button
                    type="button"
                    disabled={selectedIds.length === 0 || savingKey === 'bulk_menu'}
                    onClick={() => runBulk({ isHidden: true }, 'Hidden from customers')}
                    className="min-h-[36px] rounded-full bg-white/15 px-3 text-[11px] font-bold text-white disabled:opacity-40"
                  >
                    Hide
                  </button>
                  <button
                    type="button"
                    disabled={selectedIds.length === 0 || savingKey === 'bulk_menu'}
                    onClick={() => runBulk({ isHidden: false }, 'Visible to customers')}
                    className="min-h-[36px] rounded-full bg-white/15 px-3 text-[11px] font-bold text-white disabled:opacity-40"
                  >
                    Show
                  </button>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Menu Cards */}
      {filteredItems.length === 0 ? (
        <div className="rounded-[24px] bg-white p-8 text-center soft-card-shadow">
          <p className="text-sm font-extrabold text-[#17120F]">No menu items match this view</p>
          <p className="mt-1 text-xs text-[#665B54]">
            Try clearing your search or click &ldquo;Add Dish&rdquo; to create a new bakery item.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredItems.map((item) => {
            const thumb = item.image_url || PRODUCT_IMG_MAP.get(item.id) || '';
            const isSelected = selectedIds.includes(item.id);
            const busy = savingKey === item.id;

            return (
              <div
                key={item.id}
                className={`flex flex-col justify-between gap-3 rounded-[22px] bg-white p-3.5 soft-card-shadow transition ${
                  item.is_hidden ? 'opacity-65 ring-1 ring-black/15' : 'ring-1 ring-black/5'
                } ${isSelected ? 'ring-2 ring-[#F2B400]' : ''}`}
              >
                <div className="flex items-start gap-3">
                  {bulkMode && (
                    <button
                      type="button"
                      onClick={() => toggleSelectId(item.id)}
                      aria-label={`Select ${item.name}`}
                      className="mt-1 shrink-0 text-[#17120F]"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-5 w-5 text-[#A05D29]" />
                      ) : (
                        <Square className="h-5 w-5 text-[#665B54]" />
                      )}
                    </button>
                  )}

                  {/* Thumb */}
                  <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-[14px] bg-[#F6F2EB]">
                    {thumb ? (
                      <img src={thumb} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#665B54]">
                        <Camera className="h-5 w-5 opacity-50" />
                      </div>
                    )}
                    <span
                      className={`absolute bottom-1 left-1 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
                        item.veg ? 'bg-emerald-600' : 'bg-red-600'
                      }`}
                    />
                  </div>

                  {/* Title & Category */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-extrabold text-[#17120F]">{item.name}</p>
                      {item.is_hidden && (
                        <span className="rounded-full bg-neutral-800 px-2 py-0.5 text-[9px] font-extrabold text-white uppercase">
                          Hidden
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-semibold text-[#665B54]">{item.category}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {isOwner ? (
                        <label className="inline-flex items-center gap-1 rounded-lg bg-[#F6F2EB] px-2 py-1 text-xs font-extrabold">
                          <span>₹</span>
                          <input
                            type="number"
                            defaultValue={item.price}
                            key={`${item.id}-${item.price}`}
                            min={10}
                            max={25000}
                            aria-label={`Price for ${item.name}`}
                            onBlur={(e) => {
                              const next = Math.round(Number(e.target.value));
                              if (Number.isInteger(next) && next >= 10 && next !== item.price) {
                                onRunAction(
                                  { action: 'update_menu_item', itemId: item.id, price: next },
                                  `Updated ${item.name} to ₹${next}`,
                                  {
                                    label: `Revert ₹${item.price}`,
                                    payload: {
                                      action: 'update_menu_item',
                                      itemId: item.id,
                                      price: item.price,
                                    },
                                    successMsg: `Reverted ${item.name} to ₹${item.price}`,
                                  },
                                  item.id
                                );
                              }
                            }}
                            className="w-16 bg-transparent text-xs font-extrabold text-[#17120F] focus:outline-none"
                          />
                        </label>
                      ) : (
                        <span className="inline-flex items-center rounded-lg bg-[#F6F2EB] px-2.5 py-1 text-xs font-extrabold text-[#17120F]">
                          ₹{item.price}
                        </span>
                      )}

                      {isOwner && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onRunAction(
                              {
                                action: 'update_menu_item',
                                itemId: item.id,
                                bestseller: !item.bestseller,
                              },
                              `${item.name} ${!item.bestseller ? 'starred' : 'unstarred'}`,
                              {
                                label: 'Undo',
                                payload: {
                                  action: 'update_menu_item',
                                  itemId: item.id,
                                  bestseller: item.bestseller,
                                },
                              },
                              item.id
                            )
                          }
                          className={`inline-flex min-h-[30px] items-center gap-1 rounded-full px-2.5 text-[11px] font-extrabold ${
                            item.bestseller
                              ? 'bg-[#F2B400] text-[#17120F]'
                              : 'bg-[#F6F2EB] text-[#665B54]'
                          }`}
                        >
                          <Star className="h-3 w-3" />
                          <span>{item.bestseller ? 'Popular' : 'Star'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bottom Action Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/8 pt-2.5">
                  {isOwner ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openEditModal(item)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#F6F2EB] px-3 text-xs font-bold text-[#17120F] hover:bg-[#EBE4D8]"
                      >
                        <Edit3 className="h-3.5 w-3.5 text-[#A05D29]" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          onRunAction(
                            {
                              action: 'update_menu_item',
                              itemId: item.id,
                              isHidden: !item.is_hidden,
                            },
                            item.is_hidden ? `Shown ${item.name}` : `Hidden ${item.name}`,
                            {
                            label: 'Undo',
                            payload: {
                              action: 'update_menu_item',
                              itemId: item.id,
                              isHidden: item.is_hidden,
                            },
                          },
                          item.id
                        )
                      }
                      aria-label={item.is_hidden ? `Show ${item.name}` : `Hide ${item.name}`}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#F6F2EB] px-3 text-xs font-bold text-[#665B54] hover:text-[#17120F]"
                    >
                      {item.is_hidden ? (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          <span>Unhide</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          <span>Hide</span>
                        </>
                      )}
                    </button>
                  </div>
                  ) : (
                    <span className="text-[11px] font-bold text-[#665B54]">Stock Toggle Only</span>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onRunAction(
                        {
                          action: 'update_menu_item',
                          itemId: item.id,
                          inStock: !item.in_stock,
                        },
                        `${item.name} marked ${!item.in_stock ? 'In Stock' : 'Sold Out'}`,
                        {
                          label: 'Undo',
                          payload: {
                            action: 'update_menu_item',
                            itemId: item.id,
                            inStock: item.in_stock,
                          },
                        },
                        item.id
                      )
                    }
                    className={`min-h-[38px] rounded-full px-4 text-xs font-extrabold text-white transition disabled:opacity-50 ${
                      item.in_stock ? 'bg-emerald-600' : 'bg-red-600'
                    }`}
                  >
                    {item.in_stock ? 'In Stock' : 'Sold Out'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Dish Modal (Owner Only) */}
      <AnimatePresence>
        {isOwner && editorState && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setEditorState(null)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          >
            <motion.form
              onSubmit={handleSaveEditor}
              initial={prefersReduced ? { opacity: 0 } : { y: 30, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { y: 24, opacity: 0 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[28px] bg-white p-5 text-[#17120F] shadow-2xl sm:rounded-[28px]"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-extrabold text-[#A05D29] uppercase">
                    {editorState.mode === 'add' ? 'New Counter Item' : 'Edit Menu Item'}
                  </p>
                  <h3 className="font-display text-2xl uppercase">
                    {editorState.mode === 'add' ? 'Add Dish to Storefront' : editorState.form.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setEditorState(null)}
                  aria-label="Close dish editor"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F6F2EB]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Photo Upload Box */}
              <div className="mt-4 flex items-center gap-3 rounded-[18px] bg-[#F6F2EB] p-3">
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-[14px] bg-white ring-1 ring-black/10">
                  {editorState.form.imageUrl ? (
                    <img
                      src={editorState.form.imageUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[#665B54]">
                      <Camera className="h-6 w-6 opacity-50" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full bg-[#17120F] px-4 text-xs font-extrabold text-[#F2B400]">
                    {uploadingPhoto ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    <span>{uploadingPhoto ? 'Uploading...' : 'Upload Dish Photo'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePhotoUpload}
                      disabled={uploadingPhoto}
                      className="hidden"
                    />
                  </label>
                  <p className="text-[11px] text-[#665B54]">
                    Compressed cleanly and pushed to customers&apos; phones.
                  </p>
                </div>
              </div>

              {photoError && (
                <p className="mt-2.5 rounded-[12px] bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                  {photoError}
                </p>
              )}

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-extrabold">Dish Name *</label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={editorState.form.name}
                    onChange={(e) =>
                      setEditorState((p) => ({ ...p, form: { ...p.form, name: e.target.value } }))
                    }
                    placeholder="e.g. Kunafa Chocolate Tub"
                    className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-bold"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-extrabold">Category</label>
                  <select
                    value={editorState.form.category}
                    onChange={(e) =>
                      setEditorState((p) => ({
                        ...p,
                        form: { ...p.form, category: e.target.value },
                      }))
                    }
                    className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3 text-xs font-bold"
                  >
                    {MENU_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-extrabold">Price (₹) *</label>
                  <input
                    type="number"
                    required
                    min={10}
                    max={25000}
                    value={editorState.form.price}
                    onChange={(e) =>
                      setEditorState((p) => ({ ...p, form: { ...p.form, price: e.target.value } }))
                    }
                    className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-extrabold"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-extrabold">Diet Type</label>
                  <div className="grid grid-cols-2 gap-1.5 rounded-[14px] bg-[#F6F2EB] p-1">
                    <button
                      type="button"
                      onClick={() =>
                        setEditorState((p) => ({ ...p, form: { ...p.form, veg: true } }))
                      }
                      className={`min-h-[36px] rounded-[10px] text-xs font-extrabold ${
                        editorState.form.veg ? 'bg-emerald-600 text-white' : 'text-[#665B54]'
                      }`}
                    >
                      Veg
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditorState((p) => ({ ...p, form: { ...p.form, veg: false } }))
                      }
                      className={`min-h-[36px] rounded-[10px] text-xs font-extrabold ${
                        !editorState.form.veg ? 'bg-red-600 text-white' : 'text-[#665B54]'
                      }`}
                    >
                      Non-Veg
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-extrabold">Tag / Badge</label>
                  <input
                    type="text"
                    maxLength={30}
                    value={editorState.form.badge}
                    onChange={(e) =>
                      setEditorState((p) => ({ ...p, form: { ...p.form, badge: e.target.value } }))
                    }
                    placeholder="Fresh Counter"
                    className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-extrabold">Short Description</label>
                  <textarea
                    rows={2}
                    maxLength={220}
                    value={editorState.form.description}
                    onChange={(e) =>
                      setEditorState((p) => ({
                        ...p,
                        form: { ...p.form, description: e.target.value },
                      }))
                    }
                    placeholder="Crispy phyllo pastry with pistachio cream and Belgian chocolate..."
                    className="w-full rounded-[14px] bg-[#F6F2EB] p-3 text-xs font-semibold"
                  />
                </div>

                <div className="flex flex-wrap gap-3 sm:col-span-2">
                  <label className="inline-flex items-center gap-2 text-xs font-bold">
                    <input
                      type="checkbox"
                      checked={editorState.form.egglessOption}
                      onChange={(e) =>
                        setEditorState((p) => ({
                          ...p,
                          form: { ...p.form, egglessOption: e.target.checked },
                        }))
                      }
                    />
                    <span>Eggless Option</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-bold">
                    <input
                      type="checkbox"
                      checked={editorState.form.bestseller}
                      onChange={(e) =>
                        setEditorState((p) => ({
                          ...p,
                          form: { ...p.form, bestseller: e.target.checked },
                        }))
                      }
                    />
                    <span>★ Mark Popular</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-bold">
                    <input
                      type="checkbox"
                      checked={editorState.form.isFeatured}
                      onChange={(e) =>
                        setEditorState((p) => ({
                          ...p,
                          form: { ...p.form, isFeatured: e.target.checked },
                        }))
                      }
                    />
                    <span>Show in Main Visual Grid</span>
                  </label>
                </div>
              </div>

              {/* Delete Confirmation inside Edit mode */}
              {editorState.mode === 'edit' && (
                <div className="mt-4 border-t border-black/10 pt-3">
                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700 hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete this item permanently</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-red-50 p-3">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-red-800">
                        <AlertTriangle className="h-4 w-4" />
                        Confirm delete? Customers won&apos;t see it.
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="rounded-full bg-white px-3 py-1 text-xs font-bold"
                        >
                          Keep
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmDelete}
                          className="rounded-full bg-red-600 px-3 py-1 text-xs font-extrabold text-white"
                        >
                          Yes, Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditorState(null)}
                  className="min-h-[46px] flex-1 rounded-full bg-[#F6F2EB] text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploadingPhoto || Boolean(savingKey)}
                  className="min-h-[46px] flex-1 rounded-full bg-[#17120F] text-xs font-extrabold text-[#F2B400] disabled:opacity-50"
                >
                  {editorState.mode === 'add' ? 'Add Dish Live' : 'Save Changes'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
