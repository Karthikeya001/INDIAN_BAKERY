/**
 * Lightweight CSV parser for syncing menu items from a published Google Sheet.
 * Expected columns: id, category, name, description, price, veg, options, image, available, bestseller
 * Falls back cleanly to local PRODUCTS if no sheet URL is set or fetch fails.
 */

function parseCsvLine(line) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

const DEFAULT_COLOUR_BY_CATEGORY = {
  'Celebration Cakes': { light: '#1F4D37', dark: '#102A1E', accent: '#FBBF24' },
  'Pastries & Jars': { light: '#961E31', dark: '#4F0B16', accent: '#FDA4AF' },
  'Rolls & Cafe Bites': { light: '#A14022', dark: '#5C200E', accent: '#FDBA74' },
  'Shakes & Coolers': { light: '#8A5A2B', dark: '#472C12', accent: '#FDE047' },
};

export async function fetchMenuWithSheetFallback(sheetCsvUrl, localProducts) {
  if (!sheetCsvUrl) {
    return { products: localProducts, source: 'local' };
  }

  try {
    const res = await fetch(sheetCsvUrl, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length < 2) return { products: localProducts, source: 'local' };

    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const localMap = new Map(localProducts.map((p) => [p.id, p]));
    const merged = [];

    for (let i = 1; i < lines.length; i++) {
      const cells = parseCsvLine(lines[i]);
      const row = {};
      headers.forEach((h, idx) => {
        row[h] = cells[idx] ?? '';
      });

      if (!row.name) continue;
      const id = row.id || row.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const existing = localMap.get(id);
      const priceNum = Number(String(row.price || '').replace(/[^\d.]/g, '')) || existing?.price || 50;
      const vegBool = row.veg ? ['true', 'yes', 'veg', '1'].includes(row.veg.toLowerCase()) : existing?.veg ?? true;
      const availBool = row.available
        ? !['false', 'no', '0', 'sold out', 'soldout'].includes(row.available.toLowerCase())
        : existing?.inStock ?? true;
      const bestBool = row.bestseller
        ? ['true', 'yes', '1'].includes(row.bestseller.toLowerCase())
        : existing?.bestseller ?? false;
      const category = row.category || existing?.category || 'Pastries & Jars';
      const parsedOptions = row.options
        ? row.options.split('|').map((s) => s.trim()).filter(Boolean)
        : null;

      merged.push({
        ...(existing || {
          slug: id,
          shortWord: row.name.split(' ')[0].toUpperCase(),
          swiggyPrice: Math.round(priceNum * 1.15),
          badge: bestBool ? 'Bestseller' : 'Fresh Counter',
          stockLabel: availBool ? 'Fresh Counter' : 'Sold Out',
          oneLine: row.description || 'Freshly prepared at Indian Bakery.',
          colourWorld: DEFAULT_COLOUR_BY_CATEGORY[category] || DEFAULT_COLOUR_BY_CATEGORY['Pastries & Jars'],
          sceneImage: row.image || '/assets/scenes/pineapple-pastry.webp',
          cutoutImage: row.image || '/assets/cutouts/pineapple-pastry.webp',
          ingredients: ['/assets/ingredients/mint-sprig.webp', '/assets/ingredients/chocolate-chunk.webp', '/assets/ingredients/hazelnut.webp'],
          ingredientList: ['Fresh bakery ingredients', 'Made daily in Mahbubnagar'],
          dietaryNote: vegBool ? '100% Veg' : 'Non-Veg kitchen prep',
          sizes: [{ id: 'std', label: 'Regular', detail: `₹${priceNum}`, delta: 0 }],
          variants: parsedOptions || (vegBool ? ['Eggless', 'Classic'] : ['Classic', 'Extra Spicy']),
          weeklyOrders: [20, 25, 24, 30, 38, 52, 60],
          monthlyOrders: [150, 180, 210, 249],
        }),
        id,
        category,
        name: row.name,
        description: row.description || existing?.description || 'Freshly prepared at Indian Bakery.',
        oneLine: row.description || existing?.oneLine || 'Freshly prepared at Indian Bakery.',
        price: priceNum,
        veg: vegBool,
        inStock: availBool,
        stockLabel: availBool ? existing?.stockLabel || 'In Stock' : 'Sold Out Today',
        bestseller: bestBool,
        variants: parsedOptions || existing?.variants || ['Classic'],
        sceneImage: row.image || existing?.sceneImage,
        cutoutImage: existing?.cutoutImage || row.image,
      });
    }

    return merged.length > 0
      ? { products: merged, source: 'sheet' }
      : { products: localProducts, source: 'local' };
  } catch {
    return { products: localProducts, source: 'local' };
  }
}
