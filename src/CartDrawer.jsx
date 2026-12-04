import { optimizeImage } from "./utils/cloudinary";
import { captureEvent } from "./utils/analytics";

function CartDrawer({
  isOpen,
  onClose,
  cart,
  setCart,
  showToast,
  onCheckout,
  onPrefetchCheckout,
  availableCoupons = [],
  products = [],
  onAddProduct,
  deliveryFee = 0,
  freeDeliveryThreshold = 999,
}) {
  const subtotal = cart.reduce(
    (total, item) => total + item.price * item.quantity,
    0
  );
  const threshold = Number(freeDeliveryThreshold) || 999;
  const delivery = Number(deliveryFee) || 0;
  const freeDeliveryUnlocked = subtotal > 0 && delivery === 0;
  const remainingForFreeDelivery = Math.max(0, threshold - subtotal);
  const freeDeliveryProgress = Math.min(
    100,
    Math.round((subtotal / threshold) * 100)
  );
  const cartTotal = subtotal + delivery;
  const cartIds = new Set(cart.map(item => String(item.id)));
  const brands = new Set(cart.map(item => item.brand).filter(Boolean));
  const categories = new Set(cart.map(item => item.category).filter(Boolean));
  const suggestions = (Array.isArray(products) ? products : [])
    .filter(p => p.id && !cartIds.has(String(p.id)) && Number(p.stock) > 0 && Number(p.price) > 0 && Number(p.price) <= 199 && !p.isFreeGift && !p.isDropship)
    .sort((a,b) => (Number(brands.has(b.brand))*2 + Number(categories.has(b.category))) - (Number(brands.has(a.brand))*2 + Number(categories.has(a.category))) || Number(a.price)-Number(b.price))
    .slice(0, 3);

  const totalItems = cart.reduce(
    (sum, item) => sum + (Number(item.quantity) || 1),
    0
  );

  // Free-gift selection now happens at checkout only (CheckoutModal.jsx) —
  // this drawer just shows the picked gift as a line item, if any.

  const updateQuantity = (id, change) => {
    const targetItem = cart.find((item) => item.id === id);
    if (!targetItem) return;

    const currentQty = Number(targetItem.quantity) || 1;
    const stockLimit = Number(targetItem.stock);
    const maxQty = Number.isFinite(stockLimit) ? stockLimit : Infinity;
    const nextQty = Math.max(0, Math.min(currentQty + change, maxQty));
    const addedQty = nextQty - currentQty;

    setCart((currentCart) =>
      currentCart
        .map((item) => {
          if (item.id !== id) return item;
          return {
            ...item,
            quantity: Math.max(0, Math.min(item.quantity + change, maxQty)),
          };
        })
        .filter((item) => item.quantity > 0)
    );

    if (addedQty > 0 && !targetItem.isFreeGift) {
      captureEvent("add_to_cart", {
        productId: targetItem.id || targetItem._id,
        productName: targetItem.name || targetItem.title,
        category: targetItem.category,
        price: Number(targetItem.price) || 0,
        quantity: addedQty,
        currency: "INR",
      });
    }
  };

  const removeItem = (id) => {
    setCart((currentCart) => currentCart.filter((item) => item.id !== id));
    showToast("Item removed from cart");
  };

  const checkout = () => {
    if (!cart.length) {
      showToast("Your cart is empty");
      return;
    }

  onCheckout(); 
  };

  return (
    <>
      {isOpen && <button className="cart-overlay" onClick={onClose} />}

      <aside className={`cart-drawer ${isOpen ? "open" : ""}`}>
        <div className="cart-drawer-header">
          <div>
            <span className="eyebrow blue">YOUR BAG</span>
            <h2>Shopping Cart</h2>
          </div>
          <button className="drawer-close" onClick={onClose}>
            &times;
          </button>
        </div>

        {!cart.length ? (
          <div className="empty-cart">
            <div className="empty-cart-icon">BAG</div>
            <h3>Your cart is empty</h3>
            <p>Add your beauty favourites and they will appear here.</p>
            <button className="primary-button" onClick={onClose}>
              Continue shopping
            </button>
          </div>
        ) : (
          <>
            <div className="cart-items">
              {cart.map((item) =>
                item.isFreeGift ? (
                  <div className="cart-item cart-free-gift" key={item.id}>
                    <img
                      src={optimizeImage(item.image, 200)}
                      alt={item.name}
                      loading="lazy"
                      decoding="async"
                    />

                    <div className="cart-item-info">
                      <p>{item.brand}</p>
                      <h3>{item.name}</h3>
                      <strong className="gift-free-tag">FREE 🎁</strong>

                      <div className="quantity-row">
                        <button
                          className="remove-item"
                          onClick={() =>
                            setCart((currentCart) =>
                              currentCart.filter((gift) => !gift.isFreeGift)
                            )
                          }
                        >
                          Remove gift
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                <div className="cart-item" key={item.id}>
                  <img
                    src={optimizeImage(item.image, 200)}
                    alt={item.name}
                    loading="lazy"
                    decoding="async"
                  />

                  <div className="cart-item-info">
                    <p>{item.brand}</p>
                    <h3>{item.name}</h3>
                    {!item.isDropship && !item.isFreeGift && (
                      <span className="wallet-redeem-badge" style={{ fontSize: "9px", padding: "1px 7px", marginBottom: "4px" }}>
                        Wallet Redeem Product
                      </span>
                    )}
                    <strong>₹{item.price}</strong>

                    <div className="quantity-row">
                      <div className="quantity-control">

  <button
    onClick={() => updateQuantity(item.id, -1)}
  >
    −
  </button>

  <b>{item.quantity}</b>

  <button
    disabled={item.quantity >= item.stock}
    onClick={() => updateQuantity(item.id, 1)}
  >
    +
  </button>

</div>

                      <button
                        className="remove-item"
                        onClick={() => removeItem(item.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
                )
              )}
            </div>

            <div className="cart-summary">
              <div>
                <span>Subtotal</span>
                <b>₹{subtotal}</b>
              </div>
              <div>
  <span>Estimated delivery</span>
  <b className={delivery === 0 ? "cart-free-delivery" : undefined}>
    {subtotal === 0 ? "—" : delivery === 0 ? "FREE" : `₹${delivery}`}
  </b>
</div>

<div className="cart-total">

  <span>Total ({totalItems} {totalItems === 1 ? "Item" : "Items"})</span>

  <strong>₹{cartTotal}</strong>

</div>
              {subtotal > 0 && (() => {
                const activePromos = Array.isArray(availableCoupons)
                  ? availableCoupons
                  : [];
                const eligiblePromos = activePromos.filter(
                  (c) => subtotal >= (Number(c.minimumOrder) || 0)
                );
                const topPromo =
                  eligiblePromos.find((c) => c.code === "DEAL80") ||
                  eligiblePromos[0];
                const nextPromo = activePromos
                  .filter((c) => subtotal < (Number(c.minimumOrder) || 0))
                  .sort((a, b) => a.minimumOrder - b.minimumOrder)[0];
                const autoUnlocked = subtotal >= 500;
                const formatReward = (c) =>
                  c.discountType === "percentage"
                    ? `${c.discountValue}%`
                    : `₹${c.discountValue}`;

                let message = "";
                let unlocked = autoUnlocked || Boolean(topPromo);

                if (topPromo) {
                  message = `🎟️ Code ${topPromo.code} eligible at checkout — earn ${formatReward(topPromo)} wallet cashback after delivery${
                    autoUnlocked ? " (replaces 5% auto-cashback)" : ""
                  }.`;
                } else if (autoUnlocked) {
                  message =
                    "🎉 5% auto wallet cashback unlocked after delivery (unless a coupon is applied).";
                } else if (nextPromo) {
                  message = `Add ₹${Number(nextPromo.minimumOrder) - subtotal} more to unlock ${nextPromo.code} (${formatReward(nextPromo)} wallet cashback) or ₹${500 - subtotal} more for 5% auto-cashback.`;
                } else {
                  message = `Add ₹${500 - subtotal} more for 5% auto wallet cashback after delivery (or apply an eligible coupon at checkout).`;
                }

                return (
                  <div
                    className={`cart-cashback-nudge${unlocked ? " unlocked" : ""}`}
                  >
                    {message}
                  </div>
                );
              })()}

              {subtotal > 0 && (
                <div
                  className={`free-delivery-nudge${freeDeliveryUnlocked ? " unlocked" : ""}`}
                >
                  <div className="free-delivery-head">
                    <span className="free-delivery-icon" aria-hidden="true">
                      {freeDeliveryUnlocked ? "🎉" : "🚚"}
                    </span>
                    <div className="free-delivery-copy">
                      <b>
                        {freeDeliveryUnlocked
                          ? "FREE delivery unlocked"
                          : `Add ₹${remainingForFreeDelivery} more items to get FREE delivery`}
                      </b>
                    </div>
                  </div>
                  <div className="free-delivery-track" aria-hidden="true">
                    <span
                      className="free-delivery-fill"
                      style={{ width: `${freeDeliveryProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <button
                className="primary-button checkout-button"
                onClick={checkout}
                onPointerEnter={onPrefetchCheckout}
                onTouchStart={onPrefetchCheckout}
              >
                Proceed to checkout
              </button>

              {onAddProduct && suggestions.length > 0 && (
                <section aria-label="Add more favourites" style={{ marginTop: 12 }}>
                  <h3 style={{ fontSize: 14, margin: "0 0 8px" }}>Add more favourites under ₹200</h3>
                  {suggestions.map(p => (
                    <div key={p.id} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
                      <img src={optimizeImage(p.image, 100)} alt="" loading="lazy" width="44" height="44" style={{ objectFit: "contain" }} />
                      <span style={{ flex: 1, fontSize: 12 }}>{p.name} <b>₹{p.price}</b></span>
                      <button type="button" onClick={() => { captureEvent("cart_recommendation_clicked", { productId: p.id, price: Number(p.price), currency: "INR" }); onAddProduct(p, 1); }} aria-label={`Add ${p.name} to cart`}>+ Add</button>
                    </div>
                  ))}
                </section>
              )}

              <div className="cart-trust-badges">
                <div className="cart-trust-row">
                  <span className="cart-trust-item">💳 UPI</span>
                  <span className="cart-trust-item">💳 Visa</span>
                  <span className="cart-trust-item">💳 Mastercard</span>
                  <span className="cart-trust-item">💵 COD</span>
                </div>
                <div className="cart-trust-row">
                  <span className="cart-trust-item">🔒 SSL Secured</span>
                  <span className="cart-trust-item">✅ Genuine</span>
                  <span className="cart-trust-item">↩️ Easy Returns</span>
                </div>
              </div>
            </div>
          </>
        )}
      </aside>
    </>
  );
}

export default CartDrawer;