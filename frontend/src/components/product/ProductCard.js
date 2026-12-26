import { useState, useEffect, useMemo, useContext } from "react";
import Image from "next/image";
import Link from "next/link";
import { IoAdd, IoRemove } from "react-icons/io5";
import { FiHeart, FiShoppingBag } from "react-icons/fi";
import { useCart } from "react-use-cart";
import { useRouter } from "next/router";
import useTranslation from "next-translate/useTranslation";

import { notifyError, notifySuccess } from "@utils/toast";
import useAddToCart from "@hooks/useAddToCart";
import useCartDB from "@hooks/useCartDB";
import { SidebarContext } from "@context/SidebarContext";
import useGetSetting from "@hooks/useGetSetting";
import useUtilsFunction from "@hooks/useUtilsFunction";
import ProductModal from "@components/modal/ProductModal";
import { handleLogEvent } from "src/lib/analytics";
import { addToWishlist, removeFromWishlist, isInWishlist } from "@lib/wishlist";
import { PRODUCT_PLACEHOLDER, normalizeProductImageUrl, getOptimizedImageUrl } from "@utils/brandAssets";
import { translateLabel } from "@utils/locale";
import { resolveColorHex } from "@utils/resolveColorHex";

const formatCardPrice = (value = 0) => {
  const num = Math.max(0, parseFloat(value) || 0);
  return num.toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  });
};

const ProductCard = ({
  product,
  attributes,
  hidePriceAndAdd = false,
  hideDiscount = false,
  hideWishlistCompare = false,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [wishlistActive, setWishlistActive] = useState(false);
  const [mounted, setMounted] = useState(false);
  const { t } = useTranslation("common");

  useEffect(() => {
    setMounted(true);
    const updateState = () => {
      if (product?._id) {
        setWishlistActive(isInWishlist(product._id));
      }
    };
    updateState();
    if (typeof window !== "undefined") {
      const WISHLIST_EVENT = "wishlist:changed";
      window.addEventListener(WISHLIST_EVENT, updateState);
      window.addEventListener("storage", updateState);
      return () => {
        window.removeEventListener(WISHLIST_EVENT, updateState);
        window.removeEventListener("storage", updateState);
      };
    }
  }, [product?._id]);

  const { addItem, updateItemQuantity, inCart, getItem } = useCart();
  const { handleIncreaseQuantity } = useAddToCart();
  const { addItemWithDB } = useCartDB();
  const { setCartDrawerOpen } = useContext(SidebarContext) || {};
  const { globalSetting } = useGetSetting();
  const { showingTranslateValue, currency } = useUtilsFunction();
  const router = useRouter();

  const sizeAttribute = attributes?.find(
    (att) =>
      att?.name?.en?.toLowerCase() === "size" ||
      att?.title?.en?.toLowerCase() === "size"
  );
  const sizeAttrId = sizeAttribute?._id;
  const hasColorVariantSizes =
    Boolean(product?.hasSizes) ||
    (Array.isArray(product?.colorVariants) &&
      product.colorVariants.some((cv) => Array.isArray(cv?.sizes) && cv.sizes.length > 0));
  const hasSizeVariants = Boolean(product?.variants?.length > 0 && sizeAttrId) || hasColorVariantSizes;

  const activeItemId = product._id;
  const isItemInCart = inCart(activeItemId);

  const handleAddItem = async (p) => {
    if (p.stock < 1) return notifyError("Insufficient stock!");

    const { slug, variants, categories, description, ...updatedProduct } = product;
    await addItemWithDB(
      {
        ...updatedProduct,
        id: product._id,
        title: showingTranslateValue(product.title),
        price: product.prices?.price || 0,
        originalPrice: product.prices?.originalPrice || product.prices?.price || 0,
        image: previewColorImg || product.image?.[0] || product.images?.[0],
        shippingCost: product.shippingCost !== undefined ? Number(product.shippingCost) : 0,
        isShippingFree: Boolean(product.isShippingFree),
      },
      1
    );
    if (setCartDrawerOpen) setCartDrawerOpen(true);
  };

  const handleAddClick = (e) => {
    e.stopPropagation();
    if (product.stock < 1) return;
    if (hasSizeVariants) {
      router.push(`/product/${product.slug}`);
      return;
    }
    handleAddItem(product);
  };

  const handleAddToWishlist = (e) => {
    e.stopPropagation();
    if (!product?._id) return;
    if (wishlistActive) {
      const res = removeFromWishlist(product._id);
      if (res.ok) {
        setWishlistActive(false);
        notifySuccess("Removed from wishlist!");
      } else {
        notifyError("Failed to update wishlist!");
      }
    } else {
      const res = addToWishlist(product);
      if (res.ok) {
        setWishlistActive(true);
        notifySuccess("Added to wishlist!");
      } else {
        notifyError("Failed to update wishlist!");
      }
    }
  };

  const goToProduct = () => {
    router.push(`/product/${product.slug}`);
    handleLogEvent("product", `navigated to ${title} product page`);
  };

  const [previewColorImg, setPreviewColorImg] = useState(null);

  const combinedColorVariants = useMemo(() => {
    const list = [];
    const seenColors = new Set();

    if (product?.colorVariants && Array.isArray(product.colorVariants) && product.colorVariants.length > 0) {
      product.colorVariants.forEach((cv) => {
        const norm = (cv.colorName || "").trim().toLowerCase();
        if (norm && !seenColors.has(norm)) {
          seenColors.add(norm);
          const isDef = product.defaultColorName
            ? norm === product.defaultColorName.trim().toLowerCase()
            : false;
          list.push({
            ...cv,
            colorName: (cv.colorName || "").trim(),
            isDefault: isDef,
          });
        }
      });
    }

    if (product?.defaultColorName) {
      const normDef = product.defaultColorName.trim().toLowerCase();
      if (normDef && !seenColors.has(normDef)) {
        seenColors.add(normDef);
        list.unshift({
          colorName: product.defaultColorName.trim(),
          colorCode: product.defaultColorCode || "#000000",
          images: product.featuredImage || (Array.isArray(product.image) && product.image[0]) ? [product.featuredImage || product.image[0]] : [],
          isDefault: true,
        });
      }
    }

    return list;
  }, [product]);

  const originalPriceValue = Number(product.prices?.originalPrice || 0);
  const currentPrice = Number(product.prices?.price || 0);
  const hasSale = originalPriceValue > currentPrice;
  const discountPercent =
    hasSale && originalPriceValue > 0
      ? Math.round(((originalPriceValue - currentPrice) / originalPriceValue) * 100)
      : 0;

  const isSoldOut = product.stock < 1;
  const title = showingTranslateValue(product?.title);

  const rawPrimary = previewColorImg || product.featuredImage || (Array.isArray(product.image) ? product.image[0] : product.image);
  const primaryImg = normalizeProductImageUrl(rawPrimary);
  const rawHover = product.hoverImage || (Array.isArray(product.image) ? product.image[1] : null);
  const hoverImg = normalizeProductImageUrl(rawHover);

  // Dynamic luxury status badge
  const getBadgeText = () => {
    if (product.tags?.includes("best-seller") || product.tag?.includes("best-seller")) return t("Best Seller");
    if (product.tags?.includes("new-arrival") || product.tag?.includes("new-arrival") || product.tag?.includes("new")) return t("New");
    if (product.stock < 5 && product.stock > 0) return t("Limited");
    return null;
  };
  const badgeText = getBadgeText();

  return (
    <>
      {modalOpen && (
        <ProductModal
          modalOpen={modalOpen}
          setModalOpen={setModalOpen}
          product={product}
          currency={currency}
          attributes={attributes}
        />
      )}

      <article
        className="group flex h-full w-full flex-col overflow-hidden bg-white rounded-2xl border border-neutral-100/80 shadow-xs hover:shadow-md transition-all duration-300"
        style={{ fontFamily: "'Poppins', sans-serif" }}
      >
        {/* Image Container */}
        <div className="relative aspect-[3/4] w-full overflow-hidden rounded-t-2xl bg-neutral-50">
          {isSoldOut && (
            <span className="absolute left-2.5 top-2.5 sm:left-3 sm:top-3 z-20 bg-[#111111] text-white text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md shadow-xs">
              {t("Sold Out")}
            </span>
          )}

          {/* Sale badge */}
          {hasSale && !hideDiscount && !isSoldOut && (
            <span className="absolute left-2.5 top-2.5 sm:left-3 sm:top-3 z-20 bg-white/95 text-[#111111] text-[11px] sm:text-xs font-bold px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md shadow-xs border border-black/5">
              -{discountPercent}%
            </span>
          )}

          {/* Wishlist Heart Button (Top-Right) */}
          {!hideWishlistCompare && (
            <button
              type="button"
              onClick={handleAddToWishlist}
              title={wishlistActive ? t("Remove from Wishlist") : t("Add to Wishlist")}
              aria-label={wishlistActive ? t("Remove from Wishlist") : t("Add to Wishlist")}
              className={`absolute right-2.5 top-2.5 sm:right-3 sm:top-3 z-20 w-8 h-8 sm:w-9 sm:h-9 rounded-full shadow-md flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer border border-black/5 ${wishlistActive
                ? "bg-[#9C6A5A] text-white hover:bg-[#835648]"
                : "bg-white/90 backdrop-blur-xs text-neutral-700 hover:bg-white hover:text-[#9C6A5A]"
                }`}
            >
              <FiHeart
                className={`w-4 h-4 sm:w-4.5 sm:h-4.5 transition-colors ${wishlistActive ? "fill-white text-white" : "text-neutral-700 hover:text-[#9C6A5A]"
                  }`}
              />
            </button>
          )}

          <Link
            href={`/product/${product.slug}`}
            prefetch={false}
            className="absolute inset-0 block z-0"
            aria-label={title}
          >
            {primaryImg ? (
              <img
                src={getOptimizedImageUrl(primaryImg, 460, 613)}
                alt={title}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover object-top transition duration-700 ease-in-out group-hover:scale-105"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = PRODUCT_PLACEHOLDER;
                }}
              />
            ) : (
              <div className="w-full h-full relative flex items-center justify-center bg-[#F8F6F2]">
                <img
                  src={PRODUCT_PLACEHOLDER}
                  alt={title || "Manchanda Fabrics"}
                  className="h-full w-full object-cover object-center"
                />
              </div>
            )}
          </Link>

          {/* Floating Action Button: Circular shopping bag button bottom-right (exact match to image 2) */}
          {!hidePriceAndAdd && !isSoldOut && (
            <button
              type="button"
              onClick={handleAddClick}
              title={hasSizeVariants ? t("Select Options") : t("Add to Cart")}
              className="absolute right-2.5 bottom-2.5 sm:right-3 sm:bottom-3 z-20 w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-white text-[#111111] shadow-md flex items-center justify-center hover:bg-[#111111] hover:text-white transition-all active:scale-90 cursor-pointer border border-black/5"
            >
              <FiShoppingBag className="w-4 h-4 sm:w-5 sm:h-5 text-neutral-800 hover:text-white transition-colors" />
            </button>
          )}
        </div>

        {/* Details (Left aligned, title line-clamp, bold price + strikethrough like reference image 2) */}
        <div className="flex flex-1 flex-col items-start justify-between gap-1 px-3 py-3 text-left bg-white">
          {combinedColorVariants && combinedColorVariants.length > 1 && (
            combinedColorVariants.some(
              (cv) => cv.variantType === "design" || cv.swatchType === "image" || Boolean(cv.designName)
            ) ? (
              <span className="inline-block text-[10px] font-medium text-[#9C6A5A] bg-[#FAF7F5] border border-[#E6D1CB]/70 rounded px-1.5 py-0.5 mb-0.5">
                {combinedColorVariants.length} {t("Designs")}
              </span>
            ) : (
              <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                {combinedColorVariants.map((colorVar, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onMouseEnter={() => {
                      if (colorVar.images && colorVar.images.length > 0) {
                        setPreviewColorImg(colorVar.images[0]);
                      }
                    }}
                    onMouseLeave={() => setPreviewColorImg(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (colorVar.images && colorVar.images.length > 0) {
                        setPreviewColorImg(colorVar.images[0]);
                      }
                    }}
                    className="w-3.5 h-3.5 rounded-full border border-neutral-300 flex items-center justify-center hover:border-[#111111] transition-all"
                    title={colorVar.colorName}
                  >
                    <span
                      className="w-2 h-2 rounded-full block border border-neutral-200/50"
                      style={{ backgroundColor: resolveColorHex(colorVar.colorCode, colorVar.colorName) }}
                    />
                  </button>
                ))}
              </div>
            )
          )}

          <h3
            title={title}
            className="text-[13px] sm:text-[14px] font-medium leading-snug text-[#111111] line-clamp-1 transition-colors"
          >
            <Link href={`/product/${product.slug}`} prefetch={false} className="hover:text-[#9C6A5A] transition-colors">
              {title}
            </Link>
          </h3>

          {!hidePriceAndAdd && (
            <div className="flex items-baseline justify-start gap-1.5 flex-wrap text-[13px] sm:text-[14px]">
              {hasSale ? (
                <>
                  <span className="text-[#111111] font-bold">
                    {currency}{formatCardPrice(currentPrice)}
                  </span>
                  <span className="text-neutral-400 line-through text-[11px] sm:text-xs font-normal">
                    {currency}{formatCardPrice(originalPriceValue)}
                  </span>
                </>
              ) : (
                <span className="text-[#111111] font-bold">
                  {currency}{formatCardPrice(currentPrice)}
                </span>
              )}
            </div>
          )}
        </div>
      </article>
    </>
  );
};

import React from "react";
export default React.memo(ProductCard);
