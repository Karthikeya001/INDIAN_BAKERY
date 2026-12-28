import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, useScroll } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  Clock,
  Copy,
  DoorOpen,
  ExternalLink,
  Flame,
  Home,
  LayoutGrid,
  MapPin,
  PackageCheck,
  Palette,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { CATEGORIES, PRODUCTS, REAL_COMBOS, STORE_INFO } from './data/bakeryData';
import { TELUGU_CATEGORIES, TELUGU_DISHES, TELUGU_UI } from './data/teluguMenu';
import { detectInAppBrowserName } from './utils/browserEnv';
import { loadPendingOrderAttempt } from './utils/checkoutStorage';
import { EASE_OUT, PRESS_TAP } from './utils/motion';
import { getStoreOpenStatus } from './utils/hours';
import { reconcileSavedCart } from './utils/cartSync';
import { fetchMenuWithSheetFallback } from './utils/sheetMenu';
import { resolveStoreMeta } from './utils/storeDisplay';
import LoadingSkeleton from './components/LoadingSkeleton';
import EntranceDoors from './components/EntranceDoors';
import {
  CinematicWelcomeBanner,
  KitchenAndEveningSection,
} from './components/CinematicStorySections';
import HeroStage from './components/HeroStage';
import ProductDetailModal from './components/ProductDetailModal';
import BundleBuilderModal from './components/BundleBuilderModal';
import OrderStatusModal from './components/OrderStatusModal';
import CustomMenuModal from './components/CustomMenuModal';
import RollingNumber from './components/RollingNumber';
import VegMark from './components/VegMark';
import GoogleOneTap from './components/GoogleOneTap';
import SignInGateModal from './components/SignInGateModal';
import AdminDashboard from './components/AdminDashboard';
import TokenDisplayBoard from './components/TokenDisplayBoard';
import PostOrderExperienceModal from './components/PostOrderExperienceModal';

const THEMES = [
  { id: 'bakers', label: 'Indian Bakers' },
  { id: 'signature', label: 'Signature' },
  { id: 'cafe', label: 'Soft Café' },
  { id: 'luxury', label: 'Dark Luxury' },
];

const DEFAULT_COLOUR_BY_CAT = {
  'Celebration Cakes': { light: '#1F4D37', dark: '#102A1E', accent: '#FBBF24' },
  'Pastries & Jars': { light: '#961E31', dark: '#4F0B16', accent: '#FDA4AF' },
  'Rolls & Cafe Bites': { light: '#A14022', dark: '#5C200E', accent: '#FDBA74' },
  'Shakes & Coolers': { light: '#8A5A2B', dark: '#472C12', accent: '#FDE047' },
};

const SPOTLIGHT_IDS = [
  'chicken-tikka-roll',
  'fresh-fruit-cake',
  'pineapple-pastry',
  'dark-choco-shake',
];

const CART_STORAGE_KEY = 'indian_bakery_cart_v1';
const INTRO_SESSION_KEY = 'ib_door_intro_seen_v1';

export default function App() {
  const prefersReduced = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState('bakers');

  const [isAdminRoute, setIsAdminRoute] = useState(
    () => typeof window !== 'undefined' && window.location.pathname === '/admin'
  );
  const [isTokenRoute, setIsTokenRoute] = useState(
    () => typeof window !== 'undefined' && window.location.pathname === '/token'
  );
  const [lang, setLang] = useState('en');
  const [storePushMeta, setStorePushMeta] = useState({ configured: false, publicKey: '' });
  const [tableQrCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    const t = new URLSearchParams(window.location.search).get('table') || '';
    return /^[a-zA-Z0-9-]{1,10}$/.test(t) ? t : '';
  });
  const [tableSig] = useState(() => {
    if (typeof window === 'undefined') return '';
    const s = new URLSearchParams(window.location.search).get('sig') || '';
    return /^[A-Za-z0-9_-]{16,128}$/.test(s) ? s : '';
  });

  const savedView = useMemo(() => {
    try {
      if (typeof window === 'undefined') return '';
      return sessionStorage.getItem('ib_active_ui_view') || '';
    } catch {
      return '';
    }
  }, []);

  // Skip the door intro on refresh ONLY when resuming an active ordering/modal flow (or /admin, /token);
  // even when scanning a Table QR, show the full website start + Table Confirmation popup cleanly.
  const [showEntrance, setShowEntrance] = useState(() => {
    if (typeof window === 'undefined') return true;
    const isAd = window.location.pathname === '/admin' || window.location.pathname === '/token';
    const resumingModal = Boolean(
      loadPendingOrderAttempt('tray') ||
        loadPendingOrderAttempt('custom_cake') ||
        ['tray', 'full_menu', 'custom_cake', 'orders', 'past_orders', 'loyalty'].includes(savedView)
    );
    return !isAd && !resumingModal;
  });
  const [tableConfirmOpen, setTableConfirmOpen] = useState(() => Boolean(tableQrCode));
  const navScrollLockUntilRef = useRef(0);

  const [baseProducts, setBaseProducts] = useState(PRODUCTS);
  const [menuOverrides, setMenuOverrides] = useState({});
  const [customMenuItems, setCustomMenuItems] = useState([]);
  const [activeOffers, setActiveOffers] = useState({ banners: [], combos: [] });
  const [realOrderCounts, setRealOrderCounts] = useState({});
  const [storeSettings, setStoreSettings] = useState({
    shopName: STORE_INFO.name,
    shopTagline: STORE_INFO.tagline,
    heroHeadline: STORE_INFO.heroHeadline,
    shopAddress: STORE_INFO.address,
    shortAddress: STORE_INFO.shortAddress,
    hoursCounter: STORE_INFO.hoursCounter,
    hoursDelivery: STORE_INFO.hoursDelivery,
    whatsappNumber: STORE_INFO.whatsappNumber,
    phoneDisplay: STORE_INFO.phoneDisplay,
    shopLat: STORE_INFO.shopLat,
    shopLng: STORE_INFO.shopLng,
    codRadiusKm: STORE_INFO.codRadiusKm,
    prepayRadiusKm: STORE_INFO.prepayRadiusKm,
    upiId: '',
    upiName: 'INDIAN BAKERY',
    fssaiNumber: STORE_INFO.fssaiNumber,
    manualOpenOverride: 'auto',
    deliveryEnabled: true,
    customCakeAdvancePct: 50,
  });
  const storeMeta = useMemo(() => resolveStoreMeta(storeSettings), [storeSettings]);
  const [menuSource, setMenuSource] = useState('local');
  const [storeStatus, setStoreStatus] = useState(() => getStoreOpenStatus());
  const [liveStoreChecked, setLiveStoreChecked] = useState(false);

  const [activeCategory, setActiveCategory] = useState('All');
  const [dietFilter, setDietFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeHeroIdx, setActiveHeroIdx] = useState(0);
  const [activeNav, setActiveNav] = useState('home');

  const [selectedProduct, setSelectedProduct] = useState(null);
  const [bundleOpen, setBundleOpen] = useState(
    () => Boolean(loadPendingOrderAttempt('tray')) || savedView === 'tray'
  );
  const [orderModalOpen, setOrderModalOpen] = useState(
    () => savedView === 'orders' || savedView === 'past_orders'
  );
  const [orderModalTab, setOrderModalTab] = useState(() =>
    savedView === 'past_orders' ? 'past' : 'current'
  );
  const [vipFlow, setVipFlow] = useState(() =>
    savedView === 'loyalty' ? { order: null, waUrl: '', initialStep: 'loyalty' } : null
  );
  const [fullMenuOpen, setFullMenuOpen] = useState(
    () =>
      Boolean(loadPendingOrderAttempt('custom_cake')) ||
      savedView === 'full_menu' ||
      savedView === 'custom_cake'
  );
  const [fullMenuInitialTab, setFullMenuInitialTab] = useState(() =>
    savedView === 'custom_cake' || Boolean(loadPendingOrderAttempt('custom_cake')) ? 'custom' : 'menu'
  );
  const [copiedInAppUrl, setCopiedInAppUrl] = useState(false);
  const inAppBrowserName = useMemo(() => detectInAppBrowserName(), []);

  const [cart, setCart] = useState(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .slice(0, 20)
        .filter(
          (item) =>
            item &&
            typeof item.id === 'string' &&
            typeof item.name === 'string' &&
            Number.isFinite(item.unitPrice) &&
            item.unitPrice >= 0 &&
            Number.isInteger(item.qty) &&
            item.qty > 0
        )
        .map((item) => ({ ...item, qty: Math.min(50, item.qty) }));
    } catch {
      return [];
    }
  });

  const [lastAdded, setLastAdded] = useState(null);
  const [justAddedId, setJustAddedId] = useState(null);
  const [addedToast, setAddedToast] = useState(null);
  const [orderSummary, setOrderSummary] = useState(null);
  const [flyingItem, setFlyingItem] = useState(null);
  const [user, setUser] = useState(null);
  const [authMeta, setAuthMeta] = useState({ authConfigured: true, ownerConfigured: true });
  const [signInGateOpen, setSignInGateOpen] = useState(false);
  const [introCooldown, setIntroCooldown] = useState(false);
  const [entranceSeq, setEntranceSeq] = useState(0);

  useEffect(() => {
    try {
      let next = '';
      if (vipFlow?.initialStep === 'loyalty') next = 'loyalty';
      else if (bundleOpen) next = 'tray';
      else if (fullMenuOpen) next = fullMenuInitialTab === 'custom' ? 'custom_cake' : 'full_menu';
      else if (orderModalOpen) next = orderModalTab === 'past' ? 'past_orders' : 'orders';
      sessionStorage.setItem('ib_active_ui_view', next);
    } catch {
      // ignore storage failure
    }
  }, [bundleOpen, fullMenuOpen, fullMenuInitialTab, orderModalOpen, orderModalTab, vipFlow]);

  const trackEvent = useCallback((eventType, productId = '') => {
    fetch('/api/store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType,
        productId: String(productId || '').slice(0, 80),
        tableCode: tableQrCode || '',
      }),
    }).catch(() => {});
  }, [tableQrCode]);

  const pageViewedRef = useRef(false);
  useEffect(() => {
    if (isAdminRoute || pageViewedRef.current) return;
    pageViewedRef.current = true;
    trackEvent('page_view');
  }, [isAdminRoute, trackEvent]);

  const handleGateSignedIn = useCallback((verifiedUser) => {
    setUser(verifiedUser);
    setSignInGateOpen(false);
  }, []);

  // Restore server-verified HttpOnly session on load (never trusts localStorage)
  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : { user: null }))
      .then((data) => {
        if (typeof data?.authConfigured === 'boolean' || typeof data?.ownerConfigured === 'boolean') {
          setAuthMeta({
            authConfigured: data.authConfigured !== false,
            ownerConfigured: data.ownerConfigured !== false,
          });
        }
        if (data?.user) setUser(data.user);
      })
      .catch(() => {
        // Ignore offline/local static preview where /api/auth/me isn't running
      });
  }, []);

  const storeSettingsRef = useRef(storeSettings);
  useEffect(() => {
    storeSettingsRef.current = storeSettings;
  }, [storeSettings]);

  const refreshLiveStore = useCallback(() => {
    fetch('/api/store', { cache: 'no-store' })
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        const isJson = ct.includes('application/json');
        const data = isJson ? await res.json().catch(() => null) : null;
        if (!res.ok) {
          // 503 or explicit DB outage must pause ordering (never fall back to open/defaults)
          if (res.status >= 500 || data?.dbUnavailable) {
            setStoreStatus({
              isOpen: false,
              isDeliveryOpen: false,
              orderingPaused: true,
              dbUnavailable: true,
              counterOffline: false,
              pauseReason: 'db_unavailable',
              shortStatus: 'Ordering Paused',
              statusText:
                data?.error ||
                `Ordering temporarily paused. Call ${resolveStoreMeta(storeSettingsRef.current).phoneDisplay}.`,
            });
          }
          return null;
        }
        return data;
      })
      .then((data) => {
        setLiveStoreChecked(true);
        if (!data) return;
        if (data.settings) setStoreSettings(data.settings);
        if (data.pushMeta) setStorePushMeta(data.pushMeta);
        if (data.status) {
          const fallback = getStoreOpenStatus(new Date(), data.settings || storeSettingsRef.current);
          setStoreStatus({
            ...fallback,
            isOpen: Boolean(data.status.isOpen),
            isDeliveryOpen: Boolean(data.status.isDeliveryOpen),
            orderingPaused: Boolean(data.status.orderingPaused),
            dbUnavailable: Boolean(data.status.dbUnavailable),
            counterOffline: Boolean(data.status.counterOffline),
            pauseReason: data.status.pauseReason || '',
            manualOverride: data.status.manualOverride || fallback.manualOverride,
            shortStatus: data.status.shortStatus || fallback.shortStatus,
            statusText: data.status.statusText || fallback.statusText,
          });
        }
        if (data.menuOverrides) setMenuOverrides(data.menuOverrides);
        if (Array.isArray(data.customMenuItems)) setCustomMenuItems(data.customMenuItems);
        if (data.activeOffers) setActiveOffers(data.activeOffers);
        if (data.realOrderCounts) setRealOrderCounts(data.realOrderCounts);
      })
      .catch(() => {
        setLiveStoreChecked(true);
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setStoreStatus((prev) => ({
            ...prev,
            isOpen: false,
            isDeliveryOpen: false,
            orderingPaused: true,
            pauseReason: 'offline',
            shortStatus: 'You Are Offline',
            statusText: 'Connection lost. Reconnect to place an order.',
          }));
        }
      });
  }, []);

  useEffect(() => {
    const onPop = () => {
      setIsAdminRoute(window.location.pathname === '/admin');
      setIsTokenRoute(window.location.pathname === '/token');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    let active = true;
    const minTimer = new Promise((r) => setTimeout(r, 400));
    const sheetUrl = import.meta.env.VITE_MENU_SHEET_URL || STORE_INFO.sheetCsvUrl;
    const sheetFetch = fetchMenuWithSheetFallback(sheetUrl, PRODUCTS);
    Promise.all([minTimer, sheetFetch]).then(([, result]) => {
      if (!active) return;
      setBaseProducts(result.products);
      setMenuSource(result.source);
      setLoading(false);
    });
    refreshLiveStore();
    const storePollId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshLiveStore();
      }
    }, 30000);
    const onStoreFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshLiveStore();
      }
    };
    document.addEventListener('visibilitychange', onStoreFocus);
    return () => {
      active = false;
      clearInterval(storePollId);
      document.removeEventListener('visibilitychange', onStoreFocus);
    };
  }, [refreshLiveStore]);

  // Log Table QR scan while keeping customer at the full start of the website + Table Confirm popup
  useEffect(() => {
    if (!tableQrCode) return;
    fetch('/api/store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType: 'table_qr_scan', tableCode: tableQrCode }),
    }).catch(() => {});
  }, [tableQrCode]);

  const menuProducts = useMemo(() => {
    const mappedBase = baseProducts
      .filter((p) => {
        const ov = menuOverrides[p.id];
        return !(ov?.isHidden || ov?.isDeleted);
      })
      .map((p) => {
        const ov = menuOverrides[p.id];
        if (!ov) return p;
        const nextImg = ov.imageUrl && ov.imageUrl.trim() ? ov.imageUrl : p.sceneImage;
        return {
          ...p,
          name: ov.name || p.name,
          category: CATEGORIES.includes(ov.category) ? ov.category : p.category,
          oneLine: ov.description || p.oneLine,
          description: ov.description || p.description,
          badge: ov.badge || p.badge,
          veg: ov.veg !== undefined ? Boolean(ov.veg) : p.veg,
          egglessOption: ov.egglessOption !== undefined ? Boolean(ov.egglessOption) : p.egglessOption,
          price: ov.price ?? p.price,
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
          stockLabel: (ov.inStock ?? p.inStock) ? p.stockLabel : 'Sold Out Today',
        };
      });

    const mappedCustom = (customMenuItems || [])
      .filter((c) => c.isFeatured !== false)
      .map((c) => {
        const cat = CATEGORIES.includes(c.category) ? c.category : 'Pastries & Jars';
        const col = DEFAULT_COLOUR_BY_CAT[cat] || DEFAULT_COLOUR_BY_CAT['Pastries & Jars'];
        const img = c.imageUrl || '/assets/scenes/chicken-tikka-roll.webp';
        return {
          id: c.id,
          slug: c.id,
          name: c.name,
          shortWord: c.name.split(' ')[0].toUpperCase().slice(0, 8),
          category: cat,
          price: c.price,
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
          ingredients: [],
          ingredientList: ['Freshly prepared at Indian Bakery counter'],
          dietaryNote: c.egglessOption ? 'Eggless preparation available.' : 'Counter fresh batch.',
          sizes: [{ id: 'std', label: 'Regular', detail: `₹${c.price}`, price: Number(c.price) }],
          variants: c.veg ? (c.egglessOption ? ['Eggless', 'Classic'] : ['Classic']) : ['Classic'],
        };
      });

    return [...mappedBase, ...mappedCustom];
  }, [baseProducts, menuOverrides, customMenuItems]);

  useEffect(() => {
    const interval = setInterval(() => {
      setStoreStatus((prev) => {
        if (prev?.dbUnavailable || prev?.orderingPaused) {
          return prev;
        }
        const nextClock = getStoreOpenStatus(new Date(), storeSettingsRef.current);
        return {
          ...prev,
          ...nextClock,
        };
      });
    }, 60000);
    const livePoll = setInterval(() => {
      if (!isAdminRoute && document.visibilityState === 'visible') {
        refreshLiveStore();
      }
    }, 30000);
    const onFocusOrVisible = () => {
      if (!isAdminRoute && document.visibilityState === 'visible') {
        refreshLiveStore();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      clearInterval(interval);
      clearInterval(livePoll);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [isAdminRoute, refreshLiveStore]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota issues
    }
  }, [cart]);

  // Rule 5: Refresh saved cart prices/names/stock whenever live catalog updates
  useEffect(() => {
    if (Object.keys(menuOverrides).length === 0 && customMenuItems.length === 0) return;
    setCart((prev) => {
      const { nextCart, changed } = reconcileSavedCart(
        prev,
        menuProducts,
        menuOverrides,
        customMenuItems
      );
      return changed ? nextCart : prev;
    });
  }, [menuProducts, menuOverrides, customMenuItems]);

  useEffect(() => {
    const onScroll = () => {
      if (Date.now() < navScrollLockUntilRef.current) return;
      const combosEl = document.getElementById('real-combos');
      const menuEl = document.getElementById('browse-menu');
      const y = window.scrollY + 180;
      if (combosEl && y >= combosEl.offsetTop) {
        setActiveNav('combos');
      } else if (menuEl && y >= menuEl.offsetTop) {
        setActiveNav('menu');
      } else {
        setActiveNav('home');
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (theme === 'signature') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, [theme]);

  useEffect(() => {
    const isLocked =
      (showEntrance && !prefersReduced) ||
      introCooldown ||
      Boolean(tableQrCode && tableConfirmOpen) ||
      Boolean(selectedProduct) ||
      bundleOpen ||
      orderModalOpen ||
      fullMenuOpen ||
      signInGateOpen;
    if (!isLocked) return;

    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
    };
  }, [
    showEntrance,
    introCooldown,
    tableQrCode,
    tableConfirmOpen,
    prefersReduced,
    selectedProduct,
    bundleOpen,
    orderModalOpen,
    fullMenuOpen,
    signInGateOpen,
  ]);

  useEffect(() => {
    if (!introCooldown) return;
    window.scrollTo({ top: 0, behavior: 'auto' });
    const swallowScroll = (e) => {
      e.preventDefault();
    };
    window.addEventListener('wheel', swallowScroll, { passive: false });
    window.addEventListener('touchmove', swallowScroll, { passive: false });
    const timer = setTimeout(() => {
      window.scrollTo({ top: 0, behavior: 'auto' });
      setIntroCooldown(false);
    }, 550);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('wheel', swallowScroll);
      window.removeEventListener('touchmove', swallowScroll);
    };
  }, [introCooldown]);

  const handleCompleteEntrance = useCallback(() => {
    setShowEntrance(false);
    setIntroCooldown(true);
    setEntranceSeq((s) => s + 1);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleOpenEntrance = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setShowEntrance(true);
  }, []);

  const spotlightProducts = useMemo(() => {
    const picks = SPOTLIGHT_IDS.map((id) => menuProducts.find((p) => p.id === id)).filter(Boolean);
    return picks.length > 0 ? picks : menuProducts.slice(0, 4);
  }, [menuProducts]);

  const filteredProducts = useMemo(() => {
    return menuProducts.filter((p) => {
      const catOk = activeCategory === 'All' || p.category === activeCategory;
      const dietOk = dietFilter === 'all' || (dietFilter === 'veg' ? p.veg : !p.veg);
      const q = searchQuery.trim().toLowerCase();
      const searchOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.oneLine.toLowerCase().includes(q);
      return catOk && dietOk && searchOk;
    });
  }, [menuProducts, activeCategory, dietFilter, searchQuery]);

  const totalTrayCount = cart.reduce((sum, i) => sum + i.qty, 0);
  const totalTrayAmount = cart.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);

  const handleAddToCart = (itemPayload, sourceRect = null) => {
    const cartKey = `${itemPayload.id}-${itemPayload.selectedSize}-${itemPayload.selectedVariant}`;
    trackEvent('add_to_tray', itemPayload.id);

    if (sourceRect && !prefersReduced) {
      setFlyingItem({
        image: itemPayload.sceneImage,
        startX: sourceRect.left + sourceRect.width / 2,
        startY: sourceRect.top + sourceRect.height / 2,
        key: Date.now(),
      });
      setTimeout(() => setFlyingItem(null), 900);
    }

    setCart((prev) => {
      const existing = prev.find((c) => c.cartKey === cartKey);
      if (existing) {
        return prev.map((c) => (c.cartKey === cartKey ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { ...itemPayload, cartKey, qty: 1 }];
    });

    setLastAdded({
      ...itemPayload,
      addedAt: Date.now(),
    });

    setJustAddedId(itemPayload.id);
    setAddedToast({
      name: itemPayload.name,
      price: itemPayload.unitPrice,
      image: itemPayload.sceneImage,
      key: Date.now(),
    });
    setTimeout(() => {
      setJustAddedId((curr) => (curr === itemPayload.id ? null : curr));
    }, 1000);
    setTimeout(() => {
      setAddedToast((curr) => (curr && Date.now() - curr.key >= 2900 ? null : curr));
    }, 3100);
  };

  const handleAddCombo = (combo, e) => {
    if (combo?.inStock === false) return;
    const rect = e?.currentTarget?.getBoundingClientRect();
    handleAddToCart(
      {
        id: combo.id,
        name: combo.name,
        veg: combo.veg,
        unitPrice: combo.price,
        price: combo.price,
        selectedSize: 'Combo Pack',
        selectedVariant: 'Counter Special',
        personalNote: combo.includes,
        sceneImage: combo.image,
        colourWorld: combo.colour,
        sizes: [{ id: 'combo', label: 'Combo Pack', detail: 'Includes 3 items', delta: 0 }],
        variants: ['Counter Special'],
      },
      rect
    );
  };

  const handleQuickPlus = (e, product) => {
    e.stopPropagation();
    if (!product.inStock) return;
    const rect = e.currentTarget.getBoundingClientRect();
    handleAddToCart(
      {
        ...product,
        unitPrice: product.price,
        selectedSize: product.sizes[0].label,
        selectedVariant: product.variants[0],
        personalNote: '',
      },
      rect
    );
  };

  const handleReorderItems = useCallback(
    (orderItems = []) => {
      if (!Array.isArray(orderItems) || orderItems.length === 0) return;
      const byId = new Map(menuProducts.map((p) => [p.id, p]));
      let addedCount = 0;
      const skipped = [];

      for (const line of orderItems) {
        const live = byId.get(line.id);
        if (!live || !live.inStock) {
          skipped.push(line.name || line.id);
          continue;
        }
        const sz =
          (live.sizes || []).find((s) => s.label === line.selectedSize) || live.sizes?.[0];
        const unitPrice = sz?.price ?? live.price;
        const sizeLabel = sz?.label || line.selectedSize || 'Regular';
        const variantLabel = (live.variants || []).includes(line.selectedVariant)
          ? line.selectedVariant
          : live.variants?.[0] || 'Classic';
        const qty = Math.max(1, Math.min(20, Number(line.qty || 1)));
        const cartKey = `${live.id}-${sizeLabel}-${variantLabel}`;
        setCart((prev) => {
          const existing = prev.find((c) => c.cartKey === cartKey);
          if (existing) {
            return prev.map((c) => (c.cartKey === cartKey ? { ...c, qty: Math.min(20, c.qty + qty) } : c));
          }
          return [
            ...prev,
            {
              ...live,
              unitPrice,
              selectedSize: sizeLabel,
              selectedVariant: variantLabel,
              personalNote: line.personalNote || '',
              cartKey,
              qty,
            },
          ];
        });
        addedCount += qty;
      }

      setOrderModalOpen(false);
      setBundleOpen(true);
      if (addedCount > 0) {
        setAddedToast({
          name:
            skipped.length > 0
              ? `Added ${addedCount} item(s) (${skipped[0]} sold out)`
              : `Re-added ${addedCount} item(s) to Tray`,
          price: addedCount,
          image: byId.get(orderItems[0]?.id)?.sceneImage || '/assets/cinematic/chef-badge.webp',
          key: Date.now(),
        });
        setTimeout(() => {
          setAddedToast((curr) => (curr && Date.now() - curr.key >= 2900 ? null : curr));
        }, 3100);
      }
    },
    [menuProducts]
  );

  const handleUpdateQty = (cartKey, nextQty) => {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.cartKey !== cartKey));
    } else {
      setCart((prev) => prev.map((c) => (c.cartKey === cartKey ? { ...c, qty: nextQty } : c)));
    }
  };

  const scrollToSection = (id, navKey) => {
    navScrollLockUntilRef.current = Date.now() + 850;
    setActiveNav(navKey);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth' });
  };

  if (loading) {
    return <LoadingSkeleton />;
  }

  if (isTokenRoute) {
    return (
      <TokenDisplayBoard
        onBackToStore={() => {
          window.history.pushState({}, '', '/');
          setIsTokenRoute(false);
        }}
      />
    );
  }

  if (isAdminRoute) {
    return (
      <AdminDashboard
        user={user}
        authMeta={authMeta}
        onAuthChange={setUser}
        onRefreshStore={refreshLiveStore}
        onBackToStore={() => {
          window.history.pushState({}, '', '/');
          setIsAdminRoute(false);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen pb-28 lg:pb-12">
      {/* 60-Frame Canvas Door-Opening Start Intro */}
      <AnimatePresence>
        {showEntrance && !prefersReduced && (
          <EntranceDoors onComplete={handleCompleteEntrance} />
        )}
      </AnimatePresence>

      {/* Flying Add-to-Cart Thumbnail */}
      <AnimatePresence>
        {flyingItem && (
          <motion.img
            key={flyingItem.key}
            src={flyingItem.image}
            alt=""
            initial={{
              position: 'fixed',
              left: flyingItem.startX - 24,
              top: flyingItem.startY - 24,
              width: 48,
              height: 48,
              borderRadius: 999,
              zIndex: 80,
              scale: 1.2,
              opacity: 1,
            }}
            animate={{
              left: typeof window !== 'undefined' ? window.innerWidth - 88 : 300,
              top: 22,
              scale: 0.45,
              opacity: 0,
            }}
            transition={{ duration: 0.75, ease: EASE_OUT }}
            className="pointer-events-none object-cover shadow-2xl ring-2 ring-white"
          />
        )}
      </AnimatePresence>

      {/* Single-Row Solid Clean Top Header + Smooth Reveal After Door Intro */}
      <motion.div
        initial={showEntrance && !prefersReduced ? { opacity: 0, scale: 0.985 } : false}
        animate={
          showEntrance && !prefersReduced
            ? { opacity: 0, scale: 0.985 }
            : { opacity: 1, scale: 1 }
        }
        transition={{ duration: 0.55, ease: EASE_OUT }}
        className={showEntrance && !prefersReduced ? 'pointer-events-none select-none' : ''}
      >
      <motion.header
        initial={prefersReduced ? false : { y: -14, opacity: 0 }}
        animate={showEntrance && !prefersReduced ? { y: -14, opacity: 0 } : { y: 0, opacity: 1 }}
        transition={{ duration: 0.5, ease: EASE_OUT }}
        className="sticky top-0 z-30 border-b border-black/8 bg-[var(--canvas)]"
      >
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-4 sm:py-2.5">
          {/* Brand with Real Chef Badge */}
          <button
            onClick={() => scrollToSection('hero-top', 'home')}
            className="flex min-w-0 items-center gap-2 text-left sm:gap-2.5"
          >
            <img
              src="/assets/cinematic/chef-badge.webp"
              alt="Indian Bakers Logo"
              className="h-9 w-9 shrink-0 rounded-full bg-white p-0.5 object-contain shadow-sm ring-1 ring-black/10 sm:h-10 sm:w-10"
            />
            <div className="min-w-0">
              <span className="font-display block truncate text-sm leading-none uppercase text-[var(--ink)] sm:text-lg">
                {storeMeta.shopName}
              </span>
              <span className="mt-0.5 flex items-center gap-1 truncate text-[10px] font-semibold text-[var(--ink-muted)] sm:gap-1.5 sm:text-[11px]">
                <span
                  className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                    storeStatus.isOpen ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span className="truncate">
                  {storeStatus.shortStatus}
                  <span className="hidden sm:inline"> · Padmavathi Colony</span>
                </span>
              </span>
            </div>
          </button>

          {/* Desktop Nav Pills */}
          <nav className="hidden items-center gap-1 rounded-full bg-[var(--surface)] p-1 lg:flex">
            {[
              { id: 'home', label: 'Spotlight', action: () => scrollToSection('hero-top', 'home') },
              {
                id: 'menu',
                label: 'Menu',
                action: () => scrollToSection('browse-menu', 'menu'),
              },
              {
                id: 'combos',
                label: 'Combos',
                action: () => scrollToSection('real-combos', 'combos'),
              },
              {
                id: 'full',
                label: 'Full Menu',
                action: () => {
                  setActiveNav('full');
                  setFullMenuOpen(true);
                },
              },
            ].map((item) => {
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.action}
                  className="relative min-h-[38px] shrink-0 whitespace-nowrap rounded-full px-4 text-xs font-bold transition"
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-pill"
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 420, damping: 32 }
                      }
                      className="absolute inset-0 rounded-full bg-[#0E0C0E]"
                    />
                  )}
                  <span className={`relative z-10 ${active ? 'text-white' : 'text-[var(--ink)]'}`}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Right Actions: Google One Tap + Loyalty Card + My Orders + Tray */}
          <div className="flex shrink-0 items-center gap-2">
            <GoogleOneTap
              user={user}
              onAuthChange={setUser}
              promptEnabled={!showEntrance && !loading}
              onOpenAdmin={() => {
                window.history.pushState({}, '', '/admin');
                setIsAdminRoute(true);
              }}
            />

            <motion.button
              whileTap={PRESS_TAP}
              onClick={() => setVipFlow({ order: null, waUrl: '', initialStep: 'loyalty' })}
              className="hidden min-h-[42px] items-center gap-1.5 rounded-full bg-[#F2B400]/20 px-3.5 text-xs font-extrabold text-[#17120F] ring-1 ring-[#F2B400]/60 transition hover:bg-[#F2B400]/35 sm:inline-flex"
            >
              <Award className="h-3.5 w-3.5 text-[#A05D29]" />
              <span>My Loyalty</span>
            </motion.button>

            <motion.button
              whileTap={PRESS_TAP}
              onClick={() => {
                setOrderModalTab('current');
                setOrderModalOpen(true);
              }}
              className="hidden min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--ink)] transition hover:opacity-85 sm:inline-flex"
            >
              <PackageCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>My Orders</span>
            </motion.button>

            {!prefersReduced && (
              <motion.button
                whileTap={PRESS_TAP}
                onClick={handleOpenEntrance}
                title="Replay Door Entrance"
                className="hidden min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:opacity-85 xl:inline-flex"
              >
                <DoorOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Door</span>
              </motion.button>
            )}

            <motion.button
              key={`header-tray-${totalTrayCount}`}
              initial={totalTrayCount > 0 && !prefersReduced ? { scale: 1.08 } : false}
              animate={{ scale: 1 }}
              whileTap={PRESS_TAP}
              onClick={() => setBundleOpen(true)}
              className={`flex min-h-[42px] items-center gap-2 rounded-full px-3.5 py-2 text-xs font-bold text-white shadow-md transition-colors sm:px-4 ${
                justAddedId ? 'bg-emerald-600' : 'bg-[#0E0C0E]'
              }`}
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Tray</span>
              <span className="rounded-full bg-[#F2B400] px-2 py-0.5 text-[11px] font-extrabold text-[#17120F]">
                {totalTrayCount}
              </span>
              {totalTrayAmount > 0 && (
                <RollingNumber value={totalTrayAmount} className="hidden text-xs sm:inline-flex" />
              )}
            </motion.button>
          </div>
        </div>

        {/* Thin Gradient Scroll Progress Line */}
        <motion.div
          style={{ scaleX: scrollYProgress, transformOrigin: '0% 50%' }}
          className="h-[2px] w-full bg-gradient-to-r from-[#A8864A] via-[#F2B400] to-[#A8864A]"
        />
      </motion.header>

      {/* Main Content */}
      <main id="hero-top">
        {/* In-App Browser Guidance Banner (Instagram / WhatsApp) */}
        {inAppBrowserName && (
          <div className="mx-auto max-w-[1200px] px-4 pt-3">
            <div
              role="region"
              aria-label="Open in external browser"
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-[18px] border border-amber-500/45 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 shadow-sm"
            >
              <div className="flex min-w-0 items-center gap-2">
                <ExternalLink className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Viewing inside <strong>{inAppBrowserName}</strong>. Open in{' '}
                  <strong>Chrome or Safari</strong> before Google Sign-In.
                </span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(window.location.href);
                    setCopiedInAppUrl(true);
                    setTimeout(() => setCopiedInAppUrl(false), 2000);
                  } catch {
                    // ignore clipboard errors
                  }
                }}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-amber-900 px-3 text-[11px] font-bold text-white"
              >
                {copiedInAppUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedInAppUrl ? 'Copied!' : 'Copy Link'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Fail-Safe Ordering Paused Banner (DB Outage or Browser Offline) */}
        {liveStoreChecked && storeStatus.orderingPaused && (
          <div className="mx-auto max-w-[1200px] px-4 pt-3">
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border-2 border-red-500 bg-red-50 px-4 py-3 text-xs text-red-950 shadow-md"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <div>
                  <p className="font-extrabold uppercase text-red-800">
                    Table &amp; Counter Ordering Temporarily Paused
                  </p>
                  <p className="mt-0.5 text-red-900">{storeStatus.statusText}</p>
                </div>
              </div>
              <a
                href={storeMeta.telHref}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-red-600 px-4 text-xs font-extrabold text-white shadow"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>Call {storeMeta.phoneDisplay}</span>
              </a>
            </div>
          </div>
        )}

        {/* Live Owner-Scheduled Promotional Banners & Fresh-Batch Timer */}
        {storeSettings?.freshBatchLabel &&
          storeSettings?.freshBatchUntil &&
          new Date(storeSettings.freshBatchUntil).getTime() > Date.now() && (
            <div className="mx-auto max-w-[1200px] px-4 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] bg-[#F2B400] px-4 py-2.5 text-xs font-extrabold text-[#17120F] shadow-md">
                <span className="inline-flex items-center gap-2">
                  <Flame className="h-4 w-4 text-red-700" />
                  <span>FRESH BATCH LIVE: {storeSettings.freshBatchLabel}</span>
                </span>
                <span className="rounded-full bg-[#17120F] px-3 py-0.5 text-[10px] text-[#F2B400]">
                  Ends{' '}
                  {new Date(storeSettings.freshBatchUntil).toLocaleTimeString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>
          )}

        {activeOffers.banners?.length > 0 && (
          <div className="mx-auto max-w-[1200px] px-4 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-[#17120F] px-4 py-3 text-white shadow-lg ring-1 ring-[#F2B400]/45">
              <div className="flex min-w-0 items-center gap-3">
                {activeOffers.banners[0].imageUrl && (
                  <img
                    src={activeOffers.banners[0].imageUrl}
                    alt=""
                    className="h-11 w-11 shrink-0 rounded-[12px] object-cover"
                  />
                )}
                <div className="min-w-0">
                  <span className="inline-block rounded-full bg-[#F2B400] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
                    {activeOffers.banners[0].badge}
                  </span>
                  <p className="mt-0.5 truncate text-sm font-extrabold">
                    {activeOffers.banners[0].title}
                  </p>
                  {activeOffers.banners[0].subtitle && (
                    <p className="truncate text-xs text-white/75">
                      {activeOffers.banners[0].subtitle}
                    </p>
                  )}
                </div>
              </div>
              <button
                onClick={() => scrollToSection('browse-menu', 'menu')}
                className="min-h-[38px] shrink-0 rounded-full bg-[#F2B400] px-4 text-xs font-extrabold text-[#17120F]"
              >
                Order Now
              </button>
            </div>
          </div>
        )}

        {/* Cinematic Steaming Table Hero Banner */}
        <CinematicWelcomeBanner
          onExploreMenu={() => scrollToSection('browse-menu', 'menu')}
          onOpenFullMenu={() => setFullMenuOpen(true)}
        />

        {/* Compact Theme / Mood Switcher Bar (Cleanly in page flow, keeping header slim) */}
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 12 }}
          animate={showEntrance && !prefersReduced ? { opacity: 0, y: 12 } : { opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.12, ease: EASE_OUT }}
          className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-2 px-4 pt-3"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--ink-muted)] uppercase">
              <Palette className="h-3.5 w-3.5" />
              <span>Mood:</span>
            </span>
            {THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => setTheme(t.id)}
                className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                  theme === t.id
                    ? 'bg-[#0E0C0E] text-white shadow-sm'
                    : 'bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {!prefersReduced && (
            <button
              onClick={handleOpenEntrance}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-3 py-1.5 text-[11px] font-bold text-[var(--ink)] sm:hidden"
            >
              <DoorOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Replay Door Intro</span>
            </button>
          )}
        </motion.div>

        {/* Interactive Dish Spotlight Stage (Floating Cut-outs & Colour Worlds) */}
        <HeroStage
          spotlightProducts={spotlightProducts}
          activeHeroIdx={activeHeroIdx}
          setActiveHeroIdx={setActiveHeroIdx}
          lastAdded={lastAdded}
          storeStatus={storeStatus}
          storeSettings={storeSettings}
          isRevealed={!showEntrance || prefersReduced}
          onOpenProduct={(p) => {
            trackEvent('dish_view', p?.id);
            setSelectedProduct(p);
          }}
          onOpenBundle={() => setBundleOpen(true)}
          onOpenFullMenu={() => setFullMenuOpen(true)}
        />

        {/* Browse Section with Sticky Search, Veg/Non-Veg Filter & Category Chips */}
        <section id="browse-menu" className="mx-auto max-w-[1200px] px-4 pt-6 pb-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold tracking-wider text-[var(--accent)] uppercase">
                {lang === 'te' ? TELUGU_UI.curatedCounter : 'Curated Visual Counter'}{' '}
                {menuSource === 'sheet' ? '· Live Sheet Synced' : ''}
              </p>
              <h2 className="font-display mt-1 text-3xl uppercase text-[var(--ink)] sm:text-4xl">
                {lang === 'te' ? TELUGU_UI.pickBake : 'Pick a Bake, Bite or Shake'}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-full bg-[var(--surface)] p-1 text-[11px] font-extrabold">
                {[
                  { id: 'en', label: 'EN' },
                  { id: 'te', label: 'తెలుగు' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLang(opt.id)}
                    className={`min-h-[34px] rounded-full px-3 transition ${
                      lang === opt.id ? 'bg-[#0E0C0E] text-[#F2B400]' : 'text-[var(--ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setFullMenuOpen(true)}
                className="min-h-[44px] rounded-full bg-[var(--surface)] px-4 py-2 text-xs font-bold text-[var(--ink)] transition hover:opacity-85"
              >
                {lang === 'te' ? TELUGU_UI.viewAll : 'View All 305+ Prices & Custom Cakes →'}
              </button>
            </div>
          </div>

          {/* Search + Veg/Non-Veg Toggle + Category Chips (Clean inline bar, no overlapping double sticky) */}
          <div className="mt-5 space-y-3">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={lang === 'te' ? TELUGU_UI.searchPlaceholder : 'Search roll, fruit cake, brownie, shake...'}
                  aria-label="Search menu items"
                  className="min-h-[44px] w-full rounded-full bg-[var(--card)] pr-4 pl-10 text-xs font-semibold text-[var(--ink)] soft-card-shadow placeholder:text-[var(--ink-muted)] focus:outline-2 focus:outline-[var(--accent)]"
                />
              </div>

              <div className="flex items-center gap-1.5 self-start rounded-full bg-[var(--surface)] p-1">
                {[
                  { id: 'all', label: lang === 'te' ? TELUGU_UI.all : 'All' },
                  { id: 'veg', label: lang === 'te' ? TELUGU_UI.veg : 'Veg', dot: 'bg-emerald-600' },
                  { id: 'nonveg', label: lang === 'te' ? TELUGU_UI.nonveg : 'Non-Veg', dot: 'bg-red-600' },
                ].map((f) => {
                  const active = dietFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      onClick={() => setDietFilter(f.id)}
                      className={`flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition ${
                        active ? 'bg-[#0E0C0E] text-white' : 'text-[var(--ink)]'
                      }`}
                    >
                      {f.dot && <span className={`h-2 w-2 rounded-full ${f.dot}`} />}
                      <span>{f.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {CATEGORIES.map((cat) => {
                const active = activeCategory === cat;
                return (
                  <motion.button
                    key={cat}
                    whileTap={PRESS_TAP}
                    onClick={() => setActiveCategory(cat)}
                    className={`min-h-[42px] shrink-0 rounded-full px-5 py-2 text-xs font-bold transition ${
                      active
                        ? 'bg-[#0E0C0E] text-white shadow-md'
                        : 'bg-[var(--card)] text-[var(--ink)] soft-card-shadow hover:opacity-85'
                    }`}
                  >
                    {lang === 'te' ? TELUGU_CATEGORIES[cat] || cat : cat}
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Product Grid (2 columns on mobile so customers see 4 items at once!) */}
          {filteredProducts.length === 0 ? (
            <div className="mt-6 rounded-[24px] bg-[var(--card)] p-10 text-center soft-card-shadow">
              <p className="font-display text-2xl uppercase">No matching dishes found</p>
              <button
                onClick={() => {
                  setActiveCategory('All');
                  setDietFilter('all');
                  setSearchQuery('');
                }}
                className="mt-4 min-h-[44px] rounded-full bg-[#0E0C0E] px-6 text-xs font-bold text-white"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
              {filteredProducts.map((product, idx) => (
                <motion.article
                  key={product.id}
                  initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '-20px' }}
                  transition={{
                    duration: 0.4,
                    delay: Math.min(idx * 0.03, 0.24),
                    ease: EASE_OUT,
                  }}
                  onClick={() => {
                    trackEvent('dish_view', product.id);
                    setSelectedProduct(product);
                  }}
                  className="group flex cursor-pointer flex-col justify-between rounded-[18px] bg-[var(--card)] p-2.5 soft-card-shadow transition-transform duration-200 hover:-translate-y-1 sm:rounded-[20px] sm:p-3.5"
                >
                  <div>
                    <div
                      className="relative aspect-square overflow-hidden rounded-[13px] sm:rounded-[16px]"
                      style={{
                        background: `radial-gradient(circle at 50% 45%, ${product.colourWorld.light}, ${product.colourWorld.dark})`,
                      }}
                    >
                      <img
                        src={product.sceneImage}
                        alt={product.name}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <span className="absolute top-1.5 left-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[9px] font-bold tracking-wider text-white uppercase backdrop-blur-md sm:top-2.5 sm:left-2.5 sm:px-2.5 sm:py-1 sm:text-[10px]">
                        {product.badge}
                      </span>
                      {!product.inStock && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/65">
                          <span className="rounded-full bg-white px-3 py-1 text-[10px] font-bold text-[#0E0C0E] uppercase sm:px-4 sm:py-1.5 sm:text-xs">
                            Sold Out
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-1.5 sm:mt-3">
                      <VegMark veg={product.veg} egglessOption={product.egglessOption} />
                      {product.bestseller && (
                        <span className="hidden text-[10px] font-extrabold tracking-wider text-[var(--accent)] uppercase sm:inline">
                          Popular
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1.5 line-clamp-2 text-[13px] leading-snug font-bold text-[var(--ink)] sm:text-base">
                      {lang === 'te' ? TELUGU_DISHES[product.id]?.name || product.name : product.name}
                    </h3>
                    <p className="mt-1 hidden line-clamp-1 text-xs text-[var(--ink-muted)] sm:block">
                      {lang === 'te' ? TELUGU_DISHES[product.id]?.oneLine || product.oneLine : product.oneLine}
                    </p>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between pt-1 sm:mt-4">
                    <div>
                      <span className="font-display text-lg text-[var(--ink)] sm:text-2xl">
                        ₹{product.price}
                      </span>
                      {product.swiggyPrice > product.price && (
                        <span className="ml-1 hidden text-[11px] font-medium text-[var(--ink-muted)] sm:inline">
                          Direct
                        </span>
                      )}
                    </div>

                    <motion.button
                      whileTap={PRESS_TAP}
                      disabled={!product.inStock}
                      onClick={(e) => handleQuickPlus(e, product)}
                      aria-label={`Add ${product.name} to tray`}
                      className={`flex h-10 w-10 items-center justify-center rounded-full text-white shadow-md transition hover:scale-105 disabled:opacity-35 sm:h-11 sm:w-11 ${
                        justAddedId === product.id ? 'bg-emerald-600 scale-110' : 'bg-[#0E0C0E]'
                      }`}
                    >
                      {justAddedId === product.id ? (
                        <Check className="h-4 w-4 sm:h-5 sm:w-5" />
                      ) : (
                        <Plus className="h-4 w-4 sm:h-5 sm:w-5" />
                      )}
                    </motion.button>
                  </div>
                </motion.article>
              ))}
            </div>
          )}
        </section>

        {/* Real Combos Section (From ₹169) */}
        <section id="real-combos" className="mx-auto max-w-[1200px] px-4 py-6">
          <div>
            <p className="text-xs font-bold tracking-wider text-[var(--accent)] uppercase">
              Counter & Evening Combos
            </p>
            <h2 className="font-display mt-1 text-3xl uppercase text-[var(--ink)]">
              Meal Combos Starting ₹169
            </h2>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {[
              ...(activeOffers.combos || []).map((c) => ({
                ...c,
                inStock: c.inStock !== false,
                colour: { light: '#5C2D16', dark: '#291207' },
              })),
              ...REAL_COMBOS.filter((c) => {
                const ov = menuOverrides[c.id];
                return !(ov?.isHidden || ov?.isDeleted);
              }).map((c) => {
                const ov = menuOverrides[c.id];
                if (!ov) return { ...c, inStock: true };
                const nextImg = ov.imageUrl && ov.imageUrl.trim() ? ov.imageUrl : c.image;
                return {
                  ...c,
                  name: ov.name || c.name,
                  price: ov.price ?? c.price,
                  inStock: ov.inStock !== false,
                  image: nextImg,
                };
              }),
            ].map((combo) => (
              <div
                key={combo.id}
                className="flex flex-col justify-between rounded-[24px] p-4 text-white shadow-lg"
                style={{
                  background: `radial-gradient(circle at 20% 20%, ${combo.colour.light}, ${combo.colour.dark})`,
                }}
              >
                <div className="flex items-start gap-3.5">
                  <img
                    src={combo.image}
                    alt={combo.name}
                    loading="lazy"
                    className="h-20 w-20 shrink-0 rounded-[16px] object-cover ring-2 ring-white/20"
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <VegMark veg={combo.veg} />
                      <span className="text-[10px] font-bold tracking-wider text-white/80 uppercase">
                        {combo.tag}
                      </span>
                    </div>
                    <h3 className="font-display mt-1 text-xl uppercase">{combo.name}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-white/80">{combo.includes}</p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-white/15 pt-3">
                  <span className="font-display text-2xl">₹{combo.price}</span>
                  <motion.button
                    whileTap={combo.inStock === false ? undefined : PRESS_TAP}
                    disabled={combo.inStock === false}
                    onClick={(e) => handleAddCombo(combo, e)}
                    className={`flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-bold transition ${
                      combo.inStock === false
                        ? 'cursor-not-allowed bg-white/20 text-white/60'
                        : justAddedId === combo.id
                          ? 'bg-emerald-500 text-white'
                          : 'bg-white text-[#0E0C0E]'
                    }`}
                  >
                    {combo.inStock === false ? (
                      <span>Sold Out</span>
                    ) : justAddedId === combo.id ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Added!</span>
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Combo</span>
                      </>
                    )}
                  </motion.button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* From the Kitchen + Inside Counter + Evening Invitation */}
        <KitchenAndEveningSection
          onOpenFullMenu={() => setFullMenuOpen(true)}
          storeSettings={storeSettings}
        />

        {/* Verified Store Highlights & Direct Contact */}
        <section className="mx-auto max-w-[1200px] px-4 py-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex items-center justify-between gap-4 rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
              <div className="flex items-center gap-3.5">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
                  <Award className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[11px] font-semibold text-[var(--ink-muted)] uppercase">
                    Verified Heritage · Mahbubnagar
                  </p>
                  <h3 className="text-sm font-bold text-[var(--ink)]">
                    Trusted Local Bakery & Custom Cake Counter
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    Eggless &amp; sugar-free celebration cakes baked fresh at our counter.
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[var(--surface)] px-3.5 py-1.5 text-xs font-extrabold text-[var(--ink)]">
                14 YRS
              </span>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
              <div className="flex items-center gap-3.5">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#973D20] text-white">
                  <Clock className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[11px] font-semibold text-[var(--ink-muted)] uppercase">
                    Daily Counter & Hangout Spot
                  </p>
                  <h3 className="text-sm font-bold text-[var(--ink)]">
                    Open 10 AM – 12 AM · Budget Bites & Shakes
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    Pastries from ₹20 · Rolls ₹40 · Meal combos from ₹169.
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[var(--surface)] px-3.5 py-1.5 text-xs font-extrabold text-[var(--ink)]">
                305+
              </span>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-[24px] bg-[var(--luxury-card)] p-5 text-white shadow-xl">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/12">
                <Sparkles className="h-5 w-5 text-amber-300" />
              </span>
              <div>
                <h3 className="text-sm font-bold">
                  Planning a Birthday or Late-Night Hangout in Padmavathi Colony?
                </h3>
                <p className="text-xs text-white/75">
                  Book your Custom Cake directly on the menu or visit beside Himalayan Restaurant.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setFullMenuInitialTab('custom');
                  setFullMenuOpen(true);
                }}
                className="flex min-h-[44px] items-center gap-2 rounded-full bg-[#F2B400] px-5 text-xs font-extrabold text-[#17120F]"
              >
                <Sparkles className="h-4 w-4" />
                <span>Book Custom Cake</span>
              </button>
              <a
                href={storeMeta.telHref}
                className="flex min-h-[44px] items-center gap-2 rounded-full bg-white/14 px-5 text-xs font-bold text-white hover:bg-white/25"
              >
                <Phone className="h-4 w-4" />
                <span>Call Counter</span>
              </a>
              <a
                href={storeMeta.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] items-center gap-2 rounded-full bg-white/14 px-5 text-xs font-bold text-white hover:bg-white/25"
              >
                <MapPin className="h-4 w-4" />
                <span>Google Maps</span>
              </a>
            </div>
          </div>
        </section>
      </main>
      </motion.div>

      {/* Quiet Footer with Maps Link & FSSAI Slot */}
      <footer className="mx-auto mt-8 max-w-[1200px] border-t border-black/10 px-4 pt-6 pb-8 text-xs text-[var(--ink-muted)]">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="space-y-1.5">
            <p className="font-display text-xl uppercase text-[var(--ink)]">
              {storeMeta.shopName} · {STORE_INFO.altName}
            </p>
            <p className="flex items-start gap-1.5">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{storeMeta.shopAddress}</span>
            </p>
            <p>
              Counter &amp; Dine-In: {storeMeta.hoursCounter} · No Home Delivery
            </p>
            <p className="font-medium text-[var(--ink-muted)]">
              {storeMeta.fssaiNumber}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 font-bold text-[var(--ink)]">
            <button onClick={() => scrollToSection('browse-menu', 'menu')} className="hover:underline">
              Menu
            </button>
            <button onClick={() => scrollToSection('real-combos', 'combos')} className="hover:underline">
              Combos
            </button>
            <button onClick={() => setFullMenuOpen(true)} className="hover:underline">
              305+ Price List
            </button>
            <a
              href={storeMeta.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              Directions
            </a>
            <button onClick={() => setOrderModalOpen(true)} className="hover:underline">
              Tell Owner Privately / Orders
            </button>
            <a href={storeMeta.telHref} className="hover:underline">
              {storeMeta.phoneDisplay}
            </a>
          </div>
        </div>
      </footer>

      {/* Mobile Floating Pill Navigation at Bottom */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-md items-center justify-between rounded-full bg-[var(--card)]/95 p-1.5 soft-card-shadow backdrop-blur-xl lg:hidden"
      >
        {[
          {
            id: 'home',
            label: 'Home',
            icon: Home,
            onClick: () => scrollToSection('hero-top', 'home'),
          },
          {
            id: 'menu',
            label: 'Menu',
            icon: LayoutGrid,
            onClick: () => scrollToSection('browse-menu', 'menu'),
          },
          {
            id: 'bundle',
            label: totalTrayCount > 0 ? `Tray (${totalTrayCount})` : 'Tray',
            icon: ShoppingBag,
            onClick: () => {
              setActiveNav('bundle');
              setBundleOpen(true);
            },
          },
          {
            id: 'loyalty',
            label: 'Loyalty',
            icon: Award,
            onClick: () => {
              setActiveNav('loyalty');
              setVipFlow({ order: null, waUrl: '', initialStep: 'loyalty' });
            },
          },
          {
            id: 'order',
            label: 'Orders',
            icon: PackageCheck,
            onClick: () => {
              setActiveNav('order');
              setOrderModalTab('current');
              setOrderModalOpen(true);
            },
          },
        ].map((tab) => {
          const active = activeNav === tab.id;
          const Icon = tab.icon;
          return (
            <motion.button
              key={tab.id}
              whileTap={PRESS_TAP}
              onClick={tab.onClick}
              className={`flex min-h-[44px] items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
                active ? 'bg-[#0E0C0E] text-white shadow' : 'text-[var(--ink-muted)]'
              }`}
            >
              <Icon className="h-4 w-4" />
              {active && <span>{tab.label}</span>}
            </motion.button>
          );
        })}
      </nav>

      {/* Floating Added-to-Tray Toast Pill (tells you clearly where + went) */}
      <AnimatePresence>
        {addedToast && !bundleOpen && !selectedProduct && (
          <motion.div
            key={addedToast.key}
            initial={prefersReduced ? { opacity: 0 } : { y: 30, opacity: 0, scale: 0.94 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { y: 20, opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.25, ease: EASE_OUT }}
            className="fixed inset-x-4 bottom-20 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-full bg-[#0E0C0E] p-2 pr-3 text-white shadow-2xl ring-1 ring-[#F2B400]/45 lg:inset-x-auto lg:right-6 lg:bottom-6"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src={addedToast.image}
                alt=""
                className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-emerald-400"
              />
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold tracking-wider text-emerald-400 uppercase">
                  Added to Tray ({totalTrayCount})
                </p>
                <p className="truncate text-xs font-bold">
                  {addedToast.name} · ₹{addedToast.price}
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                setAddedToast(null);
                setBundleOpen(true);
              }}
              className="flex min-h-[38px] shrink-0 items-center gap-1 rounded-full bg-[#F2B400] px-3.5 text-xs font-extrabold text-[#17120F]"
            >
              <span>Open Tray</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Big Prominent Table QR Confirmation Popup (right after Entrance Door reveals!) */}
      <AnimatePresence>
        {tableQrCode && tableConfirmOpen && (!showEntrance || prefersReduced) && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Your Bakery Table"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={prefersReduced ? { opacity: 1 } : { scale: 0.9, y: 24, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { scale: 0.95, opacity: 0 }}
              transition={{ duration: 0.32, ease: EASE_OUT }}
              className="w-full max-w-md rounded-[32px] border-2 border-[#F2B400] bg-[#17120F] p-6 text-center text-white shadow-2xl sm:p-8"
            >
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#F2B400] text-[#17120F] shadow-lg">
                <UtensilsCrossed className="h-8 w-8" />
              </div>
              <span className="mt-4 inline-block rounded-full bg-emerald-500/20 px-3.5 py-1 text-[11px] font-extrabold tracking-widest text-emerald-300 uppercase">
                QR Verified Inside {storeMeta.shopName}
              </span>
              <h2 className="font-display mt-3 text-3xl uppercase sm:text-4xl">
                {tableQrCode === 'COUNTER'
                  ? 'You Are at the Counter!'
                  : `You Are at Table ${tableQrCode}!`}
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-white/80 sm:text-sm">
                {tableQrCode === 'COUNTER'
                  ? 'Every dish you pick goes directly to the Bakery Counter for fresh pickup.'
                  : `All your orders will be prepared fresh and served right to Table ${tableQrCode}.`}
              </p>

              <button
                type="button"
                onClick={() => setTableConfirmOpen(false)}
                className="mt-6 flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#F2B400] px-6 text-sm font-extrabold text-[#17120F] shadow-xl transition hover:brightness-105"
              >
                <Check className="h-5 w-5" />
                <span>
                  {tableQrCode === 'COUNTER'
                    ? 'Confirm Counter & Explore Menu →'
                    : `Confirm Table ${tableQrCode} & Explore →`}
                </span>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modals */}
      <AnimatePresence>
        {selectedProduct && (
          <ProductDetailModal
            product={selectedProduct}
            products={menuProducts}
            cartCount={totalTrayCount}
            cartTotal={totalTrayAmount}
            realOrderCount={realOrderCounts[selectedProduct.id] || 0}
            onSelectProduct={setSelectedProduct}
            onOpenTray={() => setBundleOpen(true)}
            onClose={() => setSelectedProduct(null)}
            onAddToCart={(item) => handleAddToCart(item)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {bundleOpen && (
          <BundleBuilderModal
            products={menuProducts}
            cart={cart}
            user={user}
            storeStatus={storeStatus}
            storeSettings={storeSettings}
            tableQrCode={tableQrCode}
            tableSig={tableSig}
            onUpdateQty={handleUpdateQty}
            onAddProduct={(item) => handleAddToCart(item)}
            onClearCart={() => setCart([])}
            onRequireSignIn={() => setSignInGateOpen(true)}
            onOrderCreated={() => {
              setCart([]);
              refreshLiveStore();
            }}
            onCelebrateOrder={({ order, waUrl }) => {
              setBundleOpen(false);
              setVipFlow({ order, waUrl, initialStep: 'reward' });
            }}
            onClose={() => setBundleOpen(false)}
            onProceedToOrder={(summary) => {
              setOrderSummary(summary);
              setBundleOpen(false);
              setOrderModalOpen(true);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {orderModalOpen && (
          <OrderStatusModal
            user={user}
            storeSettings={storeSettings}
            pushMeta={storePushMeta}
            initialTab={orderModalTab}
            onTabChange={setOrderModalTab}
            quickUpsellProducts={menuProducts
              .filter((p) =>
                ['pineapple-pastry', 'dark-choco-shake', 'chocolate-melody', 'mint-virgin-mojito'].includes(p.id) &&
                p.inStock
              )
              .slice(0, 3)}
            onRequireSignIn={() => setSignInGateOpen(true)}
            onReorder={handleReorderItems}
            onBrowseMenu={() => {
              setOrderModalOpen(false);
              setFullMenuOpen(true);
            }}
            onOpenVipStep={(initialStep) => {
              setOrderModalOpen(false);
              setVipFlow({ order: null, waUrl: '', initialStep });
            }}
            onOpenPostPaymentReview={(paidOrder) => {
              setOrderModalOpen(false);
              setVipFlow({ order: paidOrder, waUrl: '', initialStep: 'review' });
            }}
            onQuickAddUpsell={(p) => {
              handleAddToCart({
                ...p,
                unitPrice: p.price,
                selectedSize: p.sizes?.[0]?.label || 'Regular',
                selectedVariant: p.variants?.[0] || 'Classic',
                personalNote: 'Added while order preparing',
              });
              setOrderModalOpen(false);
              setBundleOpen(true);
            }}
            onClose={() => setOrderModalOpen(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {fullMenuOpen && (
          <CustomMenuModal
            cart={cart}
            user={user}
            menuOverrides={menuOverrides}
            customMenuItems={customMenuItems}
            storeSettings={storeSettings}
            tableQrCode={tableQrCode}
            tableSig={tableSig}
            initialTab={fullMenuInitialTab}
            onTabChange={(t) => setFullMenuInitialTab(t === 'custom' ? 'custom' : 'menu')}
            onAddToCart={(item) => handleAddToCart(item)}
            onRequireSignIn={() => setSignInGateOpen(true)}
            onOrderCreated={() => refreshLiveStore()}
            onCelebrateOrder={({ order, waUrl }) => {
              setFullMenuOpen(false);
              setVipFlow({ order, waUrl, initialStep: 'reward' });
            }}
            onOpenTray={() => setBundleOpen(true)}
            onClose={() => setFullMenuOpen(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {vipFlow && (
          <PostOrderExperienceModal
            order={vipFlow.order}
            waUrl={vipFlow.waUrl}
            initialStep={vipFlow.initialStep}
            user={user}
            storeSettings={storeSettings}
            pushMeta={storePushMeta}
            quickUpsellProducts={menuProducts
              .filter((p) =>
                ['pineapple-pastry', 'dark-choco-shake', 'chocolate-melody', 'mint-virgin-mojito'].includes(p.id) &&
                p.inStock
              )
              .slice(0, 3)}
            onQuickAddUpsell={(p) => {
              handleAddToCart({
                ...p,
                unitPrice: p.price,
                selectedSize: p.sizes?.[0]?.label || 'Regular',
                selectedVariant: p.variants?.[0] || 'Classic',
                personalNote: 'Added while order preparing',
              });
              setVipFlow(null);
              setBundleOpen(true);
            }}
            onOpenMyOrders={() => {
              setVipFlow(null);
              setOrderModalTab('current');
              setOrderModalOpen(true);
            }}
            onOrderMore={() => {
              setVipFlow(null);
              setFullMenuOpen(true);
            }}
            onClose={() => setVipFlow(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {signInGateOpen && (
          <SignInGateModal
            onClose={() => {
              setSignInGateOpen(false);
            }}
            onSignedIn={handleGateSignedIn}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
