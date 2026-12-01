import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const metaPixelPath = path.resolve(__dirname, "../src/utils/metaPixel.js");

const storage = new Map();
const fbqCalls = [];

function installBrowserStub() {
  fbqCalls.length = 0;
  storage.clear();

  globalThis.window = {
    location: {
      href: "https://www.dealroot.store/product/69aa00000000000000000001?fbclid=testclid",
      search: "?fbclid=testclid",
      origin: "https://www.dealroot.store",
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
  };
  globalThis.document = {
    cookie: "_fbp=fb.1.1700000000.999999",
    querySelector: () => null,
    getElementsByTagName: () => [{ parentNode: { insertBefore: () => {} } }],
    head: { appendChild: () => {} },
    createElement: (tag) => ({ tagName: tag }),
  };

  // Pre-seed spy wrapper around fbq after init injects stub or capture directly
}

let loadCounter = 0;

async function loadMetaPixelWithId(pixelId = "1709920297318752") {
  installBrowserStub();
  const src =
    fs
      .readFileSync(metaPixelPath, "utf8")
      .replace(
        /import\.meta\.env\?\.VITE_META_PIXEL_ID/g,
        JSON.stringify(pixelId)
      ) + `\n// test-instance-${++loadCounter}\n`;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(src, "utf8").toString("base64")}`;
  const mod = await import(dataUrl);

  mod.initMetaPixel(true);
  // Wrap window.fbq so all track/init calls are recorded while preserving stub flags
  const origQueue = globalThis.window.fbq.queue;
  const wrapped = function (...args) {
    fbqCalls.push(args);
  };
  wrapped.disablePushState = globalThis.window.fbq.disablePushState;
  wrapped.allowDuplicatePageViews =
    globalThis.window.fbq.allowDuplicatePageViews;
  wrapped.queue = origQueue;
  // Move initial grant/init calls into fbqCalls too
  for (const args of origQueue) fbqCalls.push(args);
  globalThis.window.fbq = wrapped;
  return mod;
}

test("initializes Meta Pixel once, grants consent, and configures SPA PageView flags", async () => {
  const mod = await loadMetaPixelWithId("1709920297318752");
  assert.equal(globalThis.window.fbq.disablePushState, true);
  assert.equal(globalThis.window.fbq.allowDuplicatePageViews, true);
  assert.deepEqual(fbqCalls[0], ["consent", "grant"]);
  assert.deepEqual(fbqCalls[1], ["init", "1709920297318752"]);

  // Second init must be a no-op
  mod.initMetaPixel(true);
  assert.equal(fbqCalls.length, 2);
});

test("PageView guards against StrictMode double mount and tracks route transitions", async () => {
  const mod = await loadMetaPixelWithId("1709920297318752");
  fbqCalls.length = 0;

  mod.trackMetaPageView("/");
  mod.trackMetaPageView("/"); // StrictMode double-effect -> suppressed
  assert.equal(fbqCalls.length, 1);
  assert.deepEqual(fbqCalls[0], ["track", "PageView"]);

  mod.trackMetaPageView("/product/69aa00000000000000000001");
  assert.equal(fbqCalls.length, 2);
  assert.deepEqual(fbqCalls[1], ["track", "PageView"]);
});

test("ViewContent, AddToCart, InitiateCheckout, and AddPaymentInfo emit required Meta parameters", async () => {
  const mod = await loadMetaPixelWithId("1709920297318752");
  fbqCalls.length = 0;

  mod.trackMetaEvent("view_product", {
    productId: "69aa00000000000000000001",
    productName: "Sanfe Glow Mask",
    category: "Skincare",
    price: 99,
    currency: "INR",
  });
  assert.deepEqual(fbqCalls.at(-1), [
    "track",
    "ViewContent",
    {
      content_type: "product",
      content_ids: ["69aa00000000000000000001"],
      content_name: "Sanfe Glow Mask",
      content_category: "Skincare",
      value: 99,
      currency: "INR",
    },
  ]);

  mod.trackMetaEvent("add_to_cart", {
    productId: "69aa00000000000000000001",
    productName: "Sanfe Glow Mask",
    category: "Skincare",
    price: 99,
    quantity: 2,
    currency: "INR",
  });
  assert.deepEqual(fbqCalls.at(-1), [
    "track",
    "AddToCart",
    {
      content_type: "product",
      content_ids: ["69aa00000000000000000001"],
      contents: [{ id: "69aa00000000000000000001", quantity: 2, item_price: 99 }],
      quantity: 2,
      num_items: 2,
      content_name: "Sanfe Glow Mask",
      content_category: "Skincare",
      value: 198,
      currency: "INR",
    },
  ]);

  // InitiateCheckout deduplicates identical re-renders
  const items = [{ id: "69aa00000000000000000001", quantity: 2, price: 99 }];
  mod.trackMetaEvent("checkout_started", { items, value: 207, itemCount: 2 });
  mod.trackMetaEvent("checkout_started", { items, value: 207, itemCount: 2 });
  const checkoutCalls = fbqCalls.filter((c) => c[1] === "InitiateCheckout");
  assert.equal(checkoutCalls.length, 1);
  assert.deepEqual(checkoutCalls[0][2], {
    content_type: "product",
    content_ids: ["69aa00000000000000000001"],
    contents: [{ id: "69aa00000000000000000001", quantity: 2, item_price: 99 }],
    num_items: 2,
    value: 207,
    currency: "INR",
  });

  // AddPaymentInfo supports partial COD, online, cod, wallet
  mod.trackMetaEvent("add_payment_info", {
    items,
    value: 207,
    itemCount: 2,
    paymentType: "partial_cod",
  });
  assert.deepEqual(fbqCalls.at(-1), [
    "track",
    "AddPaymentInfo",
    {
      content_type: "product",
      content_ids: ["69aa00000000000000000001"],
      contents: [{ id: "69aa00000000000000000001", quantity: 2, item_price: 99 }],
      num_items: 2,
      value: 207,
      currency: "INR",
      payment_type: "partial_cod",
    },
  ]);
});

test("Purchase uses canonical product IDs, partial-COD revenue (₹207), stable eventID, and prevents duplicates", async () => {
  const mod = await loadMetaPixelWithId("1709920297318752");
  fbqCalls.length = 0;

  const orderPayload = {
    orderNumber: "DR-1796094805117-9242",
    eventId: mod.buildPurchaseEventId("DR-1796094805117-9242"),
    itemCount: 1,
    value: mod.computeOrderRevenueValue({
      totalAmount: 207,
      walletUsed: 0,
    }),
    currency: "INR",
    items: [
      {
        id: mod.extractCatalogItemId({
          _id: "order_subdoc_id_should_not_win",
          product: "69aa00000000000000000001",
        }),
        quantity: 1,
        price: 198,
      },
    ],
  };

  mod.trackMetaEvent("order_placed", orderPayload);
  mod.trackMetaEvent("order_placed", orderPayload); // duplicate / modal reopen / refresh

  const purchaseCalls = fbqCalls.filter((c) => c[1] === "Purchase");
  assert.equal(purchaseCalls.length, 1);
  assert.deepEqual(purchaseCalls[0], [
    "track",
    "Purchase",
    {
      content_type: "product",
      content_ids: ["69aa00000000000000000001"],
      contents: [{ id: "69aa00000000000000000001", quantity: 1, item_price: 198 }],
      num_items: 1,
      value: 207,
      currency: "INR",
      order_id: "DR-1796094805117-9242",
    },
    { eventID: "purchase_DR-1796094805117-9242" },
  ]);
});

test("setMetaPixelConsent(false) revokes consent and blocks subsequent events", async () => {
  const mod = await loadMetaPixelWithId("1709920297318752");
  fbqCalls.length = 0;

  mod.setMetaPixelConsent(false);
  assert.deepEqual(fbqCalls[0], ["consent", "revoke"]);
  mod.trackMetaEvent("view_product", {
    productId: "69aa00000000000000000001",
    price: 99,
  });
  assert.equal(fbqCalls.length, 1);
});
