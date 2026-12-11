import Cookies from "js-cookie";
import dayjs from "dayjs";
import { useRouter } from "next/router";
import { useContext, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useCart } from "react-use-cart";
import useRazorpay from "react-razorpay";
import { useQuery } from "@tanstack/react-query";

//internal import
import { getUserSession } from "@lib/auth";
import { UserContext } from "@context/UserContext";
import { SidebarContext } from "@context/SidebarContext";
import OrderServices from "@services/OrderServices";
import CouponServices from "@services/CouponServices";
import { notifyError, notifySuccess } from "@utils/toast";
import CustomerServices from "@services/CustomerServices";
import { isProfileComplete, getDisplayEmail } from "@utils/profileAuth";
import NotificationServices from "@services/NotificationServices";
import ShiprocketServices from "@services/ShiprocketServices";
import ProductServices from "@services/ProductServices";
import useCartDB from "@hooks/useCartDB";
import { normalizeCartItemPricing } from "@utils/invoicePricing";
import { calculateShipping, isDelhiLocation, hasAddressInfo, cleanIndianMobile } from "@utils/shippingRules";

const useCheckoutSubmit = (storeSetting) => {
  const { dispatch } = useContext(UserContext);
  const { toggleCartDrawer } = useContext(SidebarContext);

  const [orderType, setOrderType] = useState("DIRECT");
  const [error, setError] = useState("");
  const [total, setTotal] = useState("");
  const [couponInfo, setCouponInfo] = useState({});
  const [minimumAmount, setMinimumAmount] = useState(0);
  const [showCard, setShowCard] = useState(false);
  const [shippingCost, setShippingCost] = useState(null);
  const [isShippingCalculated, setIsShippingCalculated] = useState(false);
  const [isFastShipping, setIsFastShipping] = useState(false);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [discountPercentage, setDiscountPercentage] = useState(0);
  const [taxSummary, setTaxSummary] = useState({
    inclusiveTax: 0,
    exclusiveTax: 0,
    totalTax: 0,
  });
  const [isCheckoutSubmit, setIsCheckoutSubmit] = useState(false);
  const [isCouponApplied, setIsCouponApplied] = useState(false);
  const [useExistingAddress, setUseExistingAddress] = useState(false);
  const [isCouponAvailable, setIsCouponAvailable] = useState(false);
  const [availableCoupons, setAvailableCoupons] = useState([]);
  const [selectedCouponCode, setSelectedCouponCode] = useState("");
  const [phonePeModalData, setPhonePeModalData] = useState(null);

  const router = useRouter();
  const couponRef = useRef("");
  const isRemovingCouponRef = useRef(false);
  const hasInitializedEmailRef = useRef(false);
  const [Razorpay] = useRazorpay();
  const { isEmpty, emptyCart, items, cartTotal, removeItem } = useCart();
  const { clearCartWithDB } = useCartDB();

  const userInfo = getUserSession();

  const { data, isLoading } = useQuery({
    queryKey: ["shippingAddress", { id: userInfo?.id }],
    queryFn: async () =>
      await CustomerServices.getShippingAddress({
        userId: userInfo?.id,
      }),
    select: (data) => data?.shippingAddress,
    enabled: !!userInfo?.id,
  });

  const hasShippingAddress =
    !isLoading && data && Object.keys(data)?.length > 0;

  const { data: storeProducts } = useQuery({
    queryKey: ["storeProductsForShipping"],
    queryFn: async () => await ProductServices.getShowingProducts(),
    staleTime: 60 * 1000,
  });

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    getValues,
    formState: { errors },
  } = useForm();

  const watchState = watch("state");
  const watchCity = watch("city");
  const watchZipCode = watch("zipCode");
  const watchAddress = watch("address");

  const watchFinalCustomerState = watch("finalCustomerState");
  const watchFinalCustomerCity = watch("finalCustomerCity");
  const watchFinalCustomerZipCode = watch("finalCustomerZipCode");
  const watchFinalCustomerAddress = watch("finalCustomerAddress");

  useEffect(() => {
    if (Cookies.get("couponInfo")) {
      try {
        const coupon = JSON.parse(Cookies.get("couponInfo"));
        setCouponInfo(coupon);
        setDiscountPercentage(coupon.discountType);
        setMinimumAmount(coupon.minimumAmount);
      } catch (e) {}
    }
    const displayEmail = getDisplayEmail(userInfo);
    if (displayEmail && !hasInitializedEmailRef.current) {
      const currentEmail = getValues("email");
      if (!currentEmail) {
        setValue("email", displayEmail);
      }
      hasInitializedEmailRef.current = true;
    }
  }, [setValue, userInfo, getValues]);


  //remove coupon if total value less then minimum amount of coupon
  useEffect(() => {
    // Skip if coupon is already removed (no minimum amount or no active discount)
    if (minimumAmount === 0) {
      isRemovingCouponRef.current = false;
      return;
    }

    // Skip if we're already in the process of removing the coupon
    if (isRemovingCouponRef.current) {
      return;
    }

    // Check if coupon should be removed
    const shouldRemoveCoupon = minimumAmount > 0 && (minimumAmount - discountAmount > total || isEmpty);
    const hasActiveCoupon = discountPercentage !== 0 &&
      (typeof discountPercentage === 'object' ? Object.keys(discountPercentage).length > 0 : true);

    if (shouldRemoveCoupon && hasActiveCoupon) {
      isRemovingCouponRef.current = true;
      setDiscountPercentage(0);
      Cookies.remove("couponInfo");
      setCouponInfo({});
      setMinimumAmount(0);
    }
  }, [minimumAmount, total, discountAmount, isEmpty, discountPercentage]);

  // Load list of coupons applicable for current cart total
  useEffect(() => {
    const loadCoupons = async () => {
      try {
        const coupons = await CouponServices.getShowingCoupons();
        const applicable = (coupons || []).filter((coupon) => {
          const min = Number(coupon.minimumAmount || 0);
          const notExpired = coupon.endTime ? !dayjs().isAfter(dayjs(coupon.endTime)) : true;
          return notExpired;
        });
        setAvailableCoupons(applicable);

        // Reset selection if current coupon is no longer applicable
        if (
          selectedCouponCode &&
          !applicable.find((c) => c.couponCode === selectedCouponCode)
        ) {
          setSelectedCouponCode("");
        }
      } catch (err) {
        console.error("Error loading coupons", err);
      }
    };

    if (!isEmpty) {
      loadCoupons();
    } else {
      setAvailableCoupons([]);
      setSelectedCouponCode("");
    }
  }, [cartTotal, isEmpty, selectedCouponCode]);

  //calculate total and discount value
  useEffect(() => {
    if (!items || items.length === 0) {
      setTaxSummary({ inclusiveTax: 0, exclusiveTax: 0, totalTax: 0 });
      setDiscountAmount(0);
      setTotal(0);
      return;
    }

    const discountProductTotal = items?.reduce(
      (preValue, currentValue) => preValue + currentValue.itemTotal,
      0
    );

    const nextTaxSummary = items?.reduce(
      (acc, item) => {
        const rate = Number(item?.taxRate ?? 0);
        const price = Number(item?.price ?? 0);
        if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(price)) {
          return acc;
        }
        const quantity = Number(item?.quantity ?? 1);
        if (item?.isPriceInclusive) {
          const basePrice = price / (1 + rate / 100);
          const taxAmount = (price - basePrice) * quantity;
          acc.inclusiveTax += taxAmount;
        } else {
          const taxAmount = price * (rate / 100) * quantity;
          acc.exclusiveTax += taxAmount;
        }
        return acc;
      },
      { inclusiveTax: 0, exclusiveTax: 0 }
    );
    nextTaxSummary.totalTax =
      nextTaxSummary.inclusiveTax + nextTaxSummary.exclusiveTax;

    setTaxSummary((prev) => {
      if (
        prev &&
        prev.inclusiveTax === nextTaxSummary.inclusiveTax &&
        prev.exclusiveTax === nextTaxSummary.exclusiveTax &&
        prev.totalTax === nextTaxSummary.totalTax
      ) {
        return prev;
      }
      return nextTaxSummary;
    });

    const totalQuantity = items?.reduce(
      (sum, item) => sum + (Number(item.quantity) || 1),
      0
    ) || 0;

    const isReseller = orderType === "RESELLER";
    const destination = isReseller
      ? {
          state: watchFinalCustomerState,
          city: watchFinalCustomerCity,
          zipCode: watchFinalCustomerZipCode,
          address: watchFinalCustomerAddress,
        }
      : {
          state: watchState,
          city: watchCity,
          zipCode: watchZipCode,
          address: watchAddress,
        };

    const baseShipping = calculateShipping(totalQuantity, destination, true);
    const calculatedShipping = baseShipping !== null
      ? (isFastShipping ? baseShipping * 2 : baseShipping)
      : null;

    setShippingCost((prev) => (prev === calculatedShipping ? prev : calculatedShipping));
    setIsShippingCalculated((prev) => (prev === (calculatedShipping !== null) ? prev : (calculatedShipping !== null)));

    const effectiveShipping = calculatedShipping !== null ? calculatedShipping : 0;

    let calculatedDiscountAmount = 0;
    if (discountPercentage && typeof discountPercentage === 'object' && discountPercentage.type) {
      calculatedDiscountAmount =
        discountPercentage.type === "fixed"
          ? discountPercentage.value
          : discountProductTotal * (discountPercentage.value / 100);
    }

    const discountAmountTotal = Math.max(0, calculatedDiscountAmount || 0);
    setDiscountAmount((prev) => (prev === discountAmountTotal ? prev : discountAmountTotal));

    const subTotal = parseFloat(
      cartTotal + effectiveShipping + nextTaxSummary.exclusiveTax
    ).toFixed(2);
    const totalValue = Math.max(0, Number(subTotal) - discountAmountTotal);

    setTotal((prev) => (prev === totalValue ? prev : totalValue));

  }, [
    items,
    cartTotal,
    discountPercentage,
    orderType,
    isFastShipping,
    watchState,
    watchCity,
    watchZipCode,
    watchAddress,
    watchFinalCustomerState,
    watchFinalCustomerCity,
    watchFinalCustomerZipCode,
    watchFinalCustomerAddress,
  ]);

  const submitHandler = async (data) => {
    try {
      // Keep the old checkout flow: take details on checkout itself
      // and (if needed) complete the customer profile in the background.
      if (userInfo?.token && !isProfileComplete(userInfo)) {
        try {
          const profilePayload = {
            name:
              `${data.firstName || ""} ${data.lastName || ""}`.trim() ||
              userInfo?.name,
            phone: data.contact,
            address: data.address2 ? `${data.address}, ${data.address2}` : data.address,
            city: data.city,
            state: data.state,
            country: data.country,
            zipCode: data.zipCode,
          };

          await CustomerServices.completeProfile(profilePayload);
        } catch (err) {
          // If profile completion fails, block placing order and show message
          notifyError(
            err?.response?.data?.message ||
            err?.message ||
            "Please check your delivery details and try again."
          );
          setIsCheckoutSubmit(false);
          return;
        }
      }

      // Validate payment method is selected
      if (!data.paymentMethod) {
        notifyError("Please select a payment method.");
        setIsCheckoutSubmit(false);
        return;
      }

      if (!data.email || !String(data.email).trim()) {
        notifyError("Please enter your email address to receive delivery tracking updates.");
        setIsCheckoutSubmit(false);
        return;
      }
      if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(String(data.email).trim())) {
        notifyError("Please enter a valid email address.");
        setIsCheckoutSubmit(false);
        return;
      }

      dispatch({ type: "SAVE_SHIPPING_ADDRESS", payload: data });
      Cookies.set("shippingAddress", JSON.stringify(data));
      setIsCheckoutSubmit(true);
      setError("");

      const combinedUserAddress = [data.address, data.address2]
        .map((s) => String(s || "").trim())
        .filter(Boolean)
        .join(", ");

      const userDetails = {
        name: `${data.firstName || ""} ${data.lastName || ""}`.trim() || userInfo?.name || "A customer",
        contact: cleanIndianMobile(data.contact) || data.contact,
        email: data.email ? String(data.email).trim() : "",
        address: combinedUserAddress || data.address || "",
        address2: data.address2 || "",
        country: data.country || "India",
        city: data.city,
        state: data.state || "",
        zipCode: data.zipCode,
      };

      // 1. Pre-check stock before any payment processing
      try {
        const stockCheckResponse = await OrderServices.createOrderByRazorPay({
          amount: "0", // Dummy amount for stock check only
          cart: items,
          checkOnly: true, // Flag to tell backend only to check stock
        });
      } catch (error) {
        const errorData = error?.response?.data;
        if (errorData?.outOfStockItems) {
          errorData.outOfStockItems.forEach((item) => {
            removeItem(item.id || item._id);
            notifyError(`${item.title} is out of stock and removed from cart.`);
          });
          setIsCheckoutSubmit(false);
          toggleCartDrawer();
          return;
        }
        // If it's a real 404 or other error, we might want to handle it, 
        // but for now, we proceed if it's not a stock error
      }

      const isReseller = orderType === "RESELLER";

      if (isReseller) {
        if (!data.finalCustomerName || !String(data.finalCustomerName).trim()) {
          notifyError("Please enter final customer's full name.");
          setIsCheckoutSubmit(false);
          return;
        }
        if (!data.finalCustomerContact || !String(data.finalCustomerContact).trim()) {
          notifyError("Please enter final customer's mobile number.");
          setIsCheckoutSubmit(false);
          return;
        }
        if (!data.finalCustomerAddress || !String(data.finalCustomerAddress).trim()) {
          notifyError("Please enter final customer's delivery address.");
          setIsCheckoutSubmit(false);
          return;
        }
        if (!data.finalCustomerCity || !String(data.finalCustomerCity).trim()) {
          notifyError("Please enter final customer's city.");
          setIsCheckoutSubmit(false);
          return;
        }
        if (!data.finalCustomerState || !String(data.finalCustomerState).trim()) {
          notifyError("Please select final customer's state.");
          setIsCheckoutSubmit(false);
          return;
        }
        if (!data.finalCustomerZipCode || !String(data.finalCustomerZipCode).trim()) {
          notifyError("Please enter final customer's pincode.");
          setIsCheckoutSubmit(false);
          return;
        }
      }

      const totalQuantity = items?.reduce(
        (sum, item) => sum + (Number(item.quantity) || 1),
        0
      ) || 0;

      const shippingDestination = isReseller
        ? {
            address: data.finalCustomerAddress,
            city: data.finalCustomerCity,
            state: data.finalCustomerState,
            zipCode: data.finalCustomerZipCode,
          }
        : data;

      const finalShippingCost =
        shippingCost !== null
          ? shippingCost
          : (calculateShipping(totalQuantity, shippingDestination, false) ?? 80);

      const finalTotal = Math.max(
        0,
        parseFloat(cartTotal + finalShippingCost + (taxSummary?.exclusiveTax || 0) - discountAmount).toFixed(2)
      );

      const resellerDetails = isReseller
        ? {
            name: `${data.firstName || ""} ${data.lastName || ""}`.trim() || userInfo?.name || "Reseller",
            contact: cleanIndianMobile(data.contact) || data.contact || userInfo?.phone || "",
            email: data.email ? String(data.email).trim() : "",
            address: data.address2 ? `${data.address}, ${data.address2}` : (data.address || ""),
            city: data.city || "",
            state: data.state || "",
            country: data.country || "India",
            zipCode: data.zipCode || "",
          }
        : {};

      const combinedFinalCustomerAddress = [
        data.finalCustomerAddress,
        data.finalCustomerAddress2,
      ]
        .map((s) => String(s || "").trim())
        .filter(Boolean)
        .join(", ");

      const finalCustomerDetails = isReseller
        ? {
            name: String(data.finalCustomerName || "").trim(),
            contact: cleanIndianMobile(data.finalCustomerContact) || String(data.finalCustomerContact || "").trim(),
            email: String(data.finalCustomerEmail || "").trim(),
            address: combinedFinalCustomerAddress || String(data.finalCustomerAddress || "").trim(),
            address2: String(data.finalCustomerAddress2 || "").trim(),
            city: String(data.finalCustomerCity || "").trim(),
            state: String(data.finalCustomerState || "").trim(),
            country: "India",
            zipCode: String(data.finalCustomerZipCode || "").trim(),
          }
        : {};


      let orderInfo = {
        orderType: isReseller ? "RESELLER" : "DIRECT",
        reseller_info: resellerDetails,
        final_customer_info: finalCustomerDetails,
        user_info: userDetails,
        shippingOption: isFastShipping ? "FAST" : "STANDARD",
        paymentMethod: data.paymentMethod,
        status: "Pending",
        cart: items.map((item) => normalizeCartItemPricing(item)),
        subTotal: cartTotal,
        shippingCost: finalShippingCost,
        discount: discountAmount,
        coupon: couponInfo?.couponCode ? {
          couponCode: couponInfo.couponCode,
          discountAmount: discountAmount,
        } : null,
        taxSummary,
        total: Number(finalTotal),
      };

      if (userInfo?.id) {
        await CustomerServices.addShippingAddress({
          userId: userInfo?.id,
          shippingAddressData: {
            ...userDetails,
          },
        });
      }

      const isDigitalOff =
        storeSetting?.digital_payment_status === false ||
        storeSetting?.phonepe_status === false;

      // Handle payment based on method
      switch (data.paymentMethod) {
        case "PhonePe":
          if (isDigitalOff) {
            notifyError("Online payment is currently disabled.");
            setIsCheckoutSubmit(false);
            return;
          }
          await handlePaymentWithPhonePe(orderInfo);
          break;
        case "RazorPay":
          notifyError("Razorpay is not supported. Please pay online via PhonePe.");
          setIsCheckoutSubmit(false);
          return;
        case "Cash":
        case "COD":
          notifyError("Cash on Delivery (COD) is disabled. Please pay securely online via PhonePe.");
          setIsCheckoutSubmit(false);
          return;
        default:
          await handlePaymentWithPhonePe(orderInfo);
          break;
      }
    } catch (error) {
      console.error("Checkout submit error:", error);
      const errorData = error?.response?.data;
      console.log("Error Data from Server (Submit):", errorData);

      if (errorData?.outOfStockItems) {
        errorData.outOfStockItems.forEach((item) => {
          removeItem(item.id || item._id);
          notifyError(`${item.title} is out of stock and removed from cart.`);
        });
        setIsCheckoutSubmit(false);
        toggleCartDrawer();
        return;
      }
      notifyError(errorData?.message || error?.message || "An error occurred. Please try again.");
      setIsCheckoutSubmit(false);
    }
  };

  // console.log("globalSetting", globalSetting?.email_to_customer);

  const handleOrderSuccess = async (orderResponse, orderInfo) => {
    try {
      const notificationInfo = {
        orderId: orderResponse?._id,
        message: `${orderResponse?.user_info?.name || "A customer"
          } placed an order of ${parseFloat(orderResponse?.total || 0).toFixed(2)}!`,
        image: isUsableImageUrl(globalSetting?.logo)
          ? globalSetting.logo.trim()
          : "/manchandalogo.png",
      };

      const updatedData = {
        ...orderResponse,
        date: showDateFormat(orderResponse.createdAt),
        company_info: {
          currency: currency,
          vat_number: globalSetting?.vat_number,
          company: globalSetting?.company_name,
          address: globalSetting?.address,
          phone: globalSetting?.contact,
          email: globalSetting?.email,
          website: globalSetting?.website,
          from_email: globalSetting?.from_email,
        },
      };

      // Order confirmation + invoice PDF is sent automatically by the backend.

      // Trigger Shiprocket order asynchronously
      syncOrderWithShiprocket(orderResponse);

      // Add notification
      await NotificationServices.addNotification(notificationInfo);

      // Proceed with order success
      if (typeof window !== "undefined") {
        sessionStorage.setItem("lastOrder", JSON.stringify(orderResponse));
      }
      router.push("/order-success");
      notifySuccess(
        "Your Order Confirmed! The invoice will be emailed to you shortly."
      );
      Cookies.remove("couponInfo");
      // Clear local cart AND DB cart
      await clearCartWithDB();
      setIsCheckoutSubmit(false);
    } catch (err) {
      console.error("Order success handling error:", err.message);
      throw new Error(err.message);
    }
  };

  const buildShiprocketPayload = (orderResponse) => {
    if (!orderResponse?.user_info || !orderResponse?.cart?.length) return null;

    const isResellerOrder = orderResponse?.orderType === "RESELLER";
    const recipient = isResellerOrder && orderResponse?.final_customer_info?.name
      ? orderResponse.final_customer_info
      : orderResponse.user_info;

    const {
      name = "",
      email,
      contact,
      address,
      address2,
      city,
      state,
      country,
      zipCode,
      isdCode,
      alternatePhone,
    } = recipient;

    const [firstName = "", ...restName] = name.trim().split(" ");
    const lastName = restName.join(" ");

    const orderItems = orderResponse.cart.map((item, index) => ({
      name: item.title || item.name || `Item-${index + 1}`,
      sku: item.sku || item.id || item._id || `SKU-${index + 1}`,
      units: item.quantity || 1,
      selling_price: (item.price || item.unit_price || 0).toString(),
      discount: item.discount || "",
      tax: item.tax || "",
      hsn: item.hsn || "",
    }));

    const totalWeight =
      orderResponse.cart.reduce(
        (weight, item) => weight + (Number(item.weight) || 0),
        0
      ) || 0.5;

    return {
      orderId: orderResponse._id,
      order_id: orderResponse.invoice || orderResponse._id || "",
      order_date: dayjs(orderResponse.createdAt).format("YYYY-MM-DD"),
      pickup_location: "home",
      comment: orderResponse.comment || "",
      reseller_name: isResellerOrder ? (orderResponse.reseller_info?.name || orderResponse.user_info?.name || "") : (orderResponse.reseller_name || ""),
      company_name: isResellerOrder ? (orderResponse.reseller_info?.name || "") : (orderResponse.company_name || globalSetting?.company_name || ""),
      billing_customer_name: firstName || name,
      billing_last_name: lastName,
      billing_address: address,
      billing_address_2: address2 || "",
      billing_isd_code: isdCode || "",
      billing_city: city,
      billing_pincode: zipCode || "000000",
      billing_state: state || city,
      billing_country: country || "India",
      billing_email: email || orderResponse.user_info?.email || process.env.NEXT_PUBLIC_STORE_EMAIL || "orders@manchandafabric.in",
      billing_phone: contact,
      billing_alternate_phone: alternatePhone || "",
      shipping_is_billing: true,
      shipping_customer_name: firstName || name,
      shipping_last_name: lastName,
      shipping_address: address,
      shipping_address_2: address2 || "",
      shipping_city: city,
      shipping_pincode: zipCode || "000000",
      shipping_country: country || "India",
      shipping_state: state || city,
      shipping_email: email || orderResponse.user_info?.email || process.env.NEXT_PUBLIC_STORE_EMAIL || "orders@manchandafabric.in",
      shipping_phone: contact,
      order_items: orderItems,
      payment_method: orderResponse.paymentMethod === "Cash" ? "COD" : "Prepaid",
      shipping_charges: Number(orderResponse.shippingCost || 0),
      giftwrap_charges: orderResponse.giftwrap_charges || "",
      transaction_charges: orderResponse.transaction_charges || "",
      total_discount:
        Number(orderResponse.discount || 0) ||
        Number(orderResponse.total_discount || 0),
      sub_total: Number(orderResponse.subTotal || orderResponse.total || 0),
      length: orderResponse.package?.length || 10,
      breadth: orderResponse.package?.breadth || 10,
      height: orderResponse.package?.height || 2,
      weight: orderResponse.package?.weight || totalWeight,
      ewaybill_no: orderResponse.ewaybill_no || "",
      customer_gstin: orderResponse.customer_gstin || "",
      invoice_number: orderResponse.invoice || "",
      order_type: isResellerOrder ? "RESELLER" : "DIRECT",
    };
  };

  const syncOrderWithShiprocket = async (orderResponse) => {
    try {
      const payload = buildShiprocketPayload(orderResponse);
      if (!payload) return;
      await ShiprocketServices.createOrder(payload);
    } catch (err) {
      console.error("Shiprocket order sync failed:", err.message);
    }
  };

  //handle cash payment
  const handleCashPayment = async (orderInfo) => {
    const orderResponse = await OrderServices.addOrder(orderInfo);
    await handleOrderSuccess(orderResponse, orderInfo);
  };

  //handle phonepe payment
  const handlePaymentWithPhonePe = async (orderInfo) => {
    try {
      setIsCheckoutSubmit(true);
      const res = await OrderServices.createPhonePePayment(orderInfo);

      if (res?.success && res?.url) {
        if (typeof window !== "undefined") {
          try {
            const currentDraft = getValues ? getValues() : {};
            sessionStorage.setItem(
              "checkout_form_draft",
              JSON.stringify({
                ...currentDraft,
                orderType,
              })
            );
            sessionStorage.setItem("checkout_pending_order_id", res.orderId || "");
            sessionStorage.setItem("checkout_pending_tx_id", res.merchantTransactionId || "");
            sessionStorage.setItem("lastOrder", JSON.stringify(orderInfo));
          } catch (e) {
            console.warn("Could not save pending order session:", e);
          }
          window.location.href = res.url;
          return;
        }
      } else {
        notifyError(res?.message || "Failed to generate PhonePe payment URL.");
        setIsCheckoutSubmit(false);
      }
    } catch (err) {
      console.error("PhonePe payment initiation error:", err);
      notifyError(
        err?.response?.data?.message ||
          err?.message ||
          "PhonePe payment initiation failed."
      );
      setIsCheckoutSubmit(false);
    }
  };

  //handle razorpay payment
  const handlePaymentWithRazorpay = async (orderInfo) => {
    try {
      // Validate storeSetting and Razorpay configuration
      if (!storeSetting) {
        notifyError("Store settings not loaded. Please refresh the page.");
        setIsCheckoutSubmit(false);
        return;
      }

      if (!storeSetting?.razorpay_status) {
        notifyError("Razorpay payment gateway is not enabled.");
        setIsCheckoutSubmit(false);
        return;
      }

      if (!storeSetting?.razorpay_id) {
        notifyError("Razorpay is not configured. Please contact administrator.");
        setIsCheckoutSubmit(false);
        return;
      }

      // Create Razorpay order
      const amountToSend = Math.round(orderInfo.total);
      if (isNaN(amountToSend) || amountToSend <= 0) {
        notifyError("Invalid order total. Please check your cart.");
        setIsCheckoutSubmit(false);
        return;
      }

      const razorpayOrderResponse = await OrderServices.createOrderByRazorPay({
        amount: amountToSend.toString(),
        cart: orderInfo.cart,
      });

      if (!razorpayOrderResponse || !razorpayOrderResponse.id) {
        notifyError("Failed to create payment order. Please try again.");
        setIsCheckoutSubmit(false);
        return;
      }

      const { amount, id, currency } = razorpayOrderResponse;

      // Validate Razorpay SDK
      if (!Razorpay || typeof Razorpay !== "function") {
        notifyError("Razorpay SDK is not loaded. Please refresh the page.");
        setIsCheckoutSubmit(false);
        return;
      }

      const options = {
        key: storeSetting.razorpay_id,
        amount: amount,
        currency: currency || "INR",
        order_id: id,
        name: "Manchanda Fabrics",
        description: "Order Payment",
        image: "/logo/manchandalogo.png",
        prefill: {
          name: orderInfo?.user_info?.name || "",
          email: orderInfo?.user_info?.email || "",
          contact: orderInfo?.user_info?.contact || "",
        },
        theme: {
          color: "#8B5E4B",
        },
        handler: async (response) => {
          try {
            if (!response || !response.razorpay_payment_id) {
              notifyError("Payment failed. Please try again.");
              setIsCheckoutSubmit(false);
              return;
            }

            const razorpayDetails = {
              amount: orderInfo.total,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpayOrderId: response.razorpay_order_id,
              razorpaySignature: response.razorpay_signature,
            };

            // Set order status to "Order Placed" representing Paid status
            const orderData = {
              ...orderInfo,
              status: "Order Placed",
              razorpay: razorpayDetails
            };
            const orderResponse = await OrderServices.addRazorpayOrder(orderData);
            await handleOrderSuccess(orderResponse, orderInfo);
          } catch (err) {
            console.error("Razorpay order save error:", err);
            const errorData = err?.response?.data;
            console.log("Error Data from Server (Save Order):", errorData);

            if (errorData?.outOfStockItems) {
              errorData.outOfStockItems.forEach((item) => {
                removeItem(item.id || item._id);
                notifyError(`${item.title} is out of stock and removed from cart.`);
              });
              setIsCheckoutSubmit(false);
              toggleCartDrawer();
              return;
            }
            notifyError("Payment failed. Please try again.");
            setIsCheckoutSubmit(false);
          }
        },
        modal: {
          ondismiss: () => {
            notifyError("Payment failed. Please try again.");
            setIsCheckoutSubmit(false);
          },
        },
      };

      try {
        const rzpay = new Razorpay(options);
        rzpay.open();
      } catch (openErr) {
        console.error("Error opening Razorpay:", openErr);
        notifyError(
          openErr?.message || "Error in opening checkout. Please try again."
        );
        setIsCheckoutSubmit(false);
      }
    } catch (err) {
      console.error("Razorpay payment error:", err);
      const errorData = err?.response?.data;
      console.log("Error Data from Server:", errorData);

      if (errorData?.outOfStockItems) {
        errorData.outOfStockItems.forEach((item) => {
          removeItem(item.id || item._id);
          notifyError(`${item.title} is out of stock and removed from cart.`);
        });
        setIsCheckoutSubmit(false);
        toggleCartDrawer();
        return;
      }

      const errorMessage = errorData?.message || err?.message || "Failed to process payment. Please try again.";
      notifyError(errorMessage);
      setIsCheckoutSubmit(false);
    }
  };

  const handleShippingCost = (value) => {
    // console.log("handleShippingCost", value);
    setShippingCost(Number(value));
  };

  //handle default shipping address
  const handleDefaultShippingAddress = (value) => {
    // console.log("handle default shipping", value);
    setUseExistingAddress(value);
    if (value) {
      const address = data || {};
      const nameParts = address?.name ? String(address.name).split(" ") : [];
      const firstName = nameParts.length > 0 ? nameParts[0] : "";
      const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";

      setValue("firstName", firstName);
      setValue("lastName", lastName);

      setValue("address", address.address);
      setValue("contact", address.contact);
      // setValue("email", address.email);
      setValue("city", address.city);
      setValue("country", address.country);
      setValue("zipCode", address.zipCode);
    } else {
      setValue("firstName");
      setValue("lastName");
      setValue("address");
      setValue("contact");
      // setValue("email");
      setValue("city");
      setValue("country");
      setValue("zipCode");
    }
  };
  const handleCouponCode = async (e) => {
    e.preventDefault();

    const code =
      selectedCouponCode || (couponRef.current && couponRef.current.value);

    if (!code) {
      notifyError("Please select or input a Coupon Code!");
      return;
    }
    setIsCouponAvailable(true);

    try {
      const coupons = await CouponServices.getShowingCoupons();
      const result = coupons.filter(
        (coupon) => coupon.couponCode === code
      );
      setIsCouponAvailable(false);

      if (result.length < 1) {
        notifyError("Please Input a Valid Coupon!");
        return;
      }

      if (dayjs().isAfter(dayjs(result[0]?.endTime))) {
        notifyError("This coupon is not valid!");
        return;
      }

      if (total < result[0]?.minimumAmount) {
        notifyError(
          `Minimum ${result[0].minimumAmount} ${currency} required for Apply this coupon!`
        );
        return;
      } else {
        notifySuccess(
          `Your Coupon ${result[0].couponCode} is Applied on ${result[0].productType}!`
        );
        isRemovingCouponRef.current = false; // Reset flag when applying new coupon
        setIsCouponApplied(true);
        setMinimumAmount(result[0]?.minimumAmount);
        setDiscountPercentage(result[0].discountType);
        setCouponInfo(result[0]); // <-- ADD THIS LINE
        dispatch({ type: "SAVE_COUPON", payload: result[0] });
        Cookies.set("couponInfo", JSON.stringify(result[0]));
      }
    } catch (error) {
      return notifyError(error.message);
    }
  };

  const handleRemoveCoupon = () => {
    isRemovingCouponRef.current = true;
    setDiscountPercentage(0);
    Cookies.remove("couponInfo");
    setCouponInfo({});
    setMinimumAmount(0);
    setIsCouponApplied(false);
    setSelectedCouponCode("");
    setDiscountAmount(0);
    dispatch({ type: "SAVE_COUPON", payload: null });
    notifySuccess("Coupon removed successfully!");
    setTimeout(() => {
      isRemovingCouponRef.current = false;
    }, 100);
  };


  return {
    register,
    errors,
    watch,
    showCard,
    setShowCard,
    error,
    couponInfo,
    couponRef,
    total,
    isEmpty,
    items,
    cartTotal,
    handleSubmit,
    submitHandler,
    handleShippingCost,
    handleCouponCode,
    discountPercentage,
    discountAmount,
    shippingCost,
    isShippingCalculated,
    isCheckoutSubmit,
    setIsCheckoutSubmit,
    isCouponApplied,
    useExistingAddress,
    hasShippingAddress,
    isCouponAvailable,
    availableCoupons,
    selectedCouponCode,
    setSelectedCouponCode,
    handleDefaultShippingAddress,
    taxSummary,
    setValue,
    getValues,
    handleRemoveCoupon,
    emptyCart,
    phonePeModalData,
    setPhonePeModalData,
    orderType,
    setOrderType,
    isFastShipping,
    setIsFastShipping,
  };

};

export default useCheckoutSubmit;
