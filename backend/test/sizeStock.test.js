const test = require("node:test");
const assert = require("node:assert/strict");

const Product = require("../models/Product");
const {
  findMatchedColorSize,
  checkStock,
  handleProductQuantity,
  restoreProductQuantity,
} = require("../lib/stock-controller/others");

const PRODUCT_ID = "64b7f0c2a1b2c3d4e5f60718";

const makeFakeProduct = () => {
  const modifiedFields = [];
  let savedCount = 0;

  return {
    _id: PRODUCT_ID,
    title: { en: "Readymade Anarkali Set" },
    hasSizes: true,
    stock: 10,
    sales: 0,
    colorVariants: [
      {
        colorName: "Maroon",
        stock: 7,
        sizes: [
          { size: "S", stock: 2, price: 1499, originalPrice: 1999 },
          { size: "M", stock: 5, price: 1499, originalPrice: 1999 },
          { size: "XL", stock: 0, price: 1699, originalPrice: 2199 },
        ],
      },
      {
        colorName: "Teal",
        stock: 3,
        sizes: [
          { size: "L", stock: 3, price: 1499, originalPrice: 1999 },
        ],
      },
    ],
    markModified(field) {
      modifiedFields.push(field);
    },
    async save() {
      savedCount += 1;
      return this;
    },
    getModifiedFields() {
      return modifiedFields;
    },
    getSavedCount() {
      return savedCount;
    },
  };
};

test("findMatchedColorSize matches explicit size, id suffix, and '(Size: X)' title without substring collision", () => {
  const variant = {
    colorName: "Maroon",
    sizes: [
      { size: "S", stock: 2 },
      { size: "XS", stock: 4 },
      { size: "L", stock: 3 },
      { size: "XL", stock: 1 },
    ],
  };

  assert.equal(findMatchedColorSize(variant, { size: "xs" })?.size, "XS");
  assert.equal(findMatchedColorSize(variant, { id: `${PRODUCT_ID}-Maroon-L` })?.size, "L");
  assert.equal(
    findMatchedColorSize(variant, { title: "Kurti Set - Maroon (Size: XL)" })?.size,
    "XL"
  );
  assert.equal(
    findMatchedColorSize(variant, { title: "Kurti Set - Maroon (Size: S)" })?.size,
    "S"
  );
  assert.equal(
    findMatchedColorSize(variant, { title: "Kurti Set - Maroon" }),
    null
  );
});

test("checkStock validates per-size stock accurately inside colorVariants", async (t) => {
  const origFindById = Product.findById;
  const fakeProduct = makeFakeProduct();
  Product.findById = async (id) => (String(id) === PRODUCT_ID ? fakeProduct : null);
  t.after(() => {
    Product.findById = origFindById;
  });

  // In-stock size passes even when another size in the same color is sold out
  const ok = await checkStock([
    { id: `${PRODUCT_ID}-Maroon-M`, productId: PRODUCT_ID, color: "Maroon", size: "M", quantity: 3 },
  ]);
  assert.deepEqual(ok, []);

  // Exceeding per-size stock fails even though overall colorVariant stock (7) >= 3
  const exceeded = await checkStock([
    { id: `${PRODUCT_ID}-Maroon-S`, productId: PRODUCT_ID, color: "Maroon", size: "S", quantity: 3 },
  ]);
  assert.equal(exceeded.length, 1);
  assert.equal(exceeded[0].available, 2);
  assert.equal(exceeded[0].requested, 3);
  assert.match(exceeded[0].title, /Size S/);

  // Missing/unknown size on a sized color variant fails cleanly
  const missingSize = await checkStock([
    { id: `${PRODUCT_ID}-Maroon`, productId: PRODUCT_ID, color: "Maroon", quantity: 1 },
  ]);
  assert.equal(missingSize.length, 1);
  assert.match(missingSize[0].title, /Please select a valid size/);
});

test("handleProductQuantity and restoreProductQuantity update per-size stock and sync color/product totals", async (t) => {
  const origFindById = Product.findById;
  const fakeProduct = makeFakeProduct();
  Product.findById = async (id) => (String(id) === PRODUCT_ID ? fakeProduct : null);
  t.after(() => {
    Product.findById = origFindById;
  });

  const cartItem = {
    id: `${PRODUCT_ID}-Maroon-M`,
    productId: PRODUCT_ID,
    title: "Readymade Anarkali Set - Maroon (Size: M)",
    color: "Maroon",
    size: "M",
    quantity: 2,
  };

  await handleProductQuantity([cartItem]);

  const maroon = fakeProduct.colorVariants[0];
  assert.equal(maroon.sizes.find((s) => s.size === "M").stock, 3);
  assert.equal(maroon.sizes.find((s) => s.size === "S").stock, 2);
  assert.equal(maroon.stock, 5); // 2 + 3 + 0
  assert.equal(fakeProduct.stock, 8); // 5 (Maroon) + 3 (Teal)
  assert.equal(fakeProduct.sales, 2);
  assert.ok(fakeProduct.getModifiedFields().includes("colorVariants"));
  assert.equal(fakeProduct.getSavedCount(), 1);

  await restoreProductQuantity([cartItem]);

  assert.equal(maroon.sizes.find((s) => s.size === "M").stock, 5);
  assert.equal(maroon.stock, 7);
  assert.equal(fakeProduct.stock, 10);
  assert.equal(fakeProduct.sales, 0);
  assert.equal(fakeProduct.getSavedCount(), 2);
});
