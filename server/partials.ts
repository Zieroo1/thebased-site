// Static HTML generated at build time from the catalogue (crawlable, no layout shift); the page scripts wire it up.
import catalog from "../src/data/catalog.json" with { type: "json" };
import palette from "../src/data/bambu_pla_matte.json" with { type: "json" };
import meta from "../src/data/lamp_meta.json" with { type: "json" };
import shades from "../src/data/shades.json" with { type: "json" };

type Bases = Record<string, { height: number; total: number; bottom: number; diameter: number; bottom_d: number }>;
const BASES = meta.bases as Bases;
const SHADES = shades as Record<string, { height: number; diameter: number; rows: number; waves: number; top_opening: number }>;
const COLORS = new Map(palette.map((c) => [c.code, c]));
const money = (n: number) => `${n.toLocaleString("ru-RU").replace(/\u00a0/g, " ")} ${catalog.currency}`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const nf = (n: number, d = 0) => n.toFixed(d).replace(".", ",");

function swatches(codes: string[], labels: string[]) {
  return codes
    .map((c, i) => {
      const s = COLORS.get(c)!;
      return `<li><i class="sw" style="background:${s.hex}"></i><span>${labels[i]}</span><b>${esc(s.ru)}</b><em>${s.en} · ${s.code}</em></li>`;
    })
    .join("");
}

export function header() {
  return `<header class="header" id="header">
  <a class="logo" href="/" aria-label="the Based — на главную">the Based<small>// лампы</small></a>
  <nav class="nav" aria-label="Разделы">
    <a href="/#kits" data-scramble>Комплекты</a>
    <a href="/build" data-scramble>Конструктор</a>
    <a href="/parts" data-scramble>Детали</a>
    <a href="/#tech" data-scramble>Технология</a>
    <a href="/#faq" data-scramble>Вопросы</a>
  </nav>
  <div class="header-right">
    <button class="menu-btn" type="button" aria-label="Открыть меню">Меню</button>
    <button class="cart-btn" type="button" data-open-cart>Корзина <span class="count num">0</span></button>
  </div>
</header>`;
}

export function footer() {
  const year = new Date().getFullYear();
  return `<footer class="footer night">
  <div class="footer-grid">
    <div><p class="label slashes">the Based</p><p class="lead" style="margin-top:14px;max-width:44ch">Настольные лампы из матового PLA: плетёный плафон, бархатное основание и цоколь на резьбе. Печатаем на 3D-принтерах.</p>
      <p style="margin-top:24px"><button class="btn small" data-open-question>Задать вопрос</button></p></div>
    <div><p class="label">Магазин</p><a href="/#kits">Готовые комплекты</a><a href="/build">Конструктор</a><a href="/parts">Плафоны и основания</a></div>
    <div><p class="label">Помощь</p><a href="/#faq">Вопросы и ответы</a><a href="/#specs">Электрика и уход</a><a href="/privacy">Политика конфиденциальности</a></div>
  </div>
  <div class="footer-big" aria-hidden="true">the Based</div>
  <div class="footer-bottom label"><span>© ${year} the Based</span><span>Цвета — Bambu Lab PLA Matte</span></div>
</footer>`;
}

export function kitCards() {
  return catalog.kits
    .map((k, i) => {
      const b = BASES[k.base];
      const p = SHADES[k.shade];
      const shade = catalog.shades[k.shade as keyof typeof catalog.shades];
      const base = catalog.bases[k.base as keyof typeof catalog.bases];
      const height = Math.round(b.bottom + b.height + p.height);
      const grams = Math.round(shade.grams + base.grams);
      const img = (mode: string) =>
        `<img class="${mode}" src="/img/kit_${k.id}_${mode}-480.webp" srcset="/img/kit_${k.id}_${mode}-480.webp 480w, /img/kit_${k.id}_${mode}.webp 960w" sizes="(max-width: 640px) 100vw, (max-width: 1100px) 50vw, 25vw" width="960" height="1200" alt="${mode === "day" ? `Лампа «${esc(k.ru)}»: плафон ${shade.ru}, основание ${base.ru}` : `Лампа «${esc(k.ru)}» включена`}" loading="lazy" decoding="async">`;
      return `<article class="card kit reveal" id="kit-${k.id}" data-kit="${k.id}" style="--d:${(i % 4) * 70}ms">
  <div class="kit-media" role="button" tabindex="0" aria-label="«${esc(k.ru)}»: подробнее" data-open-kit>${img("day")}${img("night")}<span class="label kit-idx">${String(i + 1).padStart(2, "0")}</span>
    <button class="kit-light label" type="button" aria-pressed="false">☼ Зажечь</button></div>
  <div class="kit-body">
    <div class="kit-title"><h3>${esc(k.ru)}</h3><span class="label">${esc(k.name)}</span></div>
    <p class="kit-forms">${shade.ru} + ${base.ru}</p>
    <ul class="kit-colors">${swatches([k.colors.shade, k.colors.base, k.colors.plinth], ["Плафон", "Основание", "Цоколь"])}</ul>
    <p class="kit-note">${esc(k.note)}</p>
    <dl class="kit-spec"><div><dt>Высота</dt><dd class="num">${height} мм</dd></div><div><dt>⌀ плафона</dt><dd class="num">${Math.round(p.diameter)} мм</dd></div><div><dt>Вес</dt><dd class="num">${grams} г</dd></div><div><dt>Патрон</dt><dd>E27</dd></div></dl>
    <div class="kit-buy"><span class="price num">${money(catalog.prices.kit)}</span>
      <a class="btn small" href="/build?kit=${k.id}" data-scramble><span class="s">Изменить</span></a>
      <button class="btn small solid" type="button" data-add-kit="${k.id}" data-scramble><span class="s">В корзину</span></button></div>
  </div>
</article>`;
    })
    .join("\n");
}

export function partCards(kind: "shade" | "base") {
  const forms = (kind === "shade" ? catalog.shades : catalog.bases) as Record<string, { ru: string; name: string; about: string; hours: number; grams: number }>;
  return Object.entries(forms)
    .map(([id, f]) => {
      let spec: string;
      let title: string;
      let about: string;
      let label: string;
      if (kind === "shade") {
        const p = SHADES[id];
        title = f.ru;
        label = f.name;
        about = f.about;
        spec = `<div><dt>Размер</dt><dd class="num">⌀${Math.round(p.diameter)} × ${Math.round(p.height)} мм</dd></div><div><dt>Плетение</dt><dd class="num">${p.rows} × ${p.waves}</dd></div><div><dt>Отверстие</dt><dd class="num">⌀${p.top_opening} мм</dd></div><div><dt>Вес</dt><dd class="num">${nf(f.grams)} г</dd></div>`;
      } else {
        const b = BASES[id];
        title = f.ru;
        label = `${f.name} · с цоколем`;
        about = `${f.about}. В сборе с цоколем на резьбе; цвета основания и цоколя выбираются отдельно.`;
        spec = `<div><dt>Высота</dt><dd class="num">${Math.round(b.bottom + b.height)} мм</dd></div><div><dt>⌀ основания</dt><dd class="num">${Math.round(b.diameter)} мм</dd></div><div><dt>⌀ цоколя</dt><dd class="num">${Math.round(b.bottom_d)} мм</dd></div><div><dt>Вес</dt><dd class="num">${nf(f.grams)} г</dd></div>`;
      }
      return `<article class="card part reveal" id="${kind}-${id}" data-part="${kind}" data-shape="${id}">
  <button class="part-media" type="button" data-open-part aria-label="${esc(title)}: выбрать цвет">
    <img src="/img/part_${kind}_${id}-480.webp" srcset="/img/part_${kind}_${id}-480.webp 480w, /img/part_${kind}_${id}.webp 900w" sizes="(max-width: 640px) 50vw, 25vw" width="900" height="900" alt="${esc(kind === "shade" ? `Плафон ${title}` : `Основание ${title} с цоколем`)}" loading="lazy" decoding="async"></button>
  <div class="part-body"><div class="kit-title"><h3>${esc(title)}</h3><span class="label">${esc(label)}</span></div>
    <p class="kit-note">${esc(about)}</p>
    <dl class="kit-spec">${spec}</dl>
    <div class="kit-buy"><span class="price num">${money(catalog.prices[kind])}</span><button class="btn small solid" type="button" data-open-part data-scramble><span class="s">${kind === "shade" ? "Выбрать цвет" : "Выбрать цвета"}</span></button></div>
  </div>
</article>`;
    })
    .join("\n");
}

const TG = process.env.VITE_ORDER_TG;

/** Facts for the stats strip and copy. */
export function facts() {
  const sets = catalog.kits.map((k) => {
    const s = catalog.shades[k.shade as keyof typeof catalog.shades];
    const b = catalog.bases[k.base as keyof typeof catalog.bases];
    return s.hours + b.hours;
  });
  const heights = Object.keys(SHADES).flatMap((s) => Object.keys(BASES).map((b) => BASES[b].bottom + BASES[b].height + SHADES[s].height));
  return {
    forms: Object.keys(SHADES).length * Object.keys(BASES).length,
    colors: palette.length,
    minH: Math.round(Math.min(...heights)),
    maxH: Math.round(Math.max(...heights)),
    minHours: nf(Math.min(...sets), 1),
    maxHours: nf(Math.max(...sets), 1),
    combos: (Object.keys(SHADES).length * Object.keys(BASES).length * palette.length ** 3).toLocaleString("ru-RU").replace(/\u00a0/g, " "),
    // how an order reaches the shop: Telegram bot via the server (Vercel) or a prefilled Telegram chat (static hosting)
    orderHow: TG
      ? `Добавьте комплект, свою лампу или детали в корзину и нажмите «Отправить в Telegram»: откроется чат с @${TG} с готовым текстом заказа, его остаётся отправить. Ответим там же и подтвердим состав, доставку и оплату.`
      : "Добавьте комплект, свою лампу или детали в корзину и отправьте заявку с контактами. Заявка сразу приходит нам; мы свяжемся, чтобы подтвердить состав, доставку и оплату.",
    privacyTransfer: TG
      ? `Сайт ничего не отправляет и не сохраняет: кнопка заказа открывает ваш Telegram с готовым текстом в чате с @${TG}, и сообщение отправляете вы сами. Сообщения хранятся в Telegram, пока они нужны для выполнения заказа.`
      : "После отправки формы сервер сайта пересылает заявку сообщением в закрытый чат магазина в Telegram. Сам сайт заявки не сохраняет. Сообщения хранятся в Telegram, пока они нужны для выполнения заказа.",
  };
}

export function fill(html: string) {
  const f = facts();
  return html
    .replace("<!--#header-->", header())
    .replace("<!--#footer-->", footer())
    .replace("<!--#kits-->", kitCards())
    .replace("<!--#parts-shade-->", partCards("shade"))
    .replace("<!--#parts-base-->", partCards("base"))
    .replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in f ? String(f[k as keyof typeof f]) : m));
}
