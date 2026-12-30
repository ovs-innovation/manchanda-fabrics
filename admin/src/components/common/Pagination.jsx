import React, { useContext, useMemo, useState } from "react";
import { Button, WindmillContext } from "@windmill/react-ui";

const PrevIcon = (props) => (
  <svg aria-hidden="true" fill="currentColor" viewBox="0 0 20 20" {...props}>
    <path
      d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z"
      clipRule="evenodd"
      fillRule="evenodd"
    />
  </svg>
);

const NextIcon = (props) => (
  <svg aria-hidden="true" fill="currentColor" viewBox="0 0 20 20" {...props}>
    <path
      d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
      clipRule="evenodd"
      fillRule="evenodd"
    />
  </svg>
);

/**
 * Controlled-capable Pagination replacement for @windmill/react-ui's Pagination.
 * Fixes Windmill's internal-state bug where unmounting/remounting during loading
 * resets activePage back to 1 and fires onChange(1) on mount.
 */
const Pagination = ({
  totalResults = 0,
  resultsPerPage = 10,
  label = "Table navigation",
  onChange,
  currentPage,
  className = "",
  ...rest
}) => {
  const { theme } = useContext(WindmillContext);
  const [internalPage, setInternalPage] = useState(1);

  const safeTotal = Math.max(0, Number(totalResults) || 0);
  const safePerPage = Math.max(1, Number(resultsPerPage) || 10);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePerPage));

  const isControlled =
    currentPage !== undefined &&
    currentPage !== null &&
    Number.isFinite(Number(currentPage));

  const rawPage = isControlled ? Number(currentPage) : internalPage;
  const activePage = Math.max(1, Math.min(totalPages, rawPage || 1));

  const pages = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, idx) => idx + 1);
    }
    if (activePage < 5) {
      return [1, 2, 3, 4, 5, "...", totalPages];
    }
    if (activePage < totalPages - 3) {
      return [1, "...", activePage - 1, activePage, activePage + 1, "...", totalPages];
    }
    return [
      1,
      "...",
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  }, [activePage, totalPages]);

  const handleSelectPage = (nextPage) => {
    const clamped = Math.max(1, Math.min(totalPages, Number(nextPage) || 1));
    if (clamped === activePage) return;
    if (!isControlled) {
      setInternalPage(clamped);
    }
    if (typeof onChange === "function") {
      onChange(clamped);
    }
  };

  const baseClass =
    theme?.pagination?.base ||
    "flex flex-col justify-between text-xs sm:flex-row text-gray-600 dark:text-gray-400";

  const startItem = safeTotal === 0 ? 0 : (activePage - 1) * safePerPage + 1;
  const endItem = Math.min(activePage * safePerPage, safeTotal);

  return (
    <div className={`${baseClass} ${className}`.trim()} {...rest}>
      <span className="flex items-center font-semibold tracking-wide uppercase">
        Showing {startItem}-{endItem} of {safeTotal}
      </span>
      <div className="flex mt-2 sm:mt-auto sm:justify-end">
        <nav aria-label={label}>
          <ul className="inline-flex items-center">
            <li>
              <Button
                size="small"
                layout="link"
                icon={PrevIcon}
                onClick={() => handleSelectPage(activePage - 1)}
                disabled={activePage <= 1}
                aria-label="Previous"
              />
            </li>
            {pages.map((p, idx) => (
              <li key={`${p}-${idx}`}>
                {p === "..." ? (
                  <span className="px-2 py-1">...</span>
                ) : (
                  <Button
                    size="pagination"
                    layout={p === activePage ? "primary" : "link"}
                    onClick={() => handleSelectPage(p)}
                  >
                    {p}
                  </Button>
                )}
              </li>
            ))}
            <li>
              <Button
                size="small"
                layout="link"
                icon={NextIcon}
                onClick={() => handleSelectPage(activePage + 1)}
                disabled={activePage >= totalPages}
                aria-label="Next"
              />
            </li>
          </ul>
        </nav>
      </div>
    </div>
  );
};

export default Pagination;
