import { CATEGORIES, FULL_MENU_DIRECTORY } from '../data/bakeryData';

export const HOME_CATEGORIES = [
  'All',
  'Celebration Cakes',
  'Pastries & Jars',
  'Pizzas & Burgers',
  'Rolls & Cafe Bites',
  'Fries, Sides & Combos',
  'Shakes & Coolers',
];

const GROUP_STYLE = {
  '½ Kg Celebration Cakes': {
    homeCategory: 'Celebration Cakes',
    fallbackCutout: '/assets/cutouts/fresh-fruit-cake.webp',
    colourWorld: { light: '#1F4D37', dark: '#102A1E', accent: '#FBBF24' },
    ingredients: ['/assets/ingredients/orange-wedge.webp', '/assets/ingredients/pineapple-cube.webp', '/assets/ingredients/mint-sprig.webp'],
    stockLabel: '½ Kg Celebration Cake',
    shortFallback: 'CAKE',
  },
  '1 Kg & Specialty Cakes': {
    homeCategory: 'Celebration Cakes',
    fallbackCutout: '/assets/cutouts/rocher-crunch-cake.webp',
    colourWorld: { light: '#5C311E', dark: '#28130A', accent: '#FBBF24' },
    ingredients: ['/assets/ingredients/chocolate-chunk.webp', '/assets/ingredients/hazelnut.webp', '/assets/ingredients/pineapple-cube.webp'],
    stockLabel: '1 Kg Signature Cake',
    shortFallback: 'GATEAU',
  },
  'Pastries & 20+ Dessert Jars': {
    homeCategory: 'Pastries & Jars',
    fallbackCutout: '/assets/cutouts/red-velvet-jar.webp',
    colourWorld: { light: '#7A1C32', dark: '#3B0A16', accent: '#FBBF24' },
    ingredients: ['/assets/ingredients/chocolate-chunk.webp', '/assets/ingredients/hazelnut.webp', '/assets/ingredients/mint-sprig.webp'],
    stockLabel: 'Chilled in Display',
    shortFallback: 'PASTRY',
  },
  '8-Inch Pizzas & Burgers': {
    homeCategory: 'Pizzas & Burgers',
    fallbackCutout: '/assets/cutouts/special-loaded-pizza.webp',
    colourWorld: { light: '#973D20', dark: '#4B1B0C', accent: '#FBBF24' },
    ingredients: ['/assets/ingredients/cherry-tomato.webp', '/assets/ingredients/mushroom.webp', '/assets/ingredients/onion-ring.webp'],
    stockLabel: 'Hot From Oven',
    shortFallback: 'OVEN',
  },
  'Rolls, Puffs, Wraps & Momos': {
    homeCategory: 'Rolls & Cafe Bites',
    fallbackCutout: '/assets/cutouts/chicken-tikka-roll.webp',
    colourWorld: { light: '#23533B', dark: '#11291D', accent: '#7FE3A8' },
    ingredients: ['/assets/ingredients/mint-sprig.webp', '/assets/ingredients/lime-wedge.webp', '/assets/ingredients/onion-ring.webp'],
    stockLabel: 'Fresh on Grill',
    shortFallback: 'BITE',
  },
  'Sides, Fries, Nuggets & Combos': {
    homeCategory: 'Fries, Sides & Combos',
    fallbackCutout: '/assets/cutouts/crispy-chicken-bites.webp',
    colourWorld: { light: '#8E431E', dark: '#471E0B', accent: '#FDE047' },
    ingredients: ['/assets/ingredients/lime-wedge.webp', '/assets/ingredients/onion-ring.webp', '/assets/ingredients/cherry-tomato.webp'],
    stockLabel: 'Crispy Counter Batch',
    shortFallback: 'CRISPY',
  },
};

function makeShortWord(name, fallback = 'BAKERY') {
  const cleaned = String(name || '')
    .replace(/indian bakers/gi, '')
    .replace(/[^a-zA-Z\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .find((w) => w.length >= 4);
  return (cleaned || fallback).toUpperCase().slice(0, 8);
}

const DEFAULT_COLOUR_BY_CAT = {
  'Celebration Cakes': { light: '#2E5B45', dark: '#122B1E', accent: '#FBBF24' },
  'Pastries & Jars': { light: '#7A2D28', dark: '#38120F', accent: '#FBBF24' },
  'Pizzas & Burgers': { light: '#973D20', dark: '#4B1B0C', accent: '#FBBF24' },
  'Rolls & Cafe Bites': { light: '#8A461C', dark: '#3F1D08', accent: '#FDE047' },
  'Fries, Sides & Combos': { light: '#8E431E', dark: '#471E0B', accent: '#FDE047' },
  'Shakes & Coolers': { light: '#4B3227', dark: '#21140E', accent: '#FDBA74' },
};

function applyProductOverride(p, ov) {
  if (!ov) return p;
  const nextImg = ov.imageUrl && ov.imageUrl.trim() ? ov.imageUrl : p.sceneImage;
  const isCustomImg = Boolean(ov.imageUrl && ov.imageUrl.trim() && ov.imageUrl !== p.fallbackSceneImage && ov.imageUrl !== p.sceneImage);
  return {
    ...p,
    name: ov.name || p.name,
    category: ov.category || p.category,
    price: ov.price !== undefined ? Number(ov.price) : p.price,
    sizes: (p.sizes || []).map((sz, idx) => {
      const ovSz = Array.isArray(ov.sizes) ? ov.sizes.find((s) => s.label === sz.label) : null;
      if (ovSz && Number.isFinite(Number(ovSz.price))) {
        return { ...sz, price: Number(ovSz.price) };
      }
      return idx === 0 && ov.price !== undefined ? { ...sz, price: Number(ov.price) } : sz;
    }),
    inStock: ov.inStock ?? p.inStock,
    bestseller: ov.bestseller ?? p.bestseller,
    sceneImage: nextImg,
    cutoutImage: isCustomImg ? nextImg : p.cutoutImage,
    stockLabel: (ov.inStock ?? p.inStock) ? p.stockLabel : 'Sold Out Today',
  };
}

export function buildAllHomeMenuProducts({
  baseProducts = [],
  menuOverrides = {},
  customMenuItems = [],
}) {
  const seenIds = new Set();

  // 1. Curated 16 signature showcase products
  const curated = baseProducts
    .filter((p) => {
      const ov = menuOverrides[p.id];
      return !(ov?.isHidden || ov?.isDeleted);
    })
    .map((p) => {
      seenIds.add(p.id);
      const ov = menuOverrides[p.id];
      const homeCategory = p.id === 'special-loaded-pizza' ? 'Pizzas & Burgers' : p.category;
      const base = {
        ...p,
        homeCategory,
        fallbackSceneImage: p.sceneImage,
        fallbackCutoutImage: p.cutoutImage || p.sceneImage,
      };
      return applyProductOverride(base, ov);
    });

  // 2. Full 56-item store directory promoted directly onto Home Screen & full-screen modal
  const promotedFullMenu = [];
  for (const group of FULL_MENU_DIRECTORY) {
    const style = GROUP_STYLE[group.group] || {
      homeCategory: 'Rolls & Cafe Bites',
      fallbackCutout: '/assets/cutouts/chicken-tikka-roll.webp',
      colourWorld: DEFAULT_COLOUR_BY_CAT['Rolls & Cafe Bites'],
      ingredients: ['/assets/ingredients/mint-sprig.webp', '/assets/ingredients/lime-wedge.webp'],
      stockLabel: 'Counter Menu',
      shortFallback: 'FRESH',
    };

    for (const item of group.items || []) {
      if (seenIds.has(item.id)) continue;
      const ov = menuOverrides[item.id];
      if (ov?.isHidden || ov?.isDeleted) continue;
      seenIds.add(item.id);

      const dedicatedScene = `/assets/scenes/${item.id}.webp`;
      const dedicatedCutout = `/assets/cutouts/${item.id}.webp`;
      const customFallbackScene =
        item.id === 'cake-rv-1kg' ? '/assets/scenes/cake-rv-half.webp' : group.thumb;
      const overrideImg =
        ov?.imageUrl && ov.imageUrl.trim() && ov.imageUrl !== group.thumb
          ? ov.imageUrl.trim()
          : '';

      const basePrice = ov?.price !== undefined ? Number(ov.price) : Number(item.price);
      const inStock = ov?.inStock ?? true;

      promotedFullMenu.push({
        id: item.id,
        slug: item.id,
        name: ov?.name || item.name,
        shortWord: makeShortWord(ov?.name || item.name, style.shortFallback),
        category: group.group,
        homeCategory: style.homeCategory,
        price: basePrice,
        swiggyPrice: null,
        badge: style.homeCategory === 'Celebration Cakes' ? 'Celebration' : 'Counter Menu',
        veg: Boolean(ov?.veg ?? item.veg),
        egglessOption: Boolean(ov?.egglessOption ?? item.veg),
        bestseller: Boolean(ov?.bestseller ?? false),
        inStock,
        stockLabel: inStock ? style.stockLabel : 'Sold Out Today',
        oneLine: ov?.description || item.note || 'Prepared fresh at Indian Bakery counter.',
        description:
          ov?.description ||
          `${item.note || 'Fresh bakery preparation'} — made to order at our Padmavathi Colony counter.`,
        colourWorld: style.colourWorld,
        sceneImage: overrideImg || dedicatedScene,
        cutoutImage: overrideImg || dedicatedCutout,
        fallbackSceneImage: customFallbackScene,
        fallbackCutoutImage: style.fallbackCutout,
        ingredients: style.ingredients,
        ingredientList: [
          item.note || 'Fresh counter ingredients',
          item.veg ? '100% Vegetarian recipe' : 'Prepared fresh in dedicated grill section',
          'Made daily in Padmavathi Colony',
          'Direct bakery store pricing',
        ],
        dietaryNote: item.veg
          ? '100% Vegetarian · Available in Eggless & Classic styles.'
          : 'Prepared fresh hot at our Padmavathi Colony counter.',
        sizes: [
          {
            id: 'std',
            label: 'Counter Standard',
            detail: `₹${basePrice}`,
            price: basePrice,
          },
        ],
        variants: item.veg ? ['Eggless', 'Classic'] : ['Classic'],
        weeklyOrders: [18, 22, 20, 26, 31, 44, 48],
        monthlyOrders: [110, 130, 155, 180],
      });
    }
  }

  // 3. Owner-added dynamic items from Supabase menu_items
  const mappedCustom = (customMenuItems || [])
    .filter((c) => c.isFeatured !== false && !seenIds.has(c.id))
    .map((c) => {
      seenIds.add(c.id);
      const cat = CATEGORIES.includes(c.category) ? c.category : 'Pastries & Jars';
      const col = DEFAULT_COLOUR_BY_CAT[cat] || DEFAULT_COLOUR_BY_CAT['Pastries & Jars'];
      const img = c.imageUrl || '/assets/scenes/chicken-tikka-roll.webp';
      return {
        id: c.id,
        slug: c.id,
        name: c.name,
        shortWord: makeShortWord(c.name, 'FRESH'),
        category: cat,
        homeCategory: cat,
        price: Number(c.price),
        swiggyPrice: null,
        badge: c.badge || 'Fresh Counter',
        veg: Boolean(c.veg),
        egglessOption: Boolean(c.egglessOption),
        bestseller: Boolean(c.bestseller),
        inStock: c.inStock !== false,
        stockLabel: c.inStock !== false ? 'Fresh at Counter' : 'Sold Out Today',
        oneLine: c.description || 'Prepared fresh daily at Indian Bakery counter.',
        description: c.description || 'Prepared fresh daily at Indian Bakery counter.',
        colourWorld: col,
        sceneImage: img,
        cutoutImage: img,
        fallbackSceneImage: '/assets/scenes/chicken-tikka-roll.webp',
        fallbackCutoutImage: '/assets/cutouts/chicken-tikka-roll.webp',
        ingredients: [],
        ingredientList: ['Freshly prepared at Indian Bakery counter'],
        dietaryNote: c.egglessOption ? 'Eggless preparation available.' : 'Counter fresh batch.',
        sizes: [{ id: 'std', label: 'Regular', detail: `₹${c.price}`, price: Number(c.price) }],
        variants: c.veg ? (c.egglessOption ? ['Eggless', 'Classic'] : ['Classic']) : ['Classic'],
        weeklyOrders: [15, 19, 22, 25, 30, 38, 42],
        monthlyOrders: [95, 115, 130, 150],
      };
    });

  return [...curated, ...promotedFullMenu, ...mappedCustom];
}
