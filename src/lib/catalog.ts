import catalog from "../data/catalog.json";
import palette from "../data/bambu_pla_matte.json";
import meta from "../data/lamp_meta.json";
import shadeProfiles from "../data/shades.json";

export type Part = "shade" | "base" | "plinth";
export type Colors = Record<Part, string>;
export interface Swatch { code: string; en: string; ru: string; hex: string }
export interface Form { name: string; ru: string; about: string; hours: number; grams: number }
export interface Kit { id: string; name: string; ru: string; shade: string; base: string; colors: Colors; note: string }
export interface ShadeProfile {
  diameter: number; height: number; rows: number; waves: number; top_opening: number; narrowest: number;
  top: number; floor_r: number; outer: [number, number][]; inner: [number, number][];
}
export interface BaseMeta { height: number; total: number; bottom: number; diameter: number; bottom_d: number; top_r: number }

export const PRICES = catalog.prices;
export const CURRENCY = catalog.currency;
export const SHADES = catalog.shades as Record<string, Form>;
export const BASES = catalog.bases as Record<string, Form>;
export const KITS = catalog.kits as Kit[];
export const PALETTE = palette as Swatch[];
export const PROFILES = shadeProfiles as unknown as Record<string, ShadeProfile>;  // JSON tuples widen to number[][]
export const BASE_META = meta.bases as Record<string, BaseMeta>;
export const LOCK_TURN = meta.lock_turn;
export const PART_RU: Record<Part, string> = { shade: "Плафон", base: "Основание", plinth: "Цоколь" };

const BY_CODE = new Map(PALETTE.map((c) => [c.code, c]));
export const swatch = (code: string): Swatch => BY_CODE.get(code) ?? PALETTE[0];
export const money = (n: number) => `${n.toLocaleString("ru-RU")} ${CURRENCY}`;

/** Assembled lamp: shade seat over the table, total height, widest part, weight and print time. */
export function lampSpecs(shade: string, base: string) {
  const b = BASE_META[base];
  const p = PROFILES[shade];
  const seat = b.bottom + b.height;
  return {
    height: Math.round(seat + p.height),
    diameter: Math.round(Math.max(p.diameter, b.diameter)),
    footprint: Math.round(b.bottom_d),
    grams: Math.round(SHADES[shade].grams + BASES[base].grams),
    hours: Math.round((SHADES[shade].hours + BASES[base].hours) * 10) / 10,
    // Tall shades on narrow plinths tip easily (assembly notes: tower + column, 410 mm on ⌀88 mm).
    tippy: (seat + p.height) / b.bottom_d > 3.6,
  };
}

/** Site path under the deploy base (`/` on Vercel, `/thebased-site/` on GitHub Pages). */
export const url = (path: string) => import.meta.env.BASE_URL + path.replace(/^\//, "");

/** Shareable constructor URL for a configuration. */
export function buildUrl(shade: string, base: string, c: Colors) {
  return url(`build?shade=${shade}&base=${base}&sc=${c.shade}&bc=${c.base}&pc=${c.plinth}`);
}
