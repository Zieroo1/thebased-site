// Vercel Function: POST /api/order -> Telegram (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID in the project environment).
import { handleOrderRequest } from "../server/order.js";

export function POST(request: Request): Promise<Response> {
  return handleOrderRequest(request, process.env);
}
