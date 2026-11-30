// Meta Pixel (Dataset) client-side tracking for DEALROOT.
// Controlled by VITE_META_PIXEL_ID so nothing loads or fires while empty,
// and strictly honors the visitor's analytics consent.
const META_PIXEL_ID = String(import.meta.env.VITE_META_PIXEL_ID || "").trim();
const FBEVENTS_SRC = "https://connect.facebook.net/en_US/fbevents.js";

let pixelInitialised = false;
let consentGranted = true;
let lastPageView = { path: "", ts: 0 };

const isValidPixelId = () => /^\d+$/.test(META_PIXEL_ID);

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
  items
    .map((item) => {
      const id = String(
        item?.id || item?._id || item?.product?._id || item?.product || ""
      ).trim();
      if (!id) return null;
      return {
        id,
        quantity: Math.max(1, Number(item?.quantity) || 1),
        item_price: Number(item?.price) || 0,
      };
    })
    .filter(Boolean);

const buildCartPayload = (items = [], fallbackValue, fallbackCount) => {
  const contents = normalizeItems(items);
  const contentIds = contents.map((item) => item.id);
  const computedCount = contents.reduce((sum, item) => sum + item.quantity, 0);
  const computedValue = contents.reduce(
    (sum, item) => sum + item.item_price * item.quantity,
    0
  );

  return {
    content_type: "product",
    ...(contentIds.length ? { content_ids: contentIds, contents } : {}),
    num_items: Number(fallbackCount) || computedCount || 1,
    value: Number(fallbackValue ?? computedValue) || 0,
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
  if (lastPageView.path === path && now - lastPageView.ts < 250) return;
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
        value: Number(properties.price) || 0,
        currency: properties.currency || "INR",
      });
      break;
    }
    case "add_to_cart": {
      const id = String(properties.productId || "").trim();
      const quantity = Math.max(1, Number(properties.quantity) || 1);
      const unitPrice = Number(properties.price) || 0;
      trackStandard("AddToCart", {
        content_type: "product",
        ...(id
          ? {
              content_ids: [id],
              contents: [{ id, quantity, item_price: unitPrice }],
            }
          : {}),
        content_name: properties.productName || "",
        content_category: properties.category || "",
        value: unitPrice * quantity,
        currency: properties.currency || "INR",
      });
      break;
    }
    case "checkout_started": {
      trackStandard(
        "InitiateCheckout",
        buildCartPayload(
          properties.items,
          properties.value,
          properties.itemCount
        )
      );
      break;
    }
    case "order_placed": {
      const orderId = String(
        properties.orderNumber || properties.orderId || ""
      ).trim();
      trackStandard(
        "Purchase",
        {
          ...buildCartPayload(
            properties.items,
            properties.value,
            properties.itemCount
          ),
          ...(orderId ? { order_id: orderId } : {}),
        },
        orderId || undefined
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
