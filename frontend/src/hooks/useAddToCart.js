import { useState, useContext } from "react";
import { useCart } from "react-use-cart";
import { notifyError, notifySuccess } from "@utils/toast";
import useCartDB from "@hooks/useCartDB";
import { SidebarContext } from "@context/SidebarContext";

const useAddToCart = () => {
  const [item, setItem] = useState(1);
  const { items } = useCart();
  const { addItemWithDB, updateQuantityWithDB } = useCartDB();
  const sidebar = useContext(SidebarContext);
  const setCartDrawerOpen = sidebar?.setCartDrawerOpen;

  // Helper: return available stock number
  const getAvailableStock = (product) => {
    if (!product) return Number.MAX_SAFE_INTEGER;
    const sizeLabel =
      product.size ||
      (typeof product.variant === "object" ? product.variant?.size : undefined);

    if (product.color && Array.isArray(product.colorVariants) && product.colorVariants.length > 0) {
      const colorVar = product.colorVariants.find(
        (cv) => cv.colorName?.toLowerCase() === product.color.toLowerCase()
      );
      if (colorVar) {
        if (sizeLabel && Array.isArray(colorVar.sizes) && colorVar.sizes.length > 0) {
          const sizeVar = colorVar.sizes.find(
            (s) => s.size?.trim().toLowerCase() === String(sizeLabel).trim().toLowerCase()
          );
          if (sizeVar) return Number(sizeVar.stock ?? 0);
        }
        return Number(colorVar.stock ?? 0);
      }
    }
    if (sizeLabel && Array.isArray(product.colorVariants) && product.colorVariants.length > 0) {
      for (const cv of product.colorVariants) {
        const sizeVar = (cv.sizes || []).find(
          (s) => s.size?.trim().toLowerCase() === String(sizeLabel).trim().toLowerCase()
        );
        if (sizeVar) return Number(sizeVar.stock ?? 0);
      }
    }
    if (product?.variants?.length > 0) {
      if (
        product?.variant &&
        typeof product.variant.quantity === "number"
      )
        return Number(product.variant.quantity);
      if (
        product?.variants[0] &&
        typeof product.variants[0].quantity === "number"
      )
        return Number(product.variants[0].quantity);
    }
    if (typeof product?.stock === "number") return Number(product.stock);
    return Number.MAX_SAFE_INTEGER;
  };

  /**
   * handleAddItem
   * Adds a product to the local cart AND persists it to the database.
   */
  const handleAddItem = async (product, qty) => {
    const quantityToAdd = typeof qty === "number" ? qty : item;
    const result = items.find((i) => i.id === product.id || i.id === product._id);

    const { variants, categories, description, ...updatedProduct } = product;

    const effectivePrice =
      (Number(product.price) > 0 ? Number(product.price) : 0) ||
      product.prices?.price ||
      product.prices?.salePrice ||
      0;
    const originalPrice =
      (Number(product.originalPrice) > 0 ? Number(product.originalPrice) : 0) ||
      product.prices?.originalPrice ||
      effectivePrice;

    updatedProduct.id = product.id || product._id;
    updatedProduct.slug = product.slug || updatedProduct.slug || "";
    updatedProduct.price = effectivePrice;
    updatedProduct.originalPrice = originalPrice;
    updatedProduct.mrp = originalPrice;
    if (product.size) updatedProduct.size = product.size;
    updatedProduct.stock =
      product?.stock !== undefined
        ? product.stock
        : product?.variants && product.variants[0]
          ? product.variants[0].quantity
          : undefined;

    const available = getAvailableStock(product);

    if (result !== undefined) {
      if (result?.quantity + quantityToAdd <= available) {
        await addItemWithDB(updatedProduct, quantityToAdd);
        if (setCartDrawerOpen) setCartDrawerOpen(true);
      } else {
        notifyError("Insufficient stock!");
      }
    } else {
      if (quantityToAdd <= available) {
        await addItemWithDB(updatedProduct, quantityToAdd);
        if (setCartDrawerOpen) setCartDrawerOpen(true);
      } else {
        notifyError("Insufficient stock!");
      }
    }
  };

  /**
   * handleIncreaseQuantity
   * Increments quantity by 1, updating both local cart and DB.
   */
  const handleIncreaseQuantity = async (product) => {
    const result = items?.find((p) => p.id === product.id);
    const available = getAvailableStock(product);

    if (result) {
      if (result?.quantity + 1 <= available) {
        await updateQuantityWithDB(product.id, result.quantity + 1);
      } else {
        notifyError("Insufficient stock!");
      }
    }
  };

  return {
    setItem,
    item,
    handleAddItem,
    handleIncreaseQuantity,
  };
};
export default useAddToCart;
