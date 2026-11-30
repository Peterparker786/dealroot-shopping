import "./Hero.css";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import {
  FiArrowRight,
  FiCheck,
  FiRefreshCw,
  FiTruck,
  FiShield,
  FiChevronLeft,
  FiChevronRight,
} from "react-icons/fi";
import { useCallback, useEffect, useRef, useState } from "react";
import { optimizeImage } from "../../utils/cloudinary";

// Banners are configured from the admin panel, where a redirect can be left
// empty, point at the home page, a bare domain ("dealroot.store") or a full
// URL. Normalise all of that so "Shop the offer" always goes somewhere real.
const SITE_HOSTS = new Set(["dealroot.store", "www.dealroot.store"]);

function normaliseBannerLink(link) {
  const raw = String(link || "").trim();

  if (!raw || raw === "/products" || raw === "/#products" || raw === "#products") {
    return { type: "products" };
  }

  // "dealroot.store", "www.dealroot.store/sale" → add the scheme so the
  // browser does not treat it as a path on the current domain.
  const looksLikeDomain =
    !raw.startsWith("/") &&
    !raw.startsWith("#") &&
    /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(raw);
  const withScheme = /^https?:\/\//i.test(raw)
    ? raw
    : looksLikeDomain
    ? `https://${raw}`
    : raw;

  if (/^https?:\/\//i.test(withScheme)) {
    try {
      const url = new URL(withScheme);
      const path = url.pathname.replace(/\/+$/, "") || "/";

      // A banner that points back to our own store is the same as no link:
      // scrolling to the offers is more useful than reloading the page.
      if (SITE_HOSTS.has(url.hostname.toLowerCase()) && (path === "/" || path === "/products")) {
        return { type: "products" };
      }

      return { type: "external", href: url.toString() };
    } catch {
      return { type: "products" };
    }
  }

  if (withScheme.startsWith("/")) {
    const path = withScheme.replace(/#.*$/, "").replace(/\/+$/, "") || "/";
    if (path === "/" || path === "/products") return { type: "products" };
    return { type: "internal", href: withScheme };
  }

  if (withScheme.startsWith("#")) {
    return { type: "anchor", href: withScheme };
  }

  // Anything malformed (e.g. a stray word) should still shop the offer rather
  // than navigate to a broken URL.
  return { type: "products" };
}

function BannerShowcase({ heroImage, link }) {
  const scrollToProducts = (event) => {
    event.preventDefault();
    document
      .getElementById("products")
      ?.scrollIntoView({ behavior: "smooth" });
  };

  const showcase = (
    <>
      <div className="hero-offer-badge">
        UP TO <strong>50%</strong> OFF
      </div>
      <img
        src={optimizeImage(heroImage, 900)}
        alt="Offer banner"
        className="hero-product-img"
        loading="eager"
        fetchPriority="high"
        decoding="async"
      />
      <span className="banner-click-hint">Click to Shop →</span>
    </>
  );

  const target = normaliseBannerLink(link);

  if (target.type === "products") {
    return (
      <button
        type="button"
        className="hero-product-showcase banner-clickable"
        onClick={scrollToProducts}
        aria-label="Shop the offer"
      >
        {showcase}
      </button>
    );
  }

  if (target.type === "internal") {
    return (
      <Link
        to={target.href}
        className="hero-product-showcase banner-clickable"
        aria-label="Shop the offer"
      >
        {showcase}
      </Link>
    );
  }

  return (
    <a
      href={target.href}
      target={target.type === "external" ? "_blank" : undefined}
      rel={target.type === "external" ? "noopener noreferrer" : undefined}
      className="hero-product-showcase banner-clickable"
      aria-label="Shop the offer"
    >
      {showcase}
    </a>
  );
}

export default function Hero({ banners, banner, fallbackImage }) {
  // Accept both the new array prop and the legacy single-banner prop.
  const bannerList = Array.isArray(banners)
    ? banners.filter((b) => b && (b.image || b.bannerImage || b.url))
    : [];

  const legacyBanner =
    banner && (banner.image || banner.bannerImage || banner.url)
      ? [banner]
      : [];

  const slides = bannerList.length > 0 ? bannerList : legacyBanner;

  const single =
    slides.length === 0
      ? { image: fallbackImage, link: "" }
      : slides[0];

  const hasCarousel = slides.length > 1;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef(null);

  const goTo = useCallback((next) => {
    setIndex(() => (next + slides.length) % slides.length);
  }, [slides.length]);

  const nextSlide = useCallback(() => goTo(index + 1), [goTo, index]);
  const prevSlide = useCallback(() => goTo(index - 1), [goTo, index]);

  // Auto-advance the carousel every 5 seconds unless paused/hovered.
  useEffect(() => {
    if (!hasCarousel || paused) return undefined;

    const timer = window.setInterval(nextSlide, 5000);
    return () => window.clearInterval(timer);
  }, [hasCarousel, paused, nextSlide, index]);

  const onTouchStart = (event) => {
    touchStartX.current = event.touches[0].clientX;
    setPaused(true);
  };

  const onTouchEnd = (event) => {
    if (touchStartX.current === null) return;
    const delta = event.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;

    // Resume auto-advance shortly after the swipe ends.
    window.setTimeout(() => setPaused(false), 3000);

    if (Math.abs(delta) > 50) {
      if (delta < 0) nextSlide();
      else prevSlide();
    }
  };

  // Guard against a stale index if the banner list shrinks (e.g. admin
  // deletes a banner while this page is open).
  const safeIndex = hasCarousel
    ? Math.min(index, slides.length - 1)
    : 0;

  const renderSlide = (item) => (
    <BannerShowcase
      heroImage={item.image || item.bannerImage || item.url}
      link={(item.buttonLink || "").trim()}
    />
  );

  return (
    <section className="hero-banner">
      <div className="hero-left">
        <motion.span
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="hero-tag"
        >
          ✨ UP TO 50% OFF
        </motion.span>

        <motion.h1
          initial={{ opacity: 0, y: 25 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
        >
          Beauty you love. <br />
          <span>Prices you'll love more.</span>
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 25 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
        >
          Authentic skincare, makeup & beauty essentials at unbeatable prices.
        </motion.p>

        <motion.div
          className="hero-buttons"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.35 }}
        >
          <button
            className="hero-btn-primary"
            onClick={() =>
              document
                .getElementById("products")
                ?.scrollIntoView({ behavior: "smooth" })
            }
          >
            SHOP NOW <FiArrowRight size={18} />
          </button>
        </motion.div>

        <motion.div
          className="hero-trust-strip"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
        >
          <span className="trust-item">🚚 Fast Delivery</span>
          <span className="trust-sep">|</span>
          <span className="trust-item">💳 COD Available</span>
          <span className="trust-sep">|</span>
          <span className="trust-item">↩ 7-Day Returns</span>
        </motion.div>
      </div>

      <motion.div
        className="hero-right"
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.6 }}
      >
        <div
          className={`hero-carousel ${hasCarousel ? "hero-carousel-multi" : ""}`}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onTouchStart={hasCarousel ? onTouchStart : undefined}
          onTouchEnd={hasCarousel ? onTouchEnd : undefined}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={hasCarousel ? safeIndex : "single"}
              className="hero-carousel-slide"
              initial={{ opacity: 0, x: hasCarousel ? 40 : 0 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: hasCarousel ? -40 : 0 }}
              transition={{ duration: 0.45, ease: "easeOut" }}
            >
              {hasCarousel ? renderSlide(slides[safeIndex]) : renderSlide(single)}
            </motion.div>
          </AnimatePresence>

          {hasCarousel && (
            <>
              <button
                type="button"
                className="hero-carousel-arrow hero-carousel-prev"
                onClick={prevSlide}
                aria-label="Previous banner"
              >
                <FiChevronLeft size={22} />
              </button>

              <button
                type="button"
                className="hero-carousel-arrow hero-carousel-next"
                onClick={nextSlide}
                aria-label="Next banner"
              >
                <FiChevronRight size={22} />
              </button>

              <div className="hero-carousel-dots">
                {slides.map((item, dotIndex) => (
                  <button
                    type="button"
                    key={dotIndex}
                    className={`hero-carousel-dot ${
                      dotIndex === safeIndex ? "active" : ""
                    }`}
                    onClick={() => goTo(dotIndex)}
                    aria-label={`Go to banner ${dotIndex + 1}`}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </motion.div>
    </section>
  );
}
