import React, { useContext, useEffect, useState, useRef, useMemo } from "react";
import Image from "next/image";
import { useRouter } from "next/router";
import useTranslation from "next-translate/useTranslation";
import { IoArrowBack, IoClose, IoSearchOutline } from "react-icons/io5";
import { FiHeart, FiShoppingCart, FiUser, FiFilter, FiList, FiChevronDown } from "react-icons/fi";
import { useCart } from "react-use-cart";
import LocationButton from "@components/location/LocationButton";
import SearchSuggestions from "@components/search/SearchSuggestions";

//internal import
import Layout from "@layout/Layout";
import useFilter from "@hooks/useFilter";
import Loading from "@components/preloader/Loading";
import ProductServices from "@services/ProductServices";
import ProductCard from "@components/product/ProductCard";
import { SidebarContext } from "@context/SidebarContext";
import AttributeServices from "@services/AttributeServices";
import CategoryServices from "@services/CategoryServices";
import FilterSidebar from "@components/category/FilterSidebar";
import FilterDrawer from "@components/drawer/FilterDrawer";
import useWishlist from "@hooks/useWishlist";

const flattenCategories = (catList = []) => {
  const flat = [];
  const walk = (items) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item) continue;
      flat.push(item);
      if (Array.isArray(item.children) && item.children.length > 0) {
        walk(item.children);
      }
    }
  };
  walk(catList);
  return flat;
};

const findCategoryBySlugOrId = (catList, slugOrId) => {
  if (!slugOrId || !Array.isArray(catList)) return null;
  const target = String(slugOrId).toLowerCase().trim();
  const cleanTarget = target.replace(/[^a-z0-9]/g, "");
  const reducedTarget = cleanTarget.replace(/([a-z])\1+/g, "$1");

  const allCats = flattenCategories(catList);

  // Pass 1: Exact ID, Exact Slug, or Exact English/Default/Hindi Name
  for (const cat of allCats) {
    const catId = String(cat._id || "").toLowerCase().trim();
    const catSlug = String(cat.slug || "").toLowerCase().trim();
    const catEn = String(cat.name?.en || cat.name?.default || cat.name || "").toLowerCase().trim();
    const catHi = String(cat.name?.hi || "").toLowerCase().trim();

    if (catId === target || catSlug === target || catEn === target || (catHi && catHi === target)) {
      return cat;
    }
  }

  // Pass 2: Clean alphanumeric exact match (ignoring dashes, spaces, punctuation)
  if (cleanTarget) {
    for (const cat of allCats) {
      const catSlug = String(cat.slug || "").toLowerCase().trim();
      const catEn = String(cat.name?.en || cat.name?.default || cat.name || "").toLowerCase().trim();
      const cleanSlug = catSlug.replace(/[^a-z0-9]/g, "");
      const cleanEn = catEn.replace(/[^a-z0-9]/g, "");

      if (cleanSlug === cleanTarget || cleanEn === cleanTarget) {
        return cat;
      }
    }
  }

  // Pass 3: Reduced repeating consonants exact match (e.g. "gajji" vs "gaji")
  if (reducedTarget) {
    for (const cat of allCats) {
      const catSlug = String(cat.slug || "").toLowerCase().trim();
      const catEn = String(cat.name?.en || cat.name?.default || cat.name || "").toLowerCase().trim();
      const cleanSlug = catSlug.replace(/[^a-z0-9]/g, "");
      const cleanEn = catEn.replace(/[^a-z0-9]/g, "");
      const reducedSlug = cleanSlug.replace(/([a-z])\1+/g, "$1");
      const reducedEn = cleanEn.replace(/([a-z])\1+/g, "$1");

      if (reducedSlug === reducedTarget || reducedEn === reducedTarget) {
        return cat;
      }
    }
  }

  return null;
};

const formatCategorySlug = (slug) => {
  if (!slug || typeof slug !== "string") return "";
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim();
};

const resolveSearchSeo = (queryObj = {}, categoriesList = []) => {
  const catSlug = queryObj.category;
  const catId = queryObj._id;
  const searchWord = queryObj.query || queryObj.q;

  let matchedCategory = null;
  if (catId) {
    matchedCategory = findCategoryBySlugOrId(categoriesList, catId);
  }
  if (!matchedCategory && catSlug) {
    const isGeneric = ["fabrics", "suits", "fabric", "suit", "all", "all-collections"].includes(
      String(catSlug).toLowerCase().trim()
    );
    if (!isGeneric) {
      matchedCategory = findCategoryBySlugOrId(categoriesList, catSlug);
    }
  }

  // 1. If Category is matched or present in URL
  if (matchedCategory || catSlug) {
    const rawCatName =
      matchedCategory?.name?.en ||
      matchedCategory?.name?.default ||
      (typeof matchedCategory?.name === "string" ? matchedCategory.name : "") ||
      formatCategorySlug(catSlug);

    const isGeneric = ["fabrics", "suits", "fabric", "suit", "all", "all collections"].includes(
      String(rawCatName).toLowerCase().trim()
    );

    const categoryName = isGeneric
      ? String(rawCatName).toLowerCase().includes("fabric")
        ? "Fabrics"
        : String(rawCatName).toLowerCase().includes("suit")
        ? "Suits"
        : "All Collections"
      : rawCatName;

    const rawDesc =
      matchedCategory?.description?.en ||
      matchedCategory?.description?.default ||
      (typeof matchedCategory?.description === "string" ? matchedCategory.description : "");
    const cleanDesc = rawDesc ? rawDesc.replace(/<[^>]*>?/gm, "").replace(/\s+/g, " ").trim() : "";

    const title = categoryName
      ? `${categoryName} | Manchanda Fabrics`
      : "Luxury Ethnic Wear | Manchanda Fabrics";

    const description =
      cleanDesc && cleanDesc.length > 20
        ? cleanDesc.slice(0, 240)
        : `Explore our exclusive collection of authentic ${categoryName || "handcrafted"} suits and fabrics at Manchanda Fabrics. Premium quality, traditional craftsmanship, and timeless designs.`;

    const image =
      matchedCategory?.banner ||
      matchedCategory?.icon ||
      (Array.isArray(matchedCategory?.images) && matchedCategory.images[0]) ||
      "";

    return { title, description, image, categoryName };
  }

  // 2. If Text Search Query is present
  if (searchWord && typeof searchWord === "string" && searchWord.trim()) {
    const trimmed = searchWord.trim();
    return {
      title: `Search: "${trimmed}" | Manchanda Fabrics`,
      description: `Explore search results for "${trimmed}" at Manchanda Fabrics. Premium women's ethnic suits, sarees, and luxury fabrics.`,
      image: "",
      categoryName: "",
    };
  }

  // 3. Fallback / Default Search Page
  return {
    title: "All Collections | Manchanda Fabrics",
    description:
      "Explore Manchanda Fabrics' curated collections of luxury ladies suits, unstitched dress materials, and premium ethnic fabrics.",
    image: "",
    categoryName: "",
  };
};

const Search = ({
  products,
  attributes,
  categories: serverCategories = [],
  initialSeo,
  initialIsFullCatalog = false,
}) => {
  const { t } = useTranslation("common");
  const router = useRouter();
  const { query } = router.query;
  const { isLoading, setIsLoading, toggleFilterDrawer, toggleCartDrawer } = useContext(SidebarContext);
  const [visibleProduct, setVisibleProduct] = useState(18);
  const [isSortModalOpen, setIsSortModalOpen] = useState(false);
  const { totalItems } = useCart();
  const { count: wishlistCount } = useWishlist();
  const isSidebarAction = useRef(false);
  const hasMountedRef = useRef(false);
  const lastFetchedQueryRef = useRef(router.query.query || "");

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setIsLoading(false);
    setMounted(true);
  }, [products, setIsLoading]);

  // Maintain local products state so we can refetch when query params change (category/_id etc.)
  const [initialProducts, setInitialProducts] = useState(products || []);
  const [isFullCatalogLoaded, setIsFullCatalogLoaded] = useState(Boolean(initialIsFullCatalog));
  const [categories, setCategories] = useState(serverCategories || []);

  useEffect(() => {
    setInitialProducts(products || []);
    setIsFullCatalogLoaded(Boolean(initialIsFullCatalog));
  }, [products, initialIsFullCatalog]);

  const ensureFullCatalogLoaded = async () => {
    if (isFullCatalogLoaded) return;
    setIsLoading(true);
    try {
      const res = await ProductServices.getShowingStoreProducts({ slim: true });
      if (res?.products) {
        setInitialProducts(res.products);
        setIsFullCatalogLoaded(true);
      }
    } catch (err) {
      console.error("Error fetching full search catalog:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const activeSeo = useMemo(() => {
    const hasCategoryOrQuery = Boolean(
      router.query.category ||
      router.query._id ||
      router.query.query ||
      router.query.q
    );

    if (router.isReady && hasCategoryOrQuery) {
      const computed = resolveSearchSeo(router.query, categories);
      const computedOgUrl = router.asPath
        ? `https://manchandafabric.in${router.asPath}`
        : initialSeo?.ogUrl;
      return {
        ...computed,
        ogUrl: computedOgUrl,
      };
    }

    if (initialSeo) {
      return initialSeo;
    }

    const fallback = resolveSearchSeo(router.query || {}, categories);
    return {
      ...fallback,
      ogUrl: router.asPath
        ? `https://manchandafabric.in${router.asPath}`
        : "https://manchandafabric.in/search",
    };
  }, [router.isReady, router.query, categories, initialSeo, router.asPath]);

  // Fetch categories for useFilter name-based matching if not provided from server
  useEffect(() => {
    if (serverCategories && serverCategories.length > 0) {
      setCategories(serverCategories);
      return;
    }
    const fetchCats = async () => {
      try {
        const res = await CategoryServices.getShowingCategory();
        setCategories(res || []);
      } catch (err) {
        console.error("Error fetching categories in search.js", err);
      }
    };
    fetchCats();
  }, [serverCategories]);

  // Call useFilter hook FIRST to get sortedField and other values
  const {
    setSortedField,
    productData,
    priceRange,
    setPriceRange,
    selectedCategories,
    setSelectedCategories,
    selectedRating,
    setSelectedRating,
    selectedDiscount,
    setSelectedDiscount,
    selectedColor,
    setSelectedColor,
    sortedField,
  } = useFilter(initialProducts, categories);

  // Reset visible products when sort or filters change
  // This useEffect must come AFTER useFilter call
  useEffect(() => {
    setVisibleProduct(18);
  }, [sortedField, selectedCategories, router.query]);

  // Sync sort state from URL when route is ready or query changes
  useEffect(() => {
    if (!router.isReady) return;

    const sortFromUrl = router.query.sort;
    const currentSort = sortedField || "All";

    // Only sync if URL value differs from current state (prevents loops)
    if (sortFromUrl && sortFromUrl !== currentSort) {
      setSortedField(sortFromUrl);
    } else if (!sortFromUrl && currentSort !== "All") {
      setSortedField("All");
    } else if (!sortFromUrl && !currentSort) {
      // Initial load - set default
      setSortedField("All");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, router.query.sort, router.asPath]);

  // Update URL when sort changes (called from UI)
  const handleSortChange = (value) => {
    // Update state immediately for instant UI feedback
    // This triggers useFilter to recalculate productData
    setSortedField(value);

    // Build query object preserving all existing params (id, query, etc.)
    const newQuery = { ...router.query };
    if (value === "All" || value === "") {
      delete newQuery.sort;
    } else {
      newQuery.sort = value;
    }

    router.push(
      {
        pathname: "/search",
        query: newQuery,
      },
      undefined,
      { shallow: false }
    );
  };

  // Main synchronization useEffect for products and URL params
  useEffect(() => {
    if (!router.isReady) return;

    if (!isSidebarAction.current) {
      const catSlug = router.query.category;
      const id = router.query._id;

      if (catSlug) {
        const isGeneric = ["fabrics", "suits", "fabric", "suit", "all", "all-collections"].includes(
          String(catSlug).toLowerCase().trim()
        );
        const matched = !isGeneric ? findCategoryBySlugOrId(categories, catSlug) : null;
        if (matched?._id) {
          setSelectedCategories([String(matched._id)]);
        } else {
          setSelectedCategories([]);
        }
      } else if (id) {
        setSelectedCategories([String(id)]);
      } else {
        setSelectedCategories([]);
      }
    }
    isSidebarAction.current = false;

    const q = router.query.query || "";
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      lastFetchedQueryRef.current = q;
      return;
    }

    if (q === lastFetchedQueryRef.current) return;
    lastFetchedQueryRef.current = q;

    const fetchByQuery = async () => {
      setIsLoading(true);
      try {
        const response = await ProductServices.getShowingStoreProducts({
          category: "",
          title: q ? encodeURIComponent(q) : "",
          slim: true,
        });

        if (response?.products) {
          setInitialProducts(response.products);
          if (!q) setIsFullCatalogLoaded(true);
        }
      } catch (err) {
        console.error("Error fetching products:", err);
      } finally {
        setIsLoading(false);
      }
    };

    fetchByQuery();
  }, [router.isReady, router.query._id, router.query.category, router.query.query]);

  // Sync category if categories finish loading after router is ready
  useEffect(() => {
    const catSlug = router.query.category;
    if (categories && categories.length > 0 && catSlug && !isSidebarAction.current && !router.query._id) {
      const isGeneric = ["fabrics", "suits", "fabric", "suit", "all", "all-collections"].includes(
        String(catSlug).toLowerCase().trim()
      );
      if (isGeneric) {
        setSelectedCategories([]);
        return;
      }
      const matched = findCategoryBySlugOrId(categories, catSlug);
      if (matched?._id) {
        setSelectedCategories((prev) => {
          if (prev.includes(String(matched._id))) return prev;
          if (prev.length === 0 || (prev.length === 1 && prev[0] === String(catSlug))) {
            return [String(matched._id)];
          }
          return prev;
        });
      } else {
        setSelectedCategories([]);
      }
    }
  }, [categories, router.query.category, router.query._id]);

  // Clear search query and URL filters when sidebar filters are applied
  const clearSearchQuery = () => {
    // Check if any filtering params exist in URL that limit the initial data fetch
    if (
      router.query.query ||
      router.query._id ||
      router.query.category
    ) {
      const newQuery = { ...router.query };

      // Remove params that restrict the server-side product list
      delete newQuery.query;
      delete newQuery._id;
      delete newQuery.category;

      router.push(
        {
          pathname: "/search",
          query: newQuery,
        },
        undefined,
        { scroll: false, shallow: true }
      );
    }
  };

  // Wrapper functions that clear search query before applying filters
  const handleCategoryChange = (catIdOrIds) => {
    isSidebarAction.current = true;
    const hadSearchQuery = Boolean(router.query.query);
    clearSearchQuery();
    if (!hadSearchQuery) {
      ensureFullCatalogLoaded();
    }

    if (catIdOrIds === "all") {
      setSelectedCategories([]);
      return;
    }

    // Toggle logic
    if (Array.isArray(catIdOrIds)) {
      const idsToToggle = catIdOrIds;
      setSelectedCategories((prev) => {
        const anySelected = idsToToggle.some((id) => prev.includes(id));
        if (anySelected) {
          return prev.filter((id) => !idsToToggle.includes(id));
        } else {
          return [...prev, ...idsToToggle.filter((id) => !prev.includes(id))];
        }
      });
    } else {
      const catId = catIdOrIds;
      setSelectedCategories((prev) =>
        prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
      );
    }
  };

  const handlePriceRangeChange = (newPriceRange) => {
    // This function receives the full priceRange object from FilterSidebar
    isSidebarAction.current = true;
    clearSearchQuery();
    setPriceRange(newPriceRange);
  };

  const handleRatingChange = (rating) => {
    isSidebarAction.current = true;
    clearSearchQuery();
    setSelectedRating(rating);
  };

  const handleDiscountChange = (discount) => {
    isSidebarAction.current = true;
    clearSearchQuery();
    setSelectedDiscount(discount);
  };

  const handleColorChange = (color) => {
    isSidebarAction.current = true;
    clearSearchQuery();
    setSelectedColor(color);
  };

  const handleClearAll = () => {
    isSidebarAction.current = true;
    const hadSearchQuery = Boolean(router.query.query);
    setPriceRange({ min: 0, max: 100000 });
    setSelectedCategories([]);
    setSelectedRating(0);
    setSelectedDiscount(0);
    setSelectedColor("");
    clearSearchQuery();
    if (!hadSearchQuery) {
      ensureFullCatalogLoaded();
    }
  };

  // Mobile search state
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const searchInputRef = useRef(null);

  // Sync searchText with URL query parameter
  useEffect(() => {
    if (router.query.query) {
      setSearchText(router.query.query);
    } else {
      setSearchText("");
    }
  }, [router.query.query]);


  const handleSearchChange = (value) => {
    setSearchText(value);
    setShowSuggestions(value.length > 0);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();

    const trimmedSearchText = searchText.trim();
    setShowSuggestions(false);
    searchInputRef.current?.blur();

    if (trimmedSearchText) {
      router.push(
        {
          pathname: "/search",
          query: { ...router.query, query: trimmedSearchText },
        },
        `/search?query=${encodeURIComponent(trimmedSearchText)}`,
        { shallow: false }
      ).then(() => {
        setSearchText("");
        setIsSearchOpen(false);
      }).catch((err) => {
        console.error("Navigation error:", err);
        window.location.href = `/search?query=${encodeURIComponent(trimmedSearchText)}`;
      });
    }
  };


  return (
    <Layout
      title={activeSeo.title}
      description={activeSeo.description}
      image={activeSeo.image}
      ogUrl={activeSeo.ogUrl}
      hideMobileHeader={true}
    >
      {/* Mobile Header */}
      <div className="lg:hidden sticky top-0 z-50 bg-white border-b border-[#E6D1CB]/50 px-4 py-3">
        {isSearchOpen ? (
          <form onSubmit={handleSearchSubmit} className="relative flex items-center bg-white border-2 border-[#E6D1CB]/60 rounded-full shadow-sm overflow-visible">
            <button
              type="button"
              onClick={() => {
                setIsSearchOpen(false);
                setShowSuggestions(false);
              }}
              className="text-gray-700 px-3"
            >
              <IoArrowBack size={24} />
            </button>
            {/* Location Button */}
            <LocationButton className="h-full" />

            {/* Search Input */}
            <div className="flex-1 relative">
              <input
                ref={searchInputRef}
                autoFocus
                type="text"
                value={searchText}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Search sarees, suits, fabrics..."
                className="w-full py-2.5 pl-4 pr-12 rounded-full bg-white focus:outline-none outline-none focus:ring-0 focus:border-transparent focus:shadow-none text-gray-700 text-sm"
                onFocus={() => searchText.length > 0 && setShowSuggestions(true)}
                onBlur={(e) => {
                  const relatedTarget = e.relatedTarget;
                  const suggestionsContainer = document.querySelector('.search-suggestions-container');

                  if (!relatedTarget || (suggestionsContainer && !suggestionsContainer.contains(relatedTarget))) {
                    setTimeout(() => {
                      const activeElement = document.activeElement;
                      if (!suggestionsContainer || !suggestionsContainer.contains(activeElement)) {
                        setShowSuggestions(false);
                      }
                    }, 200);
                  }
                }}
              />
              <button
                type="submit"
                className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-500 hover:text-[#9C6A5A] transition-colors"
              >
                <IoSearchOutline className="text-lg" />
              </button>
              <SearchSuggestions
                searchText={searchText}
                showSuggestions={showSuggestions}
                onSelect={() => {
                  setSearchText("");
                  setShowSuggestions(false);
                  setIsSearchOpen(false);
                }}
                onClose={() => setShowSuggestions(false)}
              />
            </div>
          </form>
        ) : (
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button onClick={() => router.back()} className="text-gray-700">
                <IoArrowBack size={24} />
              </button>
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 relative">
                  <Image
                    src="/manchandalogo.png"
                    alt="logo"
                    fill
                    className="object-contain"
                    sizes="32px"
                  />
                </div>
                <h1 className="text-lg font-semibold text-gray-800 capitalize truncate max-w-[120px]">
                  {query || activeSeo.categoryName || "All Collections"}
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-4 text-gray-700">
              <button onClick={() => setIsSearchOpen(true)}>
                <IoSearchOutline size={22} />
              </button>
              <button onClick={() => router.push("/wishlist")} className="relative">
                <FiHeart size={22} />
                {mounted && wishlistCount > 0 && (
                  <span className="absolute -top-2 -right-2 bg-[#9C6A5A] text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                    {wishlistCount}
                  </span>
                )}
              </button>
              <button onClick={toggleCartDrawer} className="relative">
                <FiShoppingCart size={22} />
                {mounted && totalItems > 0 && (
                  <span className="absolute -top-2 -right-2 bg-[#9C6A5A] text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                    {totalItems}
                  </span>
                )}
              </button>
              <button onClick={() => router.push("/user/dashboard")}>
                <FiUser size={22} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Sort/Filter Bar */}
      <div className="lg:hidden sticky top-[57px] z-40 bg-white border-b border-[#E6D1CB]/50 flex divide-x divide-neutral-850">
        <button
          onClick={() => setIsSortModalOpen(true)}
          className="flex-1 py-3 flex items-center justify-center gap-2 text-sm font-semibold text-[#3B2A25] hover:text-[#9C6A5A] transition-colors"
        >
          <FiList size={18} />
          {t("Sort")}
        </button>
        <button
          onClick={toggleFilterDrawer}
          className="flex-1 py-3 flex items-center justify-center gap-2 text-sm font-semibold text-[#3B2A25] hover:text-[#9C6A5A] transition-colors"
        >
          <FiFilter size={18} />
          {t("Filter")}
        </button>
      </div>

      <div className="mx-auto max-w-screen-2xl px-3 sm:px-6 lg:px-10">
        {/* Luxury Editorial Header matching About Us style */}
        <div className="pt-6 sm:pt-10 pb-4 sm:pb-8 text-center max-w-3xl mx-auto">
          <div className="flex items-center justify-center gap-2.5 sm:gap-3 mb-2.5">
            <span className="w-6 sm:w-8 h-[1px] bg-[#9C6A5A]" />
            <span
              className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.28em] text-[#9C6A5A]"
              style={{ fontFamily: "'Poppins', sans-serif" }}
            >
              {query
                ? t("SEARCH RESULTS")
                : activeSeo.categoryName
                ? activeSeo.categoryName.toUpperCase()
                : t("PREMIUM SELECTIONS")}
            </span>
            <span className="w-6 sm:w-8 h-[1px] bg-[#9C6A5A]" />
          </div>
          <h1
            className="text-2xl sm:text-4xl lg:text-5xl font-light text-[#3B2A25] leading-tight"
            style={{ fontFamily: "'Poppins', sans-serif" }}
          >
            {query ? (
              <>
                {t("Search Results for")}{" "}
                <em className="not-italic font-normal italic text-[#9C6A5A]">“{query}”</em>
              </>
            ) : activeSeo.categoryName ? (
              <>
                {t("Explore")}{" "}
                <em className="not-italic font-normal italic text-[#9C6A5A]">{activeSeo.categoryName}</em>
              </>
            ) : (
              <>
                {t("Explore")}{" "}
                <em className="not-italic font-normal italic text-[#9C6A5A]">{t("All Collections")}</em>
              </>
            )}
          </h1>

          {/* Desktop Search Input on /search page */}
          <div className="hidden lg:block mt-6 max-w-lg mx-auto relative">
            <form onSubmit={handleSearchSubmit} className="relative flex items-center">
              <input
                type="text"
                value={searchText}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder={t("Search fabrics, suits, sarees...")}
                className="w-full h-11 pl-4 pr-11 rounded-full border border-[#E6D1CB] bg-white text-sm text-[#3B2A25] placeholder:text-neutral-400 focus:outline-none focus:border-[#9C6A5A] focus:ring-1 focus:ring-[#9C6A5A] shadow-xs transition-all"
                onFocus={() => searchText.length > 0 && setShowSuggestions(true)}
              />
              {searchText ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchText("");
                    setShowSuggestions(false);
                    if (query) {
                      const newQuery = { ...router.query };
                      delete newQuery.query;
                      router.push({ pathname: "/search", query: newQuery });
                    }
                  }}
                  className="absolute right-10 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-[#9C6A5A] transition-colors p-1"
                  aria-label="Clear search"
                >
                  <IoClose size={16} />
                </button>
              ) : null}
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#9C6A5A] text-white flex items-center justify-center hover:bg-[#86594B] transition-colors"
                aria-label="Search"
              >
                <IoSearchOutline size={16} />
              </button>
            </form>
            <SearchSuggestions
              searchText={searchText}
              showSuggestions={showSuggestions}
              onSelect={() => {
                setShowSuggestions(false);
              }}
              onClose={() => setShowSuggestions(false)}
            />
          </div>
        </div>

        <div className="flex gap-6">
          {/* Sidebar for Desktop */}
          <div className="hidden lg:block w-1/5 shrink-0">
            <FilterSidebar
              categories={categories}
              priceRange={priceRange}
              setPriceRange={handlePriceRangeChange}
              selectedCategories={selectedCategories}
              setSelectedCategories={handleCategoryChange}
              selectedRating={selectedRating}
              setSelectedRating={handleRatingChange}
              selectedDiscount={selectedDiscount}
              setSelectedDiscount={handleDiscountChange}
              selectedColor={selectedColor}
              setSelectedColor={handleColorChange}
              onClearAll={handleClearAll}
            />
          </div>

          <div className="w-full lg:w-3/4">
            <div className="w-full">
              <div className="w-full grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:gap-6">
                {/* <Card /> */}
              </div>
              {/* <div className="relative block">
                <CategoryCarousel />
              </div> */}
              {productData?.length === 0 ? (
                <div className="mx-auto p-5 my-5">
                  <Image
                    className="my-4 mx-auto"
                    src="/no-result.svg"
                    alt="no-result"
                    width={400}
                    height={380}
                  />
                  <h2 className="text-lg md:text-xl lg:text-2xl xl:text-2xl text-center mt-2 font-medium font-serif text-gray-600">
                    {t("sorryText") === "sorryText" ? "Sorry, we could not find any products matching your search" : t("sorryText")} 😞
                  </h2>
                </div>
              ) : (
                <div className="hidden lg:flex justify-between items-center my-3 bg-white border border-[#E6D1CB]/60 rounded-xl p-4 mb-6">
                  <h6 className="text-sm font-sans text-[#3B2A25] font-semibold">
                    {t("totalI")}{" "}
                    <span className="font-bold text-[#9C6A5A]">{productData?.length}</span>{" "}
                    {t("itemsFound")}
                  </h6>
                  <span className="text-sm font-sans">
                    <select
                      onChange={(e) => handleSortChange(e.target.value)}
                      value={sortedField}
                      className="py-2 pl-3 pr-8 text-xs font-sans font-bold block w-full rounded-lg border border-[#E6D1CB] bg-white text-[#3B2A25] cursor-pointer focus:ring-[#9C6A5A] focus:border-[#9C6A5A] focus:outline-none"
                    >
                      <option className="bg-white text-[#3B2A25]" value="All" defaultValue hidden>
                        {t("sortByPrice")}
                      </option>
                      <option className="bg-white text-[#3B2A25]" value="Low">
                        {t("lowToHigh")}
                      </option>
                      <option className="bg-white text-[#3B2A25]" value="High">
                        {t("highToLow")}
                      </option>
                      <option className="bg-white text-[#3B2A25]" value="newest">
                        {t("Latest")}
                      </option>
                      <option className="bg-white text-[#3B2A25]" value="best-selling">
                        {t("Best Selling")}
                      </option>
                    </select>
                  </span>
                </div>
              )}

              {isLoading ? (
                <Loading loading={isLoading} />
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-8 lg:gap-10">
                    {productData?.slice(0, visibleProduct).map((product, i) => (
                      <ProductCard
                        key={i + 1}
                        product={product}
                        attributes={attributes}
                      />
                    ))}
                  </div>

                  {productData?.length > visibleProduct && (
                    <div className="flex flex-col items-center justify-center my-12 space-y-3">
                      <p className="text-xs sm:text-sm text-neutral-500 font-medium tracking-wide">
                        {t("Showing") || "Showing"} <span className="font-bold text-neutral-900">{Math.min(visibleProduct, productData.length)}</span> {t("of") || "of"} <span className="font-bold text-neutral-900">{productData.length}</span> {t("itemsFound") || "designs"}
                      </p>
                      <button
                        type="button"
                        onClick={() => setVisibleProduct((pre) => pre + 12)}
                        className="group flex items-center justify-center gap-2.5 bg-[#111111] hover:bg-black text-white font-bold text-xs sm:text-sm uppercase tracking-[0.16em] px-10 py-3.5 sm:px-14 sm:py-4 rounded-full shadow-[0_6px_20px_rgba(0,0,0,0.18)] hover:shadow-[0_10px_28px_rgba(0,0,0,0.28)] transition-all duration-300 hover:scale-105 active:scale-95 cursor-pointer"
                      >
                        <span>{t("loadMoreBtn") || "See More"}</span>
                        <FiChevronDown className="w-4 h-4 text-white/90 group-hover:translate-y-0.5 transition-transform" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Filter Drawer for Mobile */}
      <FilterDrawer
        categories={categories}
        priceRange={priceRange}
        setPriceRange={handlePriceRangeChange}
        selectedCategories={selectedCategories}
        setSelectedCategories={handleCategoryChange}
        selectedRating={selectedRating}
        setSelectedRating={handleRatingChange}
        selectedDiscount={selectedDiscount}
        setSelectedDiscount={handleDiscountChange}
        selectedColor={selectedColor}
        setSelectedColor={handleColorChange}
        onClearAll={handleClearAll}
      />

      {/* Sort Modal for Mobile */}
      {isSortModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black bg-opacity-50 lg:hidden">
          <div className="bg-white w-full rounded-t-2xl p-6 animate-slide-up">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold">{t("Sort By")}</h3>
              <button className="p-2 border border-store-400 rounded-lg" onClick={() => setIsSortModalOpen(false)}>
                <IoClose size={24} />
              </button>
            </div>
            <div className="space-y-4">
              <button
                onClick={() => {
                  handleSortChange("Low");
                  setIsSortModalOpen(false);
                }}
                className={`w-full text-left py-2 px-4 rounded-lg ${sortedField === "Low" ? "bg-[#FAF7F5] text-[#9C6A5A] font-semibold" : "text-gray-700"
                  }`}
              >
                {t("Price: Low to High")}
              </button>
              <button
                onClick={() => {
                  handleSortChange("High");
                  setIsSortModalOpen(false);
                }}
                className={`w-full text-left py-2 px-4 rounded-lg ${sortedField === "High" ? "bg-[#FAF7F5] text-[#9C6A5A] font-semibold" : "text-gray-700"
                  }`}
              >
                {t("Price: High to Low")}
              </button>
              <button
                onClick={() => {
                  handleSortChange("newest");
                  setIsSortModalOpen(false);
                }}
                className={`w-full text-left py-2 px-4 rounded-lg ${sortedField === "newest" ? "bg-[#FAF7F5] text-[#9C6A5A] font-semibold" : "text-gray-700"
                  }`}
              >
                {t("Latest")}
              </button>
              <button
                onClick={() => {
                  handleSortChange("best-selling");
                  setIsSortModalOpen(false);
                }}
                className={`w-full text-left py-2 px-4 rounded-lg ${sortedField === "best-selling" ? "bg-[#FAF7F5] text-[#9C6A5A] font-semibold" : "text-gray-700"
                  }`}
              >
                {t("Best Selling")}
              </button>
              <button
                onClick={() => {
                  handleSortChange("All");
                  setIsSortModalOpen(false);
                }}
                className={`w-full text-left py-2 px-4 rounded-lg ${sortedField === "All" ? "bg-[#FAF7F5] text-[#9C6A5A] font-semibold" : "text-gray-700"
                  }`}
              >
                {t("Default")}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
};

export default Search;

export const getServerSideProps = async (context) => {
  if (context.res) {
    context.res.setHeader(
      "Cache-Control",
      "public, s-maxage=120, stale-while-revalidate=300"
    );
  }
  const { query, category, _id } = context.query || {};
  const genericSlugs = new Set([
    "fabrics",
    "suits",
    "fabric",
    "suit",
    "all",
    "all-collections",
  ]);
  const isSpecificCat = Boolean(
    category && !genericSlugs.has(String(category).toLowerCase().trim())
  );
  const scopedCategory = _id
    ? String(_id)
    : isSpecificCat
    ? String(category)
    : "";

  const [dataResult, attributesResult, categoriesResult] = await Promise.allSettled([
    ProductServices.getShowingStoreProducts({
      category: scopedCategory,
      title: query ? encodeURIComponent(query) : "",
      slim: true,
    }),
    AttributeServices.getShowingAttributes({}),
    CategoryServices.getShowingCategory(),
  ]);

  const data = dataResult.status === "fulfilled" ? dataResult.value : null;
  const attributes =
    attributesResult.status === "fulfilled" ? attributesResult.value : [];
  const categories =
    categoriesResult.status === "fulfilled" ? categoriesResult.value : [];

  const initialSeoData = resolveSearchSeo(context.query || {}, categories || []);
  const initialOgUrl = context.resolvedUrl
    ? `https://manchandafabric.in${context.resolvedUrl}`
    : "https://manchandafabric.in/search";

  return {
    props: {
      attributes: attributes || [],
      products: data?.products || [],
      categories: categories || [],
      initialIsFullCatalog: !scopedCategory && !query,
      initialSeo: {
        title: initialSeoData.title,
        description: initialSeoData.description,
        image: initialSeoData.image,
        ogUrl: initialOgUrl,
        categoryName: initialSeoData.categoryName || "",
      },
    },
  };
};
