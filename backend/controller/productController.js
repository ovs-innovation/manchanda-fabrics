const Product = require("../models/Product");
const mongoose = require("mongoose");
const Category = require("../models/Category");
const Brand = require("../models/Brand");
const Setting = require("../models/Setting");
const { resolveHomepageSettings } = require("../lib/homepage-settings");
const UserProductView = require("../models/UserProductView");
const { languageCodes } = require("../utils/data");
const { formatProductForCSV,
  formatCSVToProduct,
} = require("../utils/productCsvFormatter");
const {
  ensureHindiTitle,
  ensureHindiDescription,
  ensureHindiHighlights,
  translateWithNemotron,
} = require("../utils/fashionTranslator");
const {
  snapshotMedia,
  snapshotMediaFromQuery,
  releaseMedia,
} = require("../lib/media/cleanupService");
const {
  ORDER_STEP,
  PRODUCT_DEFAULT_SORT,
  computeReorderUpdates,
  ensureProductSortOrders,
} = require("../lib/productOrdering");

const normalizeProductStatus = (status) => {
  const map = {
    Published: "show",
    published: "show",
    show: "show",
    Hidden: "hide",
    hidden: "hide",
    hide: "hide",
    Draft: "draft",
    draft: "draft",
    "Out Of Stock": "out-of-stock",
    "out-of-stock": "out-of-stock",
  };
  return map[status] || status || "show";
};

const normalizePricesPayload = (prices = {}) => {
  const originalPrice = Math.max(0, Number(prices.originalPrice) || 0);
  const discount = Math.max(0, Number(prices.discount) || 0);
  const discountType = prices.discountType || "flat";

  // If salePrice is explicitly provided and valid, prioritize it as the final customer-facing price
  const salePriceVal = Number(prices.salePrice);
  const explicitPrice = (Number.isFinite(salePriceVal) && salePriceVal > 0)
    ? salePriceVal
    : Number(prices.price);

  let price;
  if (Number.isFinite(explicitPrice) && explicitPrice >= 0) {
    price = explicitPrice;
  } else if (discountType === "percentage") {
    price = Math.max(0, originalPrice - (originalPrice * discount) / 100);
  } else {
    price = Math.max(0, originalPrice - discount);
  }

  return {
    ...prices,
    originalPrice,
    discount,
    discountType,
    price,
    salePrice:
      prices.salePrice !== undefined && prices.salePrice !== null
        ? Math.max(0, Number(prices.salePrice) || 0)
        : price,
  };
};

const flattenVariants = (variants) => {
  if (!Array.isArray(variants) || variants.length === 0) return [];

  const isNested = variants.some(v => v && typeof v === "object" && (Array.isArray(v.sizes) || v.sizes));
  if (!isNested) return variants;

  const flat = [];
  variants.forEach((colorVar) => {
    if (!colorVar) return;
    const color = colorVar.color || colorVar.colorName || "";
    const images = colorVar.images || [];
    const thumbnail = colorVar.thumbnail || "";
    const basePrice = colorVar.price;
    const baseOriginalPrice = colorVar.originalPrice;
    const baseSku = colorVar.sku || "";

    const sizes = colorVar.sizes || [];
    sizes.forEach((sizeVar) => {
      if (!sizeVar) return;
      const size = sizeVar.size || "";
      const quantity = typeof sizeVar.quantity === "number" ? sizeVar.quantity : Number(sizeVar.stock || 0);
      const sku = sizeVar.sku || (baseSku ? `${baseSku}-${size.replace(/\s+/g, "")}` : "");
      const price = typeof sizeVar.price === "number" ? sizeVar.price : basePrice;
      const originalPrice = typeof sizeVar.originalPrice === "number" ? sizeVar.originalPrice : baseOriginalPrice;

      flat.push({
        _id: sizeVar._id || `v-${color.toLowerCase()}-${size.replace(/\s+/g, "").toLowerCase()}`,
        color: color,
        size: size,
        price: price,
        originalPrice: originalPrice,
        quantity: quantity,
        sku: sku,
        images: images,
        thumbnail: thumbnail,
        combinationLabel: `${color} / ${size}`,
      });
    });
  });
  return flat;
};

const syncColorVariantSizeTotals = (colorVariants = []) => {
  if (!Array.isArray(colorVariants)) return [];
  return colorVariants.map((cv) => {
    if (!cv || typeof cv !== "object") return cv;
    if (Array.isArray(cv.sizes) && cv.sizes.length > 0) {
      const cleanedSizes = cv.sizes
        .filter((s) => s && String(s.size || "").trim())
        .map((s) => ({
          size: String(s.size).trim(),
          stock: Math.max(0, Number(s.stock || 0)),
          price: s.price !== "" && s.price != null && Number(s.price) > 0 ? Number(s.price) : null,
          originalPrice:
            s.originalPrice !== "" && s.originalPrice != null && Number(s.originalPrice) > 0
              ? Number(s.originalPrice)
              : null,
          sku: s.sku ? String(s.sku).trim() : "",
        }));
      const totalCvStock = cleanedSizes.reduce((sum, s) => sum + s.stock, 0);
      return {
        ...cv,
        sizes: cleanedSizes,
        stock: cleanedSizes.length > 0 ? totalCvStock : Math.max(0, Number(cv.stock || 0)),
      };
    }
    return {
      ...cv,
      sizes: [],
      stock: Math.max(0, Number(cv.stock || 0)),
    };
  });
};

const flattenProductVariants = (product) => {
  if (!product) return product;
  const productObj = typeof product.toObject === "function" ? product.toObject() : product;
  if (Array.isArray(productObj.variants) && productObj.variants.length > 0) {
    productObj.variants = flattenVariants(productObj.variants);
  }
  return productObj;
};

const normalizeTaxPayload = (payload = {}) => {
  const parsedRate =
    typeof payload.taxRate === "number"
      ? payload.taxRate
      : Number(payload.taxRate);
  return {
    taxRate: Number.isFinite(parsedRate) ? parsedRate : 0,
    hsnCode:
      typeof payload.hsnCode === "string" ? payload.hsnCode.trim() : "",
    isPriceInclusive: Boolean(payload.isPriceInclusive),
  };
};

const sanitizeDynamicSections = (sections = []) => {
  if (!Array.isArray(sections)) return [];

  return sections
    .filter(
      (section) =>
        section &&
        typeof section.name === "string" &&
        section.name.trim().length > 0
    )
    .map((section) => {
      const cleanedName = section.name.trim();
      const description =
        typeof section.description === "string" ? section.description : "";

      const subsections = Array.isArray(section.subsections)
        ? section.subsections
          .filter((subsection) => {
            if (!subsection) return false;
            if (subsection.type === "paragraph") {
              return Boolean(
                (subsection.content && subsection.content.trim()) ||
                (subsection.paragraph && subsection.paragraph.trim()) ||
                (subsection.value && subsection.value.trim()) ||
                (subsection.description && subsection.description.trim())
              );
            }
            // For keyValue type, check key, value, title, or content
            return Boolean(
              (subsection.key && subsection.key.trim()) ||
              (subsection.value && subsection.value.trim()) ||
              (subsection.title && subsection.title.trim()) ||
              (subsection.content && subsection.content.trim()));
          })
          .map((subsection) => {
            const type =
              subsection.type === "paragraph" ? "paragraph" : "keyValue";
            return {
              title:
                typeof subsection.title === "string"
                  ? subsection.title.trim()
                  : "",
              type,
              key:
                type === "keyValue" && typeof subsection.key === "string"
                  ? subsection.key.trim()
                  : "",
              value:
                type === "keyValue" && typeof subsection.value === "string"
                  ? subsection.value.trim()
                  : "",
              content:
                type === "paragraph"
                  ? (subsection.content || subsection.paragraph || "").trim()
                  : (subsection.content || "").trim(),
              description: typeof subsection.description === "string"
                ? subsection.description.trim()
                : "",
              isVisible: subsection?.isVisible !== false,
            };
          })
        : [];

      return {
        name: cleanedName,
        description,
        isVisible: section?.isVisible !== false,
        subsections,
      };
    });
};

const sanitizeMediaSections = (sections = []) => {
  if (!Array.isArray(sections)) return [];

  return sections
    .filter(
      (section) =>
        section &&
        typeof section.name === "string" &&
        section.name.trim().length > 0
    )
    .map((section) => {
      const cleanedName = section.name.trim();
      const description =
        typeof section.description === "string" ? section.description : "";

      const items = Array.isArray(section.items)
        ? section.items
          .filter(
            (item) =>
              item &&
              typeof item.image === "string" &&
              item.image.trim().length > 0 &&
              typeof item.details === "string" &&
              item.details.trim().length > 0
          )
          .map((item) => ({
            image: item.image.trim(),
            details: item.details.trim(),
          }))
        : [];

      return {
        name: cleanedName,
        description,
        isVisible: section?.isVisible !== false,
        items,
      };
    });
};

const sanitizeFaqs = (faqs = []) => {
  if (!Array.isArray(faqs)) return [];

  return faqs
    .filter(
      (faq) =>
        faq &&
        typeof faq.question === "string" &&
        faq.question.trim().length > 0
    )
    .map((faq) => {
      const question = faq.question.trim();
      const answerType =
        typeof faq.answerType === "string" &&
          ["yes", "no", "custom"].includes(faq.answerType.toLowerCase())
          ? faq.answerType.toLowerCase()
          : "yes";
      const customAnswer =
        answerType === "custom"
          ? typeof faq.customAnswer === "string" &&
            faq.customAnswer.trim().length > 0
            ? faq.customAnswer.trim()
            : typeof faq.answer === "string"
              ? faq.answer.trim()
              : ""
          : "";
      const answer =
        answerType === "custom"
          ? customAnswer
          : answerType === "yes"
            ? "Yes"
            : "No";

      if (!answer) {
        return null;
      }

      return {
        question,
        answerType,
        answer,
        isVisible: faq?.isVisible !== false,
      };
    })
    .filter(Boolean);
};

// Sanitize paragraphSectionSchema structure (for productDescription, howToUse, safetyInformation, composition, disclaimer)
const sanitizeParagraphSection = (section = {}, defaultTitle = "") => {
  if (Array.isArray(section) || (typeof section !== "object" || section === null)) {
    return {
      enabled: false,
      icon: "",
      title: defaultTitle,
      description: "",
    };
  }

  return {
    enabled: Boolean(section.enabled),
    icon: typeof section.icon === "string" ? section.icon.trim() : "",
    title:
      typeof section.title === "string" && section.title.trim()
        ? section.title.trim()
        : defaultTitle,
    description: typeof section.description === "string" ? section.description.trim() : "",
  };
};

// Sanitize listSectionSchema structure (for ingredients, keyUses, additionalInformation, faqs)
const sanitizeListSection = (section = {}, defaultTitle = "") => {
  if (Array.isArray(section) || (typeof section !== "object" || section === null)) {
    return {
      enabled: false,
      icon: "",
      title: defaultTitle,
      items: [],
    };
  }

  const items = Array.isArray(section.items)
    ? section.items
      .filter(
        (item) =>
          item &&
          (typeof item.key === "string" || typeof item.value === "string")
      )
      .map((item) => ({
        key: typeof item.key === "string" ? item.key.trim() : "",
        value: typeof item.value === "string" ? item.value.trim() : "",
      }))
    : [];

  return {
    enabled: Boolean(section.enabled),
    icon: typeof section.icon === "string" ? section.icon.trim() : "",
    title:
      typeof section.title === "string" && section.title.trim()
        ? section.title.trim()
        : defaultTitle,
    items,
  };
};

// Sanitize highlightSectionSchema structure (for productHighlights, manufacturerDetails)
const sanitizeHighlightSection = (section = {}, defaultTitle = "") => {
  if (Array.isArray(section) || (typeof section !== "object" || section === null)) {
    return {
      enabled: false,
      icon: "",
      title: defaultTitle,
      items: [],
    };
  }

  const items = Array.isArray(section.items)
    ? section.items
      .filter((item) => typeof item === "string" && item.trim().length > 0)
      .map((item) => item.trim())
    : [];

  return {
    enabled: Boolean(section.enabled),
    icon: typeof section.icon === "string" ? section.icon.trim() : "",
    title:
      typeof section.title === "string" && section.title.trim()
        ? section.title.trim()
        : defaultTitle,
    items,
  };
};

// Sanitize additionalInformationSectionSchema structure (with subsections)
const sanitizeAdditionalInformationSection = (section = {}, defaultTitle = "") => {
  if (Array.isArray(section) || (typeof section !== "object" || section === null)) {
    return {
      enabled: false,
      icon: "",
      title: defaultTitle,
      subsections: [],
    };
  }

  const subsections = Array.isArray(section.subsections)
    ? section.subsections
      .filter((subsection) => subsection && typeof subsection.label === "string" && subsection.label.trim().length > 0)
      .map((subsection) => {
        const items = Array.isArray(subsection.items)
          ? subsection.items
            .filter((item) => typeof item === "string" && item.trim().length > 0)
            .map((item) => item.trim())
          : [];

        return {
          label: subsection.label.trim(),
          items,
        };
      })
    : [];

  return {
    enabled: Boolean(section.enabled),
    icon: typeof section.icon === "string" ? section.icon.trim() : "",
    title:
      typeof section.title === "string" && section.title.trim()
        ? section.title.trim()
        : defaultTitle,
    subsections,
  };
};

// Sanitize FAQ section according to listSectionSchema structure
const sanitizeFaqSection = (faqSection = {}) => {
  return sanitizeListSection(faqSection, "FAQ");
};

const addProduct = async (req, res) => {
  console.log(req.file);
  console.log(req.body);
  try {
    if (req.body.title) {
      req.body.title = ensureHindiTitle(req.body.title);
      if (req.body.title?.hi && /[a-zA-Z]/.test(req.body.title.hi)) {
        const aiHi = await translateWithNemotron(req.body.title.en || req.body.title.hi);
        if (aiHi && !/[a-zA-Z]/.test(aiHi)) {
          req.body.title.hi = aiHi;
        }
      }
    }
    if (req.body.description) {
      req.body.description = ensureHindiDescription(req.body.description);
      if (req.body.description?.hi && /[a-zA-Z]/.test(req.body.description.hi)) {
        const aiHi = await translateWithNemotron(req.body.description.en || req.body.description.hi);
        if (aiHi && !/[a-zA-Z]/.test(aiHi)) {
          req.body.description.hi = aiHi;
        }
      }
    }
    if (req.body.highlights) {
      req.body.highlights = ensureHindiHighlights(req.body.highlights);
    }

    if (req.body.prices) {
      req.body.prices = normalizePricesPayload(req.body.prices);
    }

    const taxFields = normalizeTaxPayload(req.body);

    const stockVal = typeof req.body.stock === "number" ? req.body.stock : Number(req.body.stock || 0);

    const payload = {
      ...req.body,
      stock: stockVal,
      ...taxFields,
      status: normalizeProductStatus(req.body.status),
      dynamicSections: sanitizeDynamicSections(req.body.dynamicSections),
      mediaSections: sanitizeMediaSections(req.body.mediaSections),
      faqs: sanitizeFaqSection(req.body.faqs),
      productDescription: sanitizeParagraphSection(req.body.productDescription, "Product Description"),
      disclaimer: sanitizeParagraphSection(req.body.disclaimer, "Disclaimer"),
      additionalInformation: sanitizeAdditionalInformationSection(req.body.additionalInformation, "Additional Information"),
      productHighlights: sanitizeHighlightSection(req.body.productHighlights, "Product Highlights"),
      manufacturerDetails: sanitizeHighlightSection(req.body.manufacturerDetails, "Manufacturer Details"),
      productId: req.body.productId
        ? req.body.productId
        : mongoose.Types.ObjectId(),
    };

    if (
      req.body.sortOrder !== undefined &&
      req.body.sortOrder !== "" &&
      Number.isFinite(Number(req.body.sortOrder))
    ) {
      payload.sortOrder = Number(req.body.sortOrder);
    } else {
      const topDoc = await Product.findOne({})
        .select("sortOrder")
        .sort(PRODUCT_DEFAULT_SORT)
        .lean();
      const topOrder = Number(topDoc?.sortOrder || 0);
      payload.sortOrder = Math.max(Date.now(), (Number.isFinite(topOrder) ? topOrder : 0) + ORDER_STEP);
    }

    if (Array.isArray(payload.colorVariants) && payload.colorVariants.length > 0) {
      payload.colorVariants = syncColorVariantSizeTotals(payload.colorVariants);
      const cvTotal = payload.colorVariants.reduce((sum, cv) => sum + Number(cv.stock || 0), 0);
      const hasAnySizes = payload.colorVariants.some((cv) => Array.isArray(cv.sizes) && cv.sizes.length > 0);
      payload.hasSizes = Boolean(req.body.hasSizes || hasAnySizes);
      if (cvTotal === 0 && stockVal > 0 && !hasAnySizes) {
        if (payload.colorVariants.length === 1) {
          payload.colorVariants[0].stock = stockVal;
        } else {
          const perVar = Math.floor(stockVal / payload.colorVariants.length);
          const rem = stockVal % payload.colorVariants.length;
          payload.colorVariants.forEach((cv, idx) => {
            cv.stock = perVar + (idx === 0 ? rem : 0);
          });
        }
        payload.stock = stockVal;
      } else {
        payload.stock = cvTotal;
      }
    }

    const newProduct = new Product(payload);

    await newProduct.save();

    if (
      req.body.targetPosition !== undefined &&
      req.body.targetPosition !== "" &&
      Number.isFinite(Number(req.body.targetPosition))
    ) {
      await ensureProductSortOrders(Product, { forceCheck: true });
      const orderedDocs = await Product.find({})
        .select("_id sortOrder createdAt")
        .sort(PRODUCT_DEFAULT_SORT)
        .lean();
      const reorderRes = computeReorderUpdates(orderedDocs, newProduct._id, {
        action: "position",
        targetPosition: req.body.targetPosition,
      });
      if (reorderRes.changed && reorderRes.ops.length > 0) {
        await Product.bulkWrite(reorderRes.ops, { ordered: false });
      }
    }

    res.send(newProduct);
  } catch (err) {
    res.status(500).send({
      message: err.message,
    });
  }
};

const addAllProducts = async (req, res) => {
  try {
    // console.log('product data',req.body)
    const nowMs = Date.now();
    const sanitizedDocs = req.body.map((doc, idx) => ({
      ...doc,
      sortOrder: Number.isFinite(Number(doc.sortOrder))
        ? Number(doc.sortOrder)
        : nowMs - idx * ORDER_STEP,
      title: ensureHindiTitle(doc.title),
      description: ensureHindiDescription(doc.description),
      highlights: ensureHindiHighlights(doc.highlights),
      ...normalizeTaxPayload(doc),
    }));
    await Promise.all(sanitizedDocs.map((doc) => new Product(doc).validate()));

    const backup = await Product.find({}).lean();
    await Product.deleteMany();
    try {
      await Product.insertMany(sanitizedDocs);
    } catch (insertErr) {
      await Product.deleteMany({});
      if (backup.length) await Product.collection.insertMany(backup, { ordered: false });
      throw insertErr;
    }
    releaseMedia(snapshotMedia(backup), sanitizedDocs, "product.import");
    res.status(200).send({
      message: "Product Added successfully!",
    });
  } catch (err) {
    res.status(500).send({
      message: err.message,
    });
  }
};

const getShowingProducts = async (req, res) => {
  try {
    await ensureProductSortOrders(Product);
    const products = await Product.find({ status: "show" })
      .sort(PRODUCT_DEFAULT_SORT)
      .lean();
    const flattened = products.map(p => flattenProductVariants(p));
    res.send(flattened);
  } catch (err) {
    res.status(500).send({
      message: err.message,
    });
  }
};

const getAllProducts = async (req, res) => {
  const { title, category, price, page, limit, brand, status } = req.query;

  // console.log("getAllProducts");

  let queryObject = {};
  let sortObject = {};
  if (title) {
    const titleQueries = languageCodes.map((lang) => ({
      [`title.${lang}`]: { $regex: `${title}`, $options: "i" },
    }));
    queryObject.$or = [
      ...titleQueries,
      { sku: { $regex: `${title}`, $options: "i" } },
      { defaultColorName: { $regex: `${title}`, $options: "i" } },
      { colorFamily: { $regex: `${title}`, $options: "i" } },
      { "colorVariants.colorName": { $regex: `${title}`, $options: "i" } },
      { "variants.color": { $regex: `${title}`, $options: "i" } },
    ];
  }

  if (price === "low") {
    sortObject = {
      "prices.originalPrice": 1,
    };
  } else if (price === "high") {
    sortObject = {
      "prices.originalPrice": -1,
    };
  } else if (price === "date-added-asc") {
    sortObject.createdAt = 1;
  } else if (price === "date-added-desc") {
    sortObject.createdAt = -1;
  } else if (price === "date-updated-asc") {
    sortObject.updatedAt = 1;
  } else if (price === "date-updated-desc") {
    sortObject.updatedAt = -1;
  } else {
    sortObject = { ...PRODUCT_DEFAULT_SORT };
  }

  if (status === "published") {
    queryObject.status = "show";
  } else if (status === "selling" || status === "live-in-stock") {
    queryObject.status = "show";
    queryObject.stock = { $gt: 0 };
  } else if (status === "unPublished" || status === "unpublished" || status === "hidden") {
    queryObject.status = { $in: ["hide", "draft", "out-of-stock"] };
  } else if (status === "out-of-stock") {
    queryObject.stock = { $lt: 1 };
  }

  // console.log('sortObject', sortObject);

  if (category && category !== "All") {
    queryObject.$and = queryObject.$and || [];
    queryObject.$and.push({
      $or: [{ category: category }, { categories: category }],
    });
  }

  if (brand) {
    queryObject.brand = brand;
  }

  const pages = Number(page);
  const limits = Number(limit);
  const skip = (pages - 1) * limits;

  try {
    await ensureProductSortOrders(Product);

    const [totalDoc, products, orderedIds] = await Promise.all([
      Product.countDocuments(queryObject),
      Product.find(queryObject)
        .populate({ path: "category", select: "_id name slug" })
        .populate({ path: "categories", select: "_id name slug" })
        .populate({ path: "brand", select: "_id name slug logo" })
        .sort(sortObject)
        .skip(skip)
        .limit(limits)
        .lean(),
      Product.find({}).select("_id").sort(PRODUCT_DEFAULT_SORT).lean(),
    ]);

    const positionMap = new Map(
      orderedIds.map((doc, idx) => [String(doc._id), idx + 1])
    );
    const productsWithPosition = products.map((p) => ({
      ...p,
      displayPosition: positionMap.get(String(p._id)) || null,
      totalCatalogCount: orderedIds.length,
    }));

    res.send({
      products: productsWithPosition,
      totalDoc,
      totalCatalogCount: orderedIds.length,
      limits,
      pages,
    });
  } catch (err) {
    // console.log("error", err);
    res.status(500).send({
      message: err.message,
    });
  }
};

const getProductBySlug = async (req, res) => {
  try {
    const slugOrId = String(req.params.slug || "").trim();
    const isObjectId = mongoose.Types.ObjectId.isValid(slugOrId) && slugOrId.length === 24;

    let product = await Product.findOne({ slug: slugOrId, status: "show" });
    if (!product && isObjectId) {
      product = await Product.findOne({ _id: slugOrId, status: "show" });
    }
    if (!product) {
      product = await Product.findOne({
        slug: { $regex: new RegExp(`^${slugOrId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
        status: "show",
      });
    }

    if (!product) {
      return res.status(404).send({ message: "Product not found" });
    }
    res.send(flattenProductVariants(product));
  } catch (err) {
    res.status(500).send({
      message: `Slug problem, ${err.message}`,
    });
  }
};

const getProductById = async (req, res) => {
  try {
    await ensureProductSortOrders(Product);
    const product = await Product.findById(req.params.id)
      .populate({ path: "category", select: "_id name slug" })
      .populate({ path: "categories", select: "_id name slug" })
      .populate({ path: "brand", select: "_id name slug logo" });

    if (!product) {
      return res.send(null);
    }

    const orderedIds = await Product.find({})
      .select("_id")
      .sort(PRODUCT_DEFAULT_SORT)
      .lean();
    const posIndex = orderedIds.findIndex(
      (doc) => String(doc._id) === String(product._id)
    );

    const result = product.toObject ? product.toObject() : { ...product };
    result.displayPosition = posIndex >= 0 ? posIndex + 1 : null;
    result.totalCatalogCount = orderedIds.length;

    res.send(result);
  } catch (err) {
    res.status(500).send({
      message: err.message,
    });
  }
};

const updateProduct = async (req, res) => {
  console.log(req.file);
  console.log(req.body);
  try {
    if (req.body.prices) {
      req.body.prices = normalizePricesPayload(req.body.prices);
    }

    const product = await Product.findById(req.params.id);
    // console.log("product", product);

    if (product) {
      const mediaBefore = snapshotMedia(product);
      const incomingTitle = req.body.title ? ensureHindiTitle(req.body.title) : {};
      product.title = { ...product.title, ...incomingTitle };
      if (product.title && (!product.title.hi || !String(product.title.hi).trim() || /[a-zA-Z]/.test(product.title.hi)) && product.title.en) {
        product.title = ensureHindiTitle(product.title);
        if (product.title?.hi && /[a-zA-Z]/.test(product.title.hi)) {
          const aiHi = await translateWithNemotron(product.title.en || product.title.hi);
          if (aiHi && !/[a-zA-Z]/.test(aiHi)) {
            product.title.hi = aiHi;
          }
        }
      }

      const incomingDesc = req.body.description ? ensureHindiDescription(req.body.description) : {};
      product.description = {
        ...product.description,
        ...incomingDesc,
      };
      if (product.description && (!product.description.hi || !String(product.description.hi).trim() || /[a-zA-Z]/.test(product.description.hi)) && product.description.en) {
        product.description = ensureHindiDescription(product.description);
        if (product.description?.hi && /[a-zA-Z]/.test(product.description.hi)) {
          const aiHi = await translateWithNemotron(product.description.en || product.description.hi);
          if (aiHi && !/[a-zA-Z]/.test(aiHi)) {
            product.description.hi = aiHi;
          }
        }
      }

      const incomingHighlights = req.body.highlights ? ensureHindiHighlights(req.body.highlights) : {};
      product.highlights = {
        ...product.highlights,
        ...incomingHighlights,
      };
      if (product.highlights && (!product.highlights.hi || !String(product.highlights.hi).trim()) && product.highlights.en) {
        product.highlights = ensureHindiHighlights(product.highlights);
      }
      if (typeof req.body.faqTitle === "string") {
        product.faqTitle = req.body.faqTitle.trim();
      }

      product.productId = req.body.productId;
      product.sku = req.body.sku;
      product.barcode = req.body.barcode;
      product.slug = req.body.slug;
      product.categories = req.body.categories;
      product.category = req.body.category;
      product.brand = req.body.brand;
      product.status = normalizeProductStatus(req.body.status || product.status);
      product.lowStockAlert = typeof req.body.lowStockAlert === "number" ? req.body.lowStockAlert : Number(req.body.lowStockAlert || 5);
      product.isCombination = req.body.isCombination;
      product.variants = req.body.variants;
      product.colorVariants = syncColorVariantSizeTotals(req.body.colorVariants);
      const hasAnySizes =
        Array.isArray(product.colorVariants) &&
        product.colorVariants.some((cv) => Array.isArray(cv.sizes) && cv.sizes.length > 0);
      product.hasSizes = Boolean(req.body.hasSizes || hasAnySizes);
      product.defaultColorName = req.body.defaultColorName;
      product.defaultColorCode = req.body.defaultColorCode;
      if (Array.isArray(product.colorVariants) && product.colorVariants.length > 0) {
        const cvStockTotal = product.colorVariants.reduce((sum, cv) => sum + Number(cv.stock || 0), 0);
        product.stock = cvStockTotal;
      } else {
        const updatedStockVal = typeof req.body.stock === "number" ? req.body.stock : Number(req.body.stock || 0);
        product.stock = updatedStockVal;
      }
      product.prices = req.body.prices;
      product.image = req.body.image;
      product.tag = req.body.tag;
      product.gender = req.body.gender;
      product.productType = req.body.productType;
      product.metaTitle = req.body.metaTitle;
      product.metaDescription = req.body.metaDescription;
      product.seoImage = req.body.seoImage;
      product.featuredImage = req.body.featuredImage;
      product.hoverImage = req.body.hoverImage;
      product.badge = req.body.badge;
      if (req.body.video !== undefined) {
        product.video = req.body.video;
      }

      const { hsnCode, taxRate, isPriceInclusive } = normalizeTaxPayload(
        req.body
      );
      product.hsnCode = hsnCode;
      product.taxRate = taxRate;
      product.isPriceInclusive = isPriceInclusive;
      product.shippingCost = req.body.shippingCost !== undefined ? Math.max(0, Number(req.body.shippingCost || 0)) : (product.shippingCost || 0);
      product.isShippingFree = req.body.isShippingFree !== undefined ? Boolean(req.body.isShippingFree) : (product.isShippingFree || false);
      product.variantFilters = req.body.variantFilters || [];
      if (Object.prototype.hasOwnProperty.call(req.body, "dynamicSections")) {
        product.dynamicSections = sanitizeDynamicSections(
          req.body.dynamicSections
        );
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "mediaSections")) {
        product.mediaSections = sanitizeMediaSections(
          req.body.mediaSections
        );
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "faqs")) {
        product.faqs = sanitizeFaqSection(req.body.faqs);
      }

      // Update new sections if provided
      if (Object.prototype.hasOwnProperty.call(req.body, "productDescription")) {
        product.productDescription = sanitizeParagraphSection(req.body.productDescription, "Product Description");
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "additionalInformation")) {
        product.additionalInformation = sanitizeAdditionalInformationSection(req.body.additionalInformation, "Additional Information");
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "productHighlights")) {
        product.productHighlights = sanitizeHighlightSection(req.body.productHighlights, "Product Highlights");
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "manufacturerDetails")) {
        product.manufacturerDetails = sanitizeHighlightSection(req.body.manufacturerDetails, "Manufacturer Details");
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "disclaimer")) {
        product.disclaimer = sanitizeParagraphSection(req.body.disclaimer, "Disclaimer");
      }

      await product.save();

      if (
        req.body.targetPosition !== undefined &&
        req.body.targetPosition !== "" &&
        Number.isFinite(Number(req.body.targetPosition))
      ) {
        await ensureProductSortOrders(Product, { forceCheck: true });
        const orderedDocs = await Product.find({})
          .select("_id sortOrder createdAt")
          .sort(PRODUCT_DEFAULT_SORT)
          .lean();
        const reorderRes = computeReorderUpdates(orderedDocs, product._id, {
          action: "position",
          targetPosition: req.body.targetPosition,
        });
        if (reorderRes.changed && reorderRes.ops.length > 0) {
          await Product.bulkWrite(reorderRes.ops, { ordered: false });
          const refreshed = await Product.findById(product._id).select("sortOrder").lean();
          if (refreshed) product.sortOrder = refreshed.sortOrder;
        }
      }

      releaseMedia(mediaBefore, product, "product.update");
      res.send({ data: product, message: "Product updated successfully!" });
    } else {
      res.status(404).send({
        message: "Product Not Found!",
      });
    }
  } catch (err) {
    console.error("updateProduct error:", err);
    res.status(400).send({
      message: err.message || "Failed to update product",
    });
  }
};

const updateManyProducts = async (req, res) => {
  try {
    const updatedData = {};
    for (const key of Object.keys(req.body)) {
      if (
        req.body[key] !== "[]" &&
        Object.entries(req.body[key]).length > 0 &&
        req.body[key] !== req.body.ids
      ) {
        // console.log('req.body[key]', typeof req.body[key]);
        updatedData[key] = req.body[key];
      }
    }

    // console.log("updated data", updatedData);

    const mediaBefore = await snapshotMediaFromQuery(Product, { _id: { $in: req.body.ids } });
    await Product.updateMany(
      { _id: { $in: req.body.ids } },
      {
        $set: updatedData,
      },
      {
        multi: true,
      }
    );
    if (mediaBefore.length) {
      const mediaAfter = await snapshotMediaFromQuery(Product, { _id: { $in: req.body.ids } });
      releaseMedia(mediaBefore, mediaAfter, "product.updateMany");
    }
    res.send({
      message: "Products update successfully!",
    });
  } catch (err) {
    res.status(500).send({
      message: err.message,
    });
  }
};

const updateStatus = (req, res) => {
  const newStatus = req.body.status;
  Product.updateOne(
    { _id: req.params.id },
    {
      $set: {
        status: newStatus,
      },
    },
    (err) => {
      if (err) {
        res.status(500).send({
          message: err.message,
        });
      } else {
        res.status(200).send({
          message: `Product ${newStatus} Successfully!`,
        });
      }
    }
  );
};

const deleteProduct = async (req, res) => {
  try {
    const mediaBefore = await snapshotMediaFromQuery(Product, { _id: req.params.id });
    await Product.deleteOne({ _id: req.params.id });
    releaseMedia(mediaBefore, null, "product.delete");
    res.status(200).send({
      message: "Product Deleted Successfully!",
    });
  } catch (err) {
    res.status(500).send({
      message: err.message,
    });
  }
};

const PRODUCT_POPULATE = [
  { path: "category", select: "name _id slug" },
  { path: "categories", select: "name _id slug" },
  { path: "brand", select: "_id name slug logo coverImage" },
];

// Fields needed for collection/search/homepage product cards & filters.
// Excludes large HTML descriptions, FAQs, manufacturer details, and custom sections on slim list queries.
const CARD_LIST_SELECT =
  "_id title slug prices image images featuredImage hoverImage category categorySlug categoryName categories brand stock isCombination hasSizes sortOrder variants colorVariants defaultColorName defaultColorCode averageRating totalRatings totalReviews tag badge badgeText createdAt sales shippingCost isShippingFree variantFilters";

const fetchProductsByIds = async (ids = [], selectFields = null) => {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const validIds = ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
  if (validIds.length === 0) return [];

  let q = Product.find({ _id: { $in: validIds }, status: "show" });
  if (selectFields) q = q.select(selectFields);
  const docs = await q.populate(PRODUCT_POPULATE).lean();
  const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
  return validIds.map((id) => byId.get(String(id))).filter(Boolean);
};

const fetchProductsByPlacementTag = async (flag, sort, limit = 20, selectFields = null) => {
  let q = Product.find({ status: "show", tag: flag });
  if (selectFields) q = q.select(selectFields);
  return q.populate(PRODUCT_POPULATE).sort(sort).limit(limit).lean();
};

const DEFAULT_LIST_LIMIT = 500;
const HOMEPAGE_SECTION_LIMIT = 20;

const buildManchandaHomepagePayload = (homepageSettings) => ({
  heroVideo:
    homepageSettings.heroVideo && homepageSettings.heroVideo !== "/main.mp4"
      ? homepageSettings.heroVideo
      : "/v1.mp4",
  heroWelcome:
    !homepageSettings.heroWelcome || homepageSettings.heroWelcome === "Welcome"
      ? "Welcome to"
      : homepageSettings.heroWelcome,
  heroBrandName: homepageSettings.heroBrandName || "Manchanda Fabrics",
  heroTagline: homepageSettings.heroTagline || "",
  heroCtaText: homepageSettings.heroCtaText || "Explore Latest Collections",
  heroCtaLink: homepageSettings.heroCtaLink || "/search",
  newArrivalProductIds: homepageSettings.newArrivalProductIds || [],
  trendingProductIds: homepageSettings.trendingProductIds || [],
  founder: homepageSettings.founder || null,
  stores: homepageSettings.stores || [],
  whatsappNumbers: homepageSettings.whatsappNumbers || [],
  videoShopping: homepageSettings.videoShopping || null,
  marqueePhrases: homepageSettings.marqueePhrases || [],
});

const hasPlacementTag = (product, flag) =>
  Array.isArray(product.tag) ? product.tag.includes(flag) : product.tag === flag;

const bySalesDesc = (a, b) =>
  (Number(b.sales) || 0) - (Number(a.sales) || 0) ||
  (String(a._id) < String(b._id) ? -1 : String(a._id) > String(b._id) ? 1 : 0);

// Mirrors the discounted-products MongoDB query: combination products compare
// variant discounts as strings against "0.00"; simple products use $toDouble.
const isDiscountedProduct = (product) => {
  if (product.isCombination === true) {
    return (
      Array.isArray(product.variants) &&
      product.variants.some((v) => v && typeof v.discount === "string" && v.discount > "0.00")
    );
  }
  if (product.isCombination === false) {
    const discount = product.prices?.discount;
    if (discount === null || discount === undefined || discount === "") return false;
    const value = Number(discount);
    return Number.isFinite(value) && value > 0;
  }
  return false;
};

// `catalogue` must hold every showing product sorted by createdAt desc.
const deriveHomepageSections = (catalogue, homepageSettings) => {
  const byId = new Map(catalogue.map((p) => [String(p._id), p]));
  const pickByIds = (ids) =>
    Array.isArray(ids)
      ? ids
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
          .map((id) => byId.get(String(id)))
          .filter(Boolean)
      : [];

  let popularProducts = pickByIds(homepageSettings.newArrivalProductIds);
  if (!popularProducts.length) {
    popularProducts = catalogue
      .filter((p) => hasPlacementTag(p, "new-arrival"))
      .slice(0, HOMEPAGE_SECTION_LIMIT);
  }
  if (!popularProducts.length) {
    popularProducts = catalogue.slice(0, HOMEPAGE_SECTION_LIMIT);
  }

  let bestSellingProducts = pickByIds(homepageSettings.trendingProductIds);
  if (!bestSellingProducts.length) {
    bestSellingProducts = catalogue
      .filter((p) => hasPlacementTag(p, "trending"))
      .sort(bySalesDesc)
      .slice(0, HOMEPAGE_SECTION_LIMIT);
  }
  if (!bestSellingProducts.length) {
    bestSellingProducts = [...catalogue].sort(bySalesDesc).slice(0, HOMEPAGE_SECTION_LIMIT);
  }

  const discountedProducts = catalogue
    .filter(isDiscountedProduct)
    .slice(0, HOMEPAGE_SECTION_LIMIT);

  return { popularProducts, bestSellingProducts, discountedProducts };
};

const getShowingStoreProducts = async (req, res) => {
  // console.log("req.body", req);
  try {
    await ensureProductSortOrders(Product);
    const queryObject = { status: "show" };

    // console.log("getShowingStoreProducts");

    const { category, title, slug, brand, tag, slim } = req.query;
    const isSlim = slim === "1" || slim === "true";
    const listSelect = isSlim && !slug ? CARD_LIST_SELECT : null;
    // console.log("title", title);

    // console.log("query", req);
    if (category) {
      const expandCategoryWithDescendants = async (seedIds) => {
        const allCats = await Category.find({ status: "show" }).select("_id parentId").lean();
        const idSet = new Set(seedIds.map((id) => String(id)));
        let added = true;
        while (added) {
          added = false;
          for (const cat of allCats) {
            const cid = String(cat._id);
            const pid = cat.parentId ? String(cat.parentId) : "";
            if (pid && idSet.has(pid) && !idSet.has(cid)) {
              idSet.add(cid);
              added = true;
            }
          }
        }
        return allCats
          .filter((cat) => idSet.has(String(cat._id)))
          .map((cat) => cat._id);
      };

      if (mongoose.Types.ObjectId.isValid(category)) {
        const expandedIds = await expandCategoryWithDescendants([category]);
        const idsToMatch = expandedIds.length > 0 ? expandedIds : [category];
        queryObject.$or = [
          { category: { $in: idsToMatch } },
          { categories: { $in: idsToMatch } },
        ];
      } else {
        try {
          const decoded = decodeURIComponent(category).toString().trim();
          const decodedFormatted = decoded.replace(/[-]+/g, " ").trim();
          const escapedFormatted = decodedFormatted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const exactNameQueries = languageCodes.map((lang) => ({
            [`name.${lang}`]: { $regex: `^\\s*${escapedFormatted}\\s*$`, $options: "i" },
          }));

          let matchingCategories = await Category.find({
            $or: [
              { slug: decoded.toLowerCase() },
              { slug: decoded },
              ...exactNameQueries,
            ],
            status: "show",
          }).select("_id").lean();

          if (!matchingCategories || matchingCategories.length === 0) {
            const allCategories = await Category.find({ status: "show" }).select("_id slug name").lean();
            const cleanTarget = decoded.toLowerCase().replace(/[^a-z0-9]/g, "");
            const reducedTarget = cleanTarget.replace(/([a-z])\1+/g, "$1");

            const reducedMatch = allCategories.find((cat) => {
              const catSlug = String(cat.slug || "").toLowerCase().trim();
              const catEn = String(cat.name?.en || cat.name?.default || cat.name || "").toLowerCase().trim();
              const cleanSlug = catSlug.replace(/[^a-z0-9]/g, "");
              const cleanEn = catEn.replace(/[^a-z0-9]/g, "");
              const redSlug = cleanSlug.replace(/([a-z])\1+/g, "$1");
              const redEn = cleanEn.replace(/([a-z])\1+/g, "$1");
              return (
                cleanSlug === cleanTarget ||
                cleanEn === cleanTarget ||
                redSlug === reducedTarget ||
                redEn === reducedTarget
              );
            });

            if (reducedMatch) {
              matchingCategories = [reducedMatch];
            }
          }

          if (matchingCategories && matchingCategories.length > 0) {
            const expandedIds = await expandCategoryWithDescendants(
              matchingCategories.map((c) => c._id)
            );
            const categoryIds =
              expandedIds.length > 0 ? expandedIds : matchingCategories.map((c) => c._id);
            queryObject.$or = [
              { category: { $in: categoryIds } },
              { categories: { $in: categoryIds } },
            ];
          } else {
            queryObject.$or = [
              { category: category },
              { categories: { $in: [category] } },
            ];
          }
        } catch (err) {
          queryObject.$or = [
            { category: category },
            { categories: { $in: [category] } },
          ];
        }
      }
    }

    if (brand) {
      queryObject.brand = brand;
    }

    if (tag) {
      queryObject.tag = tag;
    }

    if (title) {
      const titleQueries = languageCodes.map((lang) => ({
        [`title.${lang}`]: { $regex: `${title}`, $options: "i" },
      }));

      // Find brands matching the search query
      const brandNameQueries = languageCodes.map((lang) => ({
        [`name.${lang}`]: { $regex: `${title}`, $options: "i" },
      }));
      const matchingBrands = await Brand.find({
        $or: brandNameQueries,
        status: "show",
      }).select("_id");

      // Find categories matching the search query
      const categoryNameQueries = languageCodes.map((lang) => ({
        [`name.${lang}`]: { $regex: `${title}`, $options: "i" },
      }));
      const matchingCategories = await Category.find({
        $or: categoryNameQueries,
        status: "show",
      }).select("_id");

      // Build $or query for products
      const orConditions = [
        ...titleQueries,
        { defaultColorName: { $regex: `${title}`, $options: "i" } },
        { colorFamily: { $regex: `${title}`, $options: "i" } },
        { "colorVariants.colorName": { $regex: `${title}`, $options: "i" } },
        { "variants.color": { $regex: `${title}`, $options: "i" } },
        { sku: { $regex: `${title}`, $options: "i" } },
      ];

      // Add brand filter if matching brands found
      if (matchingBrands.length > 0) {
        const brandIds = matchingBrands.map((b) => b._id);
        orConditions.push({ brand: { $in: brandIds } });
      }

      // Add category filter if matching categories found
      if (matchingCategories.length > 0) {
        const categoryIds = matchingCategories.map((c) => c._id);
        orConditions.push({ category: { $in: categoryIds } });
        orConditions.push({ categories: { $in: categoryIds } });
      }

      queryObject.$or = orConditions;
    }

    let products = [];
    let popularProducts = [];
    let bestSellingProducts = [];
    let discountedProducts = [];
    let relatedProducts = [];
    let manchandaHomepagePayload = null;

    if (slug) {
      queryObject.slug = slug;
      queryObject.status = "show";
      products = await Product.find(queryObject)
        .populate({ path: "category", select: "name _id slug" })
        .populate({ path: "categories", select: "name _id slug" })
        .populate({ path: "brand", select: "_id name slug logo" })
        .sort(PRODUCT_DEFAULT_SORT)
        .limit(500)
        .lean();
      relatedProducts = await Product.find({
        category: products[0]?.category?._id || products[0]?.category,
        status: "show",
        _id: { $ne: products[0]?._id },
      })
        .populate({ path: "category", select: "_id name slug" })
        .populate({ path: "categories", select: "_id name slug" })
        .populate({ path: "brand", select: "_id name slug logo" })
        .sort({ sales: -1, createdAt: -1 })
        .limit(12)
        .lean();
    } else if (title || category || brand || tag) {
      let filteredQuery = Product.find(queryObject);
      if (listSelect) filteredQuery = filteredQuery.select(listSelect);
      products = await filteredQuery
        .populate({ path: "category", select: "name _id slug" })
        .populate({ path: "categories", select: "name _id slug" })
        .populate({ path: "brand", select: "_id name slug logo" })
        .sort(PRODUCT_DEFAULT_SORT)
        .limit(500)
        .lean();
      if (tag === "new-arrival") {
        popularProducts = products;
      } else if (tag === "trending") {
        bestSellingProducts = products;
      }
    } else {
      // Fetch all products for the default view (e.g., /search page without filters)
      let allShowingQuery = Product.find({ status: "show" });
      if (listSelect) allShowingQuery = allShowingQuery.select(listSelect);
      const [allShowing, settingDoc] = await Promise.all([
        allShowingQuery
          .populate(PRODUCT_POPULATE)
          .sort(PRODUCT_DEFAULT_SORT)
          .limit(DEFAULT_LIST_LIMIT)
          .lean(),
        Setting.findOne({ name: "storeCustomizationSetting" }).lean(),
      ]);
      products = allShowing;
      const homepageSettings = resolveHomepageSettings(settingDoc?.setting);

      // The MongoDB link is bandwidth-bound, so when the whole catalogue is
      // already loaded derive the homepage sections from it instead of
      // re-downloading the same documents.
      if (products.length < DEFAULT_LIST_LIMIT) {
        const sections = deriveHomepageSections(products, homepageSettings);
        res.send({
          products: products.map(p => flattenProductVariants(p)),
          popularProducts: sections.popularProducts.map(p => flattenProductVariants(p)),
          relatedProducts: [],
          discountedProducts: sections.discountedProducts.map(p => flattenProductVariants(p)),
          bestSellingProducts: sections.bestSellingProducts.map(p => flattenProductVariants(p)),
          manchandaHomepage: buildManchandaHomepagePayload(homepageSettings),
        });
        return;
      }

      // New Arrivals — admin picks → tag fallback → newest/placed
      popularProducts = await fetchProductsByIds(homepageSettings.newArrivalProductIds, listSelect);
      if (!popularProducts.length) {
        popularProducts = await fetchProductsByPlacementTag(
          "new-arrival",
          PRODUCT_DEFAULT_SORT,
          20,
          listSelect
        );
      }
      if (!popularProducts.length) {
        let fallbackPopQuery = Product.find({ status: "show" });
        if (listSelect) fallbackPopQuery = fallbackPopQuery.select(listSelect);
        popularProducts = await fallbackPopQuery
          .populate(PRODUCT_POPULATE)
          .sort(PRODUCT_DEFAULT_SORT)
          .limit(20)
          .lean();
      }

      // Trending — admin picks → tag fallback → best sellers
      bestSellingProducts = await fetchProductsByIds(homepageSettings.trendingProductIds, listSelect);
      if (!bestSellingProducts.length) {
        bestSellingProducts = await fetchProductsByPlacementTag(
          "trending",
          { sales: -1 },
          20,
          listSelect
        );
      }
      if (!bestSellingProducts.length) {
        let fallbackBestQuery = Product.find({ status: "show" });
        if (listSelect) fallbackBestQuery = fallbackBestQuery.select(listSelect);
        bestSellingProducts = await fallbackBestQuery
          .populate(PRODUCT_POPULATE)
          .sort({ sales: -1 })
          .limit(20)
          .lean();
      }

      manchandaHomepagePayload = buildManchandaHomepagePayload(homepageSettings);

      let discountedQuery = Product.find({
        status: "show", // Ensure status "show" for discounted products
        $or: [
          {
            $and: [
              { isCombination: true },
              {
                variants: {
                  $elemMatch: {
                    discount: { $gt: "0.00" },
                  },
                },
              },
            ],
          },
          {
            $and: [
              { isCombination: false },
              {
                $expr: {
                  $gt: [
                    { $toDouble: "$prices.discount" }, // Convert the discount field to a double
                    0,
                  ],
                },
              },
            ],
          },
        ],
      });
      if (listSelect) discountedQuery = discountedQuery.select(listSelect);
      discountedProducts = await discountedQuery
        .populate({ path: "category", select: "name _id" })
        .populate({ path: "brand", select: "_id name slug logo" })
        .sort(PRODUCT_DEFAULT_SORT)
        .limit(20)
        .lean();
    }

    res.send({
      products: products.map(p => flattenProductVariants(p)),
      popularProducts: popularProducts.map(p => flattenProductVariants(p)),
      relatedProducts: relatedProducts.map(p => flattenProductVariants(p)),
      discountedProducts: discountedProducts.map(p => flattenProductVariants(p)),
      bestSellingProducts: bestSellingProducts.map(p => flattenProductVariants(p)),
      manchandaHomepage: manchandaHomepagePayload,
    });
  } catch (err) {
    res.status(500).send({
      message: err.message,
    });
  }
};

const deleteManyProducts = async (req, res) => {
  try {
    const cname = req.cname;
    // console.log("deleteMany", cname, req.body.ids);

    const mediaBefore = await snapshotMediaFromQuery(Product, { _id: req.body.ids });
    await Product.deleteMany({ _id: req.body.ids });
    releaseMedia(mediaBefore, null, "product.deleteMany");

    res.send({
      message: `Products Delete Successfully!`,
    });
  } catch (err) {
    res.status(500).send({
      message: err.message,
    });
  }
};

const addProductView = async (req, res) => {
  try {
    const { productId } = req.body;
    const userId = req.user?._id;

    // If user is not logged in, we rely on frontend localStorage
    // The controller returns success so frontend code doesn't break
    if (!userId) {
      return res.status(200).json({
        success: true,
        message: "Guest view (handled by client)",
      });
    }

    if (!productId) {
      return res.status(400).json({
        success: false,
        message: "Product ID is required",
      });
    }

    // 1. Validate Product Exists & Get Category
    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    // 2. Prevent Duplicate Views (24 Hours Logic)
    // We check if this user viewed this product in the last 24 hours
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const existingView = await UserProductView.findOne({
      userId,
      productId,
      viewedAt: { $gte: twentyFourHoursAgo },
    });

    if (existingView) {
      // Update the existing view time to now, but strictly speaking
      // for "duplicate prevention", we might just want to acknowledge it.
      // Updating keeps "most recently viewed" accurate.
      existingView.viewedAt = Date.now();
      await existingView.save();
      return res.status(200).json({
        success: true,
        message: "Product view updated",
      });
    }

    // 3. Create New View Record
    // We store the category to help with "Recommended" queries later
    await UserProductView.create({
      userId,
      productId,
      category: product.category, // Assuming direct relationship or use product.categories[0]
    });

    res.status(200).json({
      success: true,
      message: "Product view tracked successfully",
    });
  } catch (err) {
    // console.log("addProductView Error:", err);
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

const getRecommendations = async (req, res) => {
  try {
    const userId = req.user?._id;
    // Allow frontend to pass guest history via body (POST) or query (GET)
    let guestProductIds = req.body.guestProductIds;

    // If using GET, parsing query params (expecting comma separated string)
    if (!guestProductIds && req.query.productIds) {
      guestProductIds = req.query.productIds.split(',');
    }

    let seedProducts = [];
    let viewedIds = [];

    // 1. Gather Seed Data (User History)
    if (userId) {
      // Fetch last 10 viewed user history
      const views = await UserProductView.find({ userId })
        .sort({ viewedAt: -1 })
        .limit(10)
        .populate("productId", "category brand");

      // Filter out any products that might have been deleted but still in history
      seedProducts = views
        .map((v) => v.productId)
        .filter((p) => p != null);

      viewedIds = seedProducts.map((p) => p._id);
    }

    // If guest or limited history, combine with guestProductIds provided by frontend
    if (guestProductIds && Array.isArray(guestProductIds) && guestProductIds.length > 0) {
      const guestProds = await Product.find({
        _id: { $in: guestProductIds },
        status: "show",
      }).select("category brand");

      seedProducts = [...seedProducts, ...guestProds];
      viewedIds = [...viewedIds, ...guestProds.map(p => p._id)];
    }

    // 2. Fallback: If absolutely no history, return Top Selling / Popular
    if (seedProducts.length === 0) {
      const fallbackProducts = await Product.find({ status: "show" })
        .sort({ sales: -1 }) // sort by sales descending
        .limit(10);
      return res.status(200).json(fallbackProducts);
    }

    // 3. Extract Categories and Brands for Finding Similar Items
    // Using Set to get unique values
    const categories = [
      ...new Set(
        seedProducts.map((p) => p.category?.toString()).filter(Boolean)
      ),
    ];
    const brands = [
      ...new Set(seedProducts.map((p) => p.brand?.toString()).filter(Boolean)),
    ];

    // 4. Find Recommended Products
    // Rule: Same Category OR Same Brand, excluding the ones already viewed
    const recommendations = await Product.find({
      status: "show",
      _id: { $nin: viewedIds }, // Don't show what they just looked at
      $or: [
        { category: { $in: categories } },
        { brand: { $in: brands } },
      ],
    })
      .limit(10)
      .sort({ sales: -1 }); // Rank by popularity among similar items

    // 5. Fill functionality (if < 10 recommendations found)
    if (recommendations.length < 10) {
      const limit = 10 - recommendations.length;
      // Exclude already found recommendations and viewed items
      const excludeIds = [
        ...viewedIds,
        ...recommendations.map((p) => p._id),
      ];

      const fillers = await Product.find({
        status: "show",
        _id: { $nin: excludeIds },
      })
        .sort({ sales: -1 }) // Top selling generally
        .limit(limit);

      recommendations.push(...fillers);
    }

    res.status(200).json(recommendations);
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// New controller to export products in CSV format for admin use
const exportProductsCSV = async (req, res) => {
  console.log("✅ CSV EXPORT API HIT");
  try {
    const products = await Product.find()
      .populate("categories", "name")
      .populate("brand", "name")
      .lean();

    if (!products || products.length === 0) {
      return res.status(200).json([]);
    }

    const formatted = products.map((item) => formatProductForCSV(item));

    res.status(200).json(formatted);
  } catch (error) {
    console.error("CSV Export Error:", error);

    res.status(500).json({
      message: "Failed to export CSV",
    });
  }
};

// Import products from CSV data (JSON format after CSV parsing)
// Import products from CSV data (JSON format after CSV parsing)
const importProductsCSV = async (req, res) => {
  console.log("✅ CSV IMPORT API HIT");
  try {
    const productsData = req.body;

    if (!Array.isArray(productsData) || productsData.length === 0) {
      return res.status(400).json({
        message: "Please provide valid product data",
      });
    }

    // Fetch all categories and brands for lookup
    const allCategories = await Category.find({});
    const allBrands = await Brand.find({});

    // Create lookup maps for faster lookup
    // Create lookup maps for faster lookup
    const categoryMap = {};
    const categoryIdMap = {};
    allCategories.forEach((cat) => {
      if (cat.name) {
        if (typeof cat.name === "string") {
          categoryMap[cat.name] = cat._id;
          categoryIdMap[cat.name.toLowerCase()] = cat._id;
        } else if (typeof cat.name === "object") {
          Object.values(cat.name).forEach((val) => {
            if (typeof val === "string") {
              categoryMap[val] = cat._id;
              categoryIdMap[val.toLowerCase()] = cat._id;
            }
          });
        }
      }
    });

    const brandMap = {};
    const brandIdMap = {};
    allBrands.forEach((brand) => {
      if (brand.name) {
        if (typeof brand.name === "string") {
          brandMap[brand.name] = brand._id;
          brandIdMap[brand.name.toLowerCase()] = brand._id;
        } else if (typeof brand.name === "object") {
          Object.values(brand.name).forEach((val) => {
            if (typeof val === "string") {
              brandMap[val] = brand._id;
              brandIdMap[val.toLowerCase()] = brand._id;
            }
          });
        }
      }
    });

    const nowMs = Date.now();
    // Sanitize and normalize payload with category/brand conversion
    const sanitizedDocs = await Promise.all(
      productsData.map(async (doc, idx) => {
        const sanitized = {
          ...doc,
          sortOrder: Number.isFinite(Number(doc.sortOrder))
            ? Number(doc.sortOrder)
            : nowMs - idx * ORDER_STEP,
          ...normalizeTaxPayload(doc),
        };

        // Normalize Title
        if (typeof doc.title === "string") {
          sanitized.title = { en: doc.title };
        }
        sanitized.title = ensureHindiTitle(sanitized.title || doc.title);

        // Normalize Description
        if (typeof doc.description === "string") {
          sanitized.description = { en: doc.description };
        }
        if (sanitized.description || doc.description) {
          sanitized.description = ensureHindiDescription(sanitized.description || doc.description);
        }

        // Normalize Image (start)
        if (typeof doc.image === "string") {
          sanitized.image = [doc.image];
        }
        // Normalize Image (end)

        // Normalize Prices (if flat fields provided)
        if (!doc.prices && (doc.price || doc.originalPrice)) {
          sanitized.prices = {
            price: Number(doc.price) || 0,
            originalPrice: Number(doc.originalPrice) || 0,
            discount: Number(doc.discount) || 0,
          };
        }

        // Convert category string to ObjectId
        if (doc.category && typeof doc.category === "string") {
          const categoryId =
            categoryMap[doc.category] ||
            categoryIdMap[doc.category.toLowerCase()];
          if (categoryId) {
            sanitized.category = categoryId;
          }
        }

        // Convert categories array strings to ObjectIds
        if (Array.isArray(doc.categories) && doc.categories.length > 0) {
          sanitized.categories = doc.categories
            .map((cat) => {
              if (typeof cat === "string") {
                return (
                  categoryMap[cat] || categoryIdMap[cat.toLowerCase()]
                );
              }
              return cat;
            })
            .filter((id) => id);
        }

        // If categories is empty or not provided, use category as fallback
        if (!sanitized.categories || sanitized.categories.length === 0) {
          if (doc.category && typeof doc.category === "string") {
            const categoryId =
              categoryMap[doc.category] ||
              categoryIdMap[doc.category.toLowerCase()];
            if (categoryId) {
              sanitized.categories = [categoryId];
            }
          }
        }

        // Convert brand string to ObjectId
        if (doc.brand && typeof doc.brand === "string") {
          const brandId =
            brandMap[doc.brand] || brandIdMap[doc.brand.toLowerCase()];
          if (brandId) {
            sanitized.brand = brandId;
          }
        }

        return sanitized;
      })
    );

    // Insert products
    try {
      const result = await Product.insertMany(sanitizedDocs, { ordered: false });
      res.status(201).json({
        message: `${result.length} products imported successfully!`,
        count: result.length,
      });
    } catch (err) {
      // Handle Mongoose insertMany error (which might contain partial successes)
      if (err.name === 'ValidationError' || err.name === 'MongooseError') {
        // If ordered: false, some might have succeeded, but usually this throws if it fails.
        // We can check err.insertedDocs if available, but usually we just report failure here?
        // Actually with ordered:false, if some fail, it throws, but we might have partial success?
        console.error("Bulk Insert Validation Error:", err.message);
        return res.status(400).json({
          message: "Validation Error during imports. check your data (Categories must exist!). " + err.message,
        });
      }
      throw err;
    }

  } catch (error) {
    console.error("CSV Import Error:", error);

    res.status(400).json({
      message: error.message || "Failed to import products",
    });
  }
};

const reorderProduct = async (req, res) => {
  try {
    const { id, action, targetPosition } = req.body || {};
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).send({
        message: "Valid product id is required.",
      });
    }

    await ensureProductSortOrders(Product, { forceCheck: true });

    const orderedDocs = await Product.find({})
      .select("_id sortOrder createdAt")
      .sort(PRODUCT_DEFAULT_SORT)
      .lean();

    const result = computeReorderUpdates(orderedDocs, id, {
      action,
      targetPosition,
    });

    if (result.notFound) {
      return res.status(404).send({ message: "Product Not Found!" });
    }
    if (result.invalid) {
      return res.status(400).send({
        message: "Invalid reorder action or targetPosition.",
      });
    }

    if (result.changed && result.ops.length > 0) {
      await Product.bulkWrite(result.ops, { ordered: false });
    }

    res.send({
      message: "Product placement updated!",
      newPosition: result.newPosition,
      totalCatalogCount: orderedDocs.length,
      changed: result.changed,
    });
  } catch (err) {
    res.status(500).send({
      message: err.message || "Failed to reorder product",
    });
  }
};

module.exports = {
  addProductView,
  getRecommendations,
  addProduct,
  addAllProducts,
  getAllProducts,
  getShowingProducts,
  getProductById,
  getProductBySlug,
  updateProduct,
  reorderProduct,
  updateManyProducts,
  updateStatus,
  deleteProduct,
  deleteManyProducts,
  getShowingStoreProducts,
  exportProductsCSV,
  importProductsCSV,
};
