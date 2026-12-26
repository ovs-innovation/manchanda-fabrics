import { Select } from "@windmill/react-ui";
import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";

//internal import

import { useQuery } from "@tanstack/react-query";
import CategoryServices from "@/services/CategoryServices";
import useUtilsFunction from "@/hooks/useUtilsFunction";

const SelectCategory = ({ setCategory, category, onlyPublished = false }) => {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ["adminAllCategories"],
    queryFn: async () => await CategoryServices.getAllCategories(),
    staleTime: 15 * 60 * 1000,
  });
  const { showingTranslateValue } = useUtilsFunction();

  const visibleCategories = useMemo(() => {
    const list = Array.isArray(data) ? data : [];
    return list.filter((cat) => {
      const catName = String(cat?.name?.en || cat?.name || "").trim().toLowerCase();
      if (catName === "home" || cat?.id === "Root") return false;
      if (onlyPublished && cat?.status !== "show" && String(cat?._id) !== String(category)) {
        return false;
      }
      return true;
    });
  }, [data, onlyPublished, category]);

  const controlledProps = category !== undefined ? { value: category || "" } : {};

  return (
    <>
      <Select {...controlledProps} onChange={(e) => setCategory(e.target.value)}>
        <option value="">
          {onlyPublished ? "All Live Categories" : t("Category") || "All Categories"}
        </option>
        {visibleCategories.map((cat) => (
          <option key={cat._id} value={cat._id}>
            {showingTranslateValue(cat?.name)}
            {cat?.status !== "show" ? " (Hidden)" : ""}
          </option>
        ))}
      </Select>
    </>
  );
};

export default SelectCategory;
