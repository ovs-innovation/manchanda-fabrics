import React, { useState, useRef, useEffect, useCallback, useContext } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/router";
import I18nContext from "next-translate/context";
import {
  IoChevronForward,
  IoLockClosedOutline,
  IoShieldCheckmarkOutline,
  IoHelpCircleOutline,
  IoCloseCircleOutline,
  IoAlertCircleOutline
} from "react-icons/io5";
import { FiLoader, FiShoppingBag, FiUser, FiUsers, FiRefreshCw } from "react-icons/fi";
import { useQuery } from "@tanstack/react-query";

import { getUserSession } from "@lib/auth";
import { UserContext } from "@context/UserContext";

// Internal imports
import Layout from "@layout/Layout";
import Error from "@components/form/Error";
import useCheckoutSubmit from "@hooks/useCheckoutSubmit";
import { formatPrice } from "@hooks/useUtilsFunction";
import SettingServices from "@services/SettingServices";
import CustomerServices from "@services/CustomerServices";
import OrderServices from "@services/OrderServices";
import CheckoutEmailOtpModal from "@components/checkout/CheckoutEmailOtpModal";
import { notifySuccess, notifyError } from "@utils/toast";
import { INDIAN_STATES, isDelhiLocation, cleanIndianMobile } from "@utils/shippingRules";
import { getDisplayEmail } from "@utils/profileAuth";

const Checkout = () => {
  const i18nCtx = useContext(I18nContext);
  const t = (k) => {
    if (!k) return "";
    try {
      if (typeof i18nCtx?.t === "function") {
        return i18nCtx.t(k, undefined, { ns: "common" });
      }
    } catch (e) {}
    return Array.isArray(k) ? k[0] : k;
  };
  const router = useRouter();
  const formRef = useRef(null);
  const { state: userState, dispatch } = useContext(UserContext);

  const [agreeToTerms, setAgreeToTerms] = useState(true);
  const [saveInfoForNextTime, setSaveInfoForNextTime] = useState(true);
  const [useShippingAsBilling, setUseShippingAsBilling] = useState(true);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [isOtpModalOpen, setIsOtpModalOpen] = useState(false);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [pendingFormData, setPendingFormData] = useState(null);
  const [paymentModal, setPaymentModal] = useState({
    open: false,
    type: "cancelled",
    orderId: "",
    txId: "",
    checking: false,
    statusNote: "",
  });
  const lastVerifiedEmailRef = useRef("");
  const hasInitializedDefaultsRef = useRef(false);
  const lastFetchedPinRef = useRef("");
  const lastFetchedFinalCustomerPinRef = useRef("");

  const userInfo = userState?.userInfo || getUserSession();

  const currency = "₹";
  const showingTranslateValue = (data) => {
    if (!data) return "";
    if (typeof data === "string") return data;
    const lang = router?.locale || "en";
    return data[lang] || data.en || String(data);
  };

  const { data: storeSetting, isLoading: isStoreSettingLoading } = useQuery({
    queryKey: ["storeSetting"],
    queryFn: async () => await SettingServices.getStoreSetting(),
    staleTime: 5 * 1000,
    refetchOnWindowFocus: true,
  });

  // Fetch user's saved shipping addresses
  const { data: shippingAddressesResponse } = useQuery({
    queryKey: ["shippingAddresses", userInfo?._id],
    queryFn: async () => {
      if (!userInfo?._id) return [];
      const response = await CustomerServices.getShippingAddress({ userId: userInfo._id });
      return response?.shippingAddress || [];
    },
    enabled: !!userInfo?._id,
    staleTime: 5 * 60 * 1000,
  });

  const shippingAddresses = Array.isArray(shippingAddressesResponse)
    ? shippingAddressesResponse
    : shippingAddressesResponse
      ? [shippingAddressesResponse]
      : [];

  const {
    total,
    isEmpty,
    items,
    cartTotal,
    register,
    errors,
    watch,
    handleSubmit,
    submitHandler,
    discountAmount,
    shippingCost,
    isShippingCalculated,
    isCheckoutSubmit,
    setIsCheckoutSubmit,
    taxSummary,
    setValue,
    getValues,
    orderType,
    setOrderType,
    isFastShipping,
    setIsFastShipping,
  } = useCheckoutSubmit(storeSetting);


  const isDigitalPaymentEnabled =
    storeSetting?.digital_payment_status != null
      ? Boolean(storeSetting.digital_payment_status)
      : (storeSetting?.phonepe_status != null
        ? Boolean(storeSetting.phonepe_status)
        : true);

  const isCodEnabled = false;

  const selectedPaymentMethod = "PhonePe";
  const watchZipCode = watch("zipCode");
  const watchFinalCustomerZipCode = watch("finalCustomerZipCode");
  const watchEmail = watch("email");

  // Sync email verification status with user session
  useEffect(() => {
    const sessionEmail = getDisplayEmail(userInfo);
    if (userInfo?.token && sessionEmail) {
      setIsEmailVerified(true);
      lastVerifiedEmailRef.current = sessionEmail.trim().toLowerCase();
    }
  }, [userInfo]);

  // If email changes, check whether it matches the verified email
  useEffect(() => {
    const current = String(watchEmail || "").trim().toLowerCase();
    const verified = String(lastVerifiedEmailRef.current || "").trim().toLowerCase();
    if (verified && current === verified) {
      setIsEmailVerified(true);
    } else {
      setIsEmailVerified(false);
    }
  }, [watchEmail]);

  const handleCheckoutFormSubmit = (data) => {
    const currentEmail = String(data.email || "").trim().toLowerCase();
    const verifiedEmail = String(lastVerifiedEmailRef.current || "").trim().toLowerCase();

    // If email is not yet verified via OTP, open verification modal
    if (!isEmailVerified || !verifiedEmail || currentEmail !== verifiedEmail) {
      setPendingFormData(data);
      setIsOtpModalOpen(true);
      return;
    }

    // Email is verified! Proceed with normal checkout submit
    submitHandler(data);
  };

  const handleOtpSuccess = (authResponse) => {
    const verifiedEmail = String(authResponse?.email || watchEmail || "").trim().toLowerCase();
    setIsEmailVerified(true);
    lastVerifiedEmailRef.current = verifiedEmail;
    setValue("email", verifiedEmail);
    setIsOtpModalOpen(false);

    // If customer just verified OTP, fill missing contact or name without overwriting user's input
    if (authResponse?.phone) {
      const curContact = getValues ? getValues("contact") : "";
      if (!curContact) {
        setValue("contact", cleanIndianMobile(authResponse.phone));
      }
    }
    if (authResponse?.name) {
      const curFirst = getValues ? getValues("firstName") : "";
      const curLast = getValues ? getValues("lastName") : "";
      const parts = authResponse.name.trim().split(" ");
      if (!curFirst && parts[0]) {
        setValue("firstName", parts[0]);
      }
      if (!curLast && parts.length > 1) {
        setValue("lastName", parts.slice(1).join(" "));
      }
    }

    if (pendingFormData) {
      const updatedData = { ...pendingFormData, email: verifiedEmail };
      setPendingFormData(null);
      submitHandler(updatedData);
    }
  };

  const populateAddressFields = useCallback((addr) => {
    if (!addr) return;
    const nameParts = (addr.name || "").trim().split(" ");
    if (nameParts[0]) {
      setValue("firstName", nameParts[0]);
    }
    if (nameParts.length > 1) {
      setValue("lastName", nameParts.slice(1).join(" "));
    } else {
      const sessionParts = (userInfo?.name || "").trim().split(" ");
      if (sessionParts.length > 1) {
        setValue("lastName", sessionParts.slice(1).join(" "));
      }
    }
    const rawPhone = addr.phone || addr.contact || userInfo?.phone || "";
    setValue("contact", cleanIndianMobile(rawPhone));
    setValue("address", addr.address || "");
    setValue("address2", addr.address2 || "");
    setValue("city", addr.city || "");
    setValue("state", addr.country || addr.state || "");
    setValue("country", "India");
    setValue("zipCode", addr.zipCode || "");
  }, [setValue, userInfo]);

  // Default values initialization (runs only once per session to avoid overwriting user edits)
  useEffect(() => {
    setValue("country", "India");
    setValue("shippingOption", "Standard");
    setValue("paymentMethod", "PhonePe");

    if (hasInitializedDefaultsRef.current) return;

    const currentValues = getValues ? getValues() : {};

    const displayEmail = getDisplayEmail(userInfo);
    if (displayEmail && !currentValues.email) {
      setValue("email", displayEmail);
    }
    if (userInfo?.phone && !currentValues.contact) {
      setValue("contact", cleanIndianMobile(userInfo.phone));
    }
    if (userInfo?.name) {
      const parts = userInfo.name.trim().split(" ");
      if (!currentValues.firstName && parts[0]) {
        setValue("firstName", parts[0]);
      }
      if (!currentValues.lastName && parts.length > 1) {
        setValue("lastName", parts.slice(1).join(" "));
      }
    }

    if (userInfo?._id || userInfo?.id || userInfo?.email) {
      hasInitializedDefaultsRef.current = true;
    }
  }, [setValue, userInfo, getValues]);

  // Ensure PhonePe is always selected
  useEffect(() => {
    setValue("paymentMethod", "PhonePe");
  }, [setValue]);

  // Handle URL errors / cancellation return from PhonePe gateway
  useEffect(() => {
    if (!router.isReady) return;
    const { error: qErr, payment_status: pStatus, orderId: qOrderId, txId: qTxId } = router.query || {};

    if (pStatus === "cancelled" || qErr === "payment_failed" || qErr === "server_error" || qErr === "invalid_transaction") {
      setIsCheckoutSubmit(false);
      setPaymentModal({
        open: true,
        type: "cancelled",
        orderId: String(qOrderId || ""),
        txId: String(qTxId || ""),
        checking: false,
        statusNote: "",
      });
    } else if (pStatus === "pending") {
      setIsCheckoutSubmit(false);
      const pendingTxId =
        String(qTxId || "") ||
        (typeof window !== "undefined" ? sessionStorage.getItem("checkout_pending_tx_id") || "" : "");
      const pendingOrderId =
        String(qOrderId || "") ||
        (typeof window !== "undefined" ? sessionStorage.getItem("checkout_pending_order_id") || "" : "");

      setPaymentModal({
        open: true,
        type: "pending",
        orderId: pendingOrderId,
        txId: pendingTxId,
        checking: false,
        statusNote: "",
      });
    }
  }, [router.isReady, router.query.error, router.query.payment_status, router.query.orderId, router.query.txId, setIsCheckoutSubmit]);

  const handleClosePaymentModal = () => {
    setPaymentModal((prev) => ({ ...prev, open: false }));
    if (router.pathname === "/checkout" && Object.keys(router.query || {}).length > 0) {
      router.replace("/checkout", undefined, { shallow: true });
    }
  };

  const handleRecheckPendingPayment = async () => {
    const activeTx = paymentModal.txId;
    if (!activeTx) {
      setPaymentModal((prev) => ({
        ...prev,
        type: "cancelled",
        statusNote: "No transaction ID found. Your payment was not completed.",
      }));
      return;
    }

    try {
      setPaymentModal((prev) => ({ ...prev, checking: true, statusNote: "" }));
      const res = await OrderServices.getPhonePeStatus(activeTx);
      const outcome = String(res?.reconciledOutcome || res?.state || res?.data?.state || "").toUpperCase();
      if (outcome === "COMPLETED" || outcome === "PAYMENT_SUCCESS" || res?.success === true) {
        const destOrderId = res?.orderId || paymentModal.orderId;
        notifySuccess(t("Payment confirmed! Redirecting to your order..."));
        if (destOrderId) {
          router.push(`/order/${destOrderId}`);
          return;
        }
      } else if (outcome === "FAILED" || outcome === "PAYMENT_ERROR" || outcome === "PAYMENT_DECLINED") {
        setPaymentModal((prev) => ({
          ...prev,
          checking: false,
          type: "cancelled",
          statusNote: t("PhonePe confirmed that this payment was cancelled or failed. No amount was charged for an order."),
        }));
        return;
      }
      setPaymentModal((prev) => ({
        ...prev,
        checking: false,
        statusNote: t("Payment is still not completed on PhonePe. You can safely try paying again below."),
      }));
    } catch (err) {
      setPaymentModal((prev) => ({
        ...prev,
        checking: false,
        statusNote: err?.response?.data?.message || t("Could not verify payment status. If not paid, you can try again safely."),
      }));
    }
  };

  // Handle pageshow event to reset submitting state when returning via Back button
  useEffect(() => {
    const handlePageShow = () => {
      setIsCheckoutSubmit(false);
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, [setIsCheckoutSubmit]);

  // Restore form draft if returning from PhonePe or page reload
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const savedDraft = sessionStorage.getItem("checkout_form_draft");
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        if (parsed) {
          if (parsed.firstName) setValue("firstName", parsed.firstName);
          if (parsed.lastName) setValue("lastName", parsed.lastName);
          if (parsed.contact) setValue("contact", cleanIndianMobile(parsed.contact));
          if (parsed.email) setValue("email", parsed.email);
          if (parsed.address) setValue("address", parsed.address);
          if (parsed.address2) setValue("address2", parsed.address2);
          if (parsed.city) setValue("city", parsed.city);
          if (parsed.state) setValue("state", parsed.state);
          if (parsed.zipCode) setValue("zipCode", parsed.zipCode);
          if (parsed.country) setValue("country", parsed.country || "India");
          if (parsed.orderType) setOrderType(parsed.orderType);
          if (parsed.selectedAddressId) setSelectedAddressId(parsed.selectedAddressId);
          if (parsed.finalCustomerName) setValue("finalCustomerName", parsed.finalCustomerName);
          if (parsed.finalCustomerContact) setValue("finalCustomerContact", cleanIndianMobile(parsed.finalCustomerContact));
          if (parsed.finalCustomerEmail) setValue("finalCustomerEmail", parsed.finalCustomerEmail);
          if (parsed.finalCustomerAddress) setValue("finalCustomerAddress", parsed.finalCustomerAddress);
          if (parsed.finalCustomerAddress2) setValue("finalCustomerAddress2", parsed.finalCustomerAddress2);
          if (parsed.finalCustomerCity) setValue("finalCustomerCity", parsed.finalCustomerCity);
          if (parsed.finalCustomerState) setValue("finalCustomerState", parsed.finalCustomerState);
          if (parsed.finalCustomerZipCode) setValue("finalCustomerZipCode", parsed.finalCustomerZipCode);
        }
      }
    } catch (e) {
      console.warn("Failed to restore checkout draft:", e);
    }
  }, [setValue, setOrderType]);

  // Continuously save form draft to sessionStorage as user types (debounced to avoid typing lag)
  useEffect(() => {
    let saveTimer = null;
    const subscription = watch((values) => {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        try {
          sessionStorage.setItem(
            "checkout_form_draft",
            JSON.stringify({
              ...values,
              orderType,
              selectedAddressId,
            })
          );
        } catch (e) { }
      }, 400);
    });
    return () => {
      subscription.unsubscribe();
      if (saveTimer) clearTimeout(saveTimer);
    };
  }, [watch, orderType, selectedAddressId]);

  // Handle saved address auto-fill
  useEffect(() => {
    const hasDraft = typeof window !== "undefined" && Boolean(sessionStorage.getItem("checkout_form_draft"));
    if (!hasDraft && shippingAddresses && shippingAddresses.length > 0 && !selectedAddressId) {
      const defaultAddr = shippingAddresses.find(addr => addr.isDefault) || shippingAddresses[0];
      if (defaultAddr) {
        setSelectedAddressId(defaultAddr._id || defaultAddr.id || "default");
        populateAddressFields(defaultAddr);
      }
    }
  }, [shippingAddresses, selectedAddressId, populateAddressFields]);

  const handleSavedAddressChange = (e) => {
    const val = e.target.value;
    setSelectedAddressId(val);
    if (val === "new") {
      setValue("firstName", "");
      setValue("lastName", "");
      setValue("contact", "");
      setValue("address", "");
      setValue("address2", "");
      setValue("city", "");
      setValue("state", "");
      setValue("zipCode", "");
    } else {
      const found = shippingAddresses.find(
        (a) => (a._id || a.id) === val
      );
      if (found) populateAddressFields(found);
    }
  };

  // Auto fetch location by PIN code (only when 6-digit pin is changed)
  useEffect(() => {
    const fetchLocationByPin = async () => {
      if (
        watchZipCode &&
        watchZipCode.length === 6 &&
        /^\d+$/.test(watchZipCode) &&
        lastFetchedPinRef.current !== watchZipCode
      ) {
        lastFetchedPinRef.current = watchZipCode;
        try {
          const response = await fetch(`https://api.postalpincode.in/pincode/${watchZipCode}`);
          const data = await response.json();
          if (data && data[0] && data[0].Status === "Success" && data[0].PostOffice && data[0].PostOffice.length > 0) {
            const postOffice = data[0].PostOffice[0];
            const city = postOffice.District || postOffice.Block || postOffice.Name;
            const state = postOffice.State;
            if (city) setValue("city", city);
            if (state) setValue("state", state);
            notifySuccess(`Detected: ${city}, ${state}`);
          }
        } catch (error) {
          console.error("Error fetching PIN details:", error);
        }
      }
    };

    const timer = setTimeout(() => {
      fetchLocationByPin();
    }, 450);

    return () => clearTimeout(timer);
  }, [watchZipCode, setValue]);

  // Auto fetch final customer location by PIN code when in Reseller mode
  useEffect(() => {
    if (orderType !== "RESELLER") return;
    const fetchFinalCustomerLocation = async () => {
      if (
        watchFinalCustomerZipCode &&
        watchFinalCustomerZipCode.length === 6 &&
        /^\d+$/.test(watchFinalCustomerZipCode) &&
        lastFetchedFinalCustomerPinRef.current !== watchFinalCustomerZipCode
      ) {
        lastFetchedFinalCustomerPinRef.current = watchFinalCustomerZipCode;
        try {
          const response = await fetch(`https://api.postalpincode.in/pincode/${watchFinalCustomerZipCode}`);
          const data = await response.json();
          if (data && data[0] && data[0].Status === "Success" && data[0].PostOffice && data[0].PostOffice.length > 0) {
            const postOffice = data[0].PostOffice[0];
            const city = postOffice.District || postOffice.Block || postOffice.Name;
            const state = postOffice.State;
            if (city) setValue("finalCustomerCity", city);
            if (state) setValue("finalCustomerState", state);
            notifySuccess(`Detected: ${city}, ${state}`);
          }
        } catch (error) {
          console.error("Error fetching PIN details:", error);
        }
      }
    };

    const timer = setTimeout(() => {
      fetchFinalCustomerLocation();
    }, 450);

    return () => clearTimeout(timer);
  }, [watchFinalCustomerZipCode, orderType, setValue]);


  // Calculate MRP savings
  const calculateTotals = () => {
    let totalMRP = 0;
    let totalDiscount = 0;

    items.forEach(item => {
      const originalPrice = item.originalPrice || item.mrp || item.prices?.original || (item.price * 1.2);
      const currentPrice = item.price || item.prices?.sale || 0;
      const quantity = item.quantity || 1;

      totalMRP += originalPrice * quantity;
      totalDiscount += (originalPrice - currentPrice) * quantity;
    });

    return {
      totalMRP,
      totalDiscount,
      subtotal: cartTotal,
      taxAmount: taxSummary?.exclusiveTax || 0,
      total: parseFloat(total)
    };
  };

  const totals = calculateTotals();

  return (
    <Layout title="Checkout" description="Complete your order with Manchanda Fabrics">
      <div className="bg-[#FAF9F7] min-h-screen text-[#2D2A26]">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8 py-6 sm:py-10">

          <div className="flex flex-col lg:flex-row gap-8 lg:gap-12 xl:gap-16 items-start">

            {/* ================= LEFT COLUMN: FORM (60%) ================= */}
            <div className="w-full lg:w-[58%] xl:w-[60%] flex flex-col min-w-0">

              {/* Minimal Clean Breadcrumb */}
              <div className="flex items-center gap-2 mb-6 text-xs text-gray-500 font-medium">
                <Link href="/cart" className="hover:text-black transition-colors">
                  {t("Cart")}
                </Link>
                <IoChevronForward className="text-gray-400 text-[10px]" />
                <span className="text-gray-900 font-semibold">{t("Information & Payment")}</span>
              </div>

              <form ref={formRef} onSubmit={handleSubmit(handleCheckoutFormSubmit)} className="space-y-8">

                {/* 1. CONTACT SECTION */}
                <div className="bg-white p-5 sm:p-6 rounded-2xl border border-gray-200/80 shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h2 className="text-lg sm:text-xl font-semibold text-gray-900 tracking-tight">
                        {t("Contact & Delivery Updates")}
                      </h2>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {t("Your order receipt and live courier tracking updates will be delivered to this email.")}
                      </p>
                    </div>
                    {isEmailVerified && (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                        <IoShieldCheckmarkOutline className="w-3.5 h-3.5 text-emerald-600" />
                        {t("Verified")}
                      </span>
                    )}
                  </div>

                  <div className="space-y-3">
                    <div className="relative">
                      <input
                        type="email"
                        id="email"
                        placeholder={t("Email address (Required for live tracking updates)")}
                        {...register("email", {
                          required: t("Email address is required for delivery tracking"),
                          validate: (value) => {
                            if (!value || !value.trim()) return t("Email address is required");
                            return (
                              /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(value.trim()) ||
                              t("Please enter a valid email address")
                            );
                          },
                        })}
                        className={`w-full px-4 py-3 rounded-xl border text-sm transition-all focus:outline-none focus:ring-1 bg-white text-gray-900 ${errors.email
                          ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                          : isEmailVerified
                          ? "border-emerald-400 focus:border-emerald-600 focus:ring-emerald-600"
                          : "border-gray-300 focus:border-black focus:ring-black"
                          }`}
                      />

                      {!isEmailVerified && watchEmail && /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(watchEmail.trim()) ? (
                        <button
                          type="button"
                          onClick={() => setIsOtpModalOpen(true)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 px-3 py-1.5 bg-[#6D3D2E] hover:bg-[#4A291E] text-white rounded-lg text-xs font-semibold shadow-xs transition-all cursor-pointer"
                        >
                          {t("Verify with OTP")}
                        </button>
                      ) : (
                        <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 group cursor-pointer" title={t("Email address (Required)")}>
                          <IoHelpCircleOutline size={18} />
                          <span className="sr-only">Help</span>
                        </div>
                      )}
                    </div>
                    <Error errorMessage={errors.email?.message} />

                    {!isEmailVerified && (
                      <p className="text-[11px] text-[#6D3D2E] bg-[#6D3D2E]/5 border border-[#6D3D2E]/20 rounded-xl px-3.5 py-2.5 flex items-center gap-2">
                        <IoShieldCheckmarkOutline className="w-4 h-4 text-[#6D3D2E] shrink-0" />
                        <span>
                          {t("Email OTP verification is required so you receive courier tracking updates once your order is dispatched.")}
                        </span>
                      </p>
                    )}
                  </div>
                </div>

                {/* 2. ORDER TYPE SELECTION (WHO ARE YOU PURCHASING FOR?) */}
                <div className="bg-white p-5 sm:p-6 rounded-2xl border border-gray-200/80 shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
                  <div className="mb-4">
                    <h2 className="text-lg sm:text-xl font-semibold text-gray-900 tracking-tight">
                      {t("Who are you purchasing for?")}
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {t("Select whether this order is for yourself or for another customer (reseller dispatch).")}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {/* Option A: Myself */}
                    <div
                      id="order-type-direct"
                      onClick={() => setOrderType("DIRECT")}
                      className={`relative p-4 rounded-xl border-2 cursor-pointer transition-all ${orderType === "DIRECT"
                        ? "border-[#6D3D2E] bg-[#6D3D2E]/5 shadow-sm"
                        : "border-gray-200 hover:border-gray-300 bg-white"
                        }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center ${orderType === "DIRECT" ? "border-[#6D3D2E] bg-[#6D3D2E]" : "border-gray-300 bg-white"
                          }`}>
                          {orderType === "DIRECT" && <div className="w-2 h-2 rounded-full bg-white" />}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <FiUser className={`w-4 h-4 ${orderType === "DIRECT" ? "text-[#6D3D2E]" : "text-gray-500"}`} />
                            <span className="font-semibold text-sm text-gray-900">{t("Myself (Direct Order)")}</span>
                          </div>
                          <p className="text-xs text-gray-500 mt-1">
                            {t("Delivered directly to your address.")}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Option B: Another Customer */}
                    <div
                      id="order-type-reseller"
                      onClick={() => setOrderType("RESELLER")}
                      className={`relative p-4 rounded-xl border-2 cursor-pointer transition-all ${orderType === "RESELLER"
                        ? "border-[#6D3D2E] bg-[#6D3D2E]/5 shadow-sm"
                        : "border-gray-200 hover:border-gray-300 bg-white"
                        }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center ${orderType === "RESELLER" ? "border-[#6D3D2E] bg-[#6D3D2E]" : "border-gray-300 bg-white"
                          }`}>
                          {orderType === "RESELLER" && <div className="w-2 h-2 rounded-full bg-white" />}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <FiUsers className={`w-4 h-4 ${orderType === "RESELLER" ? "text-[#6D3D2E]" : "text-gray-500"}`} />
                            <span className="font-semibold text-sm text-gray-900">{t("Another Customer (Reseller / Middlemen)")}</span>
                          </div>
                          <p className="text-xs text-gray-500 mt-1">
                            {t("Delivered directly to your customer under your name. Manchanda branding & rates are 100% hidden.")}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {orderType === "RESELLER" && (
                    <div className="mt-4 p-3 bg-amber-50 border border-amber-200/80 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
                      <span className="font-bold text-base leading-none mt-0.5">🔒</span>
                      <div>
                        <p className="font-semibold">{t("Strict Privacy Protected")}</p>
                        <p className="text-amber-800 mt-0.5">
                          {t("The parcel and shipping label will show YOUR details as the Sender (FROM) and the customer as Recipient (TO). Manchanda Fabrics identity and wholesale pricing will never be revealed.")}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. SENDER / DELIVERY SECTION */}
                <div className="bg-white p-5 sm:p-6 rounded-2xl border border-gray-200/80 shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
                  <div className="mb-4">
                    <h2 className="text-lg sm:text-xl font-semibold text-gray-900 tracking-tight">
                      {orderType === "RESELLER" ? t("Your Details (Sender / Reseller)") : t("Delivery Address")}
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {orderType === "RESELLER"
                        ? t("This will appear as the Sender (FROM) on the shipping label and packaging slip.")
                        : t("Please enter complete delivery details. All fields marked with * are mandatory.")}
                    </p>
                  </div>

                  {/* Saved Address Selector (if logged in & has addresses) */}
                  {shippingAddresses && shippingAddresses.length > 0 && (
                    <div className="mb-4">
                      <label className="block text-xs font-medium text-gray-500 mb-1.5">
                        {t("Saved addresses")}
                      </label>
                      <select
                        value={selectedAddressId}
                        onChange={handleSavedAddressChange}
                        className="w-full h-11 px-3 text-sm rounded-lg border border-gray-300 bg-gray-50/50 focus:bg-white focus:outline-none focus:border-black focus:ring-1 focus:ring-black cursor-pointer transition-colors"
                      >
                        {shippingAddresses.map((addr, idx) => (
                          <option key={addr._id || addr.id || idx} value={addr._id || addr.id || idx}>
                            {addr.name || "Address"} — {addr.address}, {addr.city} ({addr.zipCode}) {addr.isDefault ? `[${t("Default")}]` : ""}
                          </option>
                        ))}
                        <option value="new">{t("+ Enter a different address")}</option>
                      </select>
                    </div>
                  )}

                  <div className="space-y-3.5">
                    {/* Country / Region */}
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1">
                        {t("Country / Region")} *
                      </label>
                      <select
                        {...register("country", { required: t("Country is required") })}
                        className="w-full h-12 px-3.5 text-sm rounded-lg border border-gray-300 bg-gray-50 text-gray-800 font-medium focus:outline-none focus:border-black focus:ring-1 focus:ring-black cursor-pointer"
                        defaultValue="India"
                      >
                        <option value="India">India</option>
                      </select>
                    </div>

                    {/* First name & Last name */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <input
                          type="text"
                          placeholder={t("First name *")}
                          {...register("firstName", {
                            required: t("First name is required"),
                            validate: (v) => (v && v.trim().length > 0) || t("First name is required"),
                          })}
                          className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.firstName
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                            : "border-gray-300 focus:border-black focus:ring-black"
                            }`}
                        />
                        <Error errorMessage={errors.firstName?.message} />
                      </div>
                      <div>
                        <input
                          type="text"
                          placeholder={t("Last name *")}
                          {...register("lastName", {
                            required: t("Last name is required"),
                            validate: (v) => (v && v.trim().length > 0) || t("Last name is required"),
                          })}
                          className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.lastName
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                            : "border-gray-300 focus:border-black focus:ring-black"
                            }`}
                        />
                        <Error errorMessage={errors.lastName?.message} />
                      </div>
                    </div>

                    {/* Street Address */}
                    <div>
                      <input
                        type="text"
                        placeholder={t("Address (House/Flat No., Street, Area) *")}
                        {...register("address", {
                          required: t("Street address is required"),
                          validate: (v) => (v && v.trim().length > 0) || t("Street address is required"),
                        })}
                        className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.address
                          ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                          : "border-gray-300 focus:border-black focus:ring-black"
                          }`}
                      />
                      <Error errorMessage={errors.address?.message} />
                    </div>

                    {/* Apartment, suite, landmark */}
                    <div>
                      <input
                        type="text"
                        placeholder={t("Apartment, suite, landmark, etc. *")}
                        {...register("address2", {
                          required: t("Apartment, suite, or landmark is required"),
                          validate: (v) => (v && v.trim().length > 0) || t("Apartment, suite, or landmark is required"),
                        })}
                        className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.address2
                          ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                          : "border-gray-300 focus:border-black focus:ring-black"
                          }`}
                      />
                      <Error errorMessage={errors.address2?.message} />
                    </div>

                    {/* City, State, PIN code */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div>
                        <input
                          type="text"
                          placeholder={t("City *")}
                          {...register("city", {
                            required: t("City is required"),
                            validate: (v) => (v && v.trim().length > 0) || t("City is required"),
                          })}
                          className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.city
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                            : "border-gray-300 focus:border-black focus:ring-black"
                            }`}
                        />
                        <Error errorMessage={errors.city?.message} />
                      </div>

                      <div>
                        <select
                          {...register("state", { required: t("State is required") })}
                          defaultValue=""
                          className={`w-full h-12 px-3 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors cursor-pointer ${errors.state
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                            : "border-gray-300 focus:border-black focus:ring-black"
                            }`}
                        >
                          <option value="" disabled>{t("State *")}</option>
                          {INDIAN_STATES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        <Error errorMessage={errors.state?.message} />
                      </div>

                      <div>
                        <input
                          type="text"
                          maxLength={6}
                          placeholder={t("PIN code (6 digits) *")}
                          {...register("zipCode", {
                            required: t("PIN code is required"),
                            pattern: {
                              value: /^[0-9]{6}$/,
                              message: t("Valid 6-digit PIN required")
                            }
                          })}
                          className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.zipCode
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                            : "border-gray-300 focus:border-black focus:ring-black"
                            }`}
                        />
                        <Error errorMessage={errors.zipCode?.message} />
                      </div>
                    </div>

                    {/* Phone */}
                    <div>
                      <div className="relative flex items-center">
                        <span className="absolute left-3.5 text-sm font-semibold text-gray-400 select-none pointer-events-none">
                          +91
                        </span>
                        <input
                          type="tel"
                          maxLength={10}
                          placeholder={t("10-digit mobile number *")}
                          {...register("contact", {
                            required: t("Phone number is required"),
                            pattern: {
                              value: /^[0-9]{10}$/,
                              message: t("Enter a valid 10-digit mobile number")
                            },
                            onChange: (e) => {
                              const cleaned = cleanIndianMobile(e.target.value);
                              if (e.target.value !== cleaned) {
                                setValue("contact", cleaned, { shouldValidate: true });
                              }
                            }
                          })}
                          className={`w-full h-12 pl-12 pr-10 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.contact
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                            : "border-gray-300 focus:border-black focus:ring-black"
                            }`}
                        />
                        <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 group cursor-pointer" title="In case there are questions regarding your order">
                          <IoHelpCircleOutline size={18} />
                        </div>
                      </div>
                      <Error errorMessage={errors.contact?.message} />
                    </div>


                    {/* Save this information checkbox */}
                    <label className="flex items-center gap-2.5 text-xs sm:text-sm text-gray-600 cursor-pointer pt-1 select-none">
                      <input
                        type="checkbox"
                        checked={saveInfoForNextTime}
                        onChange={(e) => setSaveInfoForNextTime(e.target.checked)}
                        className="w-4 h-4 text-[#6D3D2E] focus:ring-[#6D3D2E] border-gray-300 rounded cursor-pointer"
                      />
                      <span>{t("Save this information for next time")}</span>
                    </label>
                  </div>
                </div>

                {/* 4. FINAL CUSTOMER DETAILS (ONLY FOR RESELLER ORDERS) */}
                {orderType === "RESELLER" && (
                  <div className="bg-white p-5 sm:p-6 rounded-2xl border-2 border-[#6D3D2E]/30 shadow-[0_2px_8px_rgba(0,0,0,0.03)] relative">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#6D3D2E] text-white mb-3">
                      <FiUsers className="w-3.5 h-3.5" />
                      <span>{t("Final Customer / Delivery Destination")}</span>
                    </div>

                    <div className="mb-4">
                      <h2 className="text-lg sm:text-xl font-semibold text-gray-900 tracking-tight">
                        {t("Customer Delivery Address")}
                      </h2>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {t("Enter your customer's complete address. The package will be shipped directly to them under your name.")}
                      </p>
                    </div>

                    <div className="space-y-3.5">
                      {/* Customer Full Name & Phone */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <input
                            type="text"
                            placeholder={t("Customer Full Name *")}
                            {...register("finalCustomerName", {
                              required: orderType === "RESELLER" ? t("Customer name is required") : false,
                              validate: (v) => orderType !== "RESELLER" || (v && v.trim().length > 0) || t("Customer name is required"),
                            })}
                            className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.finalCustomerName
                              ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                              : "border-gray-300 focus:border-black focus:ring-black"
                              }`}
                          />
                          <Error errorMessage={errors.finalCustomerName?.message} />
                        </div>

                        <div>
                          <div className="relative flex items-center">
                            <span className="absolute left-3.5 text-sm font-semibold text-gray-400 select-none pointer-events-none">
                              +91
                            </span>
                            <input
                              type="tel"
                              maxLength={10}
                              placeholder={t("Customer Phone (10 digits) *")}
                              {...register("finalCustomerContact", {
                                required: orderType === "RESELLER" ? t("Customer phone is required") : false,
                                pattern: {
                                  value: /^[0-9]{10}$/,
                                  message: t("Enter a valid 10-digit mobile number")
                                },
                                onChange: (e) => {
                                  const cleaned = cleanIndianMobile(e.target.value);
                                  if (e.target.value !== cleaned) {
                                    setValue("finalCustomerContact", cleaned, { shouldValidate: true });
                                  }
                                }
                              })}
                              className={`w-full h-12 pl-12 pr-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.finalCustomerContact
                                ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                                : "border-gray-300 focus:border-black focus:ring-black"
                                }`}
                            />
                          </div>
                          <Error errorMessage={errors.finalCustomerContact?.message} />
                        </div>

                      </div>

                      {/* Customer Email (Optional) */}
                      <div>
                        <input
                          type="email"
                          placeholder={t("Customer Email (Optional)")}
                          {...register("finalCustomerEmail")}
                          className="w-full h-12 px-3.5 text-sm rounded-lg border border-gray-300 bg-white focus:outline-none focus:border-black focus:ring-1 focus:ring-black transition-colors"
                        />
                      </div>

                      {/* Customer Street Address */}
                      <div>
                        <input
                          type="text"
                          placeholder={t("Customer Address (House/Flat No., Street, Area) *")}
                          {...register("finalCustomerAddress", {
                            required: orderType === "RESELLER" ? t("Customer delivery address is required") : false,
                            validate: (v) => orderType !== "RESELLER" || (v && v.trim().length > 0) || t("Customer delivery address is required"),
                          })}
                          className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.finalCustomerAddress
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                            : "border-gray-300 focus:border-black focus:ring-black"
                            }`}
                        />
                        <Error errorMessage={errors.finalCustomerAddress?.message} />
                      </div>

                      {/* Customer Landmark */}
                      <div>
                        <input
                          type="text"
                          placeholder={t("Apartment, suite, landmark, etc. *")}
                          {...register("finalCustomerLandmark", {
                            required: orderType === "RESELLER" ? t("Customer landmark is required") : false,
                            validate: (v) => orderType !== "RESELLER" || (v && v.trim().length > 0) || t("Customer landmark is required"),
                          })}
                          className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.finalCustomerLandmark
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                            : "border-gray-300 focus:border-black focus:ring-black"
                            }`}
                        />
                        <Error errorMessage={errors.finalCustomerLandmark?.message} />
                      </div>

                      {/* City, State, PIN code */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <div>
                          <input
                            type="text"
                            placeholder={t("City *")}
                            {...register("finalCustomerCity", {
                              required: orderType === "RESELLER" ? t("Customer city is required") : false,
                              validate: (v) => orderType !== "RESELLER" || (v && v.trim().length > 0) || t("Customer city is required"),
                            })}
                            className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.finalCustomerCity
                              ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                              : "border-gray-300 focus:border-black focus:ring-black"
                              }`}
                          />
                          <Error errorMessage={errors.finalCustomerCity?.message} />
                        </div>

                        <div>
                          <select
                            {...register("finalCustomerState", {
                              required: orderType === "RESELLER" ? t("Customer state is required") : false,
                            })}
                            defaultValue=""
                            className={`w-full h-12 px-3 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors cursor-pointer ${errors.finalCustomerState
                              ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                              : "border-gray-300 focus:border-black focus:ring-black"
                              }`}
                          >
                            <option value="" disabled>{t("State *")}</option>
                            {INDIAN_STATES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                          <Error errorMessage={errors.finalCustomerState?.message} />
                        </div>

                        <div>
                          <input
                            type="text"
                            maxLength={6}
                            placeholder={t("PIN code (6 digits) *")}
                            {...register("finalCustomerZipCode", {
                              required: orderType === "RESELLER" ? t("Customer PIN code is required") : false,
                              pattern: {
                                value: /^[0-9]{6}$/,
                                message: t("Valid 6-digit PIN required")
                              }
                            })}
                            className={`w-full h-12 px-3.5 text-sm rounded-lg border bg-white focus:outline-none focus:ring-1 transition-colors ${errors.finalCustomerZipCode
                              ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                              : "border-gray-300 focus:border-black focus:ring-black"
                              }`}
                          />
                          <Error errorMessage={errors.finalCustomerZipCode?.message} />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 5. PAYMENT SECTION */}
                <div className="bg-white p-5 sm:p-6 rounded-2xl border border-gray-200/80 shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
                  <div className="mb-4">
                    <h2 className="text-lg sm:text-xl font-semibold text-gray-900 tracking-tight">
                      {t("Payment")}
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {t("All transactions are secure and encrypted.")}
                    </p>
                  </div>

                  <div className="border border-gray-200 rounded-xl overflow-hidden mb-5">
                    {/* Option: PhonePe Gateway - Sole active payment method */}
                    <label
                      className="flex flex-col p-4 bg-[#FAF7F5] cursor-pointer transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <input
                            type="radio"
                            value="PhonePe"
                            checked={true}
                            readOnly
                            {...register("paymentMethod", { required: t("Payment Method is required!") })}
                            className="w-4 h-4 text-[#6D3D2E] focus:ring-[#6D3D2E] border-gray-300 cursor-pointer"
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-gray-900">
                                {t("PhonePe Secure Gateway")}
                              </span>
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#5f259f] text-white">
                                {t("Instant & Secure")}
                              </span>
                            </div>
                            <p className="text-xs text-gray-500 mt-0.5">
                              {t("UPI, Google Pay, PhonePe, Paytm, Cards & Netbanking")}
                            </p>
                          </div>
                        </div>

                        {/* Payment brand badges */}
                        <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                          <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-[10px] font-extrabold text-[#5f259f]">
                            PhonePe
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-[10px] font-bold text-emerald-700">
                            UPI
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-[10px] font-bold text-blue-700">
                            VISA
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-[10px] font-bold text-red-600">
                            Master
                          </span>
                        </div>
                      </div>
                    </label>
                  </div>
                  <Error errorMessage={errors.paymentMethod?.message} />

                  {/* Billing address match */}
                  <div className="mb-4">
                    <label className="flex items-center gap-2.5 text-xs sm:text-sm text-gray-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={useShippingAsBilling}
                        onChange={(e) => setUseShippingAsBilling(e.target.checked)}
                        className="w-4 h-4 text-[#6D3D2E] focus:ring-[#6D3D2E] border-gray-300 rounded cursor-pointer"
                      />
                      <span>{t("Use shipping address as billing address")}</span>
                    </label>
                  </div>

                  {/* Terms & Conditions Agreement */}
                  <div className="mb-6 p-3.5 rounded-lg bg-gray-50 border border-gray-200">
                    <label className="flex items-start gap-2.5 text-xs sm:text-sm text-gray-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        id="agreeToTerms"
                        checked={agreeToTerms}
                        onChange={(e) => setAgreeToTerms(e.target.checked)}
                        className="w-4 h-4 mt-0.5 text-[#6D3D2E] focus:ring-[#6D3D2E] border-gray-300 rounded cursor-pointer shrink-0"
                      />
                      <span>
                        {t("I agree to the")}{" "}
                        <Link href="/terms-and-conditions" target="_blank" className="text-[#6D3D2E] underline font-medium hover:text-[#4A291E]">
                          {t("Terms & Conditions")}
                        </Link>{" "}
                        {t("and")}{" "}
                        <Link href="/privacy-policy" target="_blank" className="text-[#6D3D2E] underline font-medium hover:text-[#4A291E]">
                          {t("Privacy Policy")}
                        </Link>
                      </span>
                    </label>
                  </div>

                  {/* Pay Now Main Action Button */}
                  <button
                    type="submit"
                    disabled={isEmpty || isCheckoutSubmit || !agreeToTerms}
                    className={`w-full h-14 rounded-xl text-base font-bold text-white transition-all shadow-md flex items-center justify-center gap-2 ${isEmpty || isCheckoutSubmit || !agreeToTerms
                      ? "bg-gray-400 cursor-not-allowed shadow-none"
                      : "bg-[#6D3D2E] hover:bg-[#4A291E] active:scale-[0.99]"
                      }`}
                  >
                    {isCheckoutSubmit ? (
                      <>
                        <FiLoader className="animate-spin text-white" size={20} />
                        <span>{t("Processing order...")}</span>
                      </>
                    ) : (
                      <>
                        <IoLockClosedOutline size={18} />
                        <span>
                          {t("Pay now")} — {currency}{formatPrice(total)}
                        </span>
                      </>
                    )}
                  </button>

                  {/* Security Assurance Badges */}
                  <div className="flex items-center justify-center gap-6 mt-5 text-gray-400 text-xs">
                    <div className="flex items-center gap-1.5">
                      <IoLockClosedOutline size={16} />
                      <span>{t("Secure 256-bit SSL")}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <IoShieldCheckmarkOutline size={16} />
                      <span>{t("Encrypted Checkout")}</span>
                    </div>
                  </div>
                </div>

                {/* Footer Copyright */}
                <div className="pt-2 text-center text-xs text-gray-500 space-y-2">
                  <p>{t("All rights reserved Manchanda Fabrics")}</p>
                  <div className="flex justify-center gap-4 text-[11px] text-gray-400">
                    <Link href="/refund-return-policy" className="hover:underline">{t("Refund policy")}</Link>
                    <span>•</span>
                    <Link href="/shipping-delivery-policy" className="hover:underline">{t("Shipping policy")}</Link>
                    <span>•</span>
                    <Link href="/privacy-policy" className="hover:underline">{t("Privacy policy")}</Link>
                    <span>•</span>
                    <Link href="/terms-and-conditions" className="hover:underline">{t("Terms of service")}</Link>
                  </div>
                </div>

              </form>
            </div>


            {/* ================= RIGHT COLUMN: ORDER SUMMARY (40% - Sticky) ================= */}
            <div className="w-full lg:w-[42%] xl:w-[40%] flex flex-col self-start lg:sticky lg:top-24">
              <div className="bg-white p-6 sm:p-7 rounded-2xl border border-gray-200/80 shadow-[0_4px_16px_rgba(0,0,0,0.04)]">

                <div className="flex items-center justify-between pb-5 border-b border-gray-200">
                  <h3 className="font-semibold text-lg text-gray-900 flex items-center gap-2">
                    <FiShoppingBag className="text-gray-500" />
                    <span>{t("Order Summary")}</span>
                  </h3>
                  <span className="text-xs font-semibold text-gray-500 bg-gray-100 px-2.5 py-1 rounded-full">
                    {items.length} {items.length === 1 ? t("item") : t("items")}
                  </span>
                </div>

                {/* Cart Items List */}
                <div className="py-5 border-b border-gray-200 space-y-4 max-h-[340px] overflow-y-auto pr-1">
                  {items.map((item) => (
                    <div key={item.id} className="flex items-center gap-3.5">
                      {/* Thumbnail with overlay quantity badge */}
                      <div className="relative w-16 h-16 rounded-xl border border-gray-200/80 bg-gray-50 overflow-visible shrink-0 flex items-center justify-center">
                        <img
                          src={item.image}
                          alt={item.title}
                          className="w-full h-full object-cover rounded-xl"
                        />
                        <span className="absolute -top-2 -right-2 w-5 h-5 bg-neutral-700 text-white text-[11px] font-bold rounded-full flex items-center justify-center shadow-sm">
                          {item.quantity}
                        </span>
                      </div>

                      {/* Product Title & Details */}
                      <div className="flex-1 min-w-0">
                        <h4 className="text-sm font-semibold text-gray-900 truncate leading-snug">
                          {showingTranslateValue(item.title)}
                        </h4>
                        {item.color && (
                          <p className="text-xs text-gray-500 mt-0.5">
                            {t("Color")}: <span className="font-medium text-gray-700">{t(item.color)}</span>
                          </p>
                        )}
                        {item.size && (
                          <p className="text-xs text-gray-500 mt-0.5">
                            {t("Size")}: <span className="font-semibold text-gray-800">{item.size}</span>
                          </p>
                        )}
                        {item.variant && (
                          typeof item.variant === "object"
                            ? Object.values(item.variant).filter(Boolean).length > 0 && (
                                <p className="text-xs text-gray-500 mt-0.5 truncate">
                                  {Object.values(item.variant).filter(Boolean).map(v => t(v)).join(", ")}
                                </p>
                              )
                            : (
                                <p className="text-xs text-gray-500 mt-0.5 truncate">
                                  {t(item.variant)}
                                </p>
                              )
                        )}
                      </div>

                      {/* Price */}
                      <div className="text-right shrink-0">
                        <span className="text-sm font-bold text-gray-900">
                          {currency}{formatPrice(item.price * item.quantity)}
                        </span>
                      </div>
                    </div>
                  ))}

                  {isEmpty && (
                    <div className="text-center py-6 text-gray-400 text-sm">
                      {t("Your cart is empty.")}
                    </div>
                  )}
                </div>

                {/* Subtotal & Breakdown Lines */}
                <div className="py-5 border-b border-gray-200 space-y-2.5 text-sm">
                  {/* Total MRP */}
                  {totals.totalMRP > cartTotal && (
                    <div className="flex justify-between text-gray-500">
                      <span>{t("Total MRP")}</span>
                      <span>{currency}{formatPrice(totals.totalMRP)}</span>
                    </div>
                  )}

                  {/* MRP Discount */}
                  {totals.totalDiscount > 0 && (
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span>{t("Bag Discount")}</span>
                      <span>-{currency}{formatPrice(totals.totalDiscount)}</span>
                    </div>
                  )}

                  {/* Subtotal */}
                  <div className="flex justify-between text-gray-700 font-medium">
                    <span>{t("Subtotal")}</span>
                    <span>{currency}{formatPrice(cartTotal)}</span>
                  </div>

                  {/* Fast Shipping Toggle */}
                  <div
                    className={`flex items-center justify-between p-3 rounded-xl border-2 cursor-pointer transition-all duration-200 ${
                      isFastShipping
                        ? "border-[#6D3D2E] bg-[#6D3D2E]/5"
                        : "border-gray-200 bg-gray-50 hover:border-gray-300"
                    }`}
                    onClick={() => setIsFastShipping(!isFastShipping)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === "Enter" && setIsFastShipping(!isFastShipping)}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-lg">⚡</span>
                      <div>
                        <p className={`text-xs font-bold ${ isFastShipping ? "text-[#6D3D2E]" : "text-gray-700"}`}>
                          {t("Fast Shipping")}
                        </p>
                        <p className="text-[10px] text-gray-400 font-normal">
                          {t("Priority dispatch — 2x standard cost")}
                        </p>
                      </div>
                    </div>
                    <div className={`w-10 h-5 rounded-full relative transition-colors duration-200 ${ isFastShipping ? "bg-[#6D3D2E]" : "bg-gray-300"}`}>
                      <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-transform duration-200 ${ isFastShipping ? "translate-x-5" : "translate-x-0.5"}`} />
                    </div>
                  </div>

                  {/* Shipping */}
                  <div className="flex justify-between text-gray-700 font-medium">
                    <span>{t("Shipping")}</span>
                    {shippingCost === null || !isShippingCalculated ? (
                      <span className="text-xs text-amber-800 bg-amber-50 border border-amber-200/60 px-2 py-0.5 rounded font-normal">
                        {t("Shipping cost vary as per the distance & weight")}
                      </span>
                    ) : shippingCost === 0 ? (
                      <span className="text-emerald-700 font-bold uppercase text-xs">
                        {t("FREE")}
                      </span>
                    ) : (
                      <div className="text-right">
                        <span>{currency}{formatPrice(shippingCost)}</span>
                        <p className="text-[10px] text-gray-400 font-normal">
                          {isFastShipping
                            ? t("Fast Delivery ⚡")
                            : isDelhiLocation({ state: watch("state"), city: watch("city"), zipCode: watchZipCode })
                              ? t("Delhi Delivery")
                              : t("Standard Delivery")}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Coupon Discount */}
                  {discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700 font-bold">
                      <span>{t("Coupon Discount")}</span>
                      <span>-{currency}{formatPrice(discountAmount)}</span>
                    </div>
                  )}

                  {/* GST Taxes */}
                  {taxSummary?.inclusiveTax > 0 && (
                    <div className="flex justify-between text-xs text-gray-500">
                      <span>{t("GST (included in prices)")}</span>
                      <span>{currency}{formatPrice(taxSummary.inclusiveTax)}</span>
                    </div>
                  )}
                  {taxSummary?.exclusiveTax > 0 && (
                    <div className="flex justify-between text-xs text-gray-500">
                      <span>{t("GST (added)")}</span>
                      <span>{currency}{formatPrice(taxSummary.exclusiveTax)}</span>
                    </div>
                  )}
                </div>

                {/* Total */}
                <div className="pt-5 flex items-baseline justify-between">
                  <div>
                    <span className="text-base font-bold text-gray-900 block">{t("Total")}</span>
                    <span className="text-xs text-gray-500">
                      {shippingCost === null || !isShippingCalculated
                        ? t("Excludes shipping (calculated at address)")
                        : t("Including taxes & shipping")}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-semibold text-gray-500 mr-1.5 uppercase">INR</span>
                    <span className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
                      {currency}{formatPrice(total)}
                    </span>
                  </div>
                </div>

              </div>
            </div>

          </div>

        </div>
      </div>

      {/* Email OTP Verification Modal during Checkout */}
      <CheckoutEmailOtpModal
        isOpen={isOtpModalOpen}
        onClose={() => setIsOtpModalOpen(false)}
        email={watchEmail || ""}
        onSuccess={handleOtpSuccess}
        onChangeEmail={() => {
          setIsOtpModalOpen(false);
          setTimeout(() => {
            const el = document.getElementById("email");
            if (el) {
              el.focus();
              el.select();
            }
          }, 100);
        }}
        dispatch={dispatch}
      />

      {/* Payment Cancelled / Not Completed Popup Modal */}
      {paymentModal.open && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-status-modal-title"
        >
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-gray-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-6 sm:p-7 text-center">
              <div
                className={`w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center ${
                  paymentModal.type === "pending"
                    ? "bg-amber-50 text-amber-600 border border-amber-200"
                    : "bg-rose-50 text-rose-600 border border-rose-200"
                }`}
              >
                {paymentModal.type === "pending" ? (
                  <IoAlertCircleOutline size={36} />
                ) : (
                  <IoCloseCircleOutline size={36} />
                )}
              </div>

              <span
                className={`inline-block px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider mb-3 ${
                  paymentModal.type === "pending"
                    ? "bg-amber-100 text-amber-800"
                    : "bg-rose-100 text-rose-800"
                }`}
              >
                {paymentModal.type === "pending"
                  ? t("Payment Not Completed")
                  : t("Payment Cancelled")}
              </span>

              <h3
                id="payment-status-modal-title"
                className="text-xl font-bold text-gray-900 mb-2"
              >
                {paymentModal.type === "pending"
                  ? t("Your Payment Was Not Completed")
                  : t("Your Payment Was Cancelled")}
              </h3>

              <p className="text-sm text-gray-600 leading-relaxed mb-4">
                {paymentModal.type === "pending"
                  ? t("We did not receive payment confirmation from PhonePe. No order was placed and no invoice was generated. Your cart items and delivery details are still saved below.")
                  : t("Your payment was cancelled before completion. No order was confirmed and no invoice was generated. Your cart items and details are saved below so you can try again.")}
              </p>

              {paymentModal.statusNote && (
                <div className="mb-4 p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-700">
                  {paymentModal.statusNote}
                </div>
              )}

              <div className="flex flex-col gap-2.5 mt-2">
                {paymentModal.type === "pending" && paymentModal.txId && (
                  <button
                    type="button"
                    disabled={paymentModal.checking}
                    onClick={handleRecheckPendingPayment}
                    className="w-full h-11 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                  >
                    <FiRefreshCw className={paymentModal.checking ? "animate-spin" : ""} />
                    <span>
                      {paymentModal.checking
                        ? t("Checking Status...")
                        : t("Already Paid? Check Payment Status")}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleClosePaymentModal}
                  className="w-full h-12 rounded-xl bg-[#6D3D2E] hover:bg-[#4A291E] text-white text-sm font-bold shadow-sm transition-colors"
                >
                  {t("Try Payment Again")}
                </button>

                <Link
                  href="/"
                  className="w-full h-11 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-semibold flex items-center justify-center transition-colors"
                >
                  {t("Back to Home")}
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
};

export default dynamic(() => Promise.resolve(Checkout), { ssr: false });
