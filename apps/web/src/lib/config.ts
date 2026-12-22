const rawApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
const rawWsUrl = process.env.NEXT_PUBLIC_WS_URL?.trim();

export const API_BASE_URL = (
  rawApiUrl && rawApiUrl.length > 0 ? rawApiUrl : "http://localhost:4000"
).replace(/\/+$/, "");

export const WS_BASE_URL = (
  rawWsUrl && rawWsUrl.length > 0 ? rawWsUrl : "ws://localhost:4000/ws"
).replace(/\/+$/, "");
