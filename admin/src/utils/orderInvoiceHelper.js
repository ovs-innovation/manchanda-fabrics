const CANCELLED_STATUSES = ["Cancel", "Cancelled", "Failed", "Payment Failed"];

/**
 * Determine whether an order is eligible to have a generated/downloadable Tax Invoice or shipping label.
 * Cancelled, failed, and unpaid pending PhonePe checkout attempts must not produce invoices.
 */
export const isOrderInvoiceAllowed = (order) => {
  if (!order) return false;
  if (CANCELLED_STATUSES.includes(order.status)) return false;
  if (
    order.paymentMethod === "PhonePe" &&
    order.status === "Pending" &&
    order.paymentDetails?.paymentStatus !== "COMPLETED"
  ) {
    return false;
  }
  return true;
};
