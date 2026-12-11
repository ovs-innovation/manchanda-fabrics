import requests from "./httpServices";

const OrderServices = {
  addOrder: async (body, headers) => {
    return requests.post("/order/add", body, headers);
  },

  createPaymentIntent: async (body) => {
    return requests.post("/order/create-payment-intent", body);
  },

  addRazorpayOrder: async (body) => {
    return requests.post("/order/add/razorpay", body);
  },

  createOrderByRazorPay: async (body) => {
    return requests.post("/order/create/razorpay", body);
  },

  getOrderCustomer: async ({ page = 1, limit = 8 }) => {
    return requests.get(`/order?limit=${limit}&page=${page}`);
  },
  getOrderById: async (id, body) => {
    return requests.get(`/order/${id}`, body);
  },

  //for sending email invoice to customer
  sendEmailInvoiceToCustomer: async (body) => {
    return requests.post("/order/customer/invoice", body);
  },

  requestRefund: async (id, body) => {
    return requests.put(`/order/refund/${id}`, body);
  },

  createPhonePePayment: async (body) => {
    return requests.post("/order/create-phonepe-payment", body);
  },

  getPhonePeStatus: async (transactionId) => {
    return requests.get(`/order/phonepe-status/${transactionId}`);
  },

  linkEmailToOrder: async (id, body) => {
    return requests.post(`/order/${id}/link-email`, body);
  },
};

export default OrderServices;
