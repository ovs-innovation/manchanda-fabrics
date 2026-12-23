import requests from "./httpServices";
import { transformProduct, transformProductList, transformStoreData } from "@utils/fashionMap";

const emptyStore = {
  products: [],
  popularProducts: [],
  discountedProducts: [],
  bestSellingProducts: [],
  relatedProducts: [],
};

const ProductServices = {
  getShowingProducts: async () => {
    const res = await requests.get("/products/show");
    return transformProductList(res || []);
  },

  getShowingStoreProducts: async ({
    category = "",
    title = "",
    slug = "",
    brand = "",
    tag = "",
    slim = false,
  } = {}) => {
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (title) params.set("title", title);
    if (slug) params.set("slug", slug);
    if (brand) params.set("brand", brand);
    if (tag) params.set("tag", tag);
    if (slim) params.set("slim", "1");
    const qs = params.toString();
    const res = await requests.get(`/products/store${qs ? `?${qs}` : ""}`);
    return transformStoreData(res || emptyStore);
  },

  getDiscountedProducts: async () => {
    const res = await requests.get("/products/store");
    const list = res?.discountedProducts || [];
    return transformProductList(list);
  },

  getProductBySlug: async (slug) => {
    const res = await requests.get(`/products/product/${slug}`);
    return transformProduct(res);
  },

  addProductView: async (body) => {
    return requests.post("/products/view", body);
  },

  getSuggestedProducts: async ({ productIds } = {}) => {
    const queryString = productIds ? `?productIds=${productIds}` : "";
    const res = await requests.get(`/products/suggested${queryString}`);
    return transformProductList(res || []);
  },
};

export default ProductServices;
