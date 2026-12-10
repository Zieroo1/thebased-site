import "./styles.css";
import "./home.css";
import { cart } from "./lib/cart";
import { KITS, LOCK_TURN, PROFILES, BASE_META, SHADES, BASES } from "./lib/catalog";
import { initChrome, toast } from "./lib/ui";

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
  if (light) setLit(light.closest<HTMLElement>(".kit")!, !light.closest(".kit")!.classList.contains("lit"));
});

// One state: each card is lit or not. Every label says what clicking it will do, derived from that state.
const kitsLight = document.querySelector<HTMLButtonElement>("#kits-light")!;
const cards = [...kitsGrid.querySelectorAll<HTMLElement>(".kit")];
function setLit(card: HTMLElement, on: boolean) {
  card.classList.toggle("lit", on);
  const btn = card.querySelector<HTMLButtonElement>(".kit-light")!;
  btn.setAttribute("aria-pressed", String(on));
  btn.textContent = on ? "☾ Выключить" : "☼ Включить";
  const all = cards.every((c) => c.classList.contains("lit"));
  kitsLight.setAttribute("aria-pressed", String(all));
  kitsLight.textContent = all ? "☾ Выключить свет во всех лампах" : "☼ Включить свет во всех лампах";
}
kitsLight.addEventListener("click", () => {
  const on = !cards.every((c) => c.classList.contains("lit"));
  cards.forEach((c) => setLit(c, on));
});
cards.forEach((c) => setLit(c, false));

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
    lightBtn.innerHTML = `${on ? "☾" : "☼"} Свет: <b>${on ? "вкл" : "выкл"}</b>`;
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
