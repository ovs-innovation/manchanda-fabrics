const mongoose = require("mongoose");
const AutoIncrement = require("mongoose-sequence")(mongoose);

const orderSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: false,
    },
    invoice: {
      type: Number,
      required: false,
    },
    orderType: {
      type: String,
      enum: ["DIRECT", "RESELLER"],
      default: "DIRECT",
    },
    reseller_info: {
      name: { type: String, default: "" },
      email: { type: String, default: "" },
      contact: { type: String, default: "" },
      address: { type: String, default: "" },
      address2: { type: String, default: "" },
      landmark: { type: String, default: "" },
      city: { type: String, default: "" },
      state: { type: String, default: "" },
      country: { type: String, default: "India" },
      zipCode: { type: String, default: "" },
    },
    final_customer_info: {
      name: { type: String, default: "" },
      email: { type: String, default: "" },
      contact: { type: String, default: "" },
      address: { type: String, default: "" },
      address2: { type: String, default: "" },
      landmark: { type: String, default: "" },
      city: { type: String, default: "" },
      state: { type: String, default: "" },
      country: { type: String, default: "India" },
      zipCode: { type: String, default: "" },
    },
    cart: [{}],
    user_info: {
      name: {
        type: String,
        required: false,
      },
      email: {
        type: String,
        required: false,
      },
      contact: {
        type: String,
        required: false,
      },
      address: {
        type: String,
        required: false,
      },
      address2: {
        type: String,
        required: false,
      },
      landmark: {
        type: String,
        required: false,
      },
      city: {
        type: String,
        required: false,
      },
      state: {
        type: String,
        required: false,
      },
      country: {
        type: String,
        required: false,
      },
      zipCode: {
        type: String,
        required: false,
      },
    },
    subTotal: {
      type: Number,
      required: true,
    },
    shippingCost: {
      type: Number,
      required: true,
    },
    taxSummary: {
      inclusiveTax: { type: Number, default: 0 },
      exclusiveTax: { type: Number, default: 0 },
      totalTax: { type: Number, default: 0 },
    },
    discount: {
      type: Number,
      required: true,
      default: 0,
    },
    coupon: {
      couponCode: { type: String, default: null },
      discountAmount: { type: Number, default: 0 },
    },

    total: {
      type: Number,
      required: true,
    },
    shippingOption: {
      type: String,
      required: false,
    },
    shippingTrackingId: {
      type: String,
      default: null,
    },
    courierName: {
      type: String,
      default: null,
    },
    paymentMethod: {
      type: String,
      required: true,
    },
    paymentDetails: {
      merchantTransactionId: { type: String, index: true },
      providerReferenceId: { type: String },
      paymentStatus: { type: String, default: "Pending" },
      paymentMode: { type: String },
      completedAt: { type: Date },
      failedAt: { type: Date },
      rawResponse: { type: Object },
    },
    merchantTransactionId: {
      type: String,
      index: true,
    },
    cardInfo: {
      type: Object,
      required: false,
    },
    shiprocket: {
      order_id: { type: String },
      shipment_id: { type: Number },
      status: { type: String },
      awb_code: { type: String },
      courier_name: { type: String },
      courier_id: { type: Number },
      label_url: { type: String },
      invoice_url: { type: String },
      pickup_status: { type: String },
      last_synced: { type: Date },
      tracking_data: { type: Object },
    },
    status: {
      type: String,
      enum: [
        "Order Placed",
        "Pending",
        "Scheduled",
        "Accepted",
        "Processing",
        "Order On The Way",
        "Delivered",
        "Cancelled",
        "Refund Requested",
        "Refunded",
        "Payment Failed",
        // Legacy statuses for safety during migration
        "Cancel",
        "OutForDelivery",
        "Failed"
      ],
      default: "Order Placed",
    },
    statusHistory: [
      {
        status: { type: String },
        note: { type: String },
        updatedAt: { type: Date, default: Date.now },
      },
    ],
    // Keep trackingHistory for compatibility with existing data
    trackingHistory: [
      {
        status: { type: String },
        message: { type: String },
        timestamp: { type: Date, default: Date.now },
      },
    ],
    courierName: { type: String },
    trackingNumber: { type: String },
    trackingUrl: { type: String },
    estimatedDeliveryDate: { type: Date },
    currentLocation: { type: String },
    lastTrackingUpdate: { type: Date },
    shipmentStatus: { type: String },
    confirmationEmailSent: { type: Boolean, default: false },
    confirmationSmsSent: { type: Boolean, default: false },
    invoiceEmailSent: { type: Boolean, default: false },
    adminNewOrderEmailSent: { type: Boolean, default: false },
    lastStatusNotified: { type: String, default: "" },
    trackingEmailSent: { type: Boolean, default: false },
    lastTrackingNotified: { type: String, default: "" },
    refundEmailSent: { type: Boolean, default: false },
    refundNotifiedAt: { type: Date },
    refund: {
      reason: { type: String, default: "" },
      note: { type: String, default: "" },
      requestedAt: { type: Date }
    },
  },
  {
    timestamps: true,
  }
);

const CANCELLED_STATUSES = ["Cancel", "Cancelled", "Failed", "Payment Failed"];

orderSchema.statics.isInvoiceAllowed = function (order) {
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

orderSchema.statics.assignInvoiceIfMissing = async function (orderDoc) {
  if (!orderDoc || !orderDoc._id) return orderDoc;
  if (orderDoc.invoice != null && Number(orderDoc.invoice) > 0) {
    return orderDoc;
  }

  // Re-check database to guard against concurrent assignment
  const fresh = await this.findById(orderDoc._id).select("invoice");
  if (fresh && fresh.invoice != null && Number(fresh.invoice) > 0) {
    orderDoc.invoice = fresh.invoice;
    return orderDoc;
  }

  await new Promise((resolve, reject) => {
    orderDoc.setNext("invoice", (err, updated) => {
      if (err) return reject(err);
      return resolve(updated);
    });
  });

  return orderDoc;
};

const Order = mongoose.model(
  "Order",
  orderSchema.plugin(AutoIncrement, {
    inc_field: "invoice",
    start_seq: 10000,
    disable_hooks: true,
  })
);
module.exports = Order;
