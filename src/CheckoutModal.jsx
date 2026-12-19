import { useEffect, useMemo, useRef, useState } from "react";
import Select from "react-select";
import {
  INDIAN_STATES,
  CITIES_BY_STATE,
} from "./utils/indianAddressData";
import {
  captureEvent,
  extractCatalogItemId,
  getMetaBrowserIds,
} from "./utils/analytics";
import "./CouponCheckout.css";

const emptyDeliveryForm = {
  name: "",
  phone: "",
  state: "Uttar Pradesh",
  city: "Kanpur",
  address: "",
  pincode: "",
};

let razorpayScriptPromise = null;

const loadRazorpayCheckout = () => {
  if (window.Razorpay) {
    return Promise.resolve();
  }

  if (razorpayScriptPromise) {
    return razorpayScriptPromise;
  }

  razorpayScriptPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );

    const handleLoad = () => {
      if (window.Razorpay) {
        resolve();
      } else {
        razorpayScriptPromise = null;
        reject(new Error("Razorpay Checkout could not be loaded"));
      }
    };


    const handleError = () => {
      razorpayScriptPromise = null;
      reject(new Error("Could not load secure payment. Please try again."));
    };

    if (existingScript) {
      existingScript.addEventListener("load", handleLoad, { once: true });
      existingScript.addEventListener("error", handleError, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.addEventListener("load", handleLoad, { once: true });
    script.addEventListener("error", handleError, { once: true });
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
};

function CheckoutModal({
  isOpen,
  onClose,
  cart = [],
  isBuyNow = false,
  savedCartCount = 0,
  availableCoupons = [],
  showToast,
  // Admin-configured delivery charge (App fetches it from the backend); the
  // backend re-applies the same number when it prices the order.
  storeDeliveryFee = 59,
  freeDeliveryThreshold = 999,
  onOrderPlaced,
  apiUrl,
  user,
  userToken,
  onProfileUpdated,
  deliveryLocation,
  products = [],
}) {
  const [paymentMethod, setPaymentMethod] = useState("online");
  const [placedOrder, setPlacedOrder] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReferralCode, setIsReferralCode] = useState(false);

  // UPI payments confirm asynchronously: Razorpay can report an attempt as
  // failed while the bank has already debited the customer and the
  // confirmation is still in flight. "You can retry" is exactly the wrong
  // advice in that moment — it is how one order becomes two payments — so a
  // failure leaves a persistent note in the panel instead of a toast that
  // disappears after 2.4 seconds.
  const [paymentNotice, setPaymentNotice] = useState("");
  const paymentFailedRef = useRef(false);
  const checkoutTrackedRef = useRef(false);
  const paymentInfoTrackedRef = useRef("");
  const [selectedState, setSelectedState] = useState(null);
const [selectedCity, setSelectedCity] = useState(null);
  const [pincodeLookupLoading, setPincodeLookupLoading] = useState(false);
  const [form, setForm] = useState(emptyDeliveryForm);
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddr, setSelectedAddr] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [couponMessage, setCouponMessage] = useState({
    type: "",
    text: "",
  });
  const [discountAmount, setDiscountAmount] = useState(0);
  const [appliedCouponModes, setAppliedCouponModes] = useState(["cod", "prepaid"]);

  // Which payment methods a coupon accepts. The backend now returns
  // `paymentModes` on the coupon, and treats anything missing (coupons
  // created before this field existed) as "both".
  const couponModes = (couponOrModes) => {
    const modes = Array.isArray(couponOrModes)
      ? couponOrModes
      : Array.isArray(couponOrModes?.paymentModes)
      ? couponOrModes.paymentModes
      : [];

    return modes.length ? modes : ["cod", "prepaid"];
  };
  const [useWallet, setUseWallet] = useState(false);
  const walletBalance = user?.walletBalance || 0;
  const [placedTotal, setPlacedTotal] = useState(null);
  const userKey = user?.id || user?._id || user?.email || "";

const stateOptions = INDIAN_STATES;

const cityOptions = useMemo(() => {
  if (!selectedState) return [];

  const baseCities = CITIES_BY_STATE[selectedState.value] || [];
  const savedCity = String(form.city || "").trim();

  const cities =
    savedCity && !baseCities.includes(savedCity)
      ? [savedCity, ...baseCities]
      : baseCities;

  return cities.map((city) => ({
    value: city,
    label: city,
  }));
}, [selectedState, form.city]);

// Cash on Delivery is only offered below the free-delivery threshold; at
// ₹499+ the customer must pay online (delivery is free either way).
const orderSubtotal = useMemo(
  () =>
    cart
      .filter((item) => !item.isFreeGift)
      .reduce(
        (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0),
        0
      ),
  [cart]
);
const codAvailable = orderSubtotal < 499;

// Helper to determine if a cart item is a dropship item, checking both the
// item itself and cross-referencing the catalog products list.
const isDropshipItem = (item) => {
  if (!item) return false;
  if (item.isDropship === true) return true;
  if (item.isDropship === false) return false;
  const match = (Array.isArray(products) ? products : []).find(
    (p) => p && String(p.id || p._id) === String(item.id || item._id || item.productId)
  );
  return Boolean(match?.isDropship);
};

// Non-dropship subtotal: wallet can ONLY be applied to these items,
// never to dropship products and never to shipping charges.
const nonDropshipSubtotal = useMemo(
  () =>
    cart
      .filter((item) => !item.isFreeGift && !isDropshipItem(item))
      .reduce(
        (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0),
        0
      ),
  [cart, products]
);

// Whether the cart contains any dropship products (for info message).
const hasDropshipItems = useMemo(
  () => cart.some((item) => !item.isFreeGift && isDropshipItem(item)),
  [cart, products]
);
const walletEligible = nonDropshipSubtotal > 0;
const walletActive = useWallet && walletEligible && walletBalance > 0;

  useEffect(() => {
    if (!isOpen) return;

    setPaymentMethod("online");
    setIsSubmitting(false);
    setPlacedOrder(null);
    setCouponInput("");
    setAppliedCoupon("");
    setDiscountAmount(0);
    setIsReferralCode(false);
    setAppliedCouponModes(["cod", "prepaid"]);
    setUseWallet(false);
    setPaymentNotice("");
    setCouponMessage({ type: "", text: "" });

    setFormErrors({});

    if (!user) {
      setForm({ ...emptyDeliveryForm });
      setSavedAddresses([]);
      setSelectedAddr(null);
      return;
    }

    const list = Array.isArray(user.addresses) ? user.addresses : [];
    setSavedAddresses(list);
    const defaultIndex = list.findIndex((a) => a.isDefault);
    setSelectedAddr(defaultIndex >= 0 ? defaultIndex : null);

    // Prefill from the default saved address when one exists, so the form
    // matches the preselected card (name, phone and location all consistent).
    if (defaultIndex >= 0) {
      const addr = list[defaultIndex];
      setForm({
        name: addr.name || "",
        phone: addr.phone || "",
        state: addr.state || "Uttar Pradesh",
        address: addr.address || "",
        city: addr.city || "Kanpur",
        pincode: addr.pincode || "",
      });
      syncStateCitySelects(addr.state, addr.city);
    } else if (deliveryLocation?.stateLabel) {
      // GPS-detected location ("Use my current location"): prefill state +
      // city, then ask the customer to add the rest of their address below.
      setForm({
        name: user.name || "",
        phone: user.phone || "",
        state: deliveryLocation.stateLabel,
        address: "",
        city: deliveryLocation.city || "",
        pincode: "",
      });
      syncStateCitySelects(
        deliveryLocation.stateLabel,
        deliveryLocation.city || ""
      );
    } else {
      setForm({
        name: user.name || "",
        phone: user.phone || "",
        state: user.state || "Uttar Pradesh",
        address: user.address || "",
        city: user.city || "Kanpur",
        pincode: user.pincode || "",
      });
      syncStateCitySelects(
        user.state || "Uttar Pradesh",
        user.city || "Kanpur"
      );
    }
    setPlacedOrder(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, userKey]);
useEffect(() => {
  if (!form.state) return;

  const state = INDIAN_STATES.find((s) => s.label === form.state);

  if (state) {
    setSelectedState((prev) => {
      const next = { value: state.value, label: state.label };
      return prev?.value === next.value ? prev : next;
    });

    const cities = CITIES_BY_STATE[state.value] || [];

    setSelectedCity((prev) => {
      if (cities.includes(form.city)) {
        const next = { value: form.city, label: form.city };
        return prev?.value === next.value ? prev : next;
      }
      return null;
    });
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [form.state, form.city]);

// If the cart crosses ₹499 while checkout is already open (e.g. coupon or
// quantity change), drop out of COD instead of silently letting it stay hidden.
useEffect(() => {
  if (!isOpen) return;
  if (!codAvailable && paymentMethod === "cod") {
    setPaymentMethod("online");
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [isOpen, codAvailable]);

// Wallet balance is prepaid-only: applying it switches the order to online
// payment and Cash on Delivery is hidden until it is unchecked.
useEffect(() => {
  if (!walletEligible && useWallet) {
    setUseWallet(false);
    return;
  }
  if (walletActive && paymentMethod === "cod") {
    setPaymentMethod("online");
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [walletActive, walletEligible, useWallet, paymentMethod]);

  // Delivery is charged on every order; there is no free-delivery threshold.
  // A cart made up only of free-delivery products ships free; a mixed cart is
  // still charged the store-wide fee once.
  const paidCartItems = cart.filter((item) => !item.isFreeGift);
  const cartShipsFree =
    paidCartItems.length > 0 &&
    paidCartItems.every((item) => item.freeDelivery === true);
  const checkoutFreeDeliveryThreshold =
    Number(freeDeliveryThreshold) || 999;
  const freeDeliveryUnlocked =
    orderSubtotal >= checkoutFreeDeliveryThreshold;
  const deliveryFee =
    orderSubtotal === 0 || cartShipsFree || freeDeliveryUnlocked
      ? 0
      : storeDeliveryFee;
  const deliveryLabel = deliveryFee === 0 ? "FREE" : `₹${deliveryFee}`;
  const freeDeliveryProgress = Math.min(
    100,
    Math.round((orderSubtotal / checkoutFreeDeliveryThreshold) * 100)
  );
  const remainingForFreeDelivery = Math.max(
    0,
    checkoutFreeDeliveryThreshold - orderSubtotal
  );
// Coupons no longer take money off at checkout — the customer always pays
// the full price, and this amount is instead credited to their wallet as
// cashback once the order is delivered (see the coupon-cashback-row below).
const couponDiscount = discountAmount;

// Orders of ₹500+ earn 5% cashback automatically, with no coupon needed.
// Coupon orders show their own cashback instead (the backend credits one or
// the other, never both).
const AUTO_CASHBACK_MIN = 500;
const AUTO_CASHBACK_PERCENT = 5;
const autoCashback =
  !appliedCoupon && orderSubtotal >= AUTO_CASHBACK_MIN
    ? Math.round((orderSubtotal * AUTO_CASHBACK_PERCENT) / 100)
    : 0;
  const totalPayable = orderSubtotal + deliveryFee;

  useEffect(() => {
    if (!isOpen) {
      checkoutTrackedRef.current = false;
      paymentInfoTrackedRef.current = "";
      return;
    }

    if (placedOrder || !paidCartItems.length || checkoutTrackedRef.current) {
      return;
    }

    checkoutTrackedRef.current = true;
    const itemCount = paidCartItems.reduce(
      (sum, item) => sum + (Number(item?.quantity) || 1),
      0
    );
    captureEvent("checkout_started", {
      itemCount,
      value: totalPayable,
      currency: "INR",
      items: paidCartItems.map((item) => ({
        id: extractCatalogItemId(item),
        quantity: Number(item?.quantity) || 1,
        price: Number(item?.price) || 0,
      })),
    });
  }, [isOpen, placedOrder, paidCartItems, totalPayable]);

const remainingCod =
  paymentMethod === "cod"
    ? totalPayable - deliveryFee
    : 0;

// Wallet rules:
// 1. Only applies on prepaid (non-COD) orders.
// 2. Wallet can ONLY cover the non-dropship (high-margin) product subtotal —
//    it must NEVER cover dropship items or shipping charges.
// 3. No minimum order value: wallet applies to any non-dropship subtotal > 0.
// 4. Applying any wallet balance disables COD for this order.
// 5. Shipping is always paid online regardless of wallet usage.
const walletDeduction =
  walletActive && paymentMethod !== "cod"
    ? Math.min(walletBalance, nonDropshipSubtotal)
    : 0;
const payableNow =
  paymentMethod === "cod"
    ? deliveryFee
    : Math.max(deliveryFee, totalPayable - walletDeduction);
const finalRemainingCod = Math.max(0, remainingCod);

  const removeCoupon = () => {
    setAppliedCoupon("");
    setDiscountAmount(0);
    setIsReferralCode(false);
    setAppliedCouponModes(["cod", "prepaid"]);
    setCouponMessage({ type: "", text: "" });
  };

  // A coupon the customer already applied can become unusable when they
  // switch payment method (e.g. a prepaid-only coupon while selecting COD).
  // Clear it with a clear reason instead of letting it silently fail at
  // order time.
  useEffect(() => {
    if (!appliedCoupon) return;

    const modes = couponModes(appliedCouponModes);

    if (!modes.includes(paymentMethod === "cod" ? "cod" : "prepaid")) {
      setAppliedCoupon("");
      setDiscountAmount(0);
      setIsReferralCode(false);
      setAppliedCouponModes(["cod", "prepaid"]);
      setCouponMessage({
        type: "error",
        text:
          paymentMethod === "cod"
            ? "Coupon removed — it cannot be used on Cash on Delivery orders."
            : "Coupon removed — it can only be used on Cash on Delivery orders.",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentMethod, appliedCoupon, appliedCouponModes]);

  const applyCoupon = async (codeOverride) => {
  const rawCode =
    typeof codeOverride === "string" ? codeOverride : couponInput;
  const code = rawCode.trim().toUpperCase();
  if (!code) {
    setAppliedCoupon("");
    setDiscountAmount(0);
    setAppliedCouponModes(["cod", "prepaid"]);

    setCouponMessage({
      type: "error",
      text: "Please enter a coupon code.",
    });

    return;
  }

  if (walletActive) {
    setCouponMessage({
      type: "error",
      text: "Wallet balance is applied. Uncheck wallet balance to use a promo code.",
    });
    return;
  }

  try {
    const response = await fetch(`${apiUrl}/api/coupons/apply`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // The token lets the backend check this customer's own usage limit
        // now, instead of failing later at Place Order.
        ...(userToken ? { Authorization: `Bearer ${userToken}` } : {}),
      },
      body: JSON.stringify({
        code,
        subtotal: orderSubtotal,
        // Tell the backend which payment method is currently selected so a
        // COD-only / prepaid-only coupon is rejected right here instead of
        // at order time.
        paymentMethod: paymentMethod === "cod" ? "cod" : "prepaid",
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message);
    }

    const nextModes =
      Array.isArray(data.paymentModes) && data.paymentModes.length
        ? data.paymentModes
        : Array.isArray(data.coupon?.paymentModes) &&
          data.coupon.paymentModes.length
        ? data.coupon.paymentModes
        : ["cod", "prepaid"];

    setAppliedCoupon(code);
    setAppliedCouponModes(nextModes);
    setDiscountAmount(data.discount);

    setCouponMessage({
      type: "success",
      text: `${code} applied! Pay full order total now and earn ₹${data.discount} cashback in your DEALROOT Wallet after delivery (replaces 5% auto-cashback).`,
    });

  } catch (err) {
    setAppliedCoupon("");
    setDiscountAmount(0);

    setCouponMessage({
      type: "error",
      text: err.message,
    });
  }
};

  const updateForm = (event) => {
    const { name, value } = event.target;

    setForm((current) => ({
      ...current,
      [name]: value,
    }));

    if (formErrors[name]) {
      setFormErrors((current) => ({ ...current, [name]: "" }));
    }
  };

  const syncStateCitySelects = (stateName, cityName) => {
    const state = INDIAN_STATES.find((s) => s.label === stateName);
    setSelectedState(state ? { value: state.value, label: state.label } : null);
    const cities = state ? CITIES_BY_STATE[state.value] || [] : [];
    setSelectedCity(
      cities.includes(cityName)
        ? { value: cityName, label: cityName }
        : null
    );
  };

  // Auto-fills State + City the moment the customer finishes typing a
  // 6-digit pincode, so they don't have to search both dropdowns by hand.
  const lookupCheckoutPincode = async (pincode) => {
    const digitsOnly = String(pincode || "").replace(/\D/g, "");
    if (digitsOnly.length !== 6) return;

    try {
      setPincodeLookupLoading(true);
      const res = await fetch(`${apiUrl}/api/pincode/${digitsOnly}`);
      const data = await res.json();

      if (!data.success) return;

      const matchedState = INDIAN_STATES.find(
        (s) => s.label.toLowerCase() === String(data.state || "").toLowerCase()
      );
      const cityLabel = String(data.city || "").trim();

      if (matchedState) {
        setSelectedState(matchedState);
        setSelectedCity(cityLabel ? { value: cityLabel, label: cityLabel } : null);
        setForm((current) => ({
          ...current,
          state: matchedState.label,
          city: cityLabel || current.city,
        }));
      } else if (cityLabel) {
        setForm((current) => ({ ...current, city: cityLabel }));
      }

      if (formErrors.state || formErrors.city) {
        setFormErrors((current) => ({ ...current, state: "", city: "" }));
      }
    } catch {
      // Silently ignore — customer can still pick state/city by hand.
    } finally {
      setPincodeLookupLoading(false);
    }
  };

  const applySavedAddress = (index) => {
    const addr = savedAddresses[index];
    if (!addr) return;

    setSelectedAddr(index);
    setFormErrors({});
    setForm({
      name: addr.name || "",
      phone: addr.phone || "",
      state: addr.state || "Uttar Pradesh",
      address: addr.address || "",
      city: addr.city || "Kanpur",
      pincode: addr.pincode || "",
    });

    syncStateCitySelects(addr.state, addr.city);
  };

  const useNewAddress = () => {
    setSelectedAddr(null);
    setFormErrors({});
    setSelectedCity(null);

    // If the user already detected their current location, keep its state +
    // city so the "add full address" note stays consistent with the form.
    if (deliveryLocation?.stateLabel) {
      setForm({
        ...emptyDeliveryForm,
        name: user?.name || "",
        phone: user?.phone || "",
        state: deliveryLocation.stateLabel,
        city: deliveryLocation.city || "",
      });
      syncStateCitySelects(
        deliveryLocation.stateLabel,
        deliveryLocation.city || ""
      );
      return;
    }

    setForm({
      ...emptyDeliveryForm,
      name: user?.name || "",
      phone: user?.phone || "",
    });
  };



  const placeOrder = async (event) => {
    
    event.preventDefault();

    if (!user || !userToken) {
      showToast?.("Please login to place your order.");
      return;
    }
    const phone = form.phone.replace(/\D/g, "");
    const pincode = form.pincode.replace(/\D/g, "");

    const errors = {};
    if (!form.name.trim()) {
      errors.name = "Please enter the recipient's full name";
    }
    if (!phone) {
      errors.phone = "Please enter your mobile number";
    } else if (phone.length !== 10) {
      errors.phone = "Please enter a valid 10-digit mobile number";
    }
    if (!form.address.trim()) {
      errors.address = "Please enter your complete address";
    }
    if (!form.city.trim()) {
      errors.city = "Please enter your city";
    }
    if (!pincode) {
      errors.pincode = "Please enter your pincode";
    } else if (pincode.length !== 6) {
      errors.pincode = "Please enter a valid 6-digit pincode";
    }

    setFormErrors(errors);
    if (Object.keys(errors).length) {
      showToast?.("Please fix the highlighted fields");
      return;
    }

    if (!cart.length) {
      showToast?.("Your cart is empty");
      return;
    }

const orderPayload = {
  customer: {
    name: form.name.trim(),
    email: user?.email || "",
    phone,
    state: form.state,
    address: form.address.trim(),
    city: form.city.trim(),
    pincode,
  },
  items: [
    ...cart
      .filter((item) => !item.isFreeGift)
      .map((item) => ({
        productId: item._id || item.id,
        quantity: item.quantity,
      })),
  ],
  deliveryType: "courier",
  couponCode: appliedCoupon,
  useWallet: walletDeduction > 0,
  paymentMethod:
    paymentMethod === "online"
      ? "razorpay"
      : "cod",
  metaTracking: getMetaBrowserIds(),
};

    const requestHeaders = {
      "Content-Type": "application/json",
      ...(userToken ? { Authorization: `Bearer ${userToken}` } : {}),
    };

    const completeOrder = (order) => {
      setPlacedOrder(order);
      setPlacedTotal(totalPayable);

      if (user) {
        onProfileUpdated?.({
          ...user,
          name: form.name.trim(),
          phone,
          state: form.state,
          address: form.address.trim(),
          city: form.city.trim(),
          pincode,
          walletBalance: Math.max(
            0,
            Number(user.walletBalance || 0) - Number(order?.walletUsed || 0)
          ),
        });
      }

      onOrderPlaced?.(order);
    };

    try {
      // A fresh attempt: the previous failure note no longer applies.
      paymentFailedRef.current = false;
      setPaymentNotice("");
      setIsSubmitting(true);

      const createResponse = await fetch(
        `${apiUrl}/api/payments/razorpay/create-order`,
        {
          method: "POST",
          headers: requestHeaders,
          body: JSON.stringify(orderPayload),
        }
      );

      const createData = await createResponse.json();

      if (!createResponse.ok) {
        throw new Error(
          createData.message || "Could not start secure payment"
        );
      }

      const paymentTrackingKey = String(
        createData.razorpayOrderId ||
          createData.order?.orderNumber ||
          createData.orderNumber ||
          ""
      ).trim();

      if (
        paymentTrackingKey &&
        paymentInfoTrackedRef.current !== paymentTrackingKey
      ) {
        paymentInfoTrackedRef.current = paymentTrackingKey;
        const resolvedPaymentType =
          paymentMethod === "cod"
            ? payableNow > 0
              ? "partial_cod"
              : "cod"
            : payableNow > 0
            ? "razorpay"
            : "wallet";
        const paidCount = paidCartItems.reduce(
          (sum, item) => sum + (Number(item?.quantity) || 1),
          0
        );
        captureEvent("add_payment_info", {
          paymentType: resolvedPaymentType,
          value: Math.max(0, totalPayable - walletDeduction),
          itemCount: paidCount || 1,
          currency: "INR",
          items: paidCartItems.map((item) => ({
            id: extractCatalogItemId(item),
            quantity: Number(item?.quantity) || 1,
            price: Number(item?.price) || 0,
          })),
        });
      }

      // Free delivery + COD, or a wallet-only online order with free delivery,
      // leaves ₹0 to charge now so the backend creates the order directly.
      if (createData.order) {
        completeOrder(createData.order);
        setIsSubmitting(false);
        showToast?.(
          createData.order.paymentMethod === "razorpay"
            ? "Order placed! Paid using wallet balance."
            : "Order placed! Pay the balance at delivery."
        );
        return;
      }

      // Both prepaid and partial-COD orders collect the online amount via Razorpay.
      await loadRazorpayCheckout();

      let paymentHandled = false;

const razorpayCheckout = new window.Razorpay({
        key: createData.keyId,
        amount: createData.amount,
        currency: createData.currency,
        name: "DEALROOT",
        description: `Payment for ${createData.orderNumber}`,
        order_id: createData.razorpayOrderId,
        prefill: {
          name: form.name.trim(),
          email: user?.email || "",
          contact: `+91${phone}`,
        },
        notes: {
          dealroot_order_number: createData.orderNumber,
        },
        theme: {
          color: "#2563eb",
        },
        retry: {
          enabled: true,
        },
        modal: {
          confirm_close: true,
          ondismiss: () => {
            if (!paymentHandled) {
              setIsSubmitting(false);

              // When an attempt was just reported as failed, saying
              // "cancelled" would contradict the payment note below it.
              if (!paymentFailedRef.current) {
                showToast?.("Payment cancelled. Your cart is still saved.");
              }
            }
          },
        },
        handler: async (paymentResult) => {
          paymentHandled = true;

          try {
            const verifyResponse = await fetch(
              `${apiUrl}/api/payments/razorpay/verify`,
              {
                method: "POST",
                headers: requestHeaders,
                body: JSON.stringify({
                  paymentSessionId: createData.paymentSessionId,
                  razorpayOrderId: paymentResult.razorpay_order_id,
                  razorpayPaymentId: paymentResult.razorpay_payment_id,
                  razorpaySignature: paymentResult.razorpay_signature,
                }),
              }
            );

            const verifyData = await verifyResponse.json();

            if (!verifyResponse.ok) {
              throw new Error(
                verifyData.message ||
                  "Payment received, but verification is pending"
              );
            }

            completeOrder(verifyData.order);
            showToast?.("Payment successful. Your order is confirmed.");
          } catch (error) {
            // The bank may well have taken the money even though we could not
            // confirm it on the spot, so ask the customer to wait rather than
            // pay a second time. The backend's own reason is kept in front of
            // the guidance — it is the only place things like "refund
            // initiated" reach the customer.
            const reason = String(error?.message || "").trim();

            setPaymentNotice(
              `${reason ? `${reason} ` : ""}Please do not pay again — check My Orders in a couple of minutes before retrying. Any amount debited without an order is refunded automatically.`
            );
            showToast?.(
              "Payment confirmation pending — please read the note below."
            );
          } finally {
            setIsSubmitting(false);
          }
        },
      });

      razorpayCheckout.on("payment.failed", () => {
        paymentFailedRef.current = true;

        setPaymentNotice(
          "Payment not confirmed yet. If your UPI app showed a successful payment, please do not pay again — confirmation can take 2-3 minutes. Check My Orders first; any amount debited without an order is refunded automatically."
        );
        showToast?.("Payment not confirmed — please read the note below.");
      });

      razorpayCheckout.open();
    } catch (error) {
      setIsSubmitting(false);
      showToast?.(
        error.message || "Could not start secure payment. Please try again."
      );
    }
  };

  const closeCheckout = () => {
    setPlacedOrder(null);
    setPlacedTotal(null);
    onClose();
  };

  if (!isOpen) return null;

  if (placedOrder) {
    const isOnlineOrder = placedOrder.paymentMethod === "razorpay";
    const isCodPartial = placedOrder.paymentMethod === "cod" && placedOrder.deliveryChargePaid;
    // For a hybrid COD order (delivery charge already paid online), the amount
    // still due at the door is the backend's own codAmount — it already has
    // any wallet balance the customer used subtracted out, so this is the
    // single source of truth (not something re-derived from totalAmount,
    // which would silently ignore a wallet deduction). Compute it once and
    // reuse it everywhere below so the two messages on this screen never
    // disagree with each other.
    const codDueAtDoor = isCodPartial
      ? placedOrder.codAmount ?? 0
      : placedTotal ?? totalPayable;

    return (
      <div className="checkout-overlay">
        <section className="order-success">
          <span className="success-icon">✓</span>
          <span className="eyebrow blue">
            {isOnlineOrder ? "PAYMENT SUCCESSFUL" : "ORDER CONFIRMED"}
          </span>
          <h2>Thank you, {form.name}!</h2>
          <p>
            {isOnlineOrder
              ? "Your online payment is verified and your order is confirmed."
              : isCodPartial
              ? `Delivery charge ₹${placedOrder.deliveryChargeAmount || placedOrder.deliveryFee} paid online. Remaining ₹${codDueAtDoor} will be collected at delivery.`
              : "Your Cash on Delivery order has been placed successfully."}{" "}
            We will send updates to your mobile number.
          </p>

          {placedOrder.walletUsed > 0 && (
            <p style={{ color: "#059669", fontWeight: 600 }}>
              ₹{placedOrder.walletUsed} wallet balance applied to this order.
            </p>
          )}

          {(placedOrder.discountAmount || couponDiscount || autoCashback) > 0 && (
            <p style={{ color: "#7c3aed", fontWeight: 600 }}>
              🎉 ₹{placedOrder.discountAmount || couponDiscount || autoCashback}{" "}
              cashback will be added to your wallet once this order is delivered.
            </p>
          )}

          <div className="success-order-id">
            Order ID: {placedOrder.orderNumber || placedOrder._id}
          </div>

          <div className="success-next-steps">
            <div className="success-step">
              <span className="success-step-icon">📦</span>
              <span>Order is being processed</span>
            </div>
            <div className="success-step">
              <span className="success-step-icon">🚚</span>
              <span>You&apos;ll receive shipping updates via SMS</span>
            </div>
            {!isOnlineOrder && (
              <div className="success-step">
                <span className="success-step-icon">💰</span>
                <span>Pay ₹{codDueAtDoor} when your order arrives</span>
              </div>
            )}
          </div>

          <button className="primary-button" onClick={closeCheckout}>
            Continue shopping
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="checkout-overlay">
      <section className="checkout-modal">
        <header className="checkout-header">
          <div>
            <span className="eyebrow blue">
              {isBuyNow ? "EXPRESS BUY NOW" : "SECURE CHECKOUT"}
            </span>
            <h2>Complete your order</h2>
            {isBuyNow && savedCartCount > 0 && (
              <small style={{ color: "#475569", display: "block", marginTop: 2 }}>
                Ordering this item directly — your {savedCartCount} saved bag item{savedCartCount === 1 ? "" : "s"} will stay safe.
              </small>
            )}
          </div>

          <button
            className="drawer-close"
            onClick={onClose}
            type="button"
            aria-label="Close checkout"
          >
            &times;
          </button>
        </header>

        <form className="checkout-content" onSubmit={placeOrder}>
          <div className="checkout-main">
            <section className="checkout-card">
              <h3>1. Delivery details</h3>

              {deliveryLocation?.stateLabel && selectedAddr === null && (
                <div className="checkout-location-note" role="status">
                  <span className="checkout-location-pin">📍</span>
                  <p>
                    <b>Current location detected:</b>{" "}
                    {deliveryLocation.city
                      ? `${deliveryLocation.city}, ${deliveryLocation.stateLabel}`
                      : deliveryLocation.stateLabel}{" "}
                    — please add your <b>full address</b> (house no., street,
                    landmark) below so we can deliver your order.
                  </p>
                </div>
              )}

              {user && savedAddresses.length > 0 && (
                <div className="deliver-to">
                  <p className="deliver-to-label">Deliver to</p>
                  <div className="address-options">
                    {savedAddresses.map((addr, index) => (
                      <button
                        type="button"
                        key={index}
                        className={`address-option ${
                          selectedAddr === index ? "selected" : ""
                        }`}
                        onClick={() => applySavedAddress(index)}
                      >
                        <span className="address-option-name">
                          {addr.name}
                          {addr.isDefault && (
                            <span className="default-badge">DEFAULT</span>
                          )}
                        </span>
                        <span className="address-option-detail">
                          {addr.address}, {addr.city}, {addr.state} — {addr.pincode}
                        </span>
                        <span className="address-option-phone">📞 {addr.phone}</span>
                      </button>
                    ))}

                    <button
                      type="button"
                      className={`address-option new-address ${
                        selectedAddr === null ? "selected" : ""
                      }`}
                      onClick={useNewAddress}
                    >
                      <span className="address-option-name">＋ New address</span>
                      <span className="address-option-detail">
                        Enter a different delivery address
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {user && (
                <p className="checkout-account-note">
                  Signed in as <b>{user.email}</b>. The address you use will be
                  saved to your account.
                </p>
              )}

              <div className="form-grid">
                <label>
                  Full name
                  <input
                    name="name"
                    value={form.name}
                    onChange={updateForm}
                    placeholder="Your full name"
                    required
                    aria-invalid={formErrors.name ? "true" : undefined}
                  />
                  {formErrors.name && (
                    <span className="field-error">{formErrors.name}</span>
                  )}
                </label>

                <label>
                  Mobile number
                  <input
                    name="phone"
                    value={form.phone}
                    onChange={updateForm}
                    inputMode="numeric"
                    maxLength="10"
                    placeholder="10-digit mobile number"
                    required
                    aria-invalid={formErrors.phone ? "true" : undefined}
                  />
                  {formErrors.phone && (
                    <span className="field-error">{formErrors.phone}</span>
                  )}
                </label>
              </div>

              <label>
                Complete address
                <textarea
                  name="address"
                  value={form.address}
                  onChange={updateForm}
                  placeholder="House no., street, area and landmark"
                  rows="3"
                  required
                  aria-invalid={formErrors.address ? "true" : undefined}
                />
                {formErrors.address && (
                  <span className="field-error">{formErrors.address}</span>
                )}
              </label>

              <div className="form-grid">
                <label>
  State

  <Select
    options={stateOptions}
    value={selectedState}
    placeholder="Search State..."
    isSearchable
    onChange={(state) => {
      setSelectedState(state);
      setSelectedCity(null);

      setForm((current) => ({
        ...current,
        state: state.label,
        city: "",
      }));
    }}
  />
</label>
<label>
  City

  <Select
    options={cityOptions}
    value={selectedCity}
    placeholder="Search City..."
    isSearchable
    isDisabled={!selectedState}
    onChange={(city) => {
      setSelectedCity(city);
      setForm((current) => ({
        ...current,
        city: city.label,
      }));
      if (formErrors.city) {
        setFormErrors((current) => ({ ...current, city: "" }));
      }
    }}
  />
  {formErrors.city && (
    <span className="field-error">{formErrors.city}</span>
  )}
</label>


                <label>
                  Pincode
                  <input
                    name="pincode"
                    value={form.pincode}
                    onChange={(e) => {
                      updateForm(e);
                      const pincode = e.target.value.replace(/\D/g, "").slice(0, 6);
                      if (pincode.length === 6) lookupCheckoutPincode(pincode);
                    }}
                    inputMode="numeric"
                    maxLength="6"
                    placeholder={pincodeLookupLoading ? "Looking up…" : "6-digit pincode"}
                    required
                    aria-invalid={formErrors.pincode ? "true" : undefined}
                  />
                  {formErrors.pincode && (
                    <span className="field-error">{formErrors.pincode}</span>
                  )}
                </label>
              </div>
            </section>

            <section className="checkout-card">
              <h3>2. Payment method</h3>

              {!codAvailable && (
                <p className="checkout-account-note">
                  Cash on Delivery isn&apos;t available on orders of ₹499 or
                  more — please pay online to confirm this order.
                </p>
              )}

              <label
                className={`choice-card ${
                  paymentMethod === "online" ? "selected" : ""
                }`}
              >
                <input
                  type="radio"
                  name="payment"
                  checked={paymentMethod === "online"}
                  onChange={() => setPaymentMethod("online")}
                />
                <span>
                  <b>Pay online</b>
                  <small>UPI, debit/credit card and net banking</small>
                </span>
                <strong>SECURE</strong>
              </label>

              {codAvailable && !walletActive && (
              <label
                className={`choice-card ${
                  paymentMethod === "cod" ? "selected" : ""
                }`}
              >
                <input
                  type="radio"
                  name="payment"
                  checked={paymentMethod === "cod"}
                  onChange={() => setPaymentMethod("cod")}
                />
                <span>
                  <b>Cash on Delivery</b>
                  <small>Pay when your order arrives</small>
                </span>
                <strong>COD</strong>
              </label>
              )}

              {codAvailable && walletActive && (
                <p className="checkout-account-note">
                  Wallet balance applied — this order is prepaid only, so Cash
                  on Delivery is unavailable. Uncheck wallet balance to pay at
                  the door instead.
                </p>
              )}
            </section>
          </div>

          <aside className="checkout-summary">
            <h3>Order summary</h3>

            {cart.map((item) =>
              item.isFreeGift ? (
                <div className="checkout-item checkout-free-gift" key={item._id || item.id}>
                  <span>🎁 {item.name || item.title} <small>(FREE Gift)</small></span>
                  <b>₹0</b>
                </div>
              ) : (
              <div className="checkout-item" key={item._id || item.id}>
                <span>
                  {item.name || item.title}
                  {!isDropshipItem(item) && (
                    <small style={{ display: "block", color: "#059669", fontSize: "11px", fontWeight: "600" }}>
                      Wallet Redeem Product
                    </small>
                  )}
                </span>
                <b>
                  {item.quantity} × ₹{item.price}
                </b>
              </div>
              )
            )}

            <div className="checkout-item">
              <span>
                Delivery charge
              </span>
              <b>{deliveryLabel}</b>
            </div>

            {orderSubtotal > 0 && !cartShipsFree && (
              <div
                className={`checkout-free-delivery${freeDeliveryUnlocked ? " unlocked" : ""}`}
              >
                <div className="checkout-free-delivery-copy">
                  {freeDeliveryUnlocked
                    ? "🎉 FREE delivery unlocked"
                    : `Add ₹${remainingForFreeDelivery} more items to get FREE delivery`}
                </div>
                <div className="checkout-free-delivery-track" aria-hidden="true">
                  <span style={{ width: `${freeDeliveryProgress}%` }} />
                </div>
              </div>
            )}

{availableCoupons.length > 0 && (
  <div className="available-coupons">
    <h4>🏷 Available Wallet Cashback Offers</h4>

    {[...availableCoupons]
  .sort((a, b) => {
    if (a.code === "DEAL80" && b.code !== "DEAL80") return -1;
    if (b.code === "DEAL80" && a.code !== "DEAL80") return 1;
    const aValue =
      a.discountType === "percentage"
        ? a.discountValue * orderSubtotal
        : a.discountValue;

    const bValue =
      b.discountType === "percentage"
        ? b.discountValue * orderSubtotal
        : b.discountValue;

    return bValue - aValue;
  })
  .map((coupon, index) => {
      const minOrder = Number(coupon.minimumOrder) || 0;
      const meetsMinimum = orderSubtotal >= minOrder;
      const allowedModes = couponModes(coupon);
      const currentMode = paymentMethod === "cod" ? "cod" : "prepaid";
      const meetsPaymentMode = allowedModes.includes(currentMode);
      const eligible = meetsMinimum && meetsPaymentMode;
      const onlyOnline =
        allowedModes.length === 1 && allowedModes[0] === "prepaid";
      const onlyCod = allowedModes.length === 1 && allowedModes[0] === "cod";

      return (
        <div className="coupon-card" key={coupon._id || coupon.code}>
          <div className="coupon-details">

  {(coupon.code === "DEAL80" || index === 0) && (
    <span className="best-offer-badge">
      ⭐ Best Offer
    </span>
  )}

  <div className="coupon-code">
    {coupon.code}
  </div>

            <div className="coupon-discount">
              {coupon.discountType === "percentage"
                ? `${coupon.discountValue}% WALLET CASHBACK`
                : `₹${coupon.discountValue} WALLET CASHBACK`}
            </div>

            <small>
              {minOrder > 0 ? `Min Order ₹${minOrder}` : "No minimum order"}
              {onlyOnline ? " · Online pay only" : onlyCod ? " · COD only" : ""}
            </small>

            {coupon.maximumDiscount > 0 && (
              <small>
                Max Cashback ₹{coupon.maximumDiscount}
              </small>
            )}

            {!meetsMinimum && (
              <small style={{ color: "#b45309", fontWeight: 600 }}>
                Add ₹{minOrder - orderSubtotal} more to unlock
              </small>
            )}
            {meetsMinimum && !meetsPaymentMode && (
              <small style={{ color: "#b45309", fontWeight: 600 }}>
                {onlyOnline
                  ? "Select Pay online to apply"
                  : "Select Cash on Delivery to apply"}
              </small>
            )}
          </div>

          {appliedCoupon === coupon.code ? (
            <button type="button" className="coupon-applied" disabled>
              ✓ Applied
            </button>
          ) : (
            <button
              type="button"
              className="coupon-apply"
              disabled={!eligible || isSubmitting || walletActive}
              onClick={() => {
                setCouponInput(coupon.code);
                applyCoupon(coupon.code);
              }}
            >
              {walletActive
                ? "Wallet Applied"
                : eligible
                ? "Apply"
                : !meetsPaymentMode
                ? onlyOnline
                  ? "Online Only"
                  : "COD Only"
                : "Not Eligible"}
            </button>
          )}
        </div>
      );
    })}
  </div>
)}

            <div className="checkout-coupon">
              <label htmlFor="checkout-coupon-code">Have a coupon?</label>

              <div className="checkout-coupon-row">
                <input
                  id="checkout-coupon-code"
                  type="text"
                  value={couponInput}
                  placeholder={walletActive ? "Not available with wallet balance" : "Enter coupon code"}
                  onChange={(event) => {
                    setCouponInput(event.target.value.toUpperCase());

                    if (appliedCoupon) {
                      setAppliedCoupon("");
                      setCouponMessage({ type: "", text: "" });
                      setDiscountAmount(0);
                      setIsReferralCode(false);
                      setAppliedCouponModes(["cod", "prepaid"]);
                    }
                  }}
                  autoComplete="off"
                  disabled={isSubmitting || walletActive}
                />

                {appliedCoupon ? (
                  <button
                    type="button"
                    className="coupon-remove-button"
                    onClick={removeCoupon}
                    disabled={isSubmitting}
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    className="coupon-apply-button"
                    onClick={applyCoupon}
                    disabled={isSubmitting || walletActive}
                  >
                    Apply
                  </button>
                )}
              </div>

              {couponMessage.text && (
                <p
                  className={`coupon-message ${couponMessage.type}`}
                  role="status"
                >
                  {couponMessage.text}
                </p>
              )}

              <small className="coupon-help">
                {walletActive
                  ? "Wallet balance is applied — promo codes cannot be used on this order."
                  : "Pay full order amount at checkout — cashback is credited to your DEALROOT Wallet after delivery and replaces the 5% auto-cashback."}
              </small>
            </div>

            {couponDiscount > 0 && (
              <div className="checkout-item coupon-discount-row">
                <span>🎉 {appliedCoupon} wallet cashback (after delivery)</span>
                <b>+₹{couponDiscount}</b>
              </div>
            )}

            {autoCashback > 0 && (
              <div className="checkout-item coupon-discount-row">
                <span>🎉 5% auto wallet cashback (after delivery)</span>
                <b>+₹{autoCashback}</b>
              </div>
            )}

            {/* Wallet section */}
            {walletBalance > 0 && totalPayable > 1 && (
              walletEligible ? (
                <label className="checkout-item wallet-toggle-row" style={{ cursor: "pointer" }}>
                  <span>
                    <input
                      type="checkbox"
                      checked={useWallet}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setUseWallet(checked);
                        if (checked && appliedCoupon) {
                          removeCoupon();
                          setCouponInput("");
                          setCouponMessage({
                            type: "error",
                            text: "Promo code removed — wallet balance and promo code cannot be used together.",
                          });
                        }
                      }}
                      disabled={isSubmitting}
                      style={{ marginRight: 8 }}
                    />
                    Use wallet balance (₹{walletBalance} available)
                    <small style={{ display: "block", color: "#6b7280", marginLeft: 20 }}>
                      Applies to eligible products only. Prepaid — using it disables Cash on Delivery and promo codes.
                    </small>
                  </span>
                </label>
              ) : (
                <div className="checkout-item wallet-toggle-row" style={{ color: "#999" }}>
                  <span>
                    Wallet balance is not applicable — no eligible (non-dropship) products in cart.
                  </span>
                </div>
              )
            )}

            {/* Wallet info helper text — shown below wallet toggle section (especially when dropship products are in the cart or wallet is applied) */}
            {(hasDropshipItems || useWallet || walletBalance > 0) && (
              <div className="wallet-eligible-info">
                <span>Wallet cash can be applied on eligible products.</span>
              </div>
            )}

            {walletDeduction > 0 && (
              <div className="checkout-item wallet-discount-row">
                <span>Wallet balance applied</span>
                <b>−₹{walletDeduction}</b>
              </div>
            )}

           <div className="checkout-total">
  <span>Total Order</span>
  <strong>₹{totalPayable - walletDeduction}</strong>
</div>

{paymentMethod === "cod" && (
  <div className="checkout-item cod-info">
    <span>
      {payableNow > 0
        ? `₹${payableNow} delivery charge paid now online.`
        : "Free delivery on this order — nothing to pay now."}
      ₹{finalRemainingCod} collected at doorstep.
      {walletDeduction > 0 && ` (₹${walletDeduction} wallet balance applied)`}
    </span>
  </div>
)}

            {paymentNotice && (
              <div className="checkout-payment-notice" role="status">
                <strong>Before you try again</strong>
                <span>{paymentNotice}</span>
              </div>
            )}

            <button
              className="primary-button checkout-submit"
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting
                ? paymentMethod === "online"
                  ? "Opening secure payment..."
                  : "Placing order..."
                : paymentMethod === "online"
                ? payableNow > 0
                  ? `Pay ₹${payableNow} securely`
                  : "Place order using wallet"
                : payableNow > 0
                ? `Pay ₹${payableNow} & Confirm COD`
                : `Confirm COD — pay ₹${finalRemainingCod} at delivery`}
            </button>

            <small>
              By placing this order, you agree to DEALROOT’s return and privacy
              policies.
            </small>
          </aside>
        </form>
      </section>
    </div>
  );
}

export default CheckoutModal;
