import { FULL_MENU_DIRECTORY, PRODUCTS, REAL_COMBOS } from '../src/data/bakeryData.js';

export const CUSTOM_CAKE_WEIGHTS = [
  { id: 'half', label: '½ Kg', est: 450 },
  { id: 'one', label: '1 Kg', est: 700 },
  { id: 'onehalf', label: '1.5 Kg', est: 1050 },
  { id: 'two', label: '2 Kg+ Tier', est: 1450 },
];

export function buildCanonicalCatalog() {
  const byId = new Map();

  for (const p of PRODUCTS) {
    byId.set(p.id, {
      id: p.id,
      name: p.name,
      category: p.category,
      group_name: p.category,
      description: p.oneLine || p.description || '',
      badge: p.badge || 'Counter Special',
      image_url: p.sceneImage || '',
      price: p.price,
      swiggy_price: p.swiggyPrice || null,
      veg: Boolean(p.veg),
      eggless_option: Boolean(p.egglessOption),
      bestseller: Boolean(p.bestseller),
      in_stock: Boolean(p.inStock),
      is_featured: true,
      is_hidden: false,
      is_deleted: false,
      is_custom: false,
      sizes: p.sizes || [{ id: 'std', label: 'Regular', delta: 0 }],
      variants: p.variants || ['Classic'],
    });
  }

  for (const c of REAL_COMBOS) {
    byId.set(c.id, {
      id: c.id,
      name: c.name,
      category: 'Combos',
      group_name: 'Meal Combos',
      description: c.includes || '',
      badge: c.tag || 'Combo',
      image_url: c.image || '',
      price: c.price,
      swiggy_price: null,
      veg: Boolean(c.veg),
      eggless_option: false,
      bestseller: true,
      in_stock: true,
      is_featured: false,
      is_hidden: false,
      is_deleted: false,
      is_custom: false,
      sizes: [{ id: 'combo', label: 'Combo Pack', delta: 0 }],
      variants: ['Counter Special'],
    });
  }

  for (const group of FULL_MENU_DIRECTORY) {
    for (const item of group.items) {
      if (!byId.has(item.id)) {
        byId.set(item.id, {
          id: item.id,
          name: item.name,
          category: group.group,
          group_name: group.group,
          description: item.note || '',
          badge: 'Counter Menu',
          image_url: group.thumb || '',
          price: item.price,
          swiggy_price: null,
          veg: Boolean(item.veg),
          eggless_option: Boolean(item.veg),
          bestseller: false,
          in_stock: true,
          is_featured: false,
          is_hidden: false,
          is_deleted: false,
          is_custom: false,
          sizes: [{ id: 'std', label: 'Counter Standard', delta: 0 }],
          variants: item.veg ? ['Eggless', 'Classic'] : ['Classic'],
        });
      }
    }
  }

  return byId;
}

export const CANONICAL_CATALOG = buildCanonicalCatalog();

export async function getLiveMenuMap(sb) {
  const merged = new Map();
  for (const [id, item] of CANONICAL_CATALOG.entries()) {
    merged.set(id, { ...item });
  }

  if (!sb) return merged;

  const { data: rows, error } = await sb.from('menu_items').select('*');
  if (error) return merged;

  if (!rows || rows.length === 0) {
    // Seed canonical catalog cleanly on first DB hit
    const seedRows = Array.from(CANONICAL_CATALOG.values()).map((it) => ({
      id: it.id,
      name: it.name,
      category: it.category,
      group_name: it.group_name,
      price: it.price,
      swiggy_price: it.swiggy_price,
      veg: it.veg,
      eggless_option: it.eggless_option,
      bestseller: it.bestseller,
      in_stock: it.in_stock,
      is_featured: it.is_featured,
    }));
    await sb.from('menu_items').upsert(seedRows, { onConflict: 'id' });
    return merged;
  }

  for (const row of rows) {
    const isKnown = CANONICAL_CATALOG.has(row.id);
    const base = merged.get(row.id) || {
      id: row.id,
      sizes: [{ id: 'std', label: 'Regular', delta: 0 }],
      variants: row.veg ? ['Eggless', 'Classic'] : ['Classic'],
      is_custom: !isKnown,
    };
    merged.set(row.id, {
      ...base,
      name: row.name,
      category: row.category,
      group_name: row.group_name || row.category,
      description: row.description ?? base.description ?? '',
      badge: row.badge || base.badge || 'Fresh Counter',
      image_url: row.image_url || base.image_url || '',
      price: Number(row.price),
      swiggy_price: row.swiggy_price ? Number(row.swiggy_price) : null,
      veg: Boolean(row.veg),
      eggless_option: Boolean(row.eggless_option),
      bestseller: Boolean(row.bestseller),
      in_stock: Boolean(row.in_stock),
      is_featured: Boolean(row.is_featured),
      is_hidden: Boolean(row.is_hidden),
      is_deleted: Boolean(row.is_deleted),
      is_custom: !isKnown,
    });
  }

  // Also merge active scheduled combo offers into checkout catalog so dynamic combos are orderable server-side
  try {
    const { data: comboOffers } = await sb
      .from('offers')
      .select('*')
      .eq('kind', 'combo')
      .eq('active', true);

    if (Array.isArray(comboOffers)) {
      const nowMs = Date.now();
      for (const off of comboOffers) {
        const startsOk = !off.starts_at || new Date(off.starts_at).getTime() <= nowMs;
        const endsOk = !off.ends_at || new Date(off.ends_at).getTime() >= nowMs;
        if (!startsOk || !endsOk) continue;
        if (!Number.isInteger(Number(off.price)) || Number(off.price) < 10) continue;
        merged.set(off.id, {
          id: off.id,
          name: off.title,
          category: 'Combos',
          group_name: 'Meal Combos',
          description: off.subtitle || '',
          badge: off.badge_text || 'Offer',
          image_url: off.image_url || '',
          price: Number(off.price),
          veg: Boolean(off.veg),
          eggless_option: false,
          bestseller: true,
          in_stock: true,
          is_featured: false,
          is_hidden: false,
          is_deleted: false,
          is_custom: true,
          sizes: [{ id: 'combo', label: 'Combo Pack', delta: 0 }],
          variants: ['Counter Special'],
        });
      }
    }
  } catch {
    // Ignore if offers table hasn't been created yet
  }

  return merged;
}

export function resolveServerCartItems(rawItems, liveMenuMap) {
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 20) {
    return { error: 'Cart must contain between 1 and 20 items.' };
  }

  const verifiedItems = [];
  let subtotal = 0;
  let hasEggless = false;

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') {
      return { error: 'Malformed cart item.' };
    }
    const id = String(raw.id || '').slice(0, 80);
    const qty = Number(raw.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 25) {
      return { error: `Invalid quantity for item ${id || 'unknown'}.` };
    }

    const catalogItem = liveMenuMap.get(id);
    if (!catalogItem || catalogItem.is_deleted) {
      return { error: `Menu item "${id}" does not exist.` };
    }
    if (!catalogItem.in_stock || catalogItem.is_hidden) {
      return { error: `"${catalogItem.name}" is currently unavailable or Sold Out.` };
    }

    const sizeLabel = String(raw.selectedSize || '').slice(0, 50);
    const matchedSize =
      catalogItem.sizes.find((s) => s.label === sizeLabel) || catalogItem.sizes[0];

    const allowedVariants = Array.isArray(catalogItem.variants) && catalogItem.variants.length > 0
      ? catalogItem.variants
      : ['Classic'];
    const rawVariant = String(raw.selectedVariant || '').trim().slice(0, 50);
    const variant =
      allowedVariants.find((v) => v.toLowerCase() === rawVariant.toLowerCase()) ||
      allowedVariants[0];

    const note = String(raw.personalNote || '').trim().slice(0, 120);
    if (/eggless/i.test(variant) || /eggless/i.test(note) || /eggless/i.test(catalogItem.name)) {
      hasEggless = true;
    }

    const unitPrice = Math.max(10, catalogItem.price + Number(matchedSize?.delta || 0));
    const lineTotal = unitPrice * qty;
    subtotal += lineTotal;

    verifiedItems.push({
      id: catalogItem.id,
      name: catalogItem.name,
      qty,
      unitPrice,
      lineTotal,
      veg: catalogItem.veg,
      selectedSize: matchedSize?.label || 'Regular',
      selectedVariant: variant,
      personalNote: note,
    });
  }

  return { verifiedItems, subtotal, hasEggless };
}
