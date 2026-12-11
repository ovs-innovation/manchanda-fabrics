const Order = require("../../models/Order");

/**
 * Resolve the public Backend API base URL.
 * Guards against misconfiguration where BACKEND_URL is set to the storefront domain
 * instead of the api. subdomain.
 */
const resolveBackendDomain = () => {
  const raw = (
    process.env.API_URL ||
    process.env.BACKEND_API_URL ||
    process.env.BACKEND_URL ||
    "https://api.manchandafabric.in"
  )
    .split(",")[0]
    .trim()
    .replace(/\/+$/, "");

  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (host === "manchandafabric.in" || host === "www.manchandafabric.in") {
      return "https://api.manchandafabric.in";
    }
    return raw;
  } catch (_) {
    if (raw.includes("manchandafabric.in") && !raw.includes("api.manchandafabric.in")) {
      return "https://api.manchandafabric.in";
    }
    return raw || "https://api.manchandafabric.in";
  }
};

/**
 * Resolve the public Frontend Storefront base URL.
 */
const resolveFrontendDomain = () => {
  return (
    process.env.NEXT_PUBLIC_STORE_DOMAIN ||
    process.env.STORE_URL ||
    process.env.FRONTEND_URL ||
    "https://manchandafabric.in"
  )
    .split(",")[0]
    .trim()
    .replace(/\/+$/, "");
};

/**
 * Normalize PhonePe v2/v1 status payload into COMPLETED, FAILED, or PENDING.
 */
const interpretPhonePeState = (payload) => {
  if (!payload || typeof payload !== "object") return "PENDING";

  const rawState = String(
    payload.state ||
      payload.data?.state ||
      payload.payload?.state ||
      payload.code ||
      ""
  )
    .trim()
    .toUpperCase();

  if (
    rawState === "COMPLETED" ||
    rawState === "PAYMENT_SUCCESS" ||
    payload.success === true
  ) {
    return "COMPLETED";
  }

  if (
    rawState === "FAILED" ||
    rawState === "PAYMENT_ERROR" ||
    rawState === "PAYMENT_DECLINED" ||
    rawState === "TXN_CANCELLED" ||
    rawState === "CANCELLED"
  ) {
    return "FAILED";
  }

  return "PENDING";
};

/**
 * Atomically reconcile a PhonePe order based on verified PhonePe status payload.
 * Ensures invoice assignment, stock deduction, and email notifications run at most once.
 */
const reconcilePhonePeOrder = async ({
  order,
  txId,
  statusPayload,
  handleProductQuantity,
  responseCache,
  sendOrderNotifications,
}) => {
  if (!order) {
    return { outcome: "PENDING", order: null, newlyConfirmed: false };
  }

  const activeTxId =
    txId ||
    order.merchantTransactionId ||
    order.paymentDetails?.merchantTransactionId;

  const outcome = interpretPhonePeState(statusPayload);

  if (outcome === "COMPLETED") {
    const providerRefId =
      statusPayload?.paymentId ||
      statusPayload?.data?.providerReferenceId ||
      statusPayload?.payload?.paymentDetails?.[0]?.transactionId ||
      statusPayload?.paymentDetails?.[0]?.transactionId ||
      order.paymentDetails?.providerReferenceId ||
      `PE_${Date.now()}`;

    // Atomic Pending -> Processing guard prevents duplicate stock deduction & double invoices
    const claimed = await Order.findOneAndUpdate(
      { _id: order._id, status: "Pending" },
      {
        $set: {
          status: "Processing",
          paymentDetails: {
            ...(order.paymentDetails?.toObject
              ? order.paymentDetails.toObject()
              : order.paymentDetails || {}),
            merchantTransactionId: activeTxId,
            providerReferenceId: providerRefId,
            paymentStatus: "COMPLETED",
            completedAt: new Date(),
            rawResponse: statusPayload,
          },
        },
      },
      { new: true }
    );

    if (claimed) {
      await Order.assignInvoiceIfMissing(claimed);
      if (handleProductQuantity) {
        try {
          await handleProductQuantity(claimed.cart);
        } catch (stockErr) {
          console.error("[PhonePe Sync Stock Error]", stockErr);
        }
      }
      responseCache?.invalidate?.();
      if (sendOrderNotifications) {
        try {
          await sendOrderNotifications(claimed);
        } catch (notifErr) {
          console.error("[PhonePe Sync Notification Error]", notifErr.message);
        }
      }
      return { outcome: "COMPLETED", order: claimed, newlyConfirmed: true };
    }

    // Already processed previously
    const latest = await Order.findById(order._id);
    if (latest && latest.status !== "Cancel") {
      await Order.assignInvoiceIfMissing(latest);
      return { outcome: "COMPLETED", order: latest, newlyConfirmed: false };
    }
    return { outcome: "COMPLETED", order: latest || order, newlyConfirmed: false };
  }

  if (outcome === "FAILED") {
    const cancelled = await Order.findOneAndUpdate(
      { _id: order._id, status: "Pending" },
      {
        $set: {
          status: "Cancel",
          paymentDetails: {
            ...(order.paymentDetails?.toObject
              ? order.paymentDetails.toObject()
              : order.paymentDetails || {}),
            merchantTransactionId: activeTxId,
            paymentStatus: "FAILED",
            failedAt: new Date(),
            rawResponse: statusPayload,
          },
        },
      },
      { new: true }
    );
    return { outcome: "FAILED", order: cancelled || order, newlyConfirmed: false };
  }

  return { outcome: "PENDING", order, newlyConfirmed: false };
};

module.exports = {
  resolveBackendDomain,
  resolveFrontendDomain,
  interpretPhonePeState,
  reconcilePhonePeOrder,
};
