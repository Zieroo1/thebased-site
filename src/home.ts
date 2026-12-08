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
  if (light) {
    const card = light.closest(".kit")!;
    light.setAttribute("aria-pressed", String(card.classList.toggle("lit")));
  }
});
const kitsLight = document.querySelector<HTMLButtonElement>("#kits-light")!;
kitsLight.addEventListener("click", () => {
  const on = kitsGrid.classList.toggle("all-lit");
  kitsLight.setAttribute("aria-pressed", String(on));
  kitsLight.textContent = on ? "☾ Выключить свет" : "☼ Включить свет во всех лампах";
});

// ---------------------------------------------------------------- hero
const hero = document.querySelector<HTMLElement>("#hero")!;
const stage = hero.querySelector<HTMLElement>(".hero-stage")!;
const canvas = hero.querySelector<HTMLCanvasElement>(".hero-canvas")!;
const poster = hero.querySelector<HTMLElement>(".hero-poster")!;
const center = hero.querySelector<HTMLElement>(".hero-center")!;
const hud = hero.querySelector<HTMLElement>("#hud")!;
const bar = hero.querySelector<HTMLElement>("#hero-progress")!;
const lightBtn = hero.querySelector<HTMLButtonElement>("#hero-light")!;
const header = document.querySelector<HTMLElement>(".header")!;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const HERO_KIT = KITS.find((k) => k.id === "porcini")!;
let manualLight: boolean | null = null;

function supportsWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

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
  if (!supportsWebGL()) return;                                 // the poster render stays
  const { LampView } = await import("./lib/lamp3d");            // lazy chunk: three.js loads after the poster paints
  const view = new LampView(canvas, { autoRotate: reduced ? 0 : 0.22, frame: { pad: 1.55, yBias: 0.04 } });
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
  canvas.classList.add("ready");
  poster.classList.add("gone");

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

  // scroll: 0–8% hold · 8–38% take apart (callouts) · 38–52% hold · 52–66% put together · 60%+ light on
  const ramp = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const onScroll = () => {
    const total = hero.offsetHeight - innerHeight;
    const p = Math.min(1, Math.max(0, -hero.getBoundingClientRect().top / total));
    bar.style.width = `${p * 100}%`;
    const apart = ramp(p, 0.08, 0.38) * (1 - ramp(p, 0.52, 0.66));
    view.setExplode(apart);
    hudOpacity = ramp(apart, 0.6, 1);
    center.style.opacity = String(1 - ramp(p, 0.03, 0.16));
    center.style.pointerEvents = p > 0.12 ? "none" : "";
    if (manualLight === null) applyLit(p > 0.6);
    else header.classList.toggle("dark", manualLight && p < 1);
    view.onFrame?.();
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  onScroll();
}

startHero().catch((e) => console.error("hero 3D", e));
