import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { optimizeImage } from "../utils/cloudinary";
import { DEFAULT_REVIEW_COUNT } from "../utils/defaultReviews";

// Dedicated listing for products that can be paid for with the customer's
// DEALROOT wallet balance (every non-dropship item). The home page still
// shows these products in the normal catalogue; this page is the separate
// "Wallet Redeem" section reached from the banner next to ₹99 / ₹199.
export default function WalletRedeemProducts({
  apiUrl,
  addToCart,
  toggleWishlist,
  wishlist,
  fallbackImage,
}) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    const load = async () => {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(`${apiUrl}/api/products`);
        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(data.message || "Products could not be loaded");
        }

        const mapped = (data.products || [])
          .filter((product) => product && !product.tryoutOnly && !product.isDropship)
          .map((product) => ({
            id: product._id,
            brand: product.brand,
            name: product.title,
            price: product.price,
            originalPrice: product.mrp,
            rating: product.rating,
            reviews: Number(product.reviews || 0).toLocaleString("en-IN"),
            badge: product.badge || "",
            dealType: product.dealType || "none",
            image: product.images?.[0] || product.image || fallbackImage,
            stock: product.stock,
          }));

        if (active) setProducts(mapped);
      } catch (err) {
        if (active) {
          setProducts([]);
          setError(err.message || "Could not load wallet redeem products.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    load();

    return () => {
      active = false;
    };
  }, [apiUrl, fallbackImage, reloadKey]);

  return (
    <section className="section" style={{ paddingTop: 32 }}>
      <div className="section-header" style={{ alignItems: "flex-end" }}>
        <div>
          <span className="eyebrow blue">PAY FROM YOUR WALLET</span>
          <h2 style={{ margin: "6px 0 0" }}>Wallet Redeem Products</h2>
          <p style={{ margin: "8px 0 0", color: "#666", maxWidth: 640 }}>
            Redeem your DEALROOT wallet balance on these products at checkout.
          </p>
        </div>
        <Link to="/" className="flash-view-all">
          ← Back to store
        </Link>
      </div>

      {loading && (
        <div className="product-grid">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div className="skeleton-card" key={n}>
              <div className="skeleton-img" />
              <div style={{ padding: "20px" }}>
                <div className="skeleton-line" style={{ width: "40%", marginBottom: "10px" }} />
                <div className="skeleton-line" style={{ width: "85%", marginBottom: "12px" }} />
                <div className="skeleton-line" style={{ width: "60%", marginBottom: "16px" }} />
                <div className="skeleton-line" style={{ width: "100%", height: "36px", borderRadius: "999px" }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="empty-state">
          <p>{error}</p>
          <button
            type="button"
            className="hero-btn-primary"
            onClick={() => setReloadKey((key) => key + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {!loading && !error && products.length === 0 && (
        <div className="empty-state">
          No wallet redeem products available right now. Please check back
          soon.
        </div>
      )}

      {!loading && !error && products.length > 0 && (
        <div className="product-grid">
          {products.map((product) => {
            const isWishlisted =
              Array.isArray(wishlist) &&
              wishlist.some((w) => w && w.id === product.id);
            const discount =
              product.originalPrice > product.price
                ? Math.round(
                    ((product.originalPrice - product.price) / product.originalPrice) * 100
                  )
                : 0;

            return (
              <article className="product-card" key={product.id}>
                <div className="product-image">
                  {(product.dealType !== "none" || product.badge) && (
                    <span className="product-badge">
                      {product.dealType === "99"
                        ? "₹99"
                        : product.dealType === "199"
                        ? "₹199"
                        : product.badge}
                    </span>
                  )}
                  {discount > 0 && (
                    <span className="product-discount-badge">{discount}% OFF</span>
                  )}
                  <button
                    type="button"
                    className={`wishlist ${isWishlisted ? "selected" : ""}`}
                    onClick={() => toggleWishlist?.(product)}
                    aria-label={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
                  >
                    {isWishlisted ? "♥" : "♡"}
                  </button>
                  <Link to={`/product/${product.id}`}>
                    <img
                      src={optimizeImage(product.image, 400)}
                      alt={product.name}
                      loading="lazy"
                      decoding="async"
                      onError={(event) => {
                        event.currentTarget.src = fallbackImage;
                      }}
                    />
                  </Link>
                </div>

                <div className="product-info">
                  <p className="brand-name">{product.brand}</p>
                  <h3>
                    <Link to={`/product/${product.id}`}>{product.name}</Link>
                  </h3>
                  <span className="wallet-redeem-badge">Wallet Redeem Product</span>
                  <div className="rating">
                    <span className="stars-filled">
                      {"★".repeat(Math.round(Number(product.rating) || 0))}
                    </span>
                    <span className="stars-empty">
                      {"☆".repeat(5 - Math.round(Number(product.rating) || 0))}
                    </span>
                    <span className="rating-count">
                      {" "}
                      ({Number(product.reviews) > 0 ? product.reviews : DEFAULT_REVIEW_COUNT})
                    </span>
                  </div>
                  <div className="price-row">
                    <strong className="price-current">₹{product.price}</strong>
                    {discount > 0 && (
                      <del className="price-original">₹{product.originalPrice}</del>
                    )}
                  </div>
                  {product.stock > 0 && product.stock <= 10 && (
                    <div className="stock-urgency">
                      <span className="urgency-dot" /> Only {product.stock} left — hurry!
                    </div>
                  )}
                  <button
                    type="button"
                    className="add-button"
                    disabled={product.stock <= 0}
                    onClick={() => addToCart?.(product)}
                  >
                    {product.stock <= 0 ? "Out of Stock" : "🛒 Add to Cart"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
