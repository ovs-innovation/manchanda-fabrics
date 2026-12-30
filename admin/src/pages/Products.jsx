import React, { useContext, useEffect, useState } from "react";
import {
  Table,
  TableHeader,
  TableCell,
  TableFooter,
  TableContainer,
  Select,
  Input,
  Button,
  Card,
  CardBody,
} from "@windmill/react-ui";
import Pagination from "@/components/common/Pagination";
import { useTranslation } from "react-i18next";
import { FiPlus } from "react-icons/fi";
import { FiEdit, FiTrash2 } from "react-icons/fi";
import { useHistory } from "react-router-dom";

//internal import

import { useQuery } from "@tanstack/react-query";
import useToggleDrawer from "@/hooks/useToggleDrawer";
import UploadMany from "@/components/common/UploadMany";
import NotFound from "@/components/table/NotFound";
import ProductServices from "@/services/ProductServices";
import PageTitle from "@/components/Typography/PageTitle";
import { SidebarContext } from "@/context/SidebarContext";
import ProductTable from "@/components/product/ProductTable";
import CheckBox from "@/components/form/others/CheckBox";
import useProductFilter from "@/hooks/useProductFilter";
import DeleteModal from "@/components/modal/DeleteModal";
import BulkActionDrawer from "@/components/drawer/BulkActionDrawer";
import TableLoading from "@/components/preloader/TableLoading";
import SelectCategory from "@/components/form/selectOption/SelectCategory";
import AnimatedContent from "@/components/common/AnimatedContent";
import BrandServices from "@/services/BrandServices";

const Products = () => {
  const { title, allId, serviceId, handleDeleteMany, handleUpdateMany } =
    useToggleDrawer();

  const { t } = useTranslation();
  const history = useHistory();
  const {
    lang,
    limitData,
    isUpdate,
    setIsUpdate,
  } = useContext(SidebarContext);

  // Page-local filter state so Order/other page filters never leak into Products,
  // and default opens with Published & Live products only.
  const [currentPage, setCurrentPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [productBrand, setProductBrand] = useState("");
  const [sortedField, setSortedField] = useState("");
  const [productStatus, setProductStatus] = useState("published");

  const [data, setData] = useState({ products: [], totalDoc: 0, totalCatalogCount: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);

    ProductServices.getAllProducts({
      page: currentPage,
      limit: limitData,
      category: selectedCategory,
      title: searchQuery,
      price: sortedField,
      brand: productBrand,
      status: productStatus,
    })
      .then((res) => {
        if (!active) return;
        setData(res || { products: [], totalDoc: 0, totalCatalogCount: 0 });
        setError("");
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.response?.data?.message || err?.message || "Failed to load products");
        setLoading(false);
      });

    if (isUpdate) {
      setIsUpdate(false);
    }

    return () => {
      active = false;
    };
  }, [
    currentPage,
    limitData,
    selectedCategory,
    searchQuery,
    sortedField,
    productBrand,
    productStatus,
    isUpdate,
    setIsUpdate,
  ]);

  const { data: brandList } = useQuery({
    queryKey: ["adminBrands"],
    queryFn: async () => await BrandServices.getAllBrands(),
    staleTime: 15 * 60 * 1000,
  });

  // react hooks
  const [isCheckAll, setIsCheckAll] = useState(false);
  const [isCheck, setIsCheck] = useState([]);

  const handleSelectAll = () => {
    setIsCheckAll(!isCheckAll);
    setIsCheck(data?.products?.map((li) => li._id) || []);
    if (isCheckAll) {
      setIsCheck([]);
    }
  };

  const handleFilterSubmit = (e) => {
    e.preventDefault();
    setSearchQuery(searchInput.trim());
    setCurrentPage(1);
  };

  // handle reset field (returns to Published & Live default view)
  const handleResetField = () => {
    setSearchInput("");
    setSearchQuery("");
    setSelectedCategory("");
    setSortedField("");
    setProductBrand("");
    setProductStatus("published");
    setCurrentPage(1);
  };

  // console.log('productss',products)
  const {
    serviceData,
    filename,
    isDisabled,
    handleSelectFile,
    handleUploadMultiple,
    handleRemoveSelectFile,
  } = useProductFilter(data?.products);

  return (
    <>
      <PageTitle>{t("ProductsPage")}</PageTitle>
      <DeleteModal ids={allId} setIsCheck={setIsCheck} title={title} />
      <BulkActionDrawer ids={allId} title="Products" />
      <AnimatedContent>
        <Card className="min-w-0 shadow-xs overflow-hidden bg-white dark:bg-gray-800 mb-5">
          <CardBody className="">
            <form
              onSubmit={handleFilterSubmit}
              className="py-3 md:pb-0 grid gap-4 lg:gap-6 xl:gap-6 xl:flex"
            >
              <div className="flex-grow-0 sm:flex-grow md:flex-grow lg:flex-grow xl:flex-grow">
                <UploadMany
                  title="Products"
                  filename={filename}
                  isDisabled={isDisabled}
                  totalDoc={data?.totalDoc}
                  handleSelectFile={handleSelectFile}
                  handleUploadMultiple={handleUploadMultiple}
                  handleRemoveSelectFile={handleRemoveSelectFile}
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-4">
                <div className="flex-grow-0 md:flex-grow lg:flex-grow xl:flex-grow">
                  <Button
                    disabled={isCheck.length < 1}
                    onClick={() => handleUpdateMany(isCheck)}
                    className="w-full rounded-md h-12 btn-gray text-gray-600"
                  >
                    <span className="mr-2">
                      <FiEdit />
                    </span>
                    {t("BulkAction")}
                  </Button>
                </div>
                <div className="flex-grow-0 md:flex-grow lg:flex-grow xl:flex-grow">
                  <Button
                    disabled={isCheck?.length < 1}
                    onClick={() => handleDeleteMany(isCheck, data.products)}
                    className="w-full rounded-md h-12 bg-red-300 disabled btn-red"
                  >
                    <span className="mr-2">
                      <FiTrash2 />
                    </span>

                    {t("Delete")}
                  </Button>
                </div>
                <div className="flex-grow-0 md:flex-grow lg:flex-grow xl:flex-grow">
                  <Button
                    onClick={() => history.push('/products/add')}
                    className="w-full rounded-md h-12"
                  >
                    <span className="mr-2">
                      <FiPlus />
                    </span>
                    {t("AddProduct")}
                  </Button>
                </div>
              </div>
            </form>
          </CardBody>
        </Card>

        <Card className="min-w-0 shadow-xs overflow-hidden bg-white dark:bg-gray-800 rounded-t-lg rounded-0 mb-4">
          <CardBody>
            {/* Quick Published / Hidden visibility filter pills */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-gray-100 dark:border-gray-700">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mr-1">
                  Show:
                </span>
                {[
                  { value: "published", label: "Published & Live Only" },
                  { value: "selling", label: "Live & In Stock" },
                  { value: "unPublished", label: "Hidden / Unpublished" },
                  { value: "", label: "All Products" },
                ].map((opt) => {
                  const active = productStatus === opt.value;
                  const activeStyle =
                    opt.value === "unPublished"
                      ? "bg-amber-600 text-white border-amber-600 shadow-xs"
                      : opt.value === ""
                        ? "bg-gray-800 text-white border-gray-800 dark:bg-gray-200 dark:text-gray-900"
                        : "bg-emerald-600 text-white border-emerald-600 shadow-xs";
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        setProductStatus(opt.value);
                        setCurrentPage(1);
                      }}
                      className={`px-3 py-1.5 text-xs font-bold rounded-full border transition-all ${
                        active
                          ? activeStyle
                          : "bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-emerald-400"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                {productStatus === "published"
                  ? "Hidden products are excluded from this view"
                  : productStatus === "selling"
                    ? "Published & in-stock products only"
                    : productStatus === "unPublished"
                      ? "Showing hidden / draft / non-live products"
                      : "Showing both published and hidden products"}
              </span>
            </div>

            <form
              onSubmit={handleFilterSubmit}
              className="py-2 grid gap-4 lg:gap-4 xl:gap-4 md:flex xl:flex"
            >
              <div className="flex-grow-0 md:flex-grow lg:flex-grow xl:flex-grow">
                <Input
                  type="search"
                  name="search"
                  value={searchInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchInput(val);
                    if (!val.trim()) {
                      setSearchQuery("");
                      setCurrentPage(1);
                    }
                  }}
                  placeholder="Search Product"
                />
              </div>

              <div className="flex-grow-0 md:flex-grow lg:flex-grow xl:flex-grow">
                <SelectCategory
                  category={selectedCategory}
                  setCategory={(val) => {
                    setSelectedCategory(val);
                    setCurrentPage(1);
                  }}
                  onlyPublished={productStatus === "published" || productStatus === "selling"}
                />
              </div>

              <div className="flex-grow-0 md:flex-grow lg:flex-grow xl:flex-grow">
                <Select
                  value={productBrand || ""}
                  onChange={(e) => {
                    setProductBrand(e.target.value);
                    setCurrentPage(1);
                  }}
                >
                  <option value="">All Brands</option>
                  {brandList?.map((brand) => (
                    <option key={brand._id} value={brand._id}>
                      {brand?.name?.[lang] || brand?.name?.en || "Untitled"}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="flex-grow-0 md:flex-grow lg:flex-grow xl:flex-grow">
                <Select
                  value={sortedField || ""}
                  onChange={(e) => {
                    setSortedField(e.target.value);
                    setCurrentPage(1);
                  }}
                >
                  <option value="">Placement / Default Order</option>
                  <option value="low">{t("LowtoHigh")}</option>
                  <option value="high">{t("HightoLow")}</option>
                  <option value="date-added-asc">{t("DateAddedAsc")}</option>
                  <option value="date-added-desc">{t("DateAddedDesc")}</option>
                  <option value="date-updated-asc">
                    {t("DateUpdatedAsc")}
                  </option>
                  <option value="date-updated-desc">
                    {t("DateUpdatedDesc")}
                  </option>
                </Select>
              </div>
              <div className="flex-grow-0 md:flex-grow lg:flex-grow xl:flex-grow">
                <Select
                  value={productStatus}
                  onChange={(e) => {
                    setProductStatus(e.target.value);
                    setCurrentPage(1);
                  }}
                >
                  <option value="published">Published & Live Only</option>
                  <option value="selling">Published & In Stock</option>
                  <option value="unPublished">Hidden / Unpublished</option>
                  <option value="out-of-stock">{t("StatusStock")}</option>
                  <option value="">All Status (Include Hidden)</option>
                </Select>
              </div>
              <div className="flex items-center gap-2 flex-grow-0 md:flex-grow lg:flex-grow xl:flex-grow">
                <div className="w-full mx-1">
                  <Button type="submit" className="h-12 w-full bg-store-700">
                    Filter
                  </Button>
                </div>

                <div className="w-full mx-1">
                  <Button
                    layout="outline"
                    onClick={handleResetField}
                    type="reset"
                    className="px-4 md:py-1 py-2 h-12 text-sm dark:bg-gray-700"
                  >
                    <span className="text-black dark:text-gray-200">Reset</span>
                  </Button>
                </div>
              </div>
            </form>
          </CardBody>
        </Card>
      </AnimatedContent>

      {loading && (!data?.products || data.products.length === 0) ? (
        <TableLoading row={12} col={7} width={160} height={20} />
      ) : error ? (
        <span className="text-center mx-auto text-red-500">{error}</span>
      ) : serviceData?.length > 0 ? (
        <TableContainer
          className={`mb-8 rounded-b-lg overflow-x-scroll w-full custom-scrollbar transition-opacity ${
            loading ? "opacity-60 pointer-events-none" : ""
          }`}
        >
          <Table className="w-full">
            <TableHeader>
              <tr>
                <TableCell>
                  <CheckBox
                    type="checkbox"
                    name="selectAll"
                    id="selectAll"
                    isChecked={isCheckAll}
                    handleClick={handleSelectAll}
                  />
                </TableCell>
                <TableCell className="min-w-[190px] sm:min-w-[230px]">{t("ProductNameTbl")}</TableCell>
                <TableCell className="whitespace-nowrap text-center min-w-[165px]">Placement</TableCell>
                <TableCell className="whitespace-nowrap">{t("CategoryTbl")}</TableCell>
                <TableCell className="whitespace-nowrap text-center">MRP Price</TableCell>
                <TableCell className="whitespace-nowrap text-center">Sale Price</TableCell>
                <TableCell className="whitespace-nowrap text-center">Shipping</TableCell>
                <TableCell className="whitespace-nowrap text-center min-w-[80px]">{t("StockTbl")}</TableCell>
                <TableCell className="whitespace-nowrap text-center min-w-[120px]">{t("StatusTbl")}</TableCell>
                <TableCell className="text-center whitespace-nowrap">{t("DetailsTbl")}</TableCell>
                <TableCell className="text-center whitespace-nowrap">
                  {t("PublishedTbl")}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">{t("ActionsTbl")}</TableCell>
              </tr>
            </TableHeader>
            <ProductTable
              lang={lang}
              isCheck={isCheck}
              products={data?.products}
              setIsCheck={setIsCheck}
              totalCatalogCount={data?.totalCatalogCount || data?.totalDoc || 0}
            />
          </Table>
          <TableFooter>
            <Pagination
              currentPage={currentPage}
              totalResults={data?.totalDoc}
              resultsPerPage={limitData}
              onChange={(p) => setCurrentPage(p)}
              label="Product Page Navigation"
            />
          </TableFooter>
        </TableContainer>
      ) : (
        <NotFound title="Product" />
      )}
    </>
  );
};

export default Products;
