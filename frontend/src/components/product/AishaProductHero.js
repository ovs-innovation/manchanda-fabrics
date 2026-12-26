import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { FiMinus, FiPlus, FiHeart } from "react-icons/fi";
import { FaWhatsapp } from "react-icons/fa";
import ProductImageGallery from "@components/product/ProductImageGallery";
import Price from "@components/common/Price";
import VariantList from "@components/variants/VariantList";
import { resolveColorHex } from "@utils/resolveColorHex";
import { isInWishlist, addToWishlist, removeFromWishlist } from "@lib/wishlist";
import { notifySuccess, notifyError } from "@utils/toast";
import { PRODUCT_PLACEHOLDER, getSocialShareImageUrl, isRetiredMediaUrl } from "@utils/brandAssets";

const AishaProductHero = ({
  product,
  dynamicTitle,
  dynamicDescription,
  productImages,
  currentImages,
  price,
  originalPrice,
  discount,
  currency,
  stock,
  variantTitle,
  selectVariant,
  selectVa,
  setValue,
  setSelectVa,
  setSelectVariant,
  lang,
  showingTranslateValue,
  getNumber,
  categoryName,
  categoryId,
  onAddToCart,
  quantity,
  onQuantityChange,
  selectedColorVar,
  setSelectedColorVar,
  selectedSizeVar,
  setSelectedSizeVar,
  t,
}) => {
  const title = dynamicTitle || showingTranslateValue(product?.title);
  const description =
    dynamicDescription || showingTranslateValue(product?.description);
  const sku = selectedColorVar?.sku || selectVariant?.sku || product?.sku || "—";

  const [wishlistActive, setWishlistActive] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  const handleShareToWhatsApp = () => {
    if (typeof window === "undefined") return;

    const shareTitle = title || product?.title?.en || "Manchanda Fabrics";
    // Always use public production domain so WhatsApp crawler reaches the OpenGraph preview tags
    const shareUrl = product?.slug
      ? `https://manchandafabric.in/product/${product.slug}`
      : window.location.href.split("#")[0];

    // Format matches Myntra exactly:
    // Line 1: Product Title
    // Line 2: Product Link (WhatsApp crawler uses this to generate the big top-image card)
    const shareMessage = `${shareTitle}\n${shareUrl}`;
    const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(shareMessage)}`;

    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator?.userAgent || "");
    if (isMobile) {
      window.location.href = whatsappUrl;
    } else {
      window.open(whatsappUrl, "_blank", "noopener,noreferrer");
    }
  };

  useEffect(() => {
    if (product?._id) {
      setWishlistActive(isInWishlist(product._id));
    }
    const updateState = () => {
      if (product?._id) {
        setWishlistActive(isInWishlist(product._id));
      }
    };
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

  const handleToggleWishlist = () => {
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

  // Build unified slide deck across all color variants and media for buttery-smooth swiping
  const allSlides = useMemo(() => {
    let list = [];

    // 1. If product has colorVariants, gather every valid image from all variants in order
    if (product?.colorVariants && product.colorVariants.length > 0) {
      product.colorVariants.forEach((cv, cvIdx) => {
        const cvImages =
          Array.isArray(cv.images) && cv.images.length > 0 ? cv.images : [];
        const validCvImages = cvImages.filter(
          (imgUrl) =>
            imgUrl &&
            typeof imgUrl === "string" &&
            imgUrl.trim() !== "" &&
            !isRetiredMediaUrl(imgUrl)
        );

        if (validCvImages.length > 0) {
          validCvImages.forEach((imgUrl, imgIdx) => {
            list.push({
              url: imgUrl.trim(),
              colorVar: cv,
              colorName: cv.colorName,
              id: `cv-${cv._id || cvIdx}-${imgIdx}-${imgUrl}`,
            });
          });
        } else if (
          product.featuredImage &&
          !isRetiredMediaUrl(product.featuredImage)
        ) {
          list.push({
            url: product.featuredImage,
            colorVar: cv,
            colorName: cv.colorName,
            id: `cv-${cv._id || cvIdx}-feat`,
          });
        }
      });
    }

    // 2. If list is empty and explicit currentImages array is provided
    if (list.length === 0 && currentImages && currentImages.length > 0) {
      const valid = currentImages.filter(
        (u) =>
          u &&
          typeof u === "string" &&
          u.trim() !== "" &&
          !isRetiredMediaUrl(u)
      );
      if (valid.length > 0) {
        list = valid.map((url, i) => ({
          url: url.trim(),
          colorVar: null,
          colorName: null,
          id: `curr-${i}-${url}`,
        }));
      }
    }

    // 3. Fallback to productImages or product.image array
    if (list.length === 0) {
      const rawImages =
        productImages && productImages.length > 0
          ? productImages
          : Array.isArray(product?.image)
            ? product.image
            : product?.image
              ? [product.image]
              : [];

      const validImages = rawImages.filter(
        (u) =>
          u &&
          typeof u === "string" &&
          u.trim() !== "" &&
          !isRetiredMediaUrl(u)
      );

      if (validImages.length > 0) {
        list = validImages.map((url, i) => ({
          url: url.trim(),
          colorVar: null,
          colorName: null,
          id: `img-${i}-${url}`,
        }));
      }
    }

    // 4. ALWAYS append product video if provided by admin
    if (
      product?.video &&
      typeof product.video === "string" &&
      product.video.trim() !== ""
    ) {
      const vid = product.video.trim();
      if (!list.some((slide) => slide.url === vid)) {
        list.push({
          url: vid,
          colorVar: null,
          colorName: "Video",
          id: `prod-video-${vid}`,
        });
      }
    }

    if (list.length > 0) {
      return list;
    }

    return [
      {
        url: PRODUCT_PLACEHOLDER,
        colorVar: null,
        colorName: null,
        id: "placeholder",
      },
    ];
  }, [
    currentImages,
    product?.colorVariants,
    product?.featuredImage,
    product?.video,
    productImages,
    product?.image,
  ]);

  return (
    <div className="flex flex-col lg:flex-row gap-10 lg:gap-14">
      {/* Left — gallery */}
      <div className="w-full lg:w-[48%] xl:w-[46%] min-w-0">
        <ProductImageGallery
          variant="aisha"
          slides={allSlides}
          productTitle={title}
          selectedColorVar={selectedColorVar}
          onColorVarChange={setSelectedColorVar}
        />
      </div>

      {/* Right — buy box (Aisha style) */}
      <div className="w-full lg:w-[52%] xl:w-[54%] min-w-0">
        <h1
          className="text-2xl sm:text-3xl font-medium text-[#111111] leading-snug"
          style={{ fontFamily: "'Poppins', sans-serif" }}
        >
          {title}
        </h1>

        <div className="mt-5">
          <Price
            price={price > 0 ? price : getNumber(product?.prices?.price || 0)}
            product={product}
            currency={currency}
            discount={discount || product?.prices?.discount || 0}
            originalPrice={
              originalPrice > 0
                ? originalPrice
                : getNumber(product?.prices?.originalPrice || product?.prices?.price || 0)
            }
          />
        </div>

        <hr className="my-6 border-neutral-200" />

        {/* Color & Design Variants */}
        {product.colorVariants && product.colorVariants.length > 0 && (
          <div className="mb-6">
            {(() => {
              const isDesignBased = product.colorVariants.some(
                (cv) => cv.variantType === "design" || Boolean(cv.designName) || cv.swatchType === "image"
              );
              const sectionTitle = isDesignBased ? "Design / Pattern:" : "Color:";
              const activeLabel = selectedColorVar?.designName || selectedColorVar?.colorName;

              return (
                <>
                  <div className="flex items-center justify-between mb-2.5">
                    <p
                      className="text-sm font-medium text-[#111111] flex items-center"
                      style={{ fontFamily: "'Poppins', sans-serif" }}
                    >
                      {sectionTitle} <span className="font-bold text-neutral-900 ml-1.5">{activeLabel}</span>
                      {Number(selectedColorVar?.stock || 0) <= 0 && (
                        <span className="text-red-600 font-semibold text-[11px] ml-2 uppercase tracking-wider bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                          Sold Out
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5 items-center">
                    {product.colorVariants.map((colorVar, idx) => {
                      const isSelected = (selectedColorVar?._id && colorVar?._id)
                        ? String(selectedColorVar._id) === String(colorVar._id)
                        : (selectedColorVar?.colorName && colorVar?.colorName && selectedColorVar.colorName.toLowerCase() === colorVar.colorName.toLowerCase());
                      const isSoldOut = Number(colorVar.stock || 0) <= 0;
                      const hasImageThumb = colorVar.variantType === "design" || colorVar.swatchType === "image" || Boolean(colorVar.designName) || (isDesignBased && colorVar.images?.[0]);

                      if (hasImageThumb && colorVar.images?.[0]) {
                        return (
                          <button
                            key={colorVar._id || colorVar.designName || colorVar.colorName || idx}
                            type="button"
                            onClick={() => setSelectedColorVar(colorVar)}
                            className={`group relative rounded-xl border-2 flex flex-col items-center p-1 transition-all ${
                              isSelected
                                ? "border-[#111111] ring-2 ring-neutral-400/40 shadow-sm scale-105 bg-neutral-50"
                                : "border-neutral-200 hover:border-neutral-800 opacity-85 hover:opacity-100 bg-white"
                            } ${isSoldOut ? "opacity-50" : ""}`}
                            title={`${colorVar.designName || colorVar.colorName}${isSoldOut ? " (Sold Out)" : ""}`}
                          >
                            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg overflow-hidden bg-neutral-100 relative shadow-2xs">
                              <img
                                src={colorVar.images[0]}
                                alt={colorVar.designName || colorVar.colorName}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                              />
                              {colorVar.colorCode && colorVar.colorCode !== "#111111" && (
                                <span
                                  className="absolute bottom-1 right-1 w-3.5 h-3.5 rounded-full border border-white shadow-xs"
                                  style={{ backgroundColor: resolveColorHex(colorVar.colorCode, colorVar.colorName) }}
                                />
                              )}
                            </div>
                            <span className="text-[10px] font-bold text-neutral-800 mt-1 max-w-[60px] truncate text-center leading-tight">
                              {colorVar.designName || colorVar.colorName}
                            </span>
                            {isSoldOut && (
                              <span className="absolute inset-0 flex items-center justify-center bg-white/70 rounded-xl">
                                <span className="w-10 h-[1.5px] bg-red-600 -rotate-45 block shadow-xs" />
                              </span>
                            )}
                          </button>
                        );
                      }

                      return (
                        <button
                          key={colorVar._id || colorVar.colorName || idx}
                          type="button"
                          onClick={() => setSelectedColorVar(colorVar)}
                          className={`relative w-9 h-9 rounded-full border flex items-center justify-center transition-all ${isSelected
                              ? "border-[#111111] ring-2 ring-neutral-300 scale-105 shadow-sm"
                              : "border-neutral-300 hover:border-neutral-800 opacity-80 hover:opacity-100"
                            } ${isSoldOut ? "opacity-60 hover:opacity-90" : ""}`}
                          title={`${colorVar.colorName}${isSoldOut ? " (Sold Out)" : ""}`}
                        >
                          <span
                            className="w-7 h-7 rounded-full block border border-neutral-200/50 shadow-xs"
                            style={{ backgroundColor: resolveColorHex(colorVar.colorCode, colorVar.colorName) }}
                          />
                          {isSoldOut && (
                            <span
                              className="absolute inset-0 flex items-center justify-center pointer-events-none"
                              aria-hidden="true"
                            >
                              <span className="w-8 h-[1.5px] bg-red-600 -rotate-45 block shadow-xs" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {/* Readymade Size Selector (for selected Color / Design variant) */}
        {Array.isArray(selectedColorVar?.sizes) && selectedColorVar.sizes.length > 0 && (
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-sm text-gray-800 font-medium">
                <span className="text-gray-500">{t("Select Size")}:</span>
                <span className="font-bold text-gray-900">
                  {selectedSizeVar?.size || "-"}
                </span>
              </div>
              {selectedSizeVar && Number(selectedSizeVar.stock ?? 0) <= 0 ? (
                <span className="text-xs font-semibold text-red-600 uppercase tracking-wider">
                  {t("Out of Stock")}
                </span>
              ) : selectedSizeVar && Number(selectedSizeVar.stock ?? 0) <= 3 ? (
                <span className="text-xs font-semibold text-amber-700">
                  {t("Only")} {Number(selectedSizeVar.stock)} {t("left")}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2.5">
              {selectedColorVar.sizes.map((sizeItem, idx) => {
                const sStock = Number(sizeItem?.stock ?? 0);
                const isOut = sStock <= 0;
                const isSelected =
                  selectedSizeVar?.size?.trim().toLowerCase() ===
                  sizeItem?.size?.trim().toLowerCase();

                return (
                  <button
                    key={`${sizeItem.size}-${idx}`}
                    type="button"
                    disabled={isOut}
                    onClick={() => setSelectedSizeVar && setSelectedSizeVar(sizeItem)}
                    className={`min-w-[48px] h-10 px-3.5 text-sm font-semibold border rounded-md transition-all flex items-center justify-center ${
                      isOut
                        ? "bg-gray-50 text-gray-300 border-gray-200 line-through cursor-not-allowed"
                        : isSelected
                          ? "bg-[#111111] text-white border-[#111111] shadow-sm"
                          : "bg-white text-gray-800 border-gray-300 hover:border-[#111111]"
                    }`}
                    title={isOut ? `${sizeItem.size} - Out of stock` : `Size ${sizeItem.size}`}
                  >
                    {sizeItem.size}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Variants */}
        {variantTitle?.length > 0 && (
          <div className="space-y-5 mb-6">
            {variantTitle.map((a, i) => (
              <div key={a._id || i}>
                <p
                  className="text-sm font-medium text-[#111111] mb-2"
                  style={{ fontFamily: "'Poppins', sans-serif" }}
                >
                  {showingTranslateValue(a?.name)}
                </p>
                <VariantList
                  att={a._id}
                  lang={lang}
                  option={a.option}
                  setValue={setValue}
                  varTitle={variantTitle}
                  setSelectVa={setSelectVa}
                  variants={product.variants}
                  selectVariant={selectVariant}
                  setSelectVariant={setSelectVariant}
                />
              </div>
            ))}
          </div>
        )}

        {stock > 0 && stock <= 10 && (
          <p className="text-sm text-[#111111] mb-4">
            {t("Hurry")}, {stock} {t("item(s) left in stock!")}
          </p>
        )}
        {stock <= 0 && (
          <p className="text-sm text-red-600 mb-4 font-medium">{t("stockOut")}</p>
        )}

        {/* Quantity */}
        <div className="mb-6">
          <p
            className="text-sm font-medium text-[#111111] mb-2"
            style={{ fontFamily: "'Poppins', sans-serif" }}
          >
            {t("Quantity")}
          </p>
          <div className="inline-flex items-center border border-neutral-300">
            <button
              type="button"
              onClick={() => onQuantityChange(Math.max(1, quantity - 1))}
              className="w-10 h-10 flex items-center justify-center hover:bg-neutral-50"
              aria-label="Decrease quantity"
            >
              <FiMinus size={16} />
            </button>
            <span className="w-12 text-center text-sm font-medium">{quantity}</span>
            <button
              type="button"
              onClick={() => onQuantityChange(quantity + 1)}
              className="w-10 h-10 flex items-center justify-center hover:bg-neutral-50"
              aria-label="Increase quantity"
            >
              <FiPlus size={16} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onAddToCart}
            disabled={stock <= 0}
            className="flex-1 h-12 bg-[#111111] text-white text-sm font-semibold uppercase tracking-[0.14em] hover:bg-black disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            style={{ fontFamily: "'Poppins', sans-serif" }}
          >
            {stock <= 0 ? t("Sold Out") : t("Add to Cart")}
          </button>
          <button
            type="button"
            onClick={handleToggleWishlist}
            title={wishlistActive ? t("Remove from Wishlist") : t("Add to Wishlist")}
            aria-label={wishlistActive ? t("Remove from Wishlist") : t("Add to Wishlist")}
            className={`w-12 h-12 border flex items-center justify-center transition-all duration-200 cursor-pointer ${wishlistActive
                ? "bg-[#9C6A5A] border-[#9C6A5A] text-white hover:bg-[#835648]"
                : "border-neutral-300 text-neutral-700 hover:border-[#9C6A5A] hover:text-[#9C6A5A] bg-white"
              }`}
          >
            <FiHeart
              size={20}
              className={wishlistActive ? "fill-white text-white" : "transition-colors"}
            />
          </button>
        </div>

        {/* WhatsApp Share Button */}
        <button
          type="button"
          onClick={handleShareToWhatsApp}
          disabled={isSharing}
          className="w-full mt-3 h-11 border border-[#25D366]/60 bg-[#25D366]/8 hover:bg-[#25D366]/15 text-[#075E54] text-xs sm:text-sm font-semibold rounded-none flex items-center justify-center gap-2.5 transition-all duration-200 tracking-wider uppercase cursor-pointer"
          style={{ fontFamily: "'Poppins', sans-serif" }}
        >
          <FaWhatsapp className="text-[#25D366] text-xl shrink-0" />
          <span>{isSharing ? "Opening WhatsApp..." : "Share on WhatsApp"}</span>
        </button>

        <hr className="my-6 border-neutral-200" />

        <div className="space-y-2 text-sm text-neutral-600">
          <p>
            <span className="font-medium text-[#111111]">{t("Sku")}:</span> {sku}
          </p>
          <p>
            <span className="font-medium text-[#111111]">{t("Available")}:</span>{" "}
            {stock > 0 ? t("Available") : t("stockOut")}
          </p>
          <p>
            <span className="font-medium text-[#111111]">{t("Shipping")}:</span>{" "}
            <span className="text-neutral-700">{t("Calculated at checkout")}</span>
          </p>
          {categoryName && (
            <p>
              <span className="font-medium text-[#111111]">{t("category")}:</span>{" "}
              <Link
                href={`/collections/${categoryName}?_id=${categoryId}`}
                className="underline underline-offset-2 hover:text-[#111111]"
              >
                {categoryName}
              </Link>
            </p>
          )}
        </div>

        {description && (
          <div className="mt-8">
            <h2
              className="text-base font-semibold text-[#111111] mb-3"
              style={{ fontFamily: "'Poppins', sans-serif" }}
            >
              {t("Description")}
            </h2>
            <div className="text-sm text-neutral-600 leading-relaxed whitespace-pre-line">
              {String(description).replace(/<[^>]*>/g, "")}
            </div>
          </div>
        )}

        {/* Trust rows like Aisha */}
        <div className="mt-10 space-y-4 border-t border-neutral-200 pt-8">
          <div>
            <p className="text-sm font-semibold text-[#111111]">{t("Premium Quality Fabrics")}</p>
            <p className="text-xs text-neutral-500 mt-1">
              {t("Handpicked premium fabrics sourced from master weavers across India.")}
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold text-[#111111]">{t("Care Guide")}</p>
            <p className="text-xs text-neutral-500 mt-1">
              {t("Dry clean first wash recommended. Store in a cool dry place.")}
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold text-[#111111]">{t("Secure payment")}</p>
            <p className="text-xs text-neutral-500 mt-1">
              {t("100% secure checkout with encrypted payment.")}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AishaProductHero;
