import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import "./TrackOrder.css";

const STATUS_LABELS = {
  placed: "Order Placed",
  confirmed: "Order Confirmed",
  packed: "Order Packed",
  shipped: "Order Shipped",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
  returned: "Returned",
  undelivered: "Delivery Unsuccessful",
};

const formatDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

// Public order tracking: no login needed. The backend only returns an order
// when the Order ID is paired with the mobile number (or email) used at
// checkout, so a guessed Order ID alone cannot expose a delivery address.
export default function TrackOrder({ apiUrl }) {
  const location = useLocation();
  const [orderId, setOrderId] = useState("");
  const [phone, setPhone] = useState("");
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const prefill = params.get("order") || "";
    if (prefill) setOrderId(prefill.trim().toUpperCase());
  }, [location.search]);

  useEffect(() => {
    if (!orders) return;
    const timer = window.setTimeout(() => {
      document
        .getElementById("track-results")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [orders]);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setOrders(null);

    const cleanPhone = phone.replace(/\D/g, "");

    if (!orderId.trim()) {
      setError("Please enter your Order ID");
      return;
    }

    if (cleanPhone.length !== 10) {
      setError("Please enter the 10-digit mobile number used while placing the order");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${apiUrl}/api/orders/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: orderId.trim(), phone: cleanPhone }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Could not find that order");
      }

      setOrders(data.orders || []);
    } catch (err) {
      setError(err.message || "Could not track your order. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="track-page">
      <section className="track-hero">
        <span className="track-eyebrow">NO LOGIN NEEDED</span>
        <h1>Track your order</h1>
        <p>
          Enter your Order ID and the 10-digit mobile number you used at
          checkout. You can find your Order ID in the confirmation email or
          SMS.
        </p>
      </section>

      <form className="track-form" onSubmit={submit}>
        <label>
          Order ID
          <input
            value={orderId}
            onChange={(event) => setOrderId(event.target.value.toUpperCase())}
            placeholder="e.g. DR123456"
            autoComplete="off"
            required
          />
        </label>

        <label>
          Mobile number
          <input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            inputMode="numeric"
            maxLength={10}
            placeholder="10-digit mobile number"
            required
          />
        </label>

        <button type="submit" className="track-submit" disabled={loading}>
          {loading ? "Tracking..." : "Track Order"}
        </button>
      </form>

      {error && (
        <p className="track-error" role="alert">
          {error}
        </p>
      )}

      {orders && (
        <section id="track-results" className="track-results">
          {orders.length === 0 ? (
            <p className="track-empty">No order found.</p>
          ) : (
            orders.map((order) => {
              const status = order.orderStatus || "placed";
              const items = Array.isArray(order.items) ? order.items : [];
              const address = order.customer || {};

              return (
                <article className="track-card" key={order._id || order.orderNumber}>
                  <header className="track-card-head">
                    <div>
                      <span className="track-label">ORDER ID</span>
                      <strong>{order.orderNumber}</strong>
                      {order.createdAt && (
                        <small>Placed on {formatDate(order.createdAt)}</small>
                      )}
                    </div>
                    <span className={`track-status ${status}`}>
                      {STATUS_LABELS[status] || status}
                    </span>
                  </header>

                  <div className="track-items">
                    {items.map((item, index) => (
                      <div className="track-item" key={item._id || `${item.title}-${index}`}>
                        <span>
                          {item.title}
                          {item.freeGift ? " (FREE Gift)" : ""}
                          <small>Qty: {item.quantity}</small>
                        </span>
                        <b>
                          ₹
                          {Number(
                            item.subtotal ?? (item.price || 0) * (item.quantity || 1)
                          ).toLocaleString("en-IN")}
                        </b>
                      </div>
                    ))}
                  </div>

                  <div className="track-summary">
                    <div>
                      <span>Delivery fee</span>
                      <b>
                        {Number(order.deliveryFee || 0) === 0
                          ? "FREE"
                          : `₹${Number(order.deliveryFee).toLocaleString("en-IN")}`}
                      </b>
                    </div>
                    <div>
                      <span>Payment</span>
                      <b>
                        {order.paymentMethod === "razorpay"
                          ? order.deliveryChargePaid
                            ? "Delivery charge paid online, balance COD"
                            : "Paid online"
                          : order.paymentMethod === "cod"
                          ? "Cash on Delivery"
                          : order.paymentMethod || "—"}
                      </b>
                    </div>
                    <div className="track-total">
                      <span>Order total</span>
                      <b>₹{Number(order.totalAmount || 0).toLocaleString("en-IN")}</b>
                    </div>
                  </div>

                  <div className="track-details">
                    <div>
                      <span className="track-label">DELIVER TO</span>
                      <p>
                        {address.name}
                        <br />
                        {address.address}
                        <br />
                        {address.city}
                        {address.state ? `, ${address.state}` : ""}{" "}
                        {address.pincode}
                        <br />
                        Phone: {address.phone}
                      </p>
                    </div>

                    {order.trackingLink && (
                      <a
                        className="track-shipment-link"
                        href={order.trackingLink}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Track shipment →
                      </a>
                    )}
                  </div>

                  {order.shipment && (
                    <div className="track-shipment">
                      <div className="track-shipment-head">
                        <span className="track-label">LIVE SHIPMENT STATUS</span>
                        <b>{order.shipment.status || "In transit"}</b>
                        {order.shipment.expectedDelivery && (
                          <small>
                            Expected delivery:{" "}
                            {formatDate(order.shipment.expectedDelivery)}
                          </small>
                        )}
                      </div>

                      {Array.isArray(order.shipment.scans) &&
                        order.shipment.scans.length > 0 && (
                          <ol className="track-scans">
                            {[...order.shipment.scans]
                              .reverse()
                              .map((scan, index) => (
                                <li key={`${scan.at}-${index}`}>
                                  <span className="track-dot" />
                                  <span>
                                    <b>{scan.text || "Shipment updated"}</b>
                                    <small>
                                      {[
                                        scan.city,
                                        scan.at ? formatDate(scan.at) : "",
                                      ]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </small>
                                  </span>
                                </li>
                              ))}
                          </ol>
                        )}
                    </div>
                  )}

                  {Array.isArray(order.statusHistory) && order.statusHistory.length > 0 && (
                    <ol className="track-timeline">
                      {order.statusHistory.map((entry, index) => (
                        <li key={`${entry.status}-${index}`}>
                          <span className="track-dot" />
                          <span>
                            <b>{STATUS_LABELS[entry.status] || entry.status}</b>
                            {entry.at && <small>{formatDate(entry.at)}</small>}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </article>
              );
            })
          )}
        </section>
      )}

      <p className="track-help">
        Order ID not working? Double-check the mobile number you entered at
        checkout, or contact us through the Help Center.
      </p>
    </main>
  );
}
