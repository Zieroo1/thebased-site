import { BASES, KITS, PRICES, SHADES, buildUrl, swatch, url, type Colors } from "./catalog";

export type CartItem =
  | { type: "kit"; id: string; qty: number }
  | { type: "custom"; shade: string; base: string; colors: Colors; qty: number; thumb?: string }
  | { type: "shade"; shape: string; color: string; qty: number }
  | { type: "base"; shape: string; color: string; plinth: string; qty: number };   // base screwed into its plinth

const KEY = "thebased.cart.v2";
const listeners = new Set<(items: CartItem[]) => void>();

function read(): CartItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

let items: CartItem[] = read();

function save() {
  localStorage.setItem(KEY, JSON.stringify(items));
  listeners.forEach((f) => f(items));
}

/** Same product (kit, configuration or part in a colour) — merged into one line. */
function sameProduct(a: CartItem, b: CartItem) {
  if (a.type !== b.type) return false;
  if (a.type === "kit" && b.type === "kit") return a.id === b.id;
  if (a.type === "custom" && b.type === "custom")
    return a.shade === b.shade && a.base === b.base && a.colors.shade === b.colors.shade &&
      a.colors.base === b.colors.base && a.colors.plinth === b.colors.plinth;
  if (a.type === "shade" && b.type === "shade") return a.shape === b.shape && a.color === b.color;
  if (a.type === "base" && b.type === "base") return a.shape === b.shape && a.color === b.color && a.plinth === b.plinth;
  return false;
}

export const cart = {
  items: () => items,
  count: () => items.reduce((s, i) => s + i.qty, 0),
  total: () => items.reduce((s, i) => s + i.qty * PRICES[i.type], 0),
  add(item: CartItem) {
    const hit = items.find((i) => sameProduct(i, item));
    if (hit) hit.qty = Math.min(20, hit.qty + item.qty);
    else items = [...items, item];
    save();
  },
  setQty(index: number, qty: number) {
    if (qty <= 0) items = items.filter((_, i) => i !== index);
    else items[index].qty = Math.min(20, qty);
    save();
  },
  clear() {
    items = [];
    save();
  },
  subscribe(f: (items: CartItem[]) => void) {
    listeners.add(f);
    return () => listeners.delete(f);
  },
};

window.addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  items = read();
  listeners.forEach((f) => f(items));
});

/** Title, colour lines, picture and link of a cart line. */
export function describe(item: CartItem) {
  if (item.type === "kit") {
    const k = KITS.find((x) => x.id === item.id)!;
    return {
      title: `Комплект «${k.ru}»`,
      lines: [`${SHADES[k.shade].ru} + ${BASES[k.base].ru}`],
      colors: [k.colors.shade, k.colors.base, k.colors.plinth],
      img: url(`img/kit_${k.id}_day-480.webp`),
      href: url(`#kit-${k.id}`),
    };
  }
  if (item.type === "custom") {
    return {
      title: "Своя лампа",
      lines: [`${SHADES[item.shade].ru} + ${BASES[item.base].ru}`],
      colors: [item.colors.shade, item.colors.base, item.colors.plinth],
      img: item.thumb,
      href: buildUrl(item.shade, item.base, item.colors),
    };
  }
  if (item.type === "shade") {
    return {
      title: `Плафон «${SHADES[item.shape].ru}»`,
      lines: [SHADES[item.shape].about, swatch(item.color).ru],
      colors: [item.color],
      img: url(`img/part_shade_${item.shape}-480.webp`),
      href: url(`parts#shade-${item.shape}`),
    };
  }
  return {
    title: `Основание «${BASES[item.shape].ru}» с цоколем`,
    lines: [`Основание — ${swatch(item.color).ru}`, `Цоколь — ${swatch(item.plinth).ru}`],
    colors: [item.color, item.plinth],
    img: url(`img/part_base_${item.shape}-480.webp`),
    href: url(`parts#base-${item.shape}`),
  };
}
