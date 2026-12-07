import {
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
} from "react-router-dom";
// Inline SVGs instead of react-icons to save ~30KB from main bundle.
const IconHome = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
);
const IconGrid = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
);
const IconZap = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
);
const IconPackage = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
);
const IconUser = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
);
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

// Self-healing lazy loader. A chunk can fail for two very different reasons:
//   1. a new deploy purged the old hashed file (permanent — needs a reload)
//   2. the network/DNS blipped for a second (temporary — just try again)
// Retrying first keeps a flaky connection from nuking the whole app with the
// crash page, which used to happen when e.g. the Account modal chunk could not
// be fetched on a poor mobile connection.
const CHUNK_LOAD_ERROR =
  /dynamically imported module|Importing a module script failed|Failed to fetch|NetworkError|Load failed|error loading dynamically imported module/i;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function importWithRetry(componentImport, attempts = 3) {
  let lastError = null;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await componentImport();
    } catch (error) {
      lastError = error;

      const message = String(error?.message || "");

      // Anything that is not a load failure is a real bug in the chunk —
      // retrying would only hide it.
      if (!CHUNK_LOAD_ERROR.test(message)) throw error;

      if (attempt < attempts - 1) {
        await wait(400 * (attempt + 1));
      }
    }
  }

  // Still failing after the retries: assume the deployed file is gone and
  // reload once (guarded so a genuinely broken build cannot loop).
  try {
    const key = "dealroot_chunk_reload_at";
    const last = Number(window.sessionStorage.getItem(key) || 0);

    if (Date.now() - last > 10000) {
      window.sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
      return new Promise(() => {});
    }
  } catch {
    window.location.reload();
    return new Promise(() => {});
  }

  throw lastError;
}

function lazyWithRetry(componentImport) {
  return lazy(() => importWithRetry(componentImport));
}

// Lazy-load heavy page/component chunks so the initial JS payload shrinks.
const Navbar = lazyWithRetry(() => import("./components/Navbar"));
const Home = lazyWithRetry(() => import("./pages/Home"));
const Footer = lazyWithRetry(() => import("./components/Footer"));
const CartDrawer = lazyWithRetry(() => import("./CartDrawer"));
const WishlistDrawer = lazyWithRetry(() => import("./WishlistDrawer"));
import "./index.css";
import {
  getStoredCategories,
  saveStoredCategories,
} from "./utils/categories";
import {
  buildPurchaseEventId,
  captureEvent,
  capturePageview,
  computeOrderRevenueValue,
  extractCatalogItemId,
  identifyUser,
  resetAnalytics,
} from "./utils/analytics";
import {
  PAGE_META,
  setSeo,
  buildStoreJsonLd,
  SITE_URL,
} from "./seo/seoManager";

// Code-split heavy pages & modals so the initial bundle stays small.
const Contact = lazyWithRetry(() => import("./pages/Contact"));
const BecomeSeller = lazyWithRetry(() => import("./pages/BecomeSeller"));
const About = lazyWithRetry(() => import("./pages/About"));
const Brands = lazyWithRetry(() => import("./pages/Brands"));
const WalletRedeemProducts = lazyWithRetry(() =>
  import("./pages/WalletRedeemProducts")
);
const TrackOrder = lazyWithRetry(() => import("./pages/TrackOrder"));
const PrivacyPolicy = lazyWithRetry(() => import("./pages/PrivacyPolicy"));
const Terms = lazyWithRetry(() => import("./pages/Terms"));
const ShippingPolicy = lazyWithRetry(() => import("./pages/ShippingPolicy"));
const RefundPolicy = lazyWithRetry(() => import("./pages/RefundPolicy"));
const ProductDetails = lazyWithRetry(() => import("./pages/ProductDetails"));
// The checkout modal is the one chunk a shopper waits on mid-session, so it is
// fetched ahead of the click (cart filled / button hovered) and the shared
// promise keeps React.lazy from downloading it twice.
let checkoutModalChunkPromise = null;

function prefetchCheckoutModal() {
  if (!checkoutModalChunkPromise) {
    checkoutModalChunkPromise = importWithRetry(() =>
      import("./CheckoutModal")
    ).catch(() => {
      checkoutModalChunkPromise = null;
      return null;
    });
  }

  return checkoutModalChunkPromise;
}

const CheckoutModal = lazy(async () => {
  const mod = await prefetchCheckoutModal();

  if (!mod) {
    // The prefetch gave up; retry through the normal path so a failed warm-up
    // cannot break the click itself.
    return importWithRetry(() => import("./CheckoutModal"));
  }

  return mod;
});
const AdminPanel = lazyWithRetry(() => import("./AdminPanel"));
const AccountModal = lazyWithRetry(() => import("./AccountModal"));

function PageLoader() {
  return (
    <div className="page-loader" role="status" aria-label="Loading">
      <span className="spinner" />
    </div>
  );
}

// Used while a modal chunk downloads: covers the viewport instead of sitting in
// the page flow, so the layout underneath never shifts.
function OverlayLoader({ label = "Loading" }) {
  return (
    <div className="page-loader-overlay" role="status" aria-label={label}>
      <span className="spinner" />
    </div>
  );
}

// Deep-link landing for /account (used by the order-confirmation email's
// "My Orders" button). Opens the account modal on the orders tab, then
// returns to the home route so the modal sits on a real page.
function AccountGate({ onOpen }) {
  const navigate = useNavigate();

  useEffect(() => {
    onOpen();
    navigate("/", { replace: true });
  }, [onOpen, navigate]);

  return null;
}

// Sets per-route titles, descriptions, canonical URLs and the store schema on
// every navigation. Product pages override with their own data once loaded.
function RouteSeo() {
  const location = useLocation();
  const path = location.pathname;

  useEffect(() => {
    // Every route change opens the new page from the top — without this the
    // browser keeps the previous scroll position, so a product page could
    // open mid-way (e.g. at "About this item") on mobile.
    window.scrollTo(0, 0);

    const isProduct = path.startsWith("/product/");
    const meta = isProduct ? PAGE_META.product : PAGE_META[path] || {};

    setSeo({
      title: meta.title,
      description: meta.description,
      keywords: meta.keywords,
      url: `${SITE_URL}${path}`,
      jsonLd: path === "/" ? buildStoreJsonLd() : null,
    });

    // PostHog has no automatic pageviews in a single-page app, so every route
    // change is captured here for funnels and paths.
    capturePageview(path);
  }, [path]);

  return null;
}

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

const fallbackImage =
  "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?auto=format&fit=crop&w=700&q=85";

function App() {
  const navigate = useNavigate();

  const [isAdminPage, setIsAdminPage] = useState(
    window.location.hash === "#admin"
  );

  useEffect(() => {
    const handleHashChange = () => {
      setIsAdminPage(window.location.hash === "#admin");
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  const [activeCategory, setActiveCategory] = useState("All");
  const [activeDeal, setActiveDeal] = useState("none");
  const [bestsellersOnly, setBestsellersOnly] = useState(false);
  const [newArrivalsOnly, setNewArrivalsOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState("");
  const [banners, setBanners] = useState([]);

  const [cart, setCart] = useState([]);
  const [wishlist, setWishlist] = useState([]);
  const [categories, setCategories] = useState(getStoredCategories);
  const [toast, setToast] = useState("");
  const [toastAction, setToastAction] = useState(null);

  // Delivery charge comes from the backend (admin can change it) instead of
  // being hardcoded here and in checkout.
  const [storeSettings, setStoreSettings] = useState({
    deliveryFee: 59,
    freeDeliveryThreshold: 999,
  });
  const toastTimer = useRef(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [buyNowItems, setBuyNowItems] = useState(null);
  const [pendingCheckoutMode, setPendingCheckoutMode] = useState("");
  const [availableCoupons, setAvailableCoupons] = useState([]);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountTab, setAccountTab] = useState("profile");
  const [checkoutMounted, setCheckoutMounted] = useState(false);
  const [accountMounted, setAccountMounted] = useState(false);
  // The session token itself is never stored in page storage any more: the API
  // keeps it in an httpOnly cookie, and this state only tracks "am I signed in".
  const [userToken, setUserToken] = useState("");
  const [user, setUser] = useState(null);
  const [deliveryLocation, setDeliveryLocation] = useState(() => {
    try {
      return JSON.parse(
        localStorage.getItem("dealroot_delivery_location") || "null"
      );
    } catch {
      return null;
    }
  });

  // Amazon-style "Deliver to": mark a saved address as the default delivery
  // location (persisted to the account, shown in the navbar).
  const selectDefaultAddress = async (index) => {
    const list = Array.isArray(user?.addresses) ? user.addresses : [];
    if (!userToken || !list[index]) return false;

    const updated = list.map((a, i) => ({
      ...a,
      isDefault: i === index,
    }));

    try {
      const response = await fetch(`${API_URL}/api/auth/me`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({
          name: user.name,
          phone: user.phone,
          addresses: updated,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        showToast?.(data.message || "Could not update delivery address");
        return false;
      }

      setUser(data.user);

      // Choosing a saved address supersedes any GPS-detected location, so
      // the navbar switches back to showing this saved address.
      setDeliveryLocation(null);
      localStorage.removeItem("dealroot_delivery_location");

      showToast?.("Delivery address updated");
      return true;
    } catch {
      showToast?.("Could not update delivery address");
      return false;
    }
  };

  // "Use my current location": store the GPS-detected state/city so the
  // navbar shows it and checkout can prefill + ask for the full address.
  const useCurrentLocation = (location) => {
    const next = {
      stateLabel: location?.stateLabel || "",
      stateValue: location?.stateValue || "",
      city: location?.city || "",
    };

    setDeliveryLocation(next);
    localStorage.setItem("dealroot_delivery_location", JSON.stringify(next));
    showToast?.(
      next.city
        ? `📍 Location set: ${next.city}, ${next.stateLabel}`
        : `📍 Location set: ${next.stateLabel}`
    );
  };

  const showToast = (message, action = null) => {
    setToast(message);
    setToastAction(action);

    // Clear any pending timer so a previous toast can never wipe out
    // the current one early.
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      setToast("");
      setToastAction(null);
    }, 2400);
  };

  const openAdmin = () => {
    window.location.hash = "admin";
    setIsAdminPage(true);
  };

  const closeAdmin = () => {
    try {
      if (window.location.hash === "#admin") {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search
        );
      }
    } catch {
      window.location.hash = "";
    }
    setIsAdminPage(false);
  };

  const logOutCustomer = () => {
    // Forget the PostHog person so the next visitor on this device is not
    // attributed to the customer who just logged out.
    resetAnalytics();

    // Clear the httpOnly session cookie on the API too, not just local state.
    fetch(`${API_URL}/api/auth/logout`, { method: "POST" }).catch(() => {});

    localStorage.removeItem("dealroot_user_token");
    localStorage.removeItem("dealroot_user");
    localStorage.removeItem("dealroot_cart");
    localStorage.removeItem("dealroot_checkout_details");
    localStorage.removeItem("dealroot_delivery_location");

    // Clear the backend's abandoned-cart snapshot so no recovery email goes
    // out for a cart the user just dismissed.
    if (userToken) {
      fetch(`${API_URL}/api/cart/save`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({ items: [] }),
      }).catch(() => {});
    }

    setUserToken("");
    setUser(null);
    setCart([]);
    setWishlist([]);
    setCartOpen(false);
    setWishlistOpen(false);
    setCheckoutOpen(false);
    showToast("You have been logged out");
  };

  const saveCustomerAuth = (token, nextUser) => {
    // Drop the token older builds left behind, then mark the session in memory.
    localStorage.removeItem("dealroot_user_token");
    setUserToken(token || "cookie-session");
    setUser(nextUser);

    // Identify right after login/signup so checkout and order events belong to
    // the customer instead of an anonymous visitor.
    identifyUser(nextUser);

    if (pendingCheckoutMode) {
      const mode = pendingCheckoutMode;
      setPendingCheckoutMode("");
      setAccountOpen(false);
      if (
        (mode === "buy_now" && buyNowItems?.length) ||
        (mode === "cart" && cart.length > 0)
      ) {
        setCheckoutOpen(true);
      }
    }
  };

  // Warm the checkout chunk as soon as the bag has something in it, so the
  // first "Proceed to checkout" tap opens the modal instead of a spinner.
  useEffect(() => {
    if (!cart.length) return undefined;

    const timer = window.setTimeout(() => {
      prefetchCheckoutModal().catch(() => {});
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [cart.length]);

  useEffect(() => {
    if (checkoutOpen) {
      setCheckoutMounted(true);
      if (window.history.state?.dealrootModal !== "checkout") {
        window.history.pushState({ dealrootModal: "checkout" }, "");
      }
      const onPopState = () => {
        setCheckoutOpen(false);
        setBuyNowItems(null);
      };
      window.addEventListener("popstate", onPopState);
      return () => {
        window.removeEventListener("popstate", onPopState);
      };
    }
  }, [checkoutOpen]);

  const closeCheckout = () => {
    setCheckoutOpen(false);
    setBuyNowItems(null);
    if (window.history.state?.dealrootModal === "checkout") {
      window.history.back();
    }
  };

  useEffect(() => {
    if (accountOpen) setAccountMounted(true);
  }, [accountOpen]);

  // Ask the API who is signed in (the httpOnly cookie rides along) instead of
  // reading a token from localStorage. A missing session simply means guest.
  useEffect(() => {
    let cancelled = false;

    localStorage.removeItem("dealroot_user_token");

    const restoreCustomer = async () => {
      try {
        const response = await fetch(`${API_URL}/api/auth/me`);
        if (!response.ok) return;

        const data = await response.json();
        if (cancelled || !data?.user) return;

        setUser(data.user);
        setUserToken("cookie-session");
        // Re-link the restored session to its PostHog person.
        identifyUser(data.user);
      } catch {
        // No session (or offline): stay signed out and keep the local cart.
      }
    };

    restoreCustomer();

    return () => {
      cancelled = true;
    };
  }, []);

  // Abandoned cart recovery: snapshot a logged-in user's cart so the backend
  // can email a reminder + discount coupon if they don't check out.
  const cartSaveTimer = useRef(null);

  useEffect(() => {
    if (!userToken) return undefined;

    window.clearTimeout(cartSaveTimer.current);

    cartSaveTimer.current = window.setTimeout(() => {
      // The backend re-derives title/brand/price/image from its own catalogue,
      // so only the product id + quantity are sent.
      fetch(`${API_URL}/api/cart/save`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({
          items: cart.map((item) => ({
            productId: item.id,
            quantity: item.quantity,
          })),
        }),
      }).catch(() => {});
    }, 2000);

    return () => window.clearTimeout(cartSaveTimer.current);
  }, [cart, userToken]);

  const loadBanner = async () => {
  try {
    const response = await fetch(`${API_URL}/api/banners/active`);
    const data = await response.json();

    if (response.ok && data.success) {
      setBanners(data.banners || (data.banner ? [data.banner] : []));
    } else {
      setBanners([]);
    }
  } catch {
    setBanners([]);
  }
};

  const loadProducts = useCallback(async () => {
    try {
      setLoadingProducts(true);
      setProductsError("");

      const params = new URLSearchParams();

      if (activeCategory !== "All") {
        params.set("category", activeCategory);
      }

      if (activeDeal !== "none") {
        params.set("dealType", activeDeal);
      }

      if (search.trim()) {
        params.set("search", search.trim());
      }

      const query = params.toString();
      // Keep signed-in and guest results in separate cache buckets.
      const cacheKey = `dealroot_products_${userToken ? "member" : "guest"}_${query || "all"}`;
      const cachedRaw = localStorage.getItem(cacheKey);

      // Serve from cache if fresh (< 2 minutes old), show immediately,
      // then fetch fresh data in the background.
      if (cachedRaw) {
        try {
          const cached = JSON.parse(cachedRaw);
          const age = Date.now() - (cached.ts || 0);

          if (age < 2 * 60 * 1000) {
            setProducts(cached.products || []);
            setLoadingProducts(false);
            // Still fetch fresh data, but don't show spinner.
          }
        } catch {
          // ignore corrupt cache
        }
      }

      const response = await fetch(
        `${API_URL}/api/products${query ? `?${query}` : ""}`,
        {
          // Signed-in members must bypass the browser HTTP cache: the guest
          // response is cached as "public".
          cache: userToken ? "no-store" : "default",
          headers: userToken
            ? { Authorization: `Bearer ${userToken}` }
            : undefined,
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Products could not be loaded");
      }

      // The Tryout program is discontinued — hide any leftover Tryout-only
      // products so they can never reappear in the storefront catalogue.
      const mapped = (data.products || [])
        .filter((product) => !product.tryoutOnly)
        .map((product) => ({
        id: product._id,
        brand: product.brand,
        name: product.title,
        category: product.category,
        price: product.price,
        originalPrice: product.mrp,
        rating: product.rating,
        reviews: Number(product.reviews || 0).toLocaleString("en-IN"),
        badge: product.badge || "",
        dealType: product.dealType || "none",
        freeDelivery: Boolean(product.freeDelivery),
        isDropship: Boolean(product.isDropship),
        image: product.images?.[0] || product.image || fallbackImage,
        stock: product.stock,
        createdAt: product.createdAt || "",
        marketplaceLinks: Array.isArray(product.marketplaceLinks)
          ? product.marketplaceLinks.filter(
              (link) => link?.platform && link?.url
            )
          : [],
        buyLink: product.buyLink || "",
        buyLinkLabel: product.buyLinkLabel || "",
        buyLinkTerms: product.buyLinkTerms || "",
        tnc: product.tnc || "",
      }));

      setProducts(mapped);

      // Persist to localStorage so next visit loads instantly.
      try {
        localStorage.setItem(
          cacheKey,
          JSON.stringify({ ts: Date.now(), products: mapped })
        );
      } catch {
        // quota exceeded — ignore silently
      }
    } catch {
      setProducts([]);
      setProductsError(
        "Could not load products. Please make sure the backend server is running."
      );
    } finally {
      setLoadingProducts(false);
    }
  }, [activeCategory, activeDeal, search, userToken]);

  useEffect(() => {
    const timer = window.setTimeout(loadProducts, 300);
    return () => window.clearTimeout(timer);
  }, [loadProducts]);

  useEffect(() => {
  loadBanner();
}, []);

  // Load categories from the server so every browser/device sees the same
  // list. Falls back to localStorage if the API is unreachable.
  useEffect(() => {
    const loadCategories = async () => {
      try {
        const response = await fetch(`${API_URL}/api/categories`);
        const data = await response.json();

        if (response.ok && data.success && Array.isArray(data.categories)) {
          const serverList = data.categories.map((category) => ({
            name: category.name,
            emoji: category.emoji,
            color: category.color,
          }));

          if (serverList.length > 0) {
            // Merge with any locally-added categories instead of replacing,
            // so a slow response can never wipe out a just-added category.
            setCategories((current) => {
              const merged = [...serverList];

              current.forEach((category) => {
                const exists = merged.some(
                  (item) =>
                    item.name.toLowerCase() ===
                    category.name.toLowerCase()
                );

                if (!exists) {
                  merged.push(category);
                }
              });

              saveStoredCategories(merged);
              return merged;
            });
          }
        }
      } catch {
        // keep the localStorage fallback
      }
    };

    loadCategories();
  }, []);

  const filteredProducts = useMemo(() => {
    let list;

    if (bestsellersOnly) {
      list = products.filter(
        (product) =>
          Number(product.price) < 200 &&
          Number.isFinite(Number(product.price))
      );
    } else if (newArrivalsOnly) {
      list = [...products].sort((a, b) => {
        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return timeB - timeA;
      });
    } else {
      list = products;
    }

    // Push out-of-stock products to the bottom so customers see
    // available items first.
    return [...list].sort((a, b) => {
      const aOOS = a.stock <= 0 ? 1 : 0;
      const bOOS = b.stock <= 0 ? 1 : 0;
      return aOOS - bOOS;
    });
  }, [products, bestsellersOnly, newArrivalsOnly]);

  const showCategory = (category) => {
    setBestsellersOnly(false);
    setNewArrivalsOnly(false);
    setActiveDeal("none");
    setActiveCategory(category);
  };

  const showDeal = (dealType) => {
    setBestsellersOnly(false);
    setNewArrivalsOnly(false);
    setActiveCategory("All");
    setActiveDeal(dealType);

    window.setTimeout(() => {
      document
        .getElementById("products")
        ?.scrollIntoView({ behavior: "smooth" });
    }, 80);
  };

  const showAllProducts = () => {
    setBestsellersOnly(false);
    setNewArrivalsOnly(false);
    setActiveDeal("none");
    setActiveCategory("All");
  };

  const showBestsellers = () => {
    setBestsellersOnly(true);
    setNewArrivalsOnly(false);
    setActiveDeal("none");
    setActiveCategory("All");

    window.setTimeout(() => {
      document
        .getElementById("products")
        ?.scrollIntoView({ behavior: "smooth" });
    }, 80);
  };

  const showNewArrivals = () => {
    setNewArrivalsOnly(true);
    setBestsellersOnly(false);
    setActiveDeal("none");
    setActiveCategory("All");

    window.setTimeout(() => {
      document
        .getElementById("products")
        ?.scrollIntoView({ behavior: "smooth" });
    }, 80);
  };

  const addToCart = (product, quantity = 1) => {
  const qty = Math.max(1, Number(quantity) || 1);
  const stockLimit = Number(product.stock);

  if (stockLimit <= 0) {
    showToast("This product is currently out of stock");
    return;
  }

  const existingInCart = cart.find((item) => item.id === product.id);
  const availableToAdd = Number.isFinite(stockLimit)
    ? Math.max(0, stockLimit - (existingInCart?.quantity || 0))
    : qty;
  const addedQty = Math.min(qty, availableToAdd);

  if (addedQty <= 0) {
    showToast(`Only ${product.stock} item(s) available`);
    return;
  }

  setCart((currentCart) => {
    const existing = currentCart.find(
      (item) => item.id === product.id
    );

    if (existing) {
      const nextQuantity = existing.quantity + qty;

      if (nextQuantity > product.stock) {
        showToast(`Only ${product.stock} item(s) available`);

        return currentCart.map((item) =>
          item.id === product.id
            ? { ...item, quantity: product.stock }
            : item
        );
      }

      return currentCart.map((item) =>
        item.id === product.id
          ? { ...item, quantity: nextQuantity }
          : item
      );
    }

    return [
      ...currentCart,
      {
        ...product,
        quantity: Math.min(qty, product.stock),
      },
    ];
  });

  captureEvent("add_to_cart", {
    productId: product.id,
    productName: product.name,
    category: product.category,
    price: Number(product.price) || 0,
    quantity: addedQty,
    currency: "INR",
  });

  showToast("Product added to cart!", {
    label: "View Bag",
    onClick: () => setCartOpen(true),
  });
};

  // Express Buy Now: opens Checkout directly for the chosen product & quantity
  // without altering or clearing the customer's existing saved cart.
  const buyNow = (product, quantity = 1) => {
    const stockLimit = Number(product?.stock);
    if (!product || (Number.isFinite(stockLimit) && stockLimit <= 0)) {
      showToast("This product is currently out of stock");
      return;
    }

    const qty = Math.max(1, Number(quantity) || 1);
    const finalQty = Number.isFinite(stockLimit)
      ? Math.min(qty, stockLimit)
      : qty;

    setBuyNowItems([{ ...product, quantity: finalQty }]);
    setCartOpen(false);

    if (!user || !userToken) {
      setPendingCheckoutMode("buy_now");
      showToast("Please login to place your order.");
      setAccountTab("login");
      setAccountOpen(true);
      return;
    }

    setCheckoutOpen(true);
  };

  const toggleWishlist = (product) => {
    if (!user) {
      showToast("Please sign in first to save items to your wishlist");
      setAccountOpen(true);
      return;
    }

    setWishlist((currentWishlist) => {
      const exists = currentWishlist.some((item) => item.id === product.id);
      showToast(exists ? "Removed from wishlist" : "Saved to wishlist");

      return exists
        ? currentWishlist.filter((item) => item.id !== product.id)
        : [...currentWishlist, { ...product }];
    });
  };

  const removeFromWishlist = (id) => {
    setWishlist((current) => current.filter((item) => item.id !== id));
  };

  const openWishlist = () => {
    if (!user) {
      showToast("Please sign in first to view your wishlist");
      setAccountOpen(true);
      return;
    }
    setCartOpen(false);
    setWishlistOpen(true);
  };

  const wishlistProducts = wishlist;

  const addCategory = async (name, emoji, color) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    if (categories.some((c) => c.name.toLowerCase() === cleanName.toLowerCase())) {
      showToast(`Category "${cleanName}" already exists`);
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/categories`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // Categories are admin-managed, so the API requires the admin token.
          Authorization: `Bearer ${
            sessionStorage.getItem("dealroot_admin_token") || ""
          }`,
        },
        body: JSON.stringify({
          name: cleanName,
          emoji: emoji.trim() || "✨",
          color: color || "#f5f5f5",
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Could not add category");
      }

      const next = [
        ...categories,
        {
          name: data.category.name,
          emoji: data.category.emoji,
          color: data.category.color,
        },
      ];
      setCategories(next);
      saveStoredCategories(next);
      showToast(`Category "${cleanName}" added`);
    } catch (error) {
      showToast(error.message);
    }
  };

  const removeCategory = async (name) => {
    try {
      const response = await fetch(
        `${API_URL}/api/categories/${encodeURIComponent(name)}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${
              sessionStorage.getItem("dealroot_admin_token") || ""
            }`,
          },
        }
      );

      // Remove from local state regardless of API response so the UI
      // stays responsive — the category may only exist locally.
      const next = categories.filter((c) => c.name !== name);
      setCategories(next);
      saveStoredCategories(next);

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        // 404 means the category was only local — that's fine.
        if (response.status !== 404) {
          showToast(data.message || "Could not remove category from server");
          return;
        }
      }

      showToast(`Category "${name}" removed`);
    } catch (error) {
      // Network error — still remove locally.
      const next = categories.filter((c) => c.name !== name);
      setCategories(next);
      saveStoredCategories(next);
      showToast(`Category "${name}" removed`);
    }
  };

  // Scroll to a home-page section from the mobile bottom nav. Works from any
  // route (jumps home first if needed) and always re-scrolls, even when the
  // URL hash is already set — plain anchor clicks silently no-op in that case.
  const scrollToHomeSection = (id) => {
    const scroll = () => {
      window.setTimeout(() => {
        document
          .getElementById(id)
          ?.scrollIntoView({ behavior: "smooth" });
      }, 80);
    };

    if (window.location.pathname !== "/") {
      navigate("/");
      window.setTimeout(scroll, 200);
      return;
    }

    scroll();
  };

  useEffect(() => {
    let active = true;

    fetch(`${API_URL}/api/store-settings`)
      .then((response) => response.json())
      .then((data) => {
        if (!active || !data?.success) return;

        const nextDeliveryFee = Number(data.deliveryFee);

        setStoreSettings({
          // ₹0 is a real value (free delivery is on) — `|| 59` would undo it.
          deliveryFee: Number.isFinite(nextDeliveryFee) ? nextDeliveryFee : 59,
          freeDeliveryThreshold: Number(data.freeDeliveryThreshold) || 999,
        });
      })
      .catch(() => {
        // Keep the defaults — the backend still decides the real charge.
      });

    return () => {
      active = false;
    };
    // Re-read when checkout opens: the admin may have changed the charge while
    // this tab was already open, and the order must not be priced differently
    // from the summary the customer is looking at.
  }, [checkoutOpen]);

  useEffect(() => {
    let active = true;
    const headers = userToken ? { Authorization: `Bearer ${userToken}` } : {};

    fetch(`${API_URL}/api/coupons/available`, { headers })
      .then((response) => response.json())
      .then((data) => {
        if (!active || !data?.success || !Array.isArray(data.coupons)) return;
        setAvailableCoupons(data.coupons);
      })
      .catch(() => {
        // Keep existing coupons list; Checkout still validates manually entered codes.
      });

    return () => {
      active = false;
    };
  }, [userToken, checkoutOpen]);

  const computeTotalsForItems = (items = []) => {
    const list = Array.isArray(items) ? items : [];
    const count = list.reduce((total, item) => total + (Number(item?.quantity) || 0), 0);
    const subtotal = list.reduce(
      (total, item) => total + (Number(item?.price) || 0) * (Number(item?.quantity) || 0),
      0
    );
    const paidItems = list.filter((item) => !item.isFreeGift);
    const shipsFree =
      paidItems.length > 0 &&
      paidItems.every((item) => item.freeDelivery === true);
    const delivery =
      subtotal === 0 ||
      shipsFree ||
      subtotal >= storeSettings.freeDeliveryThreshold
        ? 0
        : storeSettings.deliveryFee;
    return { count, subtotal, delivery, total: subtotal + delivery };
  };

  const { count: cartCount, delivery: cartDelivery } =
    computeTotalsForItems(cart);

  const isBuyNowCheckout = Boolean(buyNowItems?.length);
  const activeCheckoutItems = isBuyNowCheckout ? buyNowItems : cart;
  const { count: activeCheckoutCount, total: activeCheckoutTotal } =
    computeTotalsForItems(activeCheckoutItems);

  if (isAdminPage) {
    return (
      <>
        {toast && <div className="toast">✓ {toast}</div>}
        <Suspense fallback={<PageLoader />}>
          <AdminPanel
            apiUrl={API_URL}
            onBack={closeAdmin}
            showToast={showToast}
            categories={categories}
            onAddCategory={addCategory}
            onRemoveCategory={removeCategory}
          />
        </Suspense>
      </>
    );
  }

  return (
    <div className="app-shell">
      <RouteSeo />

      {toast && (
        <div className={`toast ${toastAction ? "toast-with-action" : ""}`}>
          <span className="toast-text">✓ {toast}</span>
          {toastAction && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                toastAction.onClick?.();
                setToast("");
                setToastAction(null);
              }}
            >
              {toastAction.label} →
            </button>
          )}
        </div>
      )}

      <Suspense fallback={null}>
        <CartDrawer
          isOpen={cartOpen}
          onClose={() => setCartOpen(false)}
          cart={cart}
          setCart={setCart}
          showToast={showToast}
          availableCoupons={availableCoupons}
          products={products}
          onAddProduct={addToCart}
            deliveryFee={cartDelivery}
            freeDeliveryThreshold={storeSettings.freeDeliveryThreshold}
          onCheckout={() => {
            if (!cart.length) {
              showToast("Your cart is empty");
              return;
            }
            captureEvent("cart_checkout_clicked", { itemCount: cartCount, signedIn: Boolean(user && userToken), currency: "INR" });
            setBuyNowItems(null);
            // Orders need an account: wallets, My Orders and prepaid payment
            // all hang off the signed-in customer. Send guests to sign in
            // first instead of letting them fill a checkout they cannot use.
            if (!user || !userToken) {
              setPendingCheckoutMode("cart");
              showToast("Please login to place your order.");
              setCartOpen(false);
              setAccountTab("login");
              setAccountOpen(true);
              return;
            }
            setCartOpen(false);
            setCheckoutOpen(true);
          }}
          onPrefetchCheckout={prefetchCheckoutModal}
        />
      </Suspense>

      <Suspense fallback={null}>
        <WishlistDrawer
          isOpen={wishlistOpen}
          onClose={() => setWishlistOpen(false)}
          products={wishlistProducts}
          onRemove={removeFromWishlist}
          addToCart={addToCart}
        />
      </Suspense>

      {checkoutMounted && (
        <Suspense fallback={<OverlayLoader label="Opening checkout" />}>
          <CheckoutModal
            isOpen={checkoutOpen}
            onClose={closeCheckout}
            cart={activeCheckoutItems}
            isBuyNow={isBuyNowCheckout}
            savedCartCount={cartCount}
            availableCoupons={availableCoupons}
            products={products}
            total={activeCheckoutTotal}
            storeDeliveryFee={storeSettings.deliveryFee}
            freeDeliveryThreshold={storeSettings.freeDeliveryThreshold}
            showToast={showToast}
            apiUrl={API_URL}
            user={user}
            userToken={userToken}
            onProfileUpdated={setUser}
            onOrderPlaced={(order) => {
              const orderItems = (
                order?.items?.length ? order.items : activeCheckoutItems
              ).filter((item) => !item?.freeGift && !item?.isFreeGift);
              const orderItemCount = orderItems.reduce(
                (sum, item) => sum + (Number(item?.quantity) || 1),
                0
              );
              const orderNumber = String(
                order?.orderNumber || order?._id || ""
              ).trim();
              captureEvent("order_placed", {
                orderNumber,
                eventId: buildPurchaseEventId(orderNumber),
                itemCount: orderItemCount || activeCheckoutCount,
                value: computeOrderRevenueValue(order, activeCheckoutTotal),
                currency: "INR",
                items: orderItems.map((item) => ({
                  id: extractCatalogItemId(item),
                  quantity: Number(item?.quantity) || 1,
                  price: Number(item?.price) || 0,
                })),
              });
              // Preserve the customer's existing shopping bag after an express
              // Buy Now order; clear cart only when checking out from Cart.
              if (!isBuyNowCheckout) {
                setCart([]);
              }
              loadProducts();
            }}
            deliveryLocation={deliveryLocation}
          />
        </Suspense>
      )}

      {accountMounted && (
        <Suspense fallback={null}>
          <AccountModal
            isOpen={accountOpen}
            onClose={() => {
              setAccountOpen(false);
              setPendingCheckoutMode("");
              if (!checkoutOpen) {
                setBuyNowItems(null);
              }
            }}
            apiUrl={API_URL}
            user={user}
            token={userToken}
            onAuth={saveCustomerAuth}
            onLogout={logOutCustomer}
            onUserUpdated={setUser}
            showToast={showToast}
            initialTab={accountTab}
            suppressPostAuthRedirect={Boolean(pendingCheckoutMode)}
          />
        </Suspense>
      )}

<Suspense fallback={null}>
  <Navbar
    search={search}
    setSearch={setSearch}
    openAdmin={openAdmin}
    user={user}
    wishlist={wishlist}
    cartCount={cartCount}
    setAccountOpen={setAccountOpen}
    setAccountTab={setAccountTab}
    onSelectAddress={selectDefaultAddress}
    onUseCurrentLocation={useCurrentLocation}
    deliveryLocation={deliveryLocation}
    setCartOpen={setCartOpen}
    openWishlist={openWishlist}
    showBestsellers={showBestsellers}
    showAllProducts={showAllProducts}
    showNewArrivals={showNewArrivals}
    categories={categories}
    showCategory={showCategory}
    searchResults={filteredProducts}
    searchLoading={loadingProducts}
  />
</Suspense>

<Suspense fallback={<PageLoader />}>
<Routes>
  <Route
    path="/"
    element={
      <Home
        fallbackImage={fallbackImage}
        showAllProducts={showAllProducts}
        activeCategory={activeCategory}
        activeDeal={activeDeal}
        bestsellersOnly={bestsellersOnly}
        newArrivalsOnly={newArrivalsOnly}
        categories={categories}
        showCategory={showCategory}
        showDeal={showDeal}
        loadingProducts={loadingProducts}
        productsError={productsError}
        loadProducts={loadProducts}
        filteredProducts={filteredProducts}
        products={products}
        wishlist={wishlist}
        toggleWishlist={toggleWishlist}
        addToCart={addToCart}
        banners={banners}
        user={user}
        userToken={userToken}
        apiUrl={API_URL}
        setAccountOpen={setAccountOpen}
      />
    }
  />

  <Route path="/contact" element={<Contact />} />
  <Route path="/become-a-seller" element={<BecomeSeller />} />
  <Route path="/about" element={<About />} />
  <Route path="/brands" element={<Brands />} />
  <Route
    path="/wallet-redeem"
    element={
      <WalletRedeemProducts
        apiUrl={API_URL}
        addToCart={addToCart}
        toggleWishlist={toggleWishlist}
        wishlist={wishlist}
        fallbackImage={fallbackImage}
      />
    }
  />
  <Route path="/track" element={<TrackOrder apiUrl={API_URL} />} />
  <Route path="/track-order" element={<TrackOrder apiUrl={API_URL} />} />
  <Route
    path="/account"
    element={
      <AccountGate
        onOpen={() => {
          setAccountTab("orders");
          setAccountOpen(true);
        }}
      />
    }
  />
  <Route path="/privacy" element={<PrivacyPolicy />} />
  <Route path="/terms" element={<Terms />} />
  <Route path="/shipping" element={<ShippingPolicy />} />
  <Route path="/refund" element={<RefundPolicy />} />
  <Route
  path="/product/:id"
  element={
    <ProductDetails
      apiUrl={API_URL}
      addToCart={addToCart}
      buyNow={buyNow}
      toggleWishlist={toggleWishlist}
      wishlist={wishlist}
      fallbackImage={fallbackImage}
      showToast={showToast}
      user={user}
      userToken={userToken}
      storeSettings={storeSettings}
    />
  }
/>

{/* Unknown or stale URLs would otherwise render nothing at all under
    <Routes>, which is a blank page. Send those visitors to the storefront. */}
<Route path="*" element={<Navigate to="/" replace />} />
</Routes>
</Suspense>
<Suspense fallback={null}>
  <Footer />
</Suspense>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav">
        <div className="mobile-nav-items">
          <a
            href="#top"
            className="mobile-nav-item active"
            onClick={(event) => {
              event.preventDefault();
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <IconHome />
            <span className="mn-label">Home</span>
          </a>
          <a
            href="#products"
            className="mobile-nav-item"
            onClick={(event) => {
              event.preventDefault();
              scrollToHomeSection("products");
            }}
          >
            <IconGrid />
            <span className="mn-label">Categories</span>
          </a>
          <a
            href="#price-deals"
            className="mobile-nav-item"
            onClick={(event) => {
              event.preventDefault();
              scrollToHomeSection("price-deals");
            }}
          >
            <IconZap />
            <span className="mn-label">Deals</span>
          </a>
          <button
            type="button"
            className="mobile-nav-item"
            onClick={() => {
              setAccountTab("orders");
              setAccountOpen(true);
            }}
          >
            <IconPackage />
            <span className="mn-label">Orders</span>
          </button>
          <button
            type="button"
            className="mobile-nav-item"
            onClick={() => {
              setAccountTab("profile");
              setAccountOpen(true);
            }}
          >
            <IconUser />
            <span className="mn-label">Account</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default App;
