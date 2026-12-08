import "./styles.css";
import "./parts.css";
import { cart } from "./lib/cart";
import { BASES, BASE_META, PALETTE, PART_RU, PRICES, PROFILES, SHADES, money, swatch, type Colors, type Part } from "./lib/catalog";
import { LampView } from "./lib/lamp3d";
import { esc, initChrome, toast } from "./lib/ui";

initChrome();

type Kind = "shade" | "base";            // what the catalogue sells: a shade, or a base screwed into its plinth
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const modal = $(".part-modal");
const overlay = $(".part-overlay");
const nf = (n: number) => n.toString().replace(".", ",");

let view: LampView | undefined;
let current: { kind: Kind; shape: string; colors: Colors; editing: Part; qty: number } | undefined;

$("#pm-palette").innerHTML = PALETTE.map(
  (c) => `<button type="button" class="swatch-btn" role="radio" data-code="${c.code}" style="background:${c.hex}" aria-label="${esc(c.ru)} — ${c.en} ${c.code}" title="${esc(c.ru)} · ${c.en}"></button>`,
).join("");

function details(kind: Kind, shape: string) {
  if (kind === "shade") {
    const p = PROFILES[shape];
    const f = SHADES[shape];
    return {
      title: `Плафон ${f.ru}`,
      about: `${f.about}. Плетёная стенка: ${p.rows} рядов по ${p.waves} волн.`,
      spec: [["Диаметр", `${Math.round(p.diameter)} мм`], ["Высота", `${Math.round(p.height)} мм`], ["Отверстие сверху", `⌀${p.top_opening} мм`],
        ["Вес", `${nf(f.grams)} г`], ["Печать", `${nf(f.hours)} ч`], ["Лампочка", "LED A60 ≤ 8 Вт"]],
      fit: "Подходит ко всем семи основаниям: замок одинаковый во всей коллекции. Ставится поворотом на 60° по часовой стрелке до щелчка.",
    };
  }
  const f = BASES[shape];
  const b = BASE_META[shape];
  return {
    title: `Основание ${f.ru}`,
    about: `${f.about}, в сборе с цоколем. Бархатные рёбра, гнездо под кольцо патрона E27, паз для плоского шнура сзади, логотип на ободе цоколя.`,
    spec: [["Высота в сборе", `${Math.round(b.bottom + b.height)} мм`], ["⌀ основания", `${Math.round(b.diameter)} мм`], ["⌀ цоколя", `${Math.round(b.bottom_d)} мм`],
      ["Вес", `${nf(f.grams)} г`], ["Печать", `${nf(f.hours)} ч`], ["Патрон", "E27"]],
    fit: "Основание вкручивается в свой цоколь (резьба шагом 3 мм, 3 оборота) и продаётся только с ним. Принимает любой из восьми плафонов.",
  };
}

function syncModal() {
  if (!current) return;
  const { kind, colors, editing } = current;
  const tabs = $("#pm-tabs");
  tabs.hidden = kind === "shade";
  if (kind === "base")
    tabs.innerHTML = (["base", "plinth"] as const).map(
      (p) => `<button type="button" class="part-tab" role="tab" data-part="${p}" aria-selected="${p === editing}"><span class="label">${PART_RU[p]}</span>
        <b><i class="sw" style="background:${swatch(colors[p]).hex}"></i>${esc(swatch(colors[p]).ru)}</b></button>`,
    ).join("");
  const c = swatch(colors[editing]);
  $("#pm-color").textContent = `${kind === "base" ? `${PART_RU[editing].toLowerCase()} · ` : ""}${c.ru} · ${c.en} ${c.code}`;
  document.querySelectorAll<HTMLElement>("#pm-palette .swatch-btn").forEach((el) => el.setAttribute("aria-checked", String(el.dataset.code === c.code)));
  $("#pm-qty").textContent = String(current.qty);
  $("#pm-price").textContent = money(PRICES[kind] * current.qty);
  view?.setColors(colors);
}

async function open(kind: Kind, shape: string) {
  current = { kind, shape, colors: { shade: "11100", base: "11103", plinth: "11101" }, editing: kind, qty: 1 };
  const d = details(kind, shape);
  $("#pm-kind").textContent = `${kind === "shade" ? "Плафон" : "Основание с цоколем"} · ${money(PRICES[kind])}`;
  $("#pm-title").textContent = d.title;
  $("#pm-about").textContent = d.about;
  $("#pm-spec").innerHTML = d.spec.map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${esc(v)}</dd></div>`).join("");
  $("#pm-fit").textContent = d.fit;
  overlay.classList.add("open");
  modal.classList.add("open");
  document.documentElement.style.overflow = "hidden";
  history.replaceState(null, "", `#${kind}-${shape}`);
  view?.dispose();
  view = new LampView($<HTMLCanvasElement>("#part-canvas"), { orbit: true, only: kind, autoRotate: 0.3, frame: { pad: 1.45 } });
  syncModal();
  await view.set({ shade: kind === "shade" ? shape : "puff", base: kind === "base" ? shape : "drum", colors: current.colors });
  syncModal();
  $<HTMLButtonElement>("#pm-add").focus();
}

function close() {
  overlay.classList.remove("open");
  modal.classList.remove("open");
  document.documentElement.style.overflow = "";
  view?.dispose();
  view = undefined;
}

document.querySelector("main")!.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-open-part]");
  if (!btn) return;
  const card = btn.closest<HTMLElement>("[data-part]")!;
  void open(card.dataset.part as Kind, card.dataset.shape!);
});
document.querySelectorAll("[data-part-close]").forEach((el) => el.addEventListener("click", close));
document.addEventListener("keydown", (e) => e.key === "Escape" && modal.classList.contains("open") && close());
$("#pm-tabs").addEventListener("click", (e) => {
  const tab = (e.target as HTMLElement).closest<HTMLElement>("[data-part]");
  if (tab && current) (current.editing = tab.dataset.part as Part), syncModal();
});
$("#pm-palette").addEventListener("click", (e) => {
  const sw = (e.target as HTMLElement).closest<HTMLElement>("[data-code]");
  if (sw && current) (current.colors = { ...current.colors, [current.editing]: sw.dataset.code! }), syncModal();
});
$("#pm-minus").addEventListener("click", () => current && ((current.qty = Math.max(1, current.qty - 1)), syncModal()));
$("#pm-plus").addEventListener("click", () => current && ((current.qty = Math.min(20, current.qty + 1)), syncModal()));
$("#pm-add").addEventListener("click", () => {
  if (!current) return;
  const { kind, shape, colors, qty } = current;
  if (kind === "shade") cart.add({ type: "shade", shape, color: colors.shade, qty });
  else cart.add({ type: "base", shape, color: colors.base, plinth: colors.plinth, qty });
  toast(kind === "shade" ? "Плафон в корзине" : "Основание с цоколем в корзине");
  close();
});
