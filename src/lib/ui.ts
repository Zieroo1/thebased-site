import { cart, describe, type CartItem } from "./cart";
import { PRICES, money, swatch, url } from "./catalog";
import { typo } from "./typo";

/** Static hosting (GitHub Pages): orders open in Telegram for this username instead of POST /api/order. */
const ORDER_TG = import.meta.env.VITE_ORDER_TG as string | undefined;
const PART_LABELS: Record<CartItem["type"], string[]> = {
  kit: ["Плафон", "Основание", "Цоколь"],
  custom: ["Плафон", "Основание", "Цоколь"],
  shade: ["Цвет"],
  base: ["Основание", "Цоколь"],
};

function orderId() {
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  return `TB-${stamp}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

/** Plain-text order, the same content the bot message carries. */
function orderText(kind: "order" | "question", data: Record<string, string>, id: string) {
  const out = [kind === "order" ? `Заказ ${id}` : `Вопрос ${id}`, ""];
  if (kind === "order") {
    cart.items().forEach((it, i) => {
      const d = describe(it);
      out.push(`${i + 1}. ${d.title} × ${it.qty} — ${money(PRICES[it.type] * it.qty)}`);
      if (it.type === "kit" || it.type === "custom") out.push(`   ${d.lines[0]}`);
      d.colors.forEach((c, j) => out.push(`   ${PART_LABELS[it.type][j]}: ${swatch(c).ru} (${swatch(c).en} ${c})`));
      if (it.type === "custom") out.push(`   ${location.origin}${d.href}`);
    });
    out.push("", `Итого: ${money(cart.total())}`, "");
  }
  out.push(`Имя: ${data.name.trim()}`, `Контакт: ${data.contact.trim()}`);
  if (data.city?.trim()) out.push(`Город: ${data.city.trim()}`);
  if (data.comment?.trim()) out.push(`${kind === "order" ? "Комментарий" : "Вопрос"}: ${data.comment.trim()}`);
  return out.join("\n");
}

const telegramLink = (text: string) => `https://t.me/${ORDER_TG}?text=${encodeURIComponent(text)}`;

const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// ---------------------------------------------------------------- text scramble (hover on [data-scramble])
// Only Cyrillic capitals: the labels are Cyrillic, so these glyphs come from the font file already loaded. Latin, digits
// or symbols would fetch another subset and render in a fallback font of different width while it loads.
const GLYPHS = "АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЭЮЯ";
const WHITESPACE = /\s/;
export function scramble(el: HTMLElement, text = el.dataset.text ?? el.textContent ?? "") {
  el.dataset.text = text;
  if (el.dataset.scrambling) return;
  el.dataset.scrambling = "1";
  // hold the width for the whole effect: the button never resizes, whatever the glyphs measure
  const width = el.getBoundingClientRect().width;
  Object.assign(el.style, { display: "inline-block", width: `${width}px`, whiteSpace: "nowrap", overflow: "hidden", verticalAlign: "bottom" });
  const start = performance.now();
  const dur = Math.min(600, 180 + text.length * 22);
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / dur);
    const fixed = Math.floor(t * text.length);
    let out = text.slice(0, fixed);
    for (let i = fixed; i < text.length; i++) out += WHITESPACE.test(text[i]) ? text[i] : GLYPHS[(Math.random() * GLYPHS.length) | 0];
    el.textContent = out;
    if (t < 1) return void requestAnimationFrame(step);
    Object.assign(el.style, { display: "", width: "", whiteSpace: "", overflow: "", verticalAlign: "" });
    delete el.dataset.scrambling;
  };
  requestAnimationFrame(step);
}

function wireScramble(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>("[data-scramble]").forEach((el) => {
    if (el.dataset.scrambleWired) return;
    el.dataset.scrambleWired = "1";
    const target = el.querySelector<HTMLElement>(".s") ?? el;
    el.addEventListener("mouseenter", () => scramble(target));
  });
}

// ---------------------------------------------------------------- toast
let toastTimer = 0;
export function toast(text: string) {
  let el = document.querySelector<HTMLElement>(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    document.body.append(el);
  }
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove("show"), 2400);
}

// ---------------------------------------------------------------- reveal on scroll
export function wireReveal(root: ParentNode = document) {
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => e.isIntersecting && (e.target.classList.add("in"), io.unobserve(e.target))),
    { rootMargin: "0px 0px -8% 0px" },
  );
  root.querySelectorAll(".reveal:not(.in)").forEach((el) => io.observe(el));
}

// ---------------------------------------------------------------- drawer: cart, checkout, question
type View = "cart" | "checkout" | "question" | "done";
let view: View = "cart";
let openedAt = 0;
let lastOrder = "";
let lastText = "";

function drawerHtml() {
  return `
  <div class="overlay" data-close></div>
  <aside class="drawer" role="dialog" aria-modal="true" aria-label="Корзина">
    <div class="drawer-head"><span class="label slashes" id="drawer-title">Корзина</span><button class="close" data-close>Закрыть ✕</button></div>
    <div class="drawer-body" id="drawer-body"></div>
    <div class="drawer-foot" id="drawer-foot"></div>
  </aside>`;
}

function formHtml(kind: "order" | "question") {
  const order = kind === "order";
  return `
  <form class="checkout" id="checkout" novalidate style="display:grid;gap:14px;padding-top:16px">
    <p class="lead" style="font-size:13px">${order
      ? "Оставьте контакты — подтвердим заказ, сроки печати, доставку и оплату в Telegram или по телефону."
      : "Ответим в Telegram или по телефону, который вы укажете."}</p>
    <label class="field"><span>Имя</span><input name="name" autocomplete="name" required minlength="2" maxlength="80"></label>
    <label class="field"><span>Телефон или Telegram</span><input name="contact" autocomplete="tel" required minlength="5" maxlength="80" placeholder="+7 900 000-00-00 или @username"></label>
    ${order ? `<label class="field"><span>Город доставки</span><input name="city" autocomplete="address-level2" required minlength="2" maxlength="80"></label>` : ""}
    <label class="field"><span>${order ? "Комментарий" : "Вопрос"}</span><textarea name="comment" maxlength="1000" ${order ? "" : "required minlength=\"3\""}></textarea></label>
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <label class="check"><input type="checkbox" name="consent" required><span>Согласен на обработку персональных данных по <a class="link" href="${url("privacy")}" target="_blank">политике конфиденциальности</a></span></label>
    <p class="form-msg" id="form-msg" aria-live="polite"></p>
  </form>`;
}

function renderDrawer() {
  const body = $("#drawer-body");
  const foot = $("#drawer-foot");
  const title = $("#drawer-title");
  const items = cart.items();
  if (view === "done" && ORDER_TG) {
    title.textContent = "Осталось отправить";
    body.innerHTML = `<div class="done-box"><span class="label">Номер</span><h3 class="num">${esc(lastOrder)}</h3>
      <p class="lead">Telegram открылся с готовым текстом в чате с @${esc(ORDER_TG)} — нажмите «Отправить». Мы ответим там же.</p>
      <p class="lead" style="font-size:12px">Если Telegram не открылся, откройте чат кнопкой ниже или скопируйте текст и отправьте его @${esc(ORDER_TG)}.</p>
      <pre class="order-text">${esc(lastText)}</pre></div>`;
    foot.innerHTML = `<a class="btn solid wide" href="${esc(telegramLink(lastText))}" target="_blank" rel="noopener">Открыть Telegram</a>
      <button class="btn small wide" id="copy-order">Скопировать текст</button>`;
    return;
  }
  if (view === "done") {
    title.textContent = "Заявка отправлена";
    body.innerHTML = `<div class="done-box"><span class="label">Номер</span><h3 class="num">${esc(lastOrder)}</h3>
      <p class="lead">Заявка у нас. Свяжемся с вами по указанному контакту, чтобы подтвердить детали.</p></div>`;
    foot.innerHTML = `<button class="btn wide" data-close>Продолжить</button>`;
    return;
  }
  if (view === "question") {
    title.textContent = "Вопрос";
    body.innerHTML = formHtml("question");
    foot.innerHTML = `<button class="btn solid wide" id="submit">Отправить</button>`;
    return;
  }
  if (view === "checkout") {
    title.textContent = "Оформление";
    body.innerHTML = formHtml("order");
    foot.innerHTML = `<div class="total"><span class="label">Итого · ${cart.count()} шт.</span><span class="price num">${money(cart.total())}</span></div>
      <button class="btn solid wide" id="submit">${ORDER_TG ? "Отправить в Telegram" : "Отправить заказ"}</button>
      <button class="btn small wide" id="back">← Назад в корзину</button>`;
    return;
  }
  title.textContent = "Корзина";
  if (!items.length) {
    body.innerHTML = `<div class="empty"><p>В корзине пусто.</p><p style="margin-top:20px;display:flex;gap:10px;flex-wrap:wrap">
      <a class="btn small" href="${url("#kits")}" data-close>Готовые комплекты</a><a class="btn small" href="${url("build")}">Собрать свою</a><a class="btn small" href="${url("parts")}">Детали</a></p></div>`;
    foot.innerHTML = `<button class="btn small wide" id="ask">Задать вопрос</button>`;
    return;
  }
  body.innerHTML = items
    .map((it, i) => {
      const d = describe(it);
      const img = d.img ? `<img src="${esc(d.img)}" alt="" loading="lazy">` : `<div class="ph"></div>`;
      const sw = d.colors.map((c) => `<i class="sw" style="background:${swatch(c).hex}" title="${esc(swatch(c).ru)}"></i>`).join("");
      return `<div class="cart-line">
        <a href="${esc(d.href)}">${img}</a>
        <div><div class="t">${esc(d.title)}</div><div class="d">${d.lines.map(esc).join("<br>")}<div class="swatches">${sw}</div></div>
          <div class="qty"><button data-q="${i}" data-d="-1" aria-label="Меньше">−</button><span class="num">${it.qty}</span><button data-q="${i}" data-d="1" aria-label="Больше">+</button></div>
          <button class="rm" data-rm="${i}">Удалить</button></div>
        <div class="price num">${money(PRICES[it.type] * it.qty)}</div></div>`;
    })
    .join("");
  foot.innerHTML = `<div class="total"><span class="label">Итого · ${cart.count()} шт.</span><span class="price num">${money(cart.total())}</span></div>
    <button class="btn solid wide" id="to-checkout">Оформить заказ <span class="arrow">→</span></button>`;
}

export function openDrawer(v: View = "cart") {
  view = v;
  openedAt = performance.now();
  renderDrawer();
  document.querySelector(".overlay")!.classList.add("open");
  document.querySelector(".drawer")!.classList.add("open");
  document.documentElement.style.overflow = "hidden";
  setTimeout(() => $<HTMLElement>(".drawer .close").focus(), 50);
}

function closeDrawer() {
  document.querySelector(".overlay")!.classList.remove("open");
  document.querySelector(".drawer")!.classList.remove("open");
  document.documentElement.style.overflow = "";
  if (view === "done") view = "cart";
}

async function submit(btn: HTMLButtonElement) {
  const form = $<HTMLFormElement>("#checkout");
  const msg = $("#form-msg");
  msg.className = "form-msg";
  form.querySelectorAll(".field").forEach((f) => f.classList.remove("bad"));
  let ok = true;
  form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[required], textarea[required]").forEach((el) => {
    const valid = el.type === "checkbox" ? (el as HTMLInputElement).checked : el.value.trim().length >= (el.minLength || 1);
    if (!valid) {
      ok = false;
      el.closest(".field")?.classList.add("bad");
    }
  });
  if (!ok) {
    msg.classList.add("err");
    msg.textContent = form.consent.checked ? "Заполните отмеченные поля." : "Заполните поля и подтвердите согласие.";
    return;
  }
  const kind = view === "question" ? "question" : "order";
  const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
  if (ORDER_TG) {
    // static hosting: no server holds the bot token, so the order opens in Telegram, addressed to the shop
    // (synchronously, inside the click, so popup blockers let the new tab through)
    lastOrder = orderId();
    lastText = orderText(kind, data, lastOrder);
    window.open(telegramLink(lastText), "_blank", "noopener");
    view = "done";
    renderDrawer();
    return;
  }
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = "Отправляем…";
  try {
    const res = await fetch(url("api/order"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind,
        name: data.name,
        contact: data.contact,
        city: data.city ?? "",
        comment: data.comment ?? "",
        website: data.website ?? "",
        elapsed: Math.round(performance.now() - openedAt),
        items: kind === "order" ? cart.items().map(({ ...i }) => ("thumb" in i ? { ...i, thumb: undefined } : i)) : [],
      }),
    });
    const out = await res.json().catch(() => ({ ok: false, error: "Сервер не ответил. Попробуйте ещё раз." }));
    if (!out.ok) throw new Error(out.error);
    lastOrder = out.id;
    if (kind === "order") cart.clear();
    view = "done";
    renderDrawer();
  } catch (e) {
    msg.classList.add("err");
    msg.textContent = e instanceof Error && e.message ? e.message : "Не удалось отправить. Проверьте соединение.";
    btn.disabled = false;
    btn.textContent = label;
  }
}

function wireDrawer() {
  document.body.insertAdjacentHTML("beforeend", drawerHtml());
  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-open-cart]")) return e.preventDefault(), openDrawer("cart");
    if (t.closest("[data-open-question]")) return e.preventDefault(), openDrawer("question");
    if (!t.closest(".drawer, .overlay")) return;
    if (t.closest("[data-close]")) return closeDrawer();
    const q = t.closest<HTMLElement>("[data-q]");
    if (q) return cart.setQty(+q.dataset.q!, cart.items()[+q.dataset.q!].qty + +q.dataset.d!);
    const rm = t.closest<HTMLElement>("[data-rm]");
    if (rm) return cart.setQty(+rm.dataset.rm!, 0);
    if (t.closest("#to-checkout")) return (view = "checkout"), renderDrawer();
    if (t.closest("#back")) return (view = "cart"), renderDrawer();
    if (t.closest("#ask")) return (view = "question"), renderDrawer();
    const s = t.closest<HTMLButtonElement>("#submit");
    if (s) return void submit(s);
    if (t.closest("#copy-order"))
      return void navigator.clipboard.writeText(lastText).then(() => toast("Текст заказа скопирован"), () => toast("Выделите текст и скопируйте вручную"));
  });
  document.addEventListener("keydown", (e) => e.key === "Escape" && closeDrawer());
  cart.subscribe(() => {
    if (view === "cart") renderDrawer();
  });
}

// ---------------------------------------------------------------- header
function wireHeader() {
  const header = $(".header");
  const count = header.querySelector<HTMLElement>(".count");
  const sync = () => {
    if (count) count.textContent = String(cart.count());
  };
  sync();
  cart.subscribe(() => {
    sync();
    const btn = header.querySelector(".cart-btn");
    btn?.classList.remove("bump");
    void (btn as HTMLElement | null)?.offsetWidth;
    btn?.classList.add("bump");
  });
  const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 8);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });
  const nav = $(".nav");
  $(".menu-btn").addEventListener("click", () => nav.classList.toggle("open"));
  nav.addEventListener("click", (e) => (e.target as HTMLElement).closest("a") && nav.classList.remove("open"));
  const page = location.pathname.replace(/\.html$/, "").replace(/\/$/, "") || "/";
  nav.querySelectorAll<HTMLAnchorElement>("a").forEach((a) => {
    if (a.pathname.replace(/\.html$/, "") === page && !a.hash) a.setAttribute("aria-current", "page");
  });
}

// ---------------------------------------------------------------- typography for text inserted by scripts
const RAW = /^(SCRIPT|STYLE|TEXTAREA|PRE)$/;
function fixText(node: Node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (RAW.test(node.parentElement?.tagName ?? "")) return;
    const next = typo(node.nodeValue ?? "");
    if (next !== node.nodeValue) node.nodeValue = next;       // idempotent: the observer sees no further change
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE || RAW.test((node as Element).tagName)) return;
  node.childNodes.forEach(fixText);
}

function wireTypography() {
  fixText(document.body);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "characterData") fixText(r.target);
      else r.addedNodes.forEach(fixText);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}

export function initChrome() {
  wireHeader();
  wireDrawer();
  wireScramble();
  wireReveal();
  wireTypography();
}

export { wireScramble, esc };
