export default async function handler(req, res) {
  try {
    const { orderId, ...restQuery } = req.query || {};
    const queryParams = new URLSearchParams(restQuery).toString();
    const rawApiBase =
      process.env.NEXT_PUBLIC_API_BASE_URL || "https://api.manchandafabric.in/api";
    const backendHost = rawApiBase
      .replace(/\/api\/?$/, "")
      .replace("https://www.manchandafabric.in", "https://api.manchandafabric.in")
      .replace("https://manchandafabric.in", "https://api.manchandafabric.in");

    const path = orderId
      ? `${backendHost}/api/order/phonepe-callback/${encodeURIComponent(orderId)}`
      : `${backendHost}/api/order/phonepe-callback`;

    const targetUrl = queryParams ? `${path}?${queryParams}` : path;
    return res.redirect(302, targetUrl);
  } catch (error) {
    console.error("Error in frontend phonepe-callback/[orderId] proxy:", error);
    const frontendDomain = (
      process.env.NEXT_PUBLIC_STORE_DOMAIN || "https://manchandafabric.in"
    )
      .split(",")[0]
      .trim()
      .replace(/\/+$/, "");
    return res.redirect(302, `${frontendDomain}/checkout?payment_status=cancelled`);
  }
}
