/**
 * Reconciles saved browser cart items against live server catalog pricing, names & stock.
 * Drops deleted/hidden/unknown items and updates stale unit prices cleanly.
 */
export function reconcileSavedCart(cart = [], menuProducts = [], menuOverrides = {}, customMenuItems = []) {
  if (!Array.isArray(cart) || cart.length === 0) {
    return { nextCart: cart || [], changed: false, removedNames: [], repricedNames: [] };
  }

  const productById = new Map();
  for (const p of menuProducts || []) {
    if (p?.id) productById.set(p.id, p);
  }
  for (const c of customMenuItems || []) {
    if (c?.id && !productById.has(c.id)) {
      productById.set(c.id, c);
    }
  }

  let changed = false;
  const nextCart = [];
  const removedNames = [];
  const repricedNames = [];

  for (const item of cart) {
    if (!item || typeof item.id !== 'string') {
      changed = true;
      continue;
    }
    const ov = menuOverrides?.[item.id];
    if (ov?.isDeleted || ov?.isHidden) {
      changed = true;
      removedNames.push(item.name || item.id);
      continue;
    }

    const live = productById.get(item.id);
    if (!live) {
      if (ov && !ov.isDeleted && !ov.isHidden) {
        const nextPrice = Number(ov.price ?? item.unitPrice);
        const inStock = ov.inStock !== false;
        if (!inStock) {
          changed = true;
          removedNames.push(ov.name || item.name);
          continue;
        }
        const nextName = ov.name || item.name;
        if (nextPrice !== item.unitPrice || nextName !== item.name) {
          changed = true;
          if (nextPrice !== item.unitPrice) repricedNames.push(nextName);
          nextCart.push({ ...item, name: nextName, price: nextPrice, unitPrice: nextPrice });
          continue;
        }
        nextCart.push(item);
        continue;
      }
      // Item no longer exists in live catalog -> remove stale entry
      changed = true;
      removedNames.push(item.name || item.id);
      continue;
    }

    if (live.inStock === false) {
      changed = true;
      removedNames.push(live.name || item.name);
      continue;
    }

    let nextUnitPrice = Number(live.price ?? item.unitPrice);
    if (Array.isArray(live.sizes) && live.sizes.length > 0) {
      const matchedSize = live.sizes.find((s) => s.label === item.selectedSize) || live.sizes[0];
      if (Number.isFinite(Number(matchedSize?.price))) {
        nextUnitPrice = Number(matchedSize.price);
      }
    }

    const nextName = live.name || item.name;
    const nextImg = live.sceneImage || live.imageUrl || item.sceneImage;

    if (
      nextUnitPrice !== item.unitPrice ||
      nextUnitPrice !== item.price ||
      nextName !== item.name ||
      nextImg !== item.sceneImage
    ) {
      changed = true;
      if (nextUnitPrice !== item.unitPrice) repricedNames.push(nextName);
      nextCart.push({
        ...item,
        name: nextName,
        price: nextUnitPrice,
        unitPrice: nextUnitPrice,
        sceneImage: nextImg,
      });
    } else {
      nextCart.push(item);
    }
  }

  return { nextCart, changed, removedNames, repricedNames };
}
