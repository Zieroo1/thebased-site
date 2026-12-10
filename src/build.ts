import "./styles.css";
import "./build.css";
import { cart } from "./lib/cart";
import {
  BASES, BASE_META, KITS, PALETTE, PART_RU, PRICES, PROFILES, SHADES, buildUrl, lampSpecs, money, swatch, url,
  type Colors, type Part,
} from "./lib/catalog";
import { LampView } from "./lib/lamp3d";
import { esc, initChrome, toast, wireScramble } from "./lib/ui";

initChrome();

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const PARTS: Part[] = ["shade", "base", "plinth"];

// ---------------------------------------------------------------- state (URL is the source of truth for sharing)
interface State { shade: string; base: string; colors: Colors }
function fromUrl(): State {
  const q = new URLSearchParams(location.search);
  const kit = KITS.find((k) => k.id === q.get("kit")) ?? KITS[0];
  const code = (v: string | null, fallback: string) => (v && PALETTE.some((c) => c.code === v) ? v : fallback);
  return {
    shade: q.get("shade") && q.get("shade")! in SHADES ? q.get("shade")! : kit.shade,
    base: q.get("base") && q.get("base")! in BASES ? q.get("base")! : kit.base,
    colors: { shade: code(q.get("sc"), kit.colors.shade), base: code(q.get("bc"), kit.colors.base), plinth: code(q.get("pc"), kit.colors.plinth) },
  };
}
let state = fromUrl();
let part: Part = "shade";

// ---------------------------------------------------------------- 3D
const viewport = $(".viewport");
const view = new LampView($<HTMLCanvasElement>("#lamp"), { orbit: true, frame: { pad: 1.3 } });

// ---------------------------------------------------------------- panel markup
$("#presets").innerHTML = KITS.map(
  (k) => `<button type="button" class="preset" data-kit="${k.id}"><span class="swatches">${[k.colors.shade, k.colors.base, k.colors.plinth]
    .map((c) => `<i class="sw" style="background:${swatch(c).hex}"></i>`).join("")}</span>${esc(k.ru)}</button>`,
).join("");

$("#shade-forms").innerHTML = Object.entries(SHADES).map(([id, f]) => {
  const p = PROFILES[id];
  return `<button type="button" class="form-opt" role="radio" data-shade="${id}" aria-checked="false">
    <img src="${url(`img/part_shade_${id}-480.webp`)}" alt="" width="480" height="480" loading="lazy"><span>${f.ru}</span><small class="num">⌀${Math.round(p.diameter)}×${Math.round(p.height)}</small></button>`;
}).join("");

$("#base-forms").innerHTML = Object.entries(BASES).map(([id, f]) => {
  const b = BASE_META[id];
  return `<button type="button" class="form-opt" role="radio" data-base="${id}" aria-checked="false">
    <img src="${url(`img/part_base_${id}-480.webp`)}" alt="" width="480" height="480" loading="lazy"><span>${f.ru}</span><small class="num">⌀${Math.round(b.diameter)}×${Math.round(b.bottom + b.height)}</small></button>`;
}).join("");

$("#palette").innerHTML = PALETTE.map(
  (c) => `<button type="button" class="swatch-btn" role="radio" data-code="${c.code}" style="background:${c.hex}" aria-label="${esc(c.ru)} — ${c.en} ${c.code}" title="${esc(c.ru)} · ${c.en}"></button>`,
).join("");

// ---------------------------------------------------------------- render state into the panel
function sync(opts: { geometry?: boolean } = {}) {
  const { shade, base, colors } = state;
  history.replaceState(null, "", buildUrl(shade, base, colors));
  document.querySelectorAll<HTMLElement>("[data-shade]").forEach((el) => el.setAttribute("aria-checked", String(el.dataset.shade === shade)));
  document.querySelectorAll<HTMLElement>("[data-base]").forEach((el) => el.setAttribute("aria-checked", String(el.dataset.base === base)));
  $("#shade-name").textContent = `${SHADES[shade].name} · ${SHADES[shade].about.toLowerCase()}`;
  $("#base-name").textContent = BASES[base].name;
  $("#part-tabs").innerHTML = PARTS.map(
    (p) => `<button type="button" class="part-tab" role="tab" data-part="${p}" aria-selected="${p === part}"><span class="label">${PART_RU[p]}</span>
      <b><i class="sw" style="background:${swatch(colors[p]).hex}"></i>${esc(swatch(colors[p]).ru)}</b></button>`,
  ).join("");
  document.querySelectorAll<HTMLElement>(".swatch-btn").forEach((el) => el.setAttribute("aria-checked", String(el.dataset.code === colors[part])));
  const c = swatch(colors[part]);
  $("#color-name").innerHTML = `${PART_RU[part]}: <b>${esc(c.ru)}</b> <span>· Bambu Lab PLA Matte ${c.en} · ${c.code} · ${c.hex.toUpperCase()}</span>`;
  const kit = KITS.find((k) => k.shade === shade && k.base === base && k.colors.shade === colors.shade && k.colors.base === colors.base && k.colors.plinth === colors.plinth);
  document.querySelectorAll<HTMLElement>(".preset").forEach((el) => el.classList.toggle("on", el.dataset.kit === kit?.id));

  const s = lampSpecs(shade, base);
  $("#vp-title").textContent = `${SHADES[shade].ru} + ${BASES[base].ru}${kit ? ` · «${kit.ru}»` : ""}`;
  $("#vp-dims").innerHTML = `H ${s.height} мм<br>⌀ ${s.diameter} мм<br>${s.grams} г`;
  $("#specs").innerHTML = [
    ["Высота", `${s.height} мм`], ["Ширина", `${s.diameter} мм`], ["Цоколь", `⌀${s.footprint} мм`], ["Вес", `${s.grams} г`],
    ["Патрон", "E27, LED ≤ 8 Вт"],
  ].map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join("");
  $("#warn").hidden = !s.tippy;
  $("#price").textContent = money(PRICES.custom);
  const done = view.set({ shade, base, colors });
  if (opts.geometry) done.then(() => $("#vp-loading").classList.add("gone")).catch(showError);
}

function showError(e: unknown) {
  console.error(e);
  const el = $("#vp-loading");
  el.classList.remove("gone");
  el.textContent = "Не удалось загрузить 3D-модель. Обновите страницу.";
}

// ---------------------------------------------------------------- interactions
document.querySelector(".panel")!.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const kitBtn = t.closest<HTMLElement>("[data-kit]");
  if (kitBtn) {
    const k = KITS.find((x) => x.id === kitBtn.dataset.kit)!;
    state = { shade: k.shade, base: k.base, colors: { ...k.colors } };
    return sync({ geometry: true });
  }
  const sh = t.closest<HTMLElement>("[data-shade]");
  if (sh) return (state = { ...state, shade: sh.dataset.shade! }), sync({ geometry: true });
  const ba = t.closest<HTMLElement>("[data-base]");
  if (ba) return (state = { ...state, base: ba.dataset.base! }), sync({ geometry: true });
  const tab = t.closest<HTMLElement>("[data-part]");
  if (tab) return (part = tab.dataset.part as Part), sync();
  const sw = t.closest<HTMLElement>("[data-code]");
  if (sw) {
    state = { ...state, colors: { ...state.colors, [part]: sw.dataset.code! } };
    return sync();
  }
});

$("#random").addEventListener("click", () => {
  const pick = () => PALETTE[(Math.random() * PALETTE.length) | 0].code;
  state = { ...state, colors: { shade: pick(), base: pick(), plinth: pick() } };
  sync();
});

const lightBtn = $("#t-light");
lightBtn.addEventListener("click", () => {
  const on = !viewport.classList.contains("lit");
  viewport.classList.toggle("lit", on);
  lightBtn.setAttribute("aria-pressed", String(on));
  lightBtn.textContent = on ? "☾ Погасить" : "☼ Зажечь";
  view.setLit(on);
});
const explodeBtn = $("#t-explode");
explodeBtn.addEventListener("click", () => {
  const on = explodeBtn.getAttribute("aria-pressed") !== "true";
  explodeBtn.setAttribute("aria-pressed", String(on));
  explodeBtn.textContent = on ? "⇕ Собрать" : "⇕ Разобрать";
  view.setExplode(on ? 1 : 0);
});
$("#t-reset").addEventListener("click", () => view.frame(false));

$("#add").addEventListener("click", () => {
  cart.add({ type: "custom", shade: state.shade, base: state.base, colors: { ...state.colors }, qty: 1, thumb: view.snapshot() });
  toast("Лампа в корзине");
});
$("#share").addEventListener("click", async () => {
  const link = location.origin + buildUrl(state.shade, state.base, state.colors);
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: "Моя лампа the Based", url: link });
    else {
      await navigator.clipboard.writeText(link);
      toast("Ссылка скопирована");
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return;     // share sheet dismissed
    prompt("Ссылка на вашу лампу:", link);
  }
});

wireScramble();
sync({ geometry: true });
