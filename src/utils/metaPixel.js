// Meta Pixel (Dataset) client-side tracking for DEALROOT.
// Controlled by VITE_META_PIXEL_ID so nothing loads or fires while empty,
// and strictly honors the visitor's analytics consent.
const META_PIXEL_ID = String(
  import.meta.env?.VITE_META_PIXEL_ID || ""
).trim();
const FBEVENTS_SRC = "https://connect.facebook.net/en_US/fbevents.js";
const FIRED_PURCHASES_KEY = "dealroot_meta_fired_purchases";
const MAX_STORED_PURCHASES = 50;

let pixelInitialised = false;
let consentGranted = true;
let lastPageView = { path: "", ts: 0 };
let lastCheckoutSig = { sig: "", ts: 0 };
const firedPurchaseIds = new Set();

const roundMoney = (amount) =>
  Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100;

const isValidPixelId = () => /^\d+$/.test(META_PIXEL_ID);

const loadStoredPurchases = () => {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FIRED_PURCHASES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch {
    return [];
  }
};

const hasPurchaseFired = (eventId) => {
  if (!eventId) return false;
  if (firedPurchaseIds.has(eventId)) return true;
  const stored = loadStoredPurchases();
  if (stored.includes(eventId)) {
    firedPurchaseIds.add(eventId);
    return true;
  }
  return false;
};

const markPurchaseFired = (eventId) => {
  if (!eventId) return;
  firedPurchaseIds.add(eventId);
  if (typeof window === "undefined") return;
  try {
    const stored = loadStoredPurchases().filter((id) => id !== eventId);
    stored.push(eventId);
    window.localStorage.setItem(
      FIRED_PURCHASES_KEY,
      JSON.stringify(stored.slice(-MAX_STORED_PURCHASES))
    );
  } catch {
    // Ignore storage quota/privacy mode errors; in-memory Set still guards this tab.
  }
};

const readCookie = (name) => {
  if (typeof document === "undefined" || !document.cookie) return "";
  const prefix = `${name}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return "";
};

/**
 * Resolve the canonical product catalog ID for any frontend cart item,
 * product object, or backend order subdocument. Order items have their own
 * Mongoose subdoc `_id`, so `product` / `productId` must win over `_id`.
 */
export const extractCatalogItemId = (item) =>
  String(
    item?.product?._id ||
      item?.product?.id ||
      (typeof item?.product === "string" ? item.product : "") ||
      item?.productId ||
      item?.id ||
      item?._id ||
      ""
  ).trim();

/**
 * Deterministic event ID shared between browser Pixel and backend Meta CAPI
 * so Meta deduplicates browser + server Purchase events cleanly.
 */
export const buildPurchaseEventId = (orderNumberOrId) => {
  const clean = String(orderNumberOrId || "").trim();
  return clean ? `purchase_${clean}` : "";
};

/**
 * Consistent Purchase revenue policy across all payment methods (prepaid,
 * partial-COD, full COD, coupons, wallet): net order value payable by the
 * customer including shipping, minus wallet store-credit redeemed.
 * (Coupons credit cashback post-delivery so order.totalAmount stays full.)
 */
export const computeOrderRevenueValue = (order, fallbackTotal = 0) => {
  if (!order || typeof order !== "object") {
    return Math.max(0, roundMoney(fallbackTotal));
  }
  const grossTotal = Number(order.totalAmount);
  if (!Number.isFinite(grossTotal)) {
    return Math.max(0, roundMoney(fallbackTotal));
  }
  const walletUsed = Math.max(0, Number(order.walletUsed) || 0);
  return Math.max(0, roundMoney(grossTotal - walletUsed));
};

export const getMetaBrowserIds = () => {
  if (!consentGranted || typeof window === "undefined") {
    return {};
  }
  const fbp = readCookie("_fbp");
  let fbc = readCookie("_fbc");
  if (!fbc) {
    try {
      const fbclid = new URLSearchParams(window.location.search).get("fbclid");
      if (fbclid) {
        fbc = `fb.1.${Date.now()}.${fbclid}`;
      }
    } catch {
      // Ignore malformed search query.
    }
  }
  return {
    ...(fbp ? { fbp } : {}),
    ...(fbc ? { fbc } : {}),
    eventSourceUrl: window.location.href,
  };
};

const injectFbqStub = () => {
  if (typeof window === "undefined" || window.fbq) return;

  const fbq = function (...args) {
    if (fbq.callMethod) {
      fbq.callMethod(...args);
    } else {
      fbq.queue.push(args);
    }
  };

  if (!window._fbq) window._fbq = fbq;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = "2.0";
  fbq.queue = [];
  // RouteSeo explicitly triggers standard PageView on SPA navigation so
  // automatic pushState PageView listeners (which fire trackCustom("PageView"))
  // don't hijack or double-fire, while allowDuplicatePageViews lets RouteSeo
  // emit standard PageView on every SPA route change.
  fbq.disablePushState = true;
  fbq.allowDuplicatePageViews = true;
  window.fbq = fbq;

  if (!document.querySelector(`script[src="${FBEVENTS_SRC}"]`)) {
    const script = document.createElement("script");
    script.async = true;
    script.src = FBEVENTS_SRC;
    const firstScript = document.getElementsByTagName("script")[0];
    if (firstScript?.parentNode) {
      firstScript.parentNode.insertBefore(script, firstScript);
    } else {
      document.head.appendChild(script);
    }
  }
};

const normalizeItems = (items = []) =>
  (Array.isArray(items) ? items : [])
    .filter((item) => !item?.isFreeGift && !item?.freeGift)
    .map((item) => {
      const id = extractCatalogItemId(item);
      if (!id) return null;
      return {
        id,
        quantity: Math.max(1, Number(item?.quantity) || 1),
        item_price: roundMoney(Number(item?.price) || 0),
      };
    })
    .filter(Boolean);

const buildCartPayload = (items = [], fallbackValue, fallbackCount) => {
  const contents = normalizeItems(items);
  const contentIds = [...new Set(contents.map((item) => item.id))];
  const computedCount = contents.reduce((sum, item) => sum + item.quantity, 0);
  const computedValue = roundMoney(
    contents.reduce((sum, item) => sum + item.item_price * item.quantity, 0)
  );
  const resolvedValue =
    fallbackValue !== undefined && fallbackValue !== null
      ? roundMoney(Number(fallbackValue) || 0)
      : computedValue;

  return {
    content_type: "product",
    ...(contentIds.length ? { content_ids: contentIds, contents } : {}),
    num_items: Number(fallbackCount) || computedCount || 1,
    value: Math.max(0, resolvedValue),
    currency: "INR",
  };
};

export const initMetaPixel = (hasConsent = true) => {
  consentGranted = Boolean(hasConsent);
  if (
    typeof window === "undefined" ||
    pixelInitialised ||
    !isValidPixelId() ||
    !consentGranted
  ) {
    return;
  }

  injectFbqStub();
  window.fbq("consent", "grant");
  window.fbq("init", META_PIXEL_ID);
  pixelInitialised = true;
};

export const setMetaPixelConsent = (granted) => {
  consentGranted = Boolean(granted);
  if (typeof window === "undefined") return;

  if (!consentGranted) {
    if (pixelInitialised && typeof window.fbq === "function") {
      window.fbq("consent", "revoke");
    }
    return;
  }

  if (pixelInitialised && typeof window.fbq === "function") {
    window.fbq("consent", "grant");
  } else {
    initMetaPixel(true);
  }
};

const trackStandard = (eventName, params, eventId) => {
  if (
    !pixelInitialised ||
    !consentGranted ||
    typeof window === "undefined" ||
    typeof window.fbq !== "function"
  ) {
    return;
  }

  if (eventId) {
    window.fbq("track", eventName, params || {}, { eventID: String(eventId) });
  } else if (params) {
    window.fbq("track", eventName, params);
  } else {
    window.fbq("track", eventName);
  }
};

export const trackMetaPageView = (path = "/") => {
  const now = Date.now();
  // Guard against React StrictMode's double-effect on initial mount.
  if (lastPageView.path === path && now - lastPageView.ts < 1000) return;
  lastPageView = { path, ts: now };
  trackStandard("PageView");
};

export const trackMetaEvent = (event, properties = {}) => {
  switch (event) {
    case "view_product": {
      const id = String(properties.productId || "").trim();
      trackStandard("ViewContent", {
        content_type: "product",
        ...(id ? { content_ids: [id] } : {}),
        content_name: properties.productName || "",
        content_category: properties.category || "",
        value: roundMoney(Number(properties.price) || 0),
        currency: properties.currency || "INR",
      });
      break;
    }
    case "add_to_cart": {
      const id = String(properties.productId || "").trim();
      const quantity = Math.max(1, Number(properties.quantity) || 1);
      const unitPrice = roundMoney(Number(properties.price) || 0);
      trackStandard("AddToCart", {
        content_type: "product",
        ...(id
          ? {
              content_ids: [id],
              contents: [{ id, quantity, item_price: unitPrice }],
            }
          : {}),
        quantity,
        num_items: quantity,
        content_name: properties.productName || "",
        content_category: properties.category || "",
        value: roundMoney(unitPrice * quantity),
        currency: properties.currency || "INR",
      });
      break;
    }
    case "checkout_started": {
      const payload = buildCartPayload(
        properties.items,
        properties.value,
        properties.itemCount
      );
      const sig = `${(payload.content_ids || []).join(",")}:${payload.num_items}:${payload.value}`;
      const now = Date.now();
      if (lastCheckoutSig.sig === sig && now - lastCheckoutSig.ts < 300) {
        return;
      }
      lastCheckoutSig = { sig, ts: now };
      trackStandard("InitiateCheckout", payload);
      break;
    }
    case "add_payment_info": {
      const payload = buildCartPayload(
        properties.items,
        properties.value,
        properties.itemCount
      );
      trackStandard(
        "AddPaymentInfo",
        {
          ...payload,
          ...(properties.paymentType
            ? { payment_type: String(properties.paymentType) }
            : {}),
        },
        properties.eventId || undefined
      );
      break;
    }
    case "order_placed": {
      const orderId = String(
        properties.orderNumber || properties.orderId || ""
      ).trim();
      if (!orderId) return;

      const eventId = String(
        properties.eventId || buildPurchaseEventId(orderId)
      ).trim();
      if (hasPurchaseFired(eventId)) return;

      markPurchaseFired(eventId);
      lastCheckoutSig = { sig: "", ts: 0 };
      trackStandard(
        "Purchase",
        {
          ...buildCartPayload(
            properties.items,
            properties.value,
            properties.itemCount
          ),
          order_id: orderId,
        },
        eventId
      );
      break;
    }
    case "sign_up": {
      trackStandard("CompleteRegistration", {
        status: true,
      });
      break;
    }
    default:
      break;
  }
};
