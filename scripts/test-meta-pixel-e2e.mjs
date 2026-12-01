import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOPPING_DIR = path.resolve(__dirname, "..");
const CHROME_PATH =
  process.env.CHROME_PATH ||
  "C:/Program Files/Google/Chrome/Application/chrome.exe";

const MOCK_PROD_ID = "69aa11223344556677889901";
const MOCK_PROD_2_ID = "69aa11223344556677889902";

const MOCK_PRODUCTS = [
  {
    _id: MOCK_PROD_ID,
    brand: "Sanfe",
    title: "Sanfe Glow Detan Face Mask",
    category: "Skincare",
    price: 198,
    mrp: 655,
    rating: 4.6,
    reviews: 120,
    stock: 5,
    images: ["https://www.dealroot.store/logo.png"],
    freeDelivery: false,
    isDropship: false,
  },
  {
    _id: MOCK_PROD_2_ID,
    brand: "Brillare",
    title: "Brillare Rosemary Hair Serum",
    category: "Haircare",
    price: 299,
    mrp: 995,
    rating: 4.8,
    reviews: 84,
    stock: 4,
    images: ["https://www.dealroot.store/logo.png"],
    freeDelivery: false,
    isDropship: false,
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until timeout
    }
    await sleep(200);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        const list = this.handlers.get(msg.method) || [];
        for (const fn of list) fn(msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }
  async eval(expr) {
    const res = await this.send("Runtime.evaluate", {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          "Eval failed"
      );
    }
    return res.result?.value;
  }
  close() {
    this.ws.close();
  }
}

function parseTrRequest(url, postData) {
  const u = new URL(url);
  const params = new URLSearchParams(u.search);
  if (postData) {
    for (const [k, v] of new URLSearchParams(postData).entries()) {
      params.set(k, v);
    }
  }
  const cd = {};
  for (const [k, v] of params.entries()) {
    if (k.startsWith("cd[") && k.endsWith("]")) {
      cd[k.slice(3, -1)] = v;
    }
  }
  return {
    id: params.get("id"),
    ev: params.get("ev"),
    eid: params.get("eid"),
    dl: params.get("dl"),
    cd,
  };
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

const distDir = path.join(SHOPPING_DIR, "dist");
assert.ok(
  fs.existsSync(path.join(distDir, "index.html")),
  "Run `npm run build` before `npm run test:e2e`"
);
assert.ok(
  fs.existsSync(CHROME_PATH),
  `Chrome binary not found at ${CHROME_PATH} (set CHROME_PATH env var)`
);

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "dealroot-e2e-"));
let previewServer = null;
let chromeProc = null;
let cdp = null;

try {
  previewServer = http.createServer((req, res) => {
    const reqPath = new URL(req.url, "http://127.0.0.1:4176").pathname;
    if (reqPath.startsWith("/_vercel/")) {
      res.writeHead(200, { "Content-Type": "application/javascript" });
      res.end("");
      return;
    }
    let filePath = path.join(distDir, reqPath === "/" ? "index.html" : reqPath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, "index.html");
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    });
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise((resolve) => previewServer.listen(4176, "127.0.0.1", resolve));

  chromeProc = spawn(
    CHROME_PATH,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--disable-blink-features=AutomationControlled",
      "--host-resolver-rules=MAP www.dealroot.store 127.0.0.1",
      "--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "--remote-debugging-port=9236",
      `--user-data-dir=${profileDir}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  await waitForHttp("http://127.0.0.1:9236/json/list");
  const targets = await (await fetch("http://127.0.0.1:9236/json/list")).json();
  const pageTarget = targets.find((t) => t.type === "page") || targets[0];

  cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
  await cdp.send("Fetch.enable", {
    patterns: [
      { urlPattern: "https://dealroot-backend.onrender.com/*" },
      { urlPattern: "*://*.facebook.com/tr*" },
      { urlPattern: "https://checkout.razorpay.com/*" },
    ],
  });

  const capturedTrEvents = [];
  let scenarioMode = "partial_cod_success";
  let lastCreateOrderItems = [];

  cdp.on("Fetch.requestPaused", async (req) => {
    const url = req.request.url;
    const respondJson = async (status, obj) => {
      const body = Buffer.from(JSON.stringify(obj), "utf8").toString("base64");
      await cdp.send("Fetch.fulfillRequest", {
        requestId: req.requestId,
        responseCode: status,
        responseHeaders: [
          { name: "Content-Type", value: "application/json" },
          { name: "Access-Control-Allow-Origin", value: "*" },
          { name: "Access-Control-Allow-Headers", value: "Content-Type, Authorization" },
          { name: "Access-Control-Allow-Methods", value: "GET, POST, PUT, OPTIONS" },
        ],
        body,
      });
    };

    if (req.request.method === "OPTIONS") {
      await cdp.send("Fetch.fulfillRequest", {
        requestId: req.requestId,
        responseCode: 204,
        responseHeaders: [
          { name: "Access-Control-Allow-Origin", value: "*" },
          { name: "Access-Control-Allow-Headers", value: "Content-Type, Authorization" },
          { name: "Access-Control-Allow-Methods", value: "GET, POST, PUT, OPTIONS" },
        ],
        body: "",
      });
      return;
    }

    if (url.startsWith("https://www.facebook.com/tr")) {
      const parsed = parseTrRequest(url, req.request.postData);
      if (parsed.ev && parsed.ev !== "SubscribedButtonClick" && parsed.ev !== "Microdata") {
        capturedTrEvents.push(parsed);
      }
      await cdp.send("Fetch.fulfillRequest", {
        requestId: req.requestId,
        responseCode: 200,
        responseHeaders: [
          { name: "Content-Type", value: "image/gif" },
          { name: "Access-Control-Allow-Origin", value: "*" },
        ],
        body: "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
      });
      return;
    }

    if (url.startsWith("https://checkout.razorpay.com/")) {
      const mockJs = `
        window.Razorpay = function(opts) {
          this.opts = opts;
          this.listeners = {};
          this.on = (ev, cb) => { this.listeners[ev] = cb; };
          this.open = () => {
            const mode = window.__MOCK_RZP_MODE || "success";
            setTimeout(() => {
              if (mode === "success") {
                opts.handler({
                  razorpay_order_id: opts.order_id,
                  razorpay_payment_id: "pay_mock_123",
                  razorpay_signature: "sig_mock_123"
                });
              } else if (mode === "failed") {
                if (this.listeners["payment.failed"]) this.listeners["payment.failed"]({});
                if (opts.modal?.ondismiss) opts.modal.ondismiss();
              } else if (mode === "cancel") {
                if (opts.modal?.ondismiss) opts.modal.ondismiss();
              }
            }, 50);
          };
        };
      `;
      await cdp.send("Fetch.fulfillRequest", {
        requestId: req.requestId,
        responseCode: 200,
        responseHeaders: [{ name: "Content-Type", value: "application/javascript" }],
        body: Buffer.from(mockJs, "utf8").toString("base64"),
      });
      return;
    }

    if (url.includes("/api/products/")) {
      const pid = url.split("/api/products/")[1]?.split("?")[0];
      const match = MOCK_PRODUCTS.find((p) => p._id === pid) || MOCK_PRODUCTS[0];
      return respondJson(200, { success: true, product: match });
    }
    if (url.includes("/api/products")) {
      return respondJson(200, { success: true, products: MOCK_PRODUCTS });
    }
    if (url.includes("/api/categories")) {
      return respondJson(200, { success: true, categories: [] });
    }
    if (url.includes("/api/banners")) {
      return respondJson(200, { success: true, banners: [] });
    }
    if (url.includes("/api/store-settings")) {
      return respondJson(200, {
        success: true,
        deliveryFee: 9,
        freeDeliveryThreshold: 999,
      });
    }
    if (url.includes("/api/coupons/available")) {
      return respondJson(200, {
        success: true,
        coupons: [
          {
            _id: "c_deal80",
            code: "DEAL80",
            discountType: "percentage",
            discountValue: 80,
            minimumOrder: 99,
            maximumDiscount: 500,
            paymentModes: ["cod", "prepaid"],
          },
        ],
      });
    }
    if (url.includes("/api/coupons/apply")) {
      const reqBody = JSON.parse(req.request.postData || "{}");
      const sub = Number(reqBody.subtotal) || 0;
      return respondJson(200, {
        success: true,
        discount: Math.round(sub * 0.8),
        paymentModes: ["cod", "prepaid"],
      });
    }
    if (url.includes("/api/reviews/")) {
      return respondJson(200, { success: true, reviews: [] });
    }
    if (url.includes("/api/auth/me")) {
      return respondJson(200, {
        success: true,
        user: {
          _id: "user_mock_1",
          name: "Harsh Mishra",
          email: "harsh@example.com",
          phone: "9876543210",
          state: "Uttar Pradesh",
          city: "Kanpur",
          address: "123 Civil Lines",
          pincode: "208001",
          walletBalance: 0,
        },
      });
    }
    if (url.includes("/api/payments/razorpay/create-order")) {
      const parsed = JSON.parse(req.request.postData || "{}");
      lastCreateOrderItems = parsed.items || [];
      if (scenarioMode === "create_order_fail") {
        return respondJson(400, { success: false, message: "Mock order creation failed" });
      }
      if (scenarioMode === "free_cod_success") {
        return respondJson(201, {
          success: true,
          orderNumber: "DR-TEST-COD-FREE",
          amount: 0,
          currency: "INR",
          order: {
            _id: "ord_free_1",
            orderNumber: "DR-TEST-COD-FREE",
            paymentMethod: "cod",
            deliveryChargePaid: false,
            deliveryFee: 0,
            codAmount: 198,
            totalAmount: 198,
            walletUsed: 0,
            items: [
              {
                _id: "subdoc_should_not_appear",
                product: MOCK_PROD_ID,
                price: 198,
                quantity: 1,
                freeGift: false,
              },
            ],
          },
        });
      }
      const orderNumMap = {
        prepaid_success: "DR-TEST-PREPAID-207",
        buy_now_success: "DR-TEST-BUYNOW-308",
        partial_cod_success: "DR-1796094805117-9242",
      };
      const isBuyNow = scenarioMode === "buy_now_success";
      return respondJson(201, {
        success: true,
        keyId: "rzp_test_mock",
        paymentSessionId: "69aa00000000000000000055",
        razorpayOrderId: `order_rzp_${scenarioMode}`,
        orderNumber: orderNumMap[scenarioMode] || "DR-1796094805117-9242",
        amount: isBuyNow ? 30800 : scenarioMode === "prepaid_success" ? 20700 : 900,
        currency: "INR",
      });
    }
    if (url.includes("/api/payments/razorpay/verify")) {
      if (scenarioMode === "buy_now_success") {
        return respondJson(201, {
          success: true,
          order: {
            _id: "ord_buynow_1",
            orderNumber: "DR-TEST-BUYNOW-308",
            paymentMethod: "razorpay",
            deliveryChargePaid: true,
            deliveryFee: 9,
            totalAmount: 308,
            walletUsed: 0,
            items: [
              {
                _id: "subdoc_buynow_1",
                product: MOCK_PROD_2_ID,
                price: 299,
                quantity: 1,
                freeGift: false,
              },
            ],
          },
        });
      }
      const ordNum =
        scenarioMode === "prepaid_success"
          ? "DR-TEST-PREPAID-207"
          : "DR-1796094805117-9242";
      return respondJson(201, {
        success: true,
        order: {
          _id: "ord_verified_1",
          orderNumber: ordNum,
          paymentMethod: scenarioMode === "prepaid_success" ? "razorpay" : "cod",
          deliveryChargePaid: scenarioMode !== "prepaid_success",
          deliveryChargeAmount: 9,
          deliveryFee: 9,
          codAmount: scenarioMode === "prepaid_success" ? 0 : 198,
          totalAmount: 207,
          walletUsed: 0,
          items: [
            {
              _id: "subdoc_line_id_999",
              product: MOCK_PROD_ID,
              price: 198,
              quantity: 1,
              freeGift: false,
            },
          ],
        },
      });
    }

    return respondJson(200, { success: true });
  });

  await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `localStorage.setItem("dealroot_user_token", "mock_jwt_token");`,
  });

  const waitForEventCount = async (evName, minCount, timeoutMs = 5000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const hits = capturedTrEvents.filter((e) => e.ev === evName);
      if (hits.length >= minCount) return hits;
      await sleep(100);
    }
    throw new Error(
      `Expected >= ${minCount} ${evName}, got ${capturedTrEvents.filter((e) => e.ev === evName).length}`
    );
  };

  // 1. Desktop (1280x800) Homepage visit -> 1 standard PageView
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp.send("Page.navigate", { url: "http://www.dealroot.store:4176/" });
  await waitForEventCount("PageView", 1);
  await sleep(400);
  assert.equal(capturedTrEvents.filter((e) => e.ev === "PageView").length, 1);

  // 2. Navigate to Product 1 Detail Page -> PageView + ViewContent
  await cdp.eval(`
    (async () => {
      for (let i = 0; i < 30; i++) {
        const link = document.querySelector('a[href*="/product/${MOCK_PROD_ID}"]');
        if (link) { link.click(); return true; }
        await new Promise(r => setTimeout(r, 100));
      }
      throw new Error("Product 1 link not found");
    })()
  `);
  await waitForEventCount("PageView", 2);
  const vcHits = await waitForEventCount("ViewContent", 1);
  assert.deepEqual(JSON.parse(vcHits[0].cd.content_ids), [MOCK_PROD_ID]);
  assert.equal(vcHits[0].cd.currency, "INR");
  assert.equal(Number(vcHits[0].cd.value), 198);

  // 3. Add to Cart + Cart quantity + & -
  await cdp.eval(`
    (async () => {
      for (let i = 0; i < 30; i++) {
        const btn = document.querySelector('.cart-btn');
        if (btn) { btn.click(); return true; }
        await new Promise(r => setTimeout(r, 100));
      }
      throw new Error("Add to cart button not found");
    })()
  `);
  await waitForEventCount("AddToCart", 1);

  await cdp.eval(`
    (async () => {
      const btn = document.querySelector('.toast-action');
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 200));
      const plus = Array.from(document.querySelectorAll('.quantity-control button')).find(b => b.textContent.trim() === '+');
      plus.click();
      await new Promise(r => setTimeout(r, 200));
      const minus = Array.from(document.querySelectorAll('.quantity-control button')).find(b => b.textContent.trim() === '−');
      minus.click();
    })()
  `);
  await waitForEventCount("AddToCart", 2);
  await sleep(250);
  assert.equal(capturedTrEvents.filter((e) => e.ev === "AddToCart").length, 2);

  // 4. Open Checkout -> InitiateCheckout & DEAL80 1-click coupon visibility + application
  await cdp.eval(`document.querySelector('.checkout-button').click()`);
  await waitForEventCount("InitiateCheckout", 1);

  const deal80Applied = await cdp.eval(`
    (async () => {
      for (let i = 0; i < 20; i++) {
        const card = Array.from(document.querySelectorAll('.coupon-card')).find(el => el.textContent.includes('DEAL80'));
        const btn = card?.querySelector('.coupon-apply');
        if (btn) {
          btn.click();
          await new Promise(r => setTimeout(r, 200));
          return document.querySelector('.coupon-message')?.textContent || '';
        }
        await new Promise(r => setTimeout(r, 100));
      }
      throw new Error("DEAL80 one-click coupon card not found");
    })()
  `);
  assert.ok(deal80Applied.includes("DEAL80") && deal80Applied.includes("158"), `Expected DEAL80 applied message, got: ${deal80Applied}`);

  // 5. Order creation failure -> NO AddPaymentInfo, NO Purchase
  scenarioMode = "create_order_fail";
  await cdp.eval(`document.querySelector('.checkout-submit').click()`);
  await sleep(250);
  assert.equal(capturedTrEvents.filter((e) => e.ev === "AddPaymentInfo").length, 0);
  assert.equal(capturedTrEvents.filter((e) => e.ev === "Purchase").length, 0);

  // 6. Payment failed -> AddPaymentInfo fires, NO Purchase
  scenarioMode = "partial_cod_success";
  await cdp.eval(`
    window.__MOCK_RZP_MODE = "failed";
    const codRadio = Array.from(document.querySelectorAll('.choice-card')).find(l => l.textContent.includes('Cash on Delivery'));
    codRadio.click();
    setTimeout(() => document.querySelector('.checkout-submit').click(), 60);
  `);
  await waitForEventCount("AddPaymentInfo", 1);
  await sleep(250);
  assert.equal(capturedTrEvents.filter((e) => e.ev === "Purchase").length, 0);

  // 7. Payment cancelled -> NO Purchase
  await cdp.eval(`
    window.__MOCK_RZP_MODE = "cancel";
    document.querySelector('.checkout-submit').click();
  `);
  await sleep(250);
  assert.equal(capturedTrEvents.filter((e) => e.ev === "Purchase").length, 0);

  // 8. Mobile (390x844) Partial COD (₹198 + ₹9 = ₹207) -> Purchase ₹207
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await cdp.eval(`
    window.__MOCK_RZP_MODE = "success";
    document.querySelector('.checkout-submit').click();
  `);
  const pur1 = await waitForEventCount("Purchase", 1);
  assert.equal(Number(pur1[0].cd.value), 207);
  assert.equal(pur1[0].cd.order_id, "DR-1796094805117-9242");
  assert.equal(pur1[0].eid, "purchase_DR-1796094805117-9242");
  assert.deepEqual(JSON.parse(pur1[0].cd.content_ids), [MOCK_PROD_ID]);

  // 9. Reload page -> NO duplicate Purchase
  await cdp.send("Page.reload");
  await waitForEventCount("PageView", 3);
  await sleep(300);
  assert.equal(capturedTrEvents.filter((e) => e.ev === "Purchase").length, 1);

  // 10. Prepaid + Zero-online Free COD
  const openCartCheckoutAndSubmit = async (chooseCod = false) => {
    await cdp.eval(`
      (async () => {
        const waitFor = async (sel) => {
          for (let i = 0; i < 40; i++) {
            const el = document.querySelector(sel);
            if (el) return el;
            await new Promise(r => setTimeout(r, 100));
          }
          throw new Error("Missing selector: " + sel);
        };
        (await waitFor('.cart-btn')).click();
        (await waitFor('.toast-action')).click();
        (await waitFor('.checkout-button')).click();
        await waitFor('.checkout-submit');
        if (${chooseCod}) {
          const codRadio = Array.from(document.querySelectorAll('.choice-card')).find(l => l.textContent.includes('Cash on Delivery'));
          codRadio?.click();
          await new Promise(r => setTimeout(r, 60));
        }
        window.__MOCK_RZP_MODE = "success";
        (await waitFor('.checkout-submit')).click();
      })()
    `);
  };

  scenarioMode = "prepaid_success";
  await openCartCheckoutAndSubmit(false);
  const pur2 = await waitForEventCount("Purchase", 2);
  assert.equal(pur2[1].cd.order_id, "DR-TEST-PREPAID-207");
  assert.equal(Number(pur2[1].cd.value), 207);

  scenarioMode = "free_cod_success";
  await cdp.eval(`document.querySelector('.order-success .primary-button')?.click()`);
  await sleep(150);
  await openCartCheckoutAndSubmit(true);
  const pur3 = await waitForEventCount("Purchase", 3);
  assert.equal(pur3[2].cd.order_id, "DR-TEST-COD-FREE");
  assert.equal(Number(pur3[2].cd.value), 198);

  // 11. BUY NOW preserves existing cart!
  // Close success modal, add Product 1 to cart, navigate to Product 2, click BUY NOW,
  // complete order, and verify Product 1 is STILL in the shopping cart + CartDrawer UI.
  await cdp.eval(`
    (async () => {
      document.querySelector('.order-success .primary-button')?.click();
      await new Promise(r => setTimeout(r, 150));
      document.querySelector('.cart-btn').click();
      for (let i = 0; i < 30; i++) {
        const cartAction = Array.from(document.querySelectorAll('.header-action-btn'))
          .find(b => b.textContent.includes('Cart'));
        const badge = cartAction?.querySelector('.header-badge')?.textContent?.trim();
        if (badge === '1') break;
        await new Promise(r => setTimeout(r, 100));
      }
      history.pushState({}, '', '/product/${MOCK_PROD_2_ID}');
      window.dispatchEvent(new PopStateEvent('popstate'));
    })()
  `);
  await waitForEventCount("ViewContent", 3);

  scenarioMode = "buy_now_success";
  await cdp.eval(`
    (async () => {
      for (let i = 0; i < 40; i++) {
        const buyBtn = document.querySelector('.buy-now-btn');
        if (buyBtn && document.body.innerText.includes('Brillare Rosemary Hair Serum')) {
          buyBtn.click();
          break;
        }
        await new Promise(r => setTimeout(r, 100));
      }
      for (let i = 0; i < 40; i++) {
        const sub = document.querySelector('.checkout-submit');
        if (sub) {
          window.__MOCK_RZP_MODE = "success";
          sub.click();
          return true;
        }
        await new Promise(r => setTimeout(r, 100));
      }
      throw new Error("Buy Now checkout submit button not found");
    })()
  `);
  const pur4 = await waitForEventCount("Purchase", 4);
  assert.equal(pur4[3].cd.order_id, "DR-TEST-BUYNOW-308");
  assert.equal(Number(pur4[3].cd.value), 308);
  assert.deepEqual(JSON.parse(pur4[3].cd.content_ids), [MOCK_PROD_2_ID]);
  assert.deepEqual(
    lastCreateOrderItems.map((i) => i.productId),
    [MOCK_PROD_2_ID],
    "Buy Now checkout must order ONLY the Buy Now product"
  );

  // Close Buy Now success modal, open CartDrawer, and confirm Product 1 remained untouched!
  const remainingCartCheck = await cdp.eval(`
    (async () => {
      document.querySelector('.order-success .primary-button')?.click();
      await new Promise(r => setTimeout(r, 150));
      const cartAction = Array.from(document.querySelectorAll('.header-action-btn'))
        .find(b => b.textContent.includes('Cart'));
      const badgeBeforeOpen = cartAction?.querySelector('.header-badge')?.textContent?.trim() || '';
      cartAction?.click();
      for (let i = 0; i < 30; i++) {
        const drawer = document.querySelector('.cart-drawer');
        if (drawer) {
          const items = Array.from(drawer.querySelectorAll('.cart-item')).map(el => el.textContent || '');
          const nudge = drawer.querySelector('.cart-cashback-nudge')?.textContent || '';
          return { badge: badgeBeforeOpen, items, nudge };
        }
        await new Promise(r => setTimeout(r, 100));
      }
      throw new Error("Cart drawer did not open");
    })()
  `);
  assert.equal(remainingCartCheck.badge, "1");
  assert.equal(remainingCartCheck.items.length, 1);
  assert.ok(
    remainingCartCheck.items[0].includes("Sanfe Glow Detan Face Mask"),
    `Expected Product 1 in preserved cart, got: ${remainingCartCheck.items[0]}`
  );
  assert.ok(
    !remainingCartCheck.items[0].includes("Brillare Rosemary Hair Serum"),
    "Buy Now item must not overwrite the saved cart"
  );
  assert.ok(
    remainingCartCheck.nudge.includes("DEAL80") &&
      remainingCartCheck.nudge.includes("after delivery"),
    `Expected accurate DEAL80 cashback message in CartDrawer, got: ${remainingCartCheck.nudge}`
  );

  console.log("ALL E2E PIXEL, DEAL80 & BUY-NOW VERIFICATIONS PASSED!");
  console.log("Verified Pixel events count:", {
    PageView: capturedTrEvents.filter((e) => e.ev === "PageView").length,
    ViewContent: capturedTrEvents.filter((e) => e.ev === "ViewContent").length,
    AddToCart: capturedTrEvents.filter((e) => e.ev === "AddToCart").length,
    InitiateCheckout: capturedTrEvents.filter((e) => e.ev === "InitiateCheckout").length,
    AddPaymentInfo: capturedTrEvents.filter((e) => e.ev === "AddPaymentInfo").length,
    Purchase: capturedTrEvents.filter((e) => e.ev === "Purchase").length,
  });
} finally {
  try {
    cdp?.close();
  } catch {}
  try {
    chromeProc?.kill();
  } catch {}
  try {
    previewServer?.close();
  } catch {}
  try {
    fs.rmSync(profileDir, { recursive: true, force: true });
  } catch {}
}
