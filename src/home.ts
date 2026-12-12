import "./styles.css";
import "./home.css";
import { cart } from "./lib/cart";
import { BASES, BASE_META, KITS, LOCK_TURN, PART_RU, PRICES, PROFILES, SHADES, lampSpecs, money, swatch, url } from "./lib/catalog";
import type { LampView } from "./lib/lamp3d";
import { esc, initChrome, toast } from "./lib/ui";

initChrome();

// ---------------------------------------------------------------- kits catalogue
const kitsGrid = document.querySelector<HTMLElement>(".grid.kits")!;
kitsGrid.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const add = t.closest<HTMLElement>("[data-add-kit]");
  if (add) {
    const kit = KITS.find((k) => k.id === add.dataset.addKit)!;
    cart.add({ type: "kit", id: kit.id, qty: 1 });
    toast(`«${kit.ru}» в корзине`);
    return;
  }
  const light = t.closest<HTMLButtonElement>(".kit-light");
  if (!light) return;
  const s = state.get(light.closest<HTMLElement>(".kit")!)!;
  if (s.pinned) {
    // "Погасить" must darken the photo now, even with the pointer still on the card.
    s.pinned = false;
    s.hushed = s.hover;
  } else {
    s.pinned = true;
    s.hushed = false;
  }
  render();
});

// A card is lit when switched on, or while a mouse is over it (until "Погасить" hushes that hover).
// Labels are derived from what is on screen, so a lit photo never offers "Зажечь".
type KitLight = { pinned: boolean; hover: boolean; hushed: boolean };
const kitsLight = document.querySelector<HTMLButtonElement>("#kits-light")!;
const cards = [...kitsGrid.querySelectorAll<HTMLElement>(".kit")];
const state = new Map<HTMLElement, KitLight>(cards.map((c) => [c, { pinned: false, hover: false, hushed: false }]));
const isLit = (s: KitLight) => s.pinned || (s.hover && !s.hushed);

function render() {
  for (const [card, s] of state) {
    const on = isLit(s);
    card.classList.toggle("lit", on);
    const btn = card.querySelector<HTMLButtonElement>(".kit-light")!;
    btn.setAttribute("aria-pressed", String(s.pinned));
    btn.textContent = s.pinned ? "☾ Погасить" : on ? "☼ Не гасить" : "☼ Зажечь";
  }
  const all = [...state.values()].every(isLit);
  kitsLight.setAttribute("aria-pressed", String(all));
  kitsLight.textContent = all ? "☾ Погасить все лампы" : "☼ Зажечь все лампы";
}

kitsLight.addEventListener("click", () => {
  const on = ![...state.values()].every(isLit);
  for (const s of state.values()) {
    s.pinned = on;
    s.hushed = !on && s.hover;
  }
  render();
});

for (const [card, s] of state) {
  // Mouse only: a tap on a phone would otherwise light the card and leave it lit.
  card.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse") return;
    s.hover = true;
    render();
  });
  card.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse") return;
    s.hover = false;
    s.hushed = false;
    render();
  });
}
render();

// ---------------------------------------------------------------- kit window (same layout as the parts catalogue)
const km = document.querySelector<HTMLElement>(".kit-modal")!;
const kmOverlay = document.querySelector<HTMLElement>(".kit-overlay")!;
const kmView = document.querySelector<HTMLElement>("#km-view")!;
const kmLight = document.querySelector<HTMLButtonElement>("#km-light")!;
const $k = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
let kmLamp: LampView | undefined;
let kmKit: (typeof KITS)[number] | undefined;
let kmQty = 1;

function kmSync() {
  $k("km-qty").textContent = String(kmQty);
  $k("km-price").textContent = money(PRICES.kit * kmQty);
}

function kmSetLit(on: boolean) {
  kmView.classList.toggle("lit", on);
  kmLight.setAttribute("aria-pressed", String(on));
  kmLight.textContent = on ? "☾ Погасить" : "☼ Зажечь";
  kmLamp?.setLit(on);
}

async function openKit(id: string) {
  const k = KITS.find((x) => x.id === id)!;
  const s = lampSpecs(k.shade, k.base);
  kmKit = k;
  kmQty = 1;
  $k("km-kind").textContent = `Комплект · ${money(PRICES.kit)}`;
  $k("km-title").textContent = `«${k.ru}»`;
  $k("km-forms").textContent = `${SHADES[k.shade].ru} + ${BASES[k.base].ru}`;
  $k("km-colors").innerHTML = (["shade", "base", "plinth"] as const)
    .map((p) => {
      const c = swatch(k.colors[p]);
      return `<li><i class="sw" style="background:${c.hex}"></i><span>${PART_RU[p]}</span><b>${esc(c.ru)}</b><em>${c.en} · ${c.code}</em></li>`;
    })
    .join("");
  $k("km-note").textContent = k.note;
  $k("km-spec").innerHTML = [
    ["Высота", `${s.height} мм`], ["Ширина", `${s.diameter} мм`], ["⌀ цоколя", `${s.footprint} мм`],
    ["Вес", `${s.grams} г`], ["Патрон", "E27"], ["Лампочка", "LED A60 ≤ 8 Вт"],
  ].map(([a, b]) => `<div><dt>${a}</dt><dd class="num">${b}</dd></div>`).join("");
  $k<HTMLAnchorElement>("km-edit").href = url(`build?kit=${k.id}`);
  kmSync();
  kmOverlay.classList.add("open");
  km.classList.add("open");
  document.documentElement.style.overflow = "hidden";
  history.replaceState(null, "", `#kit-${k.id}`);
  if (!document.documentElement.classList.contains("webgl")) return;
  const { LampView } = await import("./lib/lamp3d");            // lazy chunk, shared with the hero
  kmLamp?.dispose();
  kmLamp = new LampView($k<HTMLCanvasElement>("kit-canvas"), { orbit: true, autoRotate: 0.3, frame: { pad: 1.25 } });
  kmSetLit(false);
  await kmLamp.set({ shade: k.shade, base: k.base, colors: k.colors });
  $k("km-add").focus({ preventScroll: true });
}

function closeKit() {
  kmOverlay.classList.remove("open");
  km.classList.remove("open");
  document.documentElement.style.overflow = "";
  kmLamp?.dispose();
  kmLamp = undefined;
}

kitsGrid.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("a, button")) return;                            // card buttons keep their own action
  const card = t.closest<HTMLElement>(".kit");
  if (card) void openKit(card.dataset.kit!);
});
kitsGrid.addEventListener("keydown", (e) => {
  const media = (e.target as HTMLElement).closest<HTMLElement>("[data-open-kit]");
  if (media && (e.key === "Enter" || e.key === " ")) e.preventDefault(), void openKit(media.closest<HTMLElement>(".kit")!.dataset.kit!);
});
document.querySelectorAll("[data-kit-close]").forEach((el) => el.addEventListener("click", closeKit));
document.addEventListener("keydown", (e) => e.key === "Escape" && km.classList.contains("open") && closeKit());
kmLight.addEventListener("click", () => kmSetLit(!kmView.classList.contains("lit")));
$k("km-minus").addEventListener("click", () => ((kmQty = Math.max(1, kmQty - 1)), kmSync()));
$k("km-plus").addEventListener("click", () => ((kmQty = Math.min(20, kmQty + 1)), kmSync()));
$k("km-add").addEventListener("click", () => {
  if (!kmKit) return;
  cart.add({ type: "kit", id: kmKit.id, qty: kmQty });
  toast(`«${kmKit.ru}» в корзине`);
  closeKit();
});

// ---------------------------------------------------------------- hero
const hero = document.querySelector<HTMLElement>("#hero")!;
const stage = hero.querySelector<HTMLElement>(".hero-stage")!;
const canvas = hero.querySelector<HTMLCanvasElement>(".hero-canvas")!;
const center = hero.querySelector<HTMLElement>(".hero-center")!;
const hud = hero.querySelector<HTMLElement>("#hud")!;
const bar = hero.querySelector<HTMLElement>("#hero-progress")!;
const lightBtn = hero.querySelector<HTMLButtonElement>("#hero-light")!;
const header = document.querySelector<HTMLElement>(".header")!;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const HERO_KIT = KITS.find((k) => k.id === "porcini")!;
let manualLight: boolean | null = null;

type Callout = { key: string; el: HTMLElement; line: SVGLineElement; dx: number; dy: number };

function makeCallouts(): Callout[] {
  const defs: [string, number, number][] = [["shade", 70, -46], ["lock", 84, 18], ["base", -96, -30], ["plinth", -84, 34]];
  return defs.map(([key, dx, dy], i) => {
    const el = document.createElement("div");
    el.className = "callout";
    el.innerHTML = `<svg width="1" height="1"><line x1="0" y1="0" x2="${dx}" y2="${dy}"/></svg><span class="dot"></span>
      <div class="tag" style="left:${dx}px;top:${dy}px;transform:translate(${dx < 0 ? "-100%" : "0"}, -50%);padding:${dx < 0 ? "0 10px 0 0" : "0 0 0 10px"};text-align:${dx < 0 ? "right" : "left"}"><span class="n">${String(i + 1).padStart(2, "0")}</span><b></b><em></em></div>`;
    hud.append(el);
    return { key, el, line: el.querySelector("line")!, dx, dy };
  });
}

function calloutText(key: string): [string, string] {
  const k = HERO_KIT;
  const p = PROFILES[k.shade];
  const b = BASE_META[k.base];
  switch (key) {
    case "shade": return [`Плафон ${SHADES[k.shade].ru}`, `${p.rows} рядов × ${p.waves} волн, стенка 0,55 мм`];
    case "lock": return ["Замок", `поворот ${LOCK_TURN}°, три пружинных язычка`];
    case "base": return [`Основание ${BASES[k.base].ru}`, `бархат 0,25 мм · патрон E27 · ⌀${Math.round(b.diameter)} мм`];
    default: return ["Цоколь", "резьба шаг 3 мм, 3 оборота · логотип"];
  }
}

async function startHero() {
  if (!document.documentElement.classList.contains("webgl")) return;   // set in <head>; the poster stays
  const { LampView } = await import("./lib/lamp3d");            // lazy chunk: three.js loads after first paint
  const view = new LampView(canvas, { autoRotate: reduced ? 0 : 0.22, frame: { pad: 1.55, yBias: 0.04 } });
  // full-screen canvas: the lamp stands right of the headline on wide screens, above it on narrow ones
  const wide = matchMedia("(min-width: 861px)");
  const place = () => (wide.matches ? view.setScreenCenter(0.66, 0.5) : view.setScreenCenter(0.5, 0.32));
  wide.addEventListener("change", place);
  place();
  const callouts = makeCallouts();

  let hudOpacity = 0;
  view.onFrame = () => {
    const a = view.anchors();
    for (const c of callouts) {
      const p = a[c.key];
      if (!p) continue;
      c.el.style.transform = `translate(${p.x + canvas.offsetLeft}px, ${p.y + canvas.offsetTop}px)`;
      c.el.style.opacity = String(hudOpacity);
    }
  };

  for (const c of callouts) {
    const [title, sub] = calloutText(c.key);
    c.el.querySelector("b")!.textContent = title;
    c.el.querySelector("em")!.textContent = sub;
  }
  await view.set({ shade: HERO_KIT.shade, base: HERO_KIT.base, colors: HERO_KIT.colors });
  // reveal once the first frame is actually on the canvas (two rAFs: render, then composite)
  requestAnimationFrame(() => requestAnimationFrame(() => canvas.classList.add("ready")));

  const applyLit = (on: boolean) => {
    view.setLit(on);
    stage.classList.toggle("lit", on);
    header.classList.toggle("dark", on && scrollY < hero.offsetHeight - innerHeight);
    lightBtn.setAttribute("aria-pressed", String(on));
    lightBtn.textContent = on ? "☾ Погасить лампу" : "☼ Зажечь лампу";
  };
  lightBtn.addEventListener("click", () => {
    manualLight = !stage.classList.contains("lit");
    applyLit(manualLight);
  });

  // scroll (1.9 screens): 0–10% hold · 10–48% take apart (callouts) · 48–66% hold · 66–83% put together ·
  // 76%+ light on, then half a screen lit before the page moves on
  const ramp = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const onScroll = () => {
    const total = hero.offsetHeight - innerHeight;
    const p = Math.min(1, Math.max(0, -hero.getBoundingClientRect().top / total));
    bar.style.width = `${p * 100}%`;
    const apart = ramp(p, 0.1, 0.48) * (1 - ramp(p, 0.66, 0.83));
    view.setExplode(apart);
    hudOpacity = ramp(apart, 0.6, 1);
    center.style.opacity = String(1 - ramp(p, 0.04, 0.2));
    center.style.pointerEvents = p > 0.15 ? "none" : "";
    if (manualLight === null) applyLit(p > 0.76);
    else header.classList.toggle("dark", manualLight && p < 1);
    view.onFrame?.();
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  onScroll();
}

startHero().catch((e) => {
  console.error("hero 3D", e);
  document.documentElement.classList.remove("webgl");            // show the rendered poster instead
});
