import { optimizeImage } from "./utils/cloudinary";

function CartDrawer({
  isOpen,
  onClose,
  cart,
  setCart,
  showToast,
  onCheckout,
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

  // Free-gift selection now happens at checkout only (CheckoutModal.jsx) —
  // this drawer just shows the picked gift as a line item, if any.

  const updateQuantity = (id, change) => {
  setCart((currentCart) =>
    currentCart
      .map((item) => {
        if (item.id !== id) return item;

        const nextQuantity = item.quantity + change;

        return {
          ...item,
          quantity: Math.max(
            0,
            Math.min(nextQuantity, item.stock)
          ),
        };
      })
      .filter((item) => item.quantity > 0)
  );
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
  <span>Delivery</span>
  <b className={delivery === 0 ? "cart-free-delivery" : undefined}>
    {subtotal === 0 ? "—" : delivery === 0 ? "FREE" : `₹${delivery}`}
  </b>
</div>

<div className="cart-total">

  <span>Total ({cart.length} Items)</span>

  <strong>₹{cartTotal}</strong>

</div>
              {subtotal > 0 && (
                <div
                  className={`cart-cashback-nudge${subtotal >= 500 ? " unlocked" : ""}`}
                >
                  {subtotal >= 500
                    ? "🎉 10% cashback unlocked — delivery ke baad wallet me milega."
                    : `Add ₹${500 - subtotal} more to get 10% cashback on your order.`}
                </div>
              )}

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
                          : `₹${remainingForFreeDelivery} aur add karein`}
                      </b>
                      <span>
                        {freeDeliveryUnlocked
                          ? `Delivery fee waived on this ₹${threshold}+ order`
                          : `FREE delivery ke liye · ₹${threshold}+ orders`}
                      </span>
                    </div>
                    <em className="free-delivery-pill">₹{threshold}+</em>
                  </div>
                  <div className="free-delivery-track" aria-hidden="true">
                    <span
                      className="free-delivery-fill"
                      style={{ width: `${freeDeliveryProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <button className="primary-button checkout-button" onClick={checkout}>
                Proceed to checkout
              </button>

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