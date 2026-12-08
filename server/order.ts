// Order intake: validates the cart against the catalogue, prices it on the server and posts it to Telegram.
// Shared by the Vercel function (api/order.ts) and the Vite dev server (vite.config.ts).
import catalog from "../src/data/catalog.json" with { type: "json" };
import palette from "../src/data/bambu_pla_matte.json" with { type: "json" };

interface Customer {
  name: string;
  contact: string;
  city: string;
  comment: string;
}

const COLORS = new Map(palette.map((c) => [c.code, c]));
const SHADES = catalog.shades as Record<string, { ru: string; name: string }>;
const BASES = catalog.bases as Record<string, { ru: string; name: string }>;
const MAX_QTY = 20;
const MAX_ITEMS = 30;

export class OrderError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const hits = new Map<string, number[]>();
function rateLimit(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  if (recent.length >= 5) throw new OrderError(429, "Слишком много заявок подряд. Попробуйте через несколько минут.");
  recent.push(now);
  hits.set(ip, recent);
}

function text(v: unknown, field: string, min: number, max: number): string {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  if (s.length < min) throw new OrderError(400, `Заполните поле «${field}».`);
  if (s.length > max) throw new OrderError(400, `Поле «${field}» длиннее ${max} символов.`);
  return s;
}

function color(code: unknown): string {
  if (typeof code !== "string" || !COLORS.has(code)) throw new OrderError(400, "Неизвестный цвет.");
  return code;
}

function qty(v: unknown): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX_QTY) throw new OrderError(400, `Количество — от 1 до ${MAX_QTY}.`);
  return n;
}

function colorLabel(code: string) {
  const c = COLORS.get(code)!;
  return `${c.en} (${c.code})`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

interface Line {
  title: string;
  details: string[];
  qty: number;
  price: number;
}

type Fields = Record<string, unknown>;
const isFields = (v: unknown): v is Fields => !!v && typeof v === "object" && !Array.isArray(v);

function line(raw: unknown, origin: string): Line {
  if (!isFields(raw)) throw new OrderError(400, "Пустая позиция заказа.");
  const n = qty(raw.qty);
  if (raw.type === "kit") {
    const kit = catalog.kits.find((k) => k.id === raw.id);
    if (!kit) throw new OrderError(400, "Неизвестный комплект.");
    return {
      title: `Комплект «${kit.ru}» (${kit.name})`,
      details: [
        `Плафон ${SHADES[kit.shade].ru} — ${colorLabel(kit.colors.shade)}`,
        `Основание ${BASES[kit.base].ru} — ${colorLabel(kit.colors.base)}`,
        `Цоколь — ${colorLabel(kit.colors.plinth)}`,
      ],
      qty: n,
      price: catalog.prices.kit,
    };
  }
  if (raw.type === "custom") {
    if (typeof raw.shade !== "string" || typeof raw.base !== "string" || !(raw.shade in SHADES) || !(raw.base in BASES))
      throw new OrderError(400, "Неизвестная форма детали.");
    const colors = isFields(raw.colors) ? raw.colors : {};
    const c = { shade: color(colors.shade), base: color(colors.base), plinth: color(colors.plinth) };
    const link = `${origin}/build?shade=${raw.shade}&base=${raw.base}&sc=${c.shade}&bc=${c.base}&pc=${c.plinth}`;
    return {
      title: "Своя лампа",
      details: [
        `Плафон ${SHADES[raw.shade].ru} — ${colorLabel(c.shade)}`,
        `Основание ${BASES[raw.base].ru} — ${colorLabel(c.base)}`,
        `Цоколь — ${colorLabel(c.plinth)}`,
        `Открыть в конструкторе: ${link}`,
      ],
      qty: n,
      price: catalog.prices.custom,
    };
  }
  if (raw.type === "shade") {
    if (typeof raw.shape !== "string" || !(raw.shape in SHADES)) throw new OrderError(400, "Неизвестная форма плафона.");
    return {
      title: `Плафон «${SHADES[raw.shape].ru}»`,
      details: [`Цвет — ${colorLabel(color(raw.color))}`],
      qty: n,
      price: catalog.prices.shade,
    };
  }
  if (raw.type === "base") {
    if (typeof raw.shape !== "string" || !(raw.shape in BASES)) throw new OrderError(400, "Неизвестная форма основания.");
    return {
      title: `Основание «${BASES[raw.shape].ru}» с цоколем`,
      details: [`Основание — ${colorLabel(color(raw.color))}`, `Цоколь — ${colorLabel(color(raw.plinth))}`],
      qty: n,
      price: catalog.prices.base,
    };
  }
  throw new OrderError(400, "Неизвестный тип позиции.");
}

export interface OrderEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

/** Validates, prices and delivers one submission. Returns the order number. */
export async function submitOrder(body: unknown, ip: string, origin: string, env: OrderEnv): Promise<{ id: string; total: number }> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) throw new OrderError(500, "Приём заявок не настроен на сервере.");
  if (!isFields(body)) throw new OrderError(400, "Пустая заявка.");
  if (body.website) throw new OrderError(400, "Заявка отклонена.");                     // honeypot
  if (!(Number(body.elapsed) >= 2500)) throw new OrderError(400, "Заявка отправлена слишком быстро.");
  rateLimit(ip);

  const kind = body.kind === "question" ? "question" : "order";
  const customer: Customer = {
    name: text(body.name, "Имя", 2, 80),
    contact: text(body.contact, "Телефон или Telegram", 5, 80),
    city: text(body.city ?? "", "Город", kind === "order" ? 2 : 0, 80),
    comment: text(body.comment ?? "", kind === "order" ? "Комментарий" : "Вопрос", kind === "order" ? 0 : 3, 1000),
  };
  const items: unknown[] = Array.isArray(body.items) ? body.items : [];
  if (kind === "order" && items.length === 0) throw new OrderError(400, "Корзина пуста.");
  if (items.length > MAX_ITEMS) throw new OrderError(400, `Не больше ${MAX_ITEMS} позиций в заявке.`);
  const lines = kind === "order" ? items.map((i) => line(i, origin)) : [];
  const total = lines.reduce((s, l) => s + l.qty * l.price, 0);

  const now = new Date();
  const stamp = now.toISOString().slice(2, 10).replace(/-/g, "");
  const id = `TB-${stamp}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const money = (n: number) => `${n.toLocaleString("ru-RU")} ${catalog.currency}`;

  const msg: string[] = [];
  msg.push(kind === "order" ? `<b>🛒 Заказ ${id}</b>` : `<b>💬 Вопрос ${id}</b>`);
  msg.push("");
  for (const [i, l] of lines.entries()) {
    msg.push(`<b>${i + 1}. ${esc(l.title)}</b> × ${l.qty} — ${money(l.qty * l.price)}`);
    for (const d of l.details) msg.push(`    ${esc(d)}`);
  }
  if (lines.length) msg.push("", `<b>Итого: ${money(total)}</b>`, "");
  msg.push(`👤 ${esc(customer.name)}`);
  msg.push(`📞 ${esc(customer.contact)}`);
  if (customer.city) msg.push(`📍 ${esc(customer.city)}`);
  if (customer.comment) msg.push(`📝 ${esc(customer.comment)}`);
  msg.push("", `<i>${esc(origin)} · ${now.toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })} МСК</i>`);

  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: msg.join("\n"), parse_mode: "HTML", link_preview_options: { is_disabled: true } }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("telegram sendMessage failed", res.status, detail);
    throw new OrderError(502, "Не удалось передать заявку. Попробуйте ещё раз через минуту.");
  }
  return { id, total };
}

/** Web-standard handler: POST JSON in, JSON out. */
export async function handleOrderRequest(request: Request, env: OrderEnv): Promise<Response> {
  const json = (status: number, data: unknown) =>
    new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
  if (request.method !== "POST") return json(405, { ok: false, error: "Метод не поддерживается." });
  const raw = await request.text();
  if (raw.length > 20_000) return json(413, { ok: false, error: "Слишком большая заявка." });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { ok: false, error: "Некорректный формат заявки." });
  }
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  const url = new URL(request.url);
  const origin = request.headers.get("origin") || `${url.protocol}//${url.host}`;
  try {
    const r = await submitOrder(body, ip, origin, env);
    return json(200, { ok: true, ...r });
  } catch (e) {
    if (e instanceof OrderError) return json(e.status, { ok: false, error: e.message });
    console.error(e);
    return json(500, { ok: false, error: "Внутренняя ошибка. Попробуйте ещё раз." });
  }
}
