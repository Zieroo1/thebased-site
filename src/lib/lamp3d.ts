// Real-time lamp: shade lathed from the printable STL profile with the woven wall in the shader,
// base and plinth from decimated print meshes (public/models), Bambu PLA Matte colours, day/night lighting.
import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BASE_META, LOCK_TURN, PROFILES, swatch, url, type Colors } from "./catalog";

// The canvas is transparent: the page paints the background (day #d7dadf / night #07090c) so it matches the CSS exactly.
const DAY_BG = "#d7dadf";
const NIGHT_BG = "#07090c";
const MM = 0.001;
const ROW = 0.8;              // mm per woven row (4 layers x 0.2 mm)
const FOOT = 3.0;             // solid foot under the weave, mm
const RIM = 5.0;              // solid rim over the weave, mm
const BULB_Z = 75;            // bulb centre over the shade seat, mm (A60 in the E27 socket)
const EXPLODE_LIFT = 0.125;   // m the shade rises when the lamp is taken apart (base 0.05 + clearance)

/** Bambu hex (sRGB) -> linear albedo of matte PLA. Floor 0.035: real matte black PLA reflects a few percent (Cycles'
 *  AgX lifts blacks on its own; the neutral tone mapping here does not). */
function albedo(code: string, target = new THREE.Color()) {
  target.set(swatch(code).hex);                     // ColorManagement converts sRGB hex to linear
  target.r = 0.035 + 0.8 * target.r;
  target.g = 0.035 + 0.8 * target.g;
  target.b = 0.035 + 0.8 * target.b;
  return target;
}
const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

// ---------------------------------------------------------------- shade geometry
/** The STL envelope (percentiles of vertex radius) steps from row to row; lathed as is, every step tilts the normal and shows as a
 *  ring of latitude. Resample every row (0.8 mm) and Gaussian-smooth (σ = 1.6 mm): the form stays, the relief of the
 *  rows comes from the weave texture. */
function smoothProfile(pts: [number, number][]): [number, number][] {
  const z0 = pts[0][1];
  const z1 = pts[pts.length - 1][1];
  const n = Math.max(2, Math.round((z1 - z0) / ROW) + 1);
  const r: number[] = [];
  for (let i = 0, j = 0; i < n; i++) {
    const z = z0 + ((z1 - z0) * i) / (n - 1);
    while (j < pts.length - 2 && pts[j + 1][1] < z) j++;
    const [ra, za] = pts[j];
    const [rb, zb] = pts[j + 1];
    r.push(ra + (rb - ra) * Math.min(1, Math.max(0, (z - za) / Math.max(zb - za, 1e-6))));
  }
  const sigma = 2;                                   // samples
  const k = Array.from({ length: 7 }, (_, i) => Math.exp(-((i - 3) ** 2) / (2 * sigma * sigma)));
  return r.map((_, i) => {
    let s = 0;
    let w = 0;
    for (let d = -3; d <= 3; d++) {
      const ii = Math.min(n - 1, Math.max(0, i + d));
      s += r[ii] * k[d + 3];
      w += k[d + 3];
    }
    return [s / w, z0 + ((z1 - z0) * i) / (n - 1)];
  });
}

const shadeGeoCache = new Map<string, THREE.BufferGeometry>();

function shadeGeometry(shape: string): THREE.BufferGeometry {
  const hit = shadeGeoCache.get(shape);
  if (hit) return hit;
  const p = PROFILES[shape];
  const v = (r: number, z: number) => new THREE.Vector2(r * MM, z * MM);
  const outer = smoothProfile(p.outer);
  const inner = smoothProfile(p.inner);
  const ro0 = outer[0][0];
  const ri0 = inner[0][0];
  const roT = outer[outer.length - 1][0];
  const riT = inner[inner.length - 1][0];
  const seg = 220;
  const pieces = [
    [v(ro0, 0), ...outer.map(([r, z]) => v(r, z))],                                   // outer wall, up
    [v(roT, p.top), v(riT, p.top)],                                                    // rim top, inwards
    [...[...inner].reverse().map(([r, z]) => v(r, z)), v(ri0, FOOT)],                 // inner wall, down
    [v(ri0, FOOT), v(p.floor_r, FOOT)],                                                // floor top
    [v(p.floor_r, FOOT), v(p.floor_r, 0)],                                             // hole edge
    [v(p.floor_r, 0), v(ro0, 0)],                                                      // floor underside
  ].map((pts) => new THREE.LatheGeometry(pts, seg));
  const geo = mergeGeometries(pieces)!;
  pieces.forEach((g) => g.dispose());
  shadeGeoCache.set(shape, geo);
  return geo;
}

// ---------------------------------------------------------------- woven wall
// One texture tile = one wave period around × two rows (1.6 mm) up. Every row is a 0.8 mm bead whose line waves
// radially by ±0.6 mm; the next row is half a wave out of phase, so where the rows diverge (|sin| > 0.454,
// 70% of each seam) the seam is an open slot. Channels: R/G = height slope around/up, B = slot, A = cavity AO.
// Mipmaps average slopes to flat, slots to the mean open area and AO to its mean, so the wall shades
// consistently from macro to full-lamp distance instead of switching the pattern off.
const TILE = 128;
const SLOPE_MAX = 4;                         // mm of height per tile unit, both axes (encoding range)

function weaveTexture() {
  const data = new Uint8Array(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++) {
    const v = (y + 0.5) / TILE;
    const row = Math.floor(v * 2);
    const fv = v * 2 - row;
    for (let x = 0; x < TILE; x++) {
      const phase = (x + 0.5) / TILE + 0.5 * row;
      const s = Math.sin(2 * Math.PI * phase);
      const dhdu = 0.6 * 2 * Math.PI * Math.cos(2 * Math.PI * phase);   // radial wave
      const dhdv = 0.4 * Math.PI * 2 * Math.cos(Math.PI * fv);           // round bead, 0.4 mm proud
      const open = Math.max(0, (Math.abs(s) - 0.454) / 0.546);
      const edge = Math.min(fv, 1 - fv);
      const w = 0.16 * open;
      const slot = open > 0 ? Math.min(1, Math.max(0, (w - edge) / 0.02 + 0.5)) : 0;
      const ao = (0.7 + 0.3 * Math.sin(Math.PI * fv)) * (0.92 + 0.08 * s);
      const i = (y * TILE + x) * 4;
      data[i] = Math.round((0.5 + (dhdu / SLOPE_MAX) * 0.5) * 255);
      data[i + 1] = Math.round((0.5 + (dhdv / SLOPE_MAX) * 0.5) * 255);
      data[i + 2] = Math.round(slot * 255);
      data[i + 3] = Math.round(ao * 255);
    }
  }
  const tex = new THREE.DataTexture(data, TILE, TILE, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
const WEAVE = weaveTexture();

// ---------------------------------------------------------------- materials
interface ShadeUniforms {
  uWaves: { value: number };
  uTop: { value: number };
  uLit: { value: number };
  uTrans: { value: number };
  uSolid: { value: number };       // glow of the solid foot and rim bands, which have no slits
  uGlow: { value: THREE.Color };
  uWeave: { value: THREE.Texture };
  uFootprint: { value: number };   // internal pixels per displayed pixel (supersampling factor)
}

function shadeMaterial(): { mat: THREE.MeshPhysicalMaterial; u: ShadeUniforms } {
  const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.6, sheen: 0.45, sheenRoughness: 0.55, side: THREE.FrontSide });
  const u: ShadeUniforms = {
    uWaves: { value: 100 },
    uTop: { value: 120 },
    uLit: { value: 0 },
    uTrans: { value: 0 },
    uSolid: { value: 0 },
    uGlow: { value: new THREE.Color(1.0, 0.7, 0.42) },        // = bulb colour of the Cycles renders
    uWeave: { value: WEAVE },
    uFootprint: { value: 1 },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObj;\nvarying vec3 vNObj;\nvarying vec3 vTanA;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vObj = position * 1000.0;
        vNObj = normal;
        vTanA = normalize(mat3(modelViewMatrix) * vec3(position.z, 0.0, -position.x) + 1e-6);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vObj; varying vec3 vNObj; varying vec3 vTanA;
        uniform float uWaves; uniform float uTop; uniform float uLit; uniform float uTrans; uniform float uSolid; uniform vec3 uGlow;
        uniform sampler2D uWeave; uniform float uFootprint;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // woven band: between the solid foot and rim, on walls only (not the floor or the rim top)
        float woven = step(${FOOT.toFixed(1)}, vObj.y) * step(vObj.y, uTop - ${RIM.toFixed(1)}) * step(abs(normalize(vNObj).y), 0.8);
        vec2 wUv = vec2(atan(vObj.x, vObj.z) / 6.2831853 * uWaves, (vObj.y - ${FOOT.toFixed(1)}) / ${(2 * ROW).toFixed(1)});
        // the angle wraps at the back seam: take derivatives from whichever of two branch cuts is continuous here
        float wU2 = (atan(-vObj.x, -vObj.z) / 6.2831853 + 0.5) * uWaves;
        vec2 wDx = vec2(dFdx(wUv.x), dFdx(wUv.y));
        vec2 wDy = vec2(dFdy(wUv.x), dFdy(wUv.y));
        float wDx2 = dFdx(wU2);
        float wDy2 = dFdy(wU2);
        if (abs(wDx2) + abs(wDy2) < abs(wDx.x) + abs(wDy.x)) { wDx.x = wDx2; wDy.x = wDy2; }
        // mip level from the larger pixel axis, sized for the displayed pixel (the canvas is supersampled and the
        // browser's downscale does not low-pass): rows compressed at grazing angles blur instead of forming moiré
        float wTexels = max(length(wDx), length(wDy)) * ${TILE.toFixed(1)} * uFootprint;
        vec4 wT = textureLod(uWeave, wUv, log2(max(wTexels, 1.0)) + 0.5);   // +0.5: rows nearer than ~2.5 px fade instead of beating
        vec2 wSlope = (wT.rg * 2.0 - 1.0) * ${SLOPE_MAX.toFixed(1)} * woven;
        wSlope.x /= 6.2831853 * max(length(vObj.xz), 1.0) / uWaves;   // mm of height per mm around
        wSlope.y /= ${(2 * ROW).toFixed(1)};                                   // mm of height per mm up
        float wSlot = wT.b * woven;
        // the slits when lit: a slit shows the bulb-lit inside, many times brighter than the wall around it.
        // Anisotropic sampling: rows (1 px) average out, but the columns where neighbouring rows touch stay dark
        // between columns of light, which is how the lamp reads at this size; close up they resolve into points
        float wSlotGlow = textureGrad(uWeave, wUv, wDx * uFootprint, wDy * uFootprint).b * woven;
        diffuseColor.rgb *= mix(1.0, wT.a, woven) * (1.0 - 0.8 * wSlot * (1.0 - uLit));`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        vec3 wTanU = normalize(cross(normal, vTanA));
        normal = normalize(normal - vTanA * wSlope.x - wTanU * wSlope.y);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // light through a thin diffuse wall ∝ irradiance on its inner side: cosθ / d² from the bulb (70 mm = 1.0)
        vec3 wToBulb = vObj - vec3(0.0, ${BULB_Z.toFixed(1)}, 0.0);
        float wD2 = max(dot(wToBulb, wToBulb), 900.0);
        float wCos = max(dot(normalize(vNObj), wToBulb * inversesqrt(wD2)), 0.0);
        float wIrr = min(4900.0 / wD2, 1.2);
        // the inside of the shade (seen through the top opening) is lit by the bulb directly, the base below it is not:
        // the shade floor shades it, so the bulb is a term here rather than a point light in the scene
        float wCosIn = max(-dot(normalize(vNObj), wToBulb * inversesqrt(wD2)), 0.0);
        totalEmissiveRadiance += uLit * (
            uGlow * wSlotGlow * 3.0 * wIrr
          + uGlow * mix(vec3(1.0), diffuseColor.rgb * 1.6, 0.95) * uTrans * 1.8 * wIrr * (0.15 + 0.85 * wCos)
          // the solid foot and rim have no slits: without this, on mid and dark shades they stay unlit next to the
          // glowing weave and read as a black outline. Light diffused through the wall, tinted by the pigment.
          + uGlow * mix(vec3(1.0), diffuseColor.rgb * 1.6, 0.9) * uSolid * (1.0 - woven) * step(abs(normalize(vNObj).y), 0.8)
              * wIrr * (0.15 + 0.85 * wCos)
          + uGlow * diffuseColor.rgb * 0.9 * wIrr * wCosIn);`,
      );
  };
  return { mat, u };
}

function velvetMaterial() {
  return new THREE.MeshPhysicalMaterial({ roughness: 0.92, sheen: 0.3, sheenRoughness: 0.45 });
}

// ---------------------------------------------------------------- lighting
// Same rig as the Cycles renders (tools/render_site.py `day`), Blender (x, y, z) -> three (x, z, -y):
// big soft key front-left high, cool fill right, top, faint rim from behind, in a dim grey room.
const KEY_DIR = new THREE.Vector3(-1.6, 2.4, 1.8).normalize();

function studioScene() {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(12, 12, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.22, 0.23, 0.25), side: THREE.BackSide }));
  room.position.y = 5;
  // the table: the lamp stands on it, so everything facing down sees a dark floor (the underside of a cushion shades)
  const table = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.104, 0.11) }));
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.01;
  scene.add(room, table);
  const panel = (dir: THREE.Vector3, dist: number, size: number, rgb: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ color: new THREE.Color(...rgb), side: THREE.DoubleSide }));
    m.position.copy(dir).normalize().multiplyScalar(dist);
    m.lookAt(0, 0.15, 0);
    scene.add(m);
  };
  panel(KEY_DIR, 4, 2.6, [3.2, 3.24, 3.3]);
  panel(new THREE.Vector3(2, 1.2, 1), 4, 2.2, [0.9, 0.98, 1.08]);
  panel(new THREE.Vector3(0, 2.8, -0.6), 4, 3.0, [1.3, 1.3, 1.3]);
  panel(new THREE.Vector3(0, 0.6, -1.4), 4, 1.6, [0.6, 0.7, 0.85]);
  return scene;
}

// Floor shadow of a large soft key: the lamp's silhouette seen from the key light, blurred, projected onto the floor;
// plus a contact ring where the plinth stands. A shadow map alone gives a hard edge (and VSM leaks on the floor).
const SHADOW_RES = 512;
const BLUR_FRAG = `uniform sampler2D tMap; uniform vec2 uStep; varying vec2 vUv;
void main() {
  float w0 = 0.227027, w1 = 0.1945946, w2 = 0.1216216, w3 = 0.054054, w4 = 0.016216;
  float s = texture2D(tMap, vUv).r * w0;
  s += (texture2D(tMap, vUv + uStep).r + texture2D(tMap, vUv - uStep).r) * w1;
  s += (texture2D(tMap, vUv + 2.0 * uStep).r + texture2D(tMap, vUv - 2.0 * uStep).r) * w2;
  s += (texture2D(tMap, vUv + 3.0 * uStep).r + texture2D(tMap, vUv - 3.0 * uStep).r) * w3;
  s += (texture2D(tMap, vUv + 4.0 * uStep).r + texture2D(tMap, vUv - 4.0 * uStep).r) * w4;
  gl_FragColor = vec4(s, s, s, 1.0);
}`;

class FloorShadow {
  readonly mesh: THREE.Mesh;
  private cam = new THREE.OrthographicCamera(-0.36, 0.36, 0.5, -0.36, 0.5, 6);
  private a = new THREE.WebGLRenderTarget(SHADOW_RES, SHADOW_RES);
  private b = new THREE.WebGLRenderTarget(SHADOW_RES, SHADOW_RES);
  private silhouette = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private blurMat = new THREE.ShaderMaterial({
    uniforms: { tMap: { value: null }, uStep: { value: new THREE.Vector2() } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: BLUR_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  private quad = new FullScreenQuad(this.blurMat);
  readonly uniforms = {
    tShadow: { value: this.a.texture as THREE.Texture },
    uLightVP: { value: new THREE.Matrix4() },
    uOpacity: { value: 1 },
    uFootR: { value: 0.05 },
  };

  constructor() {
    this.cam.position.copy(KEY_DIR).multiplyScalar(3);
    this.cam.lookAt(0, 0.15, 0);
    this.cam.updateMatrixWorld();
    this.uniforms.uLightVP.value.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse);
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 6),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: this.uniforms,
        vertexShader: "varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
        fragmentShader: `uniform sampler2D tShadow; uniform mat4 uLightVP; uniform float uOpacity; uniform float uFootR; varying vec3 vW;
        void main() {
          vec4 c = uLightVP * vec4(vW, 1.0);
          vec2 uv = c.xy / c.w * 0.5 + 0.5;
          float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          float shade = texture2D(tShadow, uv).r * inside;
          float contact = 1.0 - smoothstep(uFootR - 0.002, uFootR + 0.016, length(vW.xz));
          float a = clamp(shade * 0.26 + contact * 0.24, 0.0, 0.42) * uOpacity;
          gl_FragColor = vec4(0.03, 0.035, 0.05, a);
        }`,
      }),
    );
    this.mesh.rotation.x = -Math.PI / 2;
  }

  /** Renders the silhouette of everything visible except `skip` and blurs it (two widths, roughly a 3 cm penumbra). */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, skip: THREE.Object3D[]) {
    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevShadow = renderer.shadowMap.enabled;
    const vis = skip.map((o) => o.visible);
    skip.forEach((o) => (o.visible = false));
    renderer.shadowMap.enabled = false;
    scene.overrideMaterial = this.silhouette;
    renderer.setRenderTarget(this.a);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, this.cam);
    scene.overrideMaterial = null;
    skip.forEach((o, i) => (o.visible = vis[i]));
    for (const step of [3, 1.5]) {
      this.blurMat.uniforms.tMap.value = this.a.texture;
      this.blurMat.uniforms.uStep.value.set(step / SHADOW_RES, 0);
      renderer.setRenderTarget(this.b);
      this.quad.render(renderer);
      this.blurMat.uniforms.tMap.value = this.b.texture;
      this.blurMat.uniforms.uStep.value.set(0, step / SHADOW_RES);
      renderer.setRenderTarget(this.a);
      this.quad.render(renderer);
    }
    renderer.shadowMap.enabled = prevShadow;
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
  }

  dispose() {
    this.a.dispose();
    this.b.dispose();
    this.quad.dispose();
    this.blurMat.dispose();
    this.silhouette.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

// ---------------------------------------------------------------- model loading
const draco = new DRACOLoader();                 // three bundles the decoder (hashed assets)
const gltf = new GLTFLoader().setDRACOLoader(draco);
const baseCache = new Map<string, Promise<{ base: THREE.BufferGeometry; plinth: THREE.BufferGeometry }>>();

function loadBase(shape: string) {
  let p = baseCache.get(shape);
  if (!p) {
    p = gltf.loadAsync(url(`models/base_${shape}.glb`)).then((g) => {
      const out: Record<string, THREE.BufferGeometry> = {};
      g.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) out[o.name] = o.geometry;
      });
      if (!out.base || !out.plinth) throw new Error(`base_${shape}.glb: meshes "base" and "plinth" expected`);
      return { base: out.base, plinth: out.plinth };
    });
    baseCache.set(shape, p);
  }
  return p;
}

function bulbGeometry() {
  // A60 frosted bulb on an E27 neck, mm, socket thread at z = -8
  const pts: THREE.Vector2[] = [];
  pts.push(new THREE.Vector2(0.0135, -0.008), new THREE.Vector2(0.0135, 0.018), new THREE.Vector2(0.016, 0.026));
  for (let i = 0; i <= 24; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / 24;
    const r = 0.03 * Math.cos(a);
    if (r > 0.016 || i > 12) pts.push(new THREE.Vector2(Math.max(r, 0.0001), 0.068 + 0.03 * Math.sin(a)));
  }
  return new THREE.LatheGeometry(pts, 48);
}

// ---------------------------------------------------------------- view
export interface LampConfig { shade: string; base: string; colors: Colors }
export interface ViewOptions {
  orbit?: boolean;
  autoRotate?: number;            // rad/s
  only?: "shade" | "base";        // parts catalogue: a shade alone, or a base screwed into its plinth
  lit?: boolean;
  bloom?: boolean;
  frame?: { yBias?: number; pad?: number };
}

export class LampView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(28, 1, 0.01, 30);
  readonly controls?: OrbitControls;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private root = new THREE.Group();          // spins
  private plinthMesh = new THREE.Mesh(undefined, velvetMaterial());
  private baseGroup = new THREE.Group();
  private baseMesh = new THREE.Mesh(undefined, velvetMaterial());
  private shadeGroup = new THREE.Group();
  private shadeMesh: THREE.Mesh;
  private shadeU: ShadeUniforms;
  private bulb: THREE.Mesh;
  private key = new THREE.DirectionalLight(0xffffff, 2.0);
  private rim = new THREE.DirectionalLight(0x9ab8ff, 0);           // night only: cold rim so the silhouette reads
  private nightFill = new THREE.DirectionalLight(0xb8c6de, 0);     // night only: keeps the base readable in the dark
  private pool: THREE.Mesh;
  private floorShadow = new FloorShadow();
  private config?: LampConfig;
  private litTarget = 0;
  private lit = 0;
  private explodeTarget = 0;
  private explode = 0;
  private seat = 0;
  private height = 0.3;
  private radius = 0.1;
  private raf = 0;
  private visible = true;
  private timer = new THREE.Timer();
  private observer: IntersectionObserver;
  private resizeObs: ResizeObserver;
  private framed = false;
  onFrame?: () => void;

  constructor(private canvas: HTMLCanvasElement, private opts: ViewOptions = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x000000, 0);
    // rows of the woven wall are 1–3 px at normal viewing distance: on low-density screens render at exactly 2× so
    // the browser's downscale is a 2×2 box average (a non-integer ratio aliases); dense screens render native
    WEAVE.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(dpr < 1.5 ? dpr * 2 : Math.min(dpr, 2.5));
    // Khronos PBR Neutral keeps a lit matte surface at its base colour, so the model matches the Bambu swatch
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;               // self-shadowing on the lamp; the floor has its own

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const studio = studioScene();
    this.scene.environment = pmrem.fromScene(studio, 0.02).texture;
    this.scene.environmentIntensity = 1;
    studio.traverse((o) => o instanceof THREE.Mesh && (o.geometry.dispose(), (o.material as THREE.Material).dispose()));
    pmrem.dispose();

    // the key panel of the studio casts the shadow; its direction matches the brightest panel of the environment
    this.key.position.copy(KEY_DIR).multiplyScalar(3);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    Object.assign(this.key.shadow.camera, { left: -0.4, right: 0.4, top: 0.55, bottom: -0.25, near: 1, far: 6 });
    this.key.shadow.radius = 3;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.0015;
    // Cycles night rig: cold rim from high behind + dim cold fill from front-left (Blender (-1.6, -1.8, 0.9))
    this.rim.position.set(0.3, 1.4, -1.0);
    this.nightFill.position.set(-1.6, 0.9, 1.8);
    this.scene.add(this.key, this.rim, this.nightFill);

    this.pool = new THREE.Mesh(
      new THREE.CircleGeometry(0.5, 64),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uLit: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.55, 0.25) } },
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
        fragmentShader:
          "uniform float uLit; uniform vec3 uColor; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float a = exp(-d * d * 7.0) * 0.35 * uLit; gl_FragColor = vec4(uColor * a, a); }",
      }),
    );
    this.pool.rotation.x = -Math.PI / 2;
    this.pool.position.y = 0.0005;
    this.scene.add(this.floorShadow.mesh, this.pool);

    const { mat, u } = shadeMaterial();
    this.shadeU = u;
    this.shadeMesh = new THREE.Mesh(undefined, mat);
    u.uFootprint.value = this.renderer.getPixelRatio() / Math.max(window.devicePixelRatio, 1);
    this.bulb = new THREE.Mesh(
      bulbGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.35, emissive: new THREE.Color(1.0, 0.7, 0.4), emissiveIntensity: 0 }),
    );
    for (const m of [this.plinthMesh, this.baseMesh, this.shadeMesh, this.bulb]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    this.bulb.castShadow = false;
    // the thin double-walled shade would shadow itself into acne rings; it only casts (onto the base and the floor)
    this.shadeMesh.receiveShadow = false;
    this.baseGroup.add(this.baseMesh, this.bulb);
    this.shadeGroup.add(this.shadeMesh);
    this.root.add(this.plinthMesh, this.baseGroup, this.shadeGroup);
    this.scene.add(this.root);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // ambient occlusion: contact between shade and base, ribs of the base, folds between the cushions.
    // Skipped on touch devices, where the GPU budget goes to the supersampled weave.
    if (!matchMedia("(pointer: coarse)").matches) {
      const gtao = new GTAOPass(this.scene, this.camera, 256, 256);
      gtao.updateGtaoMaterial({ radius: 0.04, distanceExponent: 1.5, thickness: 0.03, scale: 1.4, samples: 12 });
      gtao.blendIntensity = 1;
      this.composer.addPass(gtao);
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    if (opts.orbit) {
      this.controls = new OrbitControls(this.camera, canvas);
      Object.assign(this.controls, {
        enableDamping: true, dampingFactor: 0.08, enablePan: false, minPolarAngle: 0.35, maxPolarAngle: 1.62,
        rotateSpeed: 0.7, zoomSpeed: 0.6,
      });
    }
    this.lit = this.litTarget = opts.lit ? 1 : 0;

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas);
    this.observer = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      if (this.visible) this.loop();
    });
    this.observer.observe(canvas);
    this.resize();
  }

  /** Loads meshes for the shapes (cached) and applies colours. Resolves once the lamp is on screen. */
  async set(config: LampConfig) {
    const prev = this.config;
    this.config = config;
    const meshes = await loadBase(config.base);
    if (this.config !== config) return;                              // a newer call won
    const b = BASE_META[config.base];
    const p = PROFILES[config.shade];
    this.plinthMesh.geometry = meshes.plinth;
    this.baseMesh.geometry = meshes.base;
    this.shadeMesh.geometry = shadeGeometry(config.shade);
    this.plinthMesh.position.y = b.bottom * MM;
    this.baseGroup.userData.y = b.bottom * MM;
    this.seat = (b.bottom + b.height) * MM;
    this.bulb.position.y = b.height * MM;
    this.shadeU.uWaves.value = p.waves;
    this.shadeU.uTop.value = p.top;
    const only = this.opts.only;
    this.plinthMesh.visible = !only || only === "base";
    this.baseMesh.visible = !only || only === "base";
    this.bulb.visible = !only;
    this.shadeMesh.visible = !only || only === "shade";
    if (only === "shade") {
      this.height = p.height * MM;
      this.radius = (p.diameter / 2) * MM;
    } else if (only === "base") {
      this.height = (b.bottom + b.height) * MM;
      this.radius = (Math.max(b.diameter, b.bottom_d) / 2) * MM;
    } else {
      this.height = this.seat + p.height * MM;
      this.radius = (Math.max(p.diameter, b.diameter) / 2) * MM;
    }
    this.floorShadow.uniforms.uFootR.value = only === "shade" ? p.outer[0][0] * MM : (b.bottom_d / 2) * MM;
    this.setColors(config.colors);
    if (!this.framed || !prev || prev.shade !== config.shade || prev.base !== config.base) this.frame(!this.framed);
    this.framed = true;
    this.layout();
    this.loop();
  }

  setColors(c: Colors) {
    if (this.config) this.config = { ...this.config, colors: c };
    const shadeCol = albedo(c.shade, (this.shadeMesh.material as THREE.MeshPhysicalMaterial).color);
    // matte PLA still has a soft grazing sheen; it is what makes Charcoal read as dark grey instead of a black hole
    (this.shadeMesh.material as THREE.MeshPhysicalMaterial).sheenColor.copy(shadeCol).multiplyScalar(1.2).addScalar(0.07);
    // a 0.55 mm wall of light matte PLA glows through; dark pigments stay opaque (light only through the slots)
    this.shadeU.uTrans.value = 0.55 * THREE.MathUtils.smoothstep(lum(shadeCol), 0.06, 0.5);
    // Charcoal stays nearly opaque; anything lighter lets enough through that the bands match the weave's tone
    this.shadeU.uSolid.value = 0.6 * THREE.MathUtils.smoothstep(lum(shadeCol), 0.02, 0.2);
    for (const [mesh, code] of [[this.baseMesh, c.base], [this.plinthMesh, c.plinth]] as const) {
      const m = mesh.material as THREE.MeshPhysicalMaterial;
      albedo(code, m.color);
      m.sheenColor.copy(m.color).multiplyScalar(1.2).addScalar(0.02);
    }
    this.loop();
  }

  setLit(on: boolean) {
    this.litTarget = on ? 1 : 0;
    this.loop();
  }

  setExplode(t: number) {
    const next = THREE.MathUtils.clamp(t, 0, 1);
    if (next === this.explodeTarget) return;
    this.explodeTarget = next;
    if (this.config && !this.opts.only) this.frame(false);           // keep the lifted shade in frame
    this.loop();
  }

  /** Screen positions (CSS px, relative to canvas) of named points on the lamp, for HUD callouts. */
  anchors(): Record<string, { x: number; y: number; visible: boolean }> {
    if (!this.config) return {};
    const p = PROFILES[this.config.shade];
    const b = BASE_META[this.config.base];
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const mid = p.outer[Math.floor(p.outer.length * 0.55)];
    const pts: Record<string, THREE.Vector3> = {
      shade: new THREE.Vector3(mid[0] * MM * 0.97, mid[1] * MM, 0).applyMatrix4(this.shadeGroup.matrixWorld),
      lock: new THREE.Vector3(b.top_r * MM, 0.004, 0).applyMatrix4(this.shadeGroup.matrixWorld),
      base: new THREE.Vector3(-(b.diameter / 2) * MM * 0.9, b.height * MM * 0.45, 0).applyMatrix4(this.baseGroup.matrixWorld),
      plinth: new THREE.Vector3((b.bottom_d / 2) * MM * Math.cos(3.75), b.bottom * MM * 0.5, -(b.bottom_d / 2) * MM * Math.sin(3.75))
        .applyMatrix4(this.root.matrixWorld),
    };
    const out: Record<string, { x: number; y: number; visible: boolean }> = {};
    for (const [k, v] of Object.entries(pts)) {
      v.project(this.camera);
      out[k] = { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, visible: v.z < 1 };
    }
    return out;
  }

  /** Where on the canvas the lamp stands, as fractions of width and height (0.5, 0.5 = centre). */
  setScreenCenter(x: number, y: number) {
    this.screenCenter = { x, y };
    this.resize();
  }
  private screenCenter = { x: 0.5, y: 0.5 };

  /** Puts the camera so the whole lamp fits, front view slightly from above. */
  frame(snap = true) {
    const aspect = this.camera.aspect || 1;
    const pad = this.opts.frame?.pad ?? 1.18;
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const height = this.height + (this.opts.only ? 0 : EXPLODE_LIFT * this.explodeTarget);
    // room on the tighter side of the lamp's screen position (both halves when it is centred)
    const roomX = 2 * Math.min(this.screenCenter.x, 1 - this.screenCenter.x);
    const roomY = 2 * Math.min(this.screenCenter.y, 1 - this.screenCenter.y);
    const needH = (height * pad) / 2 / (Math.tan(fov / 2) * roomY);
    const needW = (this.radius * 2 * pad) / 2 / (Math.tan(fov / 2) * aspect * roomX);
    const dist = Math.max(needH, needW) + this.radius;
    const cy = height * (0.5 + (this.opts.frame?.yBias ?? 0));
    const target = new THREE.Vector3(0, cy, 0);
    const pos = new THREE.Vector3(0, cy + dist * 0.16, dist);
    if (this.controls) {
      this.controls.minDistance = dist * 0.45;
      this.controls.maxDistance = dist * 1.6;
    }
    if (snap) {
      this.camera.position.copy(pos);
      this.controls?.target.copy(target);
      this.camera.lookAt(target);
    } else {
      this.camTween = { from: this.camera.position.clone(), to: pos, tFrom: (this.controls?.target ?? target).clone(), tTo: target, t: 0 };
    }
    this.loop();
  }
  private camTween?: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number };

  private layout() {
    const e = this.explode;
    const ease = e * e * (3 - 2 * e);
    // unscrew the base from the plinth (3 turns to the stop) and lift the unlocked shade off the base
    this.baseGroup.position.y = (this.baseGroup.userData.y ?? 0) + ease * 0.05;
    this.baseGroup.rotation.y = ease * Math.PI * 2;
    this.shadeGroup.position.y = this.seat + ease * EXPLODE_LIFT;
    this.shadeGroup.rotation.y = THREE.MathUtils.degToRad(LOCK_TURN) * ease + this.baseGroup.rotation.y;
    if (this.opts.only === "shade") this.shadeGroup.position.y = 0;
  }

  private applyLight() {
    const l = this.lit;
    this.key.intensity = THREE.MathUtils.lerp(2.0, 0.0, l);
    this.rim.intensity = THREE.MathUtils.lerp(0, 1.1, l);
    this.nightFill.intensity = THREE.MathUtils.lerp(0, 0.3, l);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(1, 0.06, l);
    this.floorShadow.uniforms.uOpacity.value = 1 - l;
    this.shadeU.uLit.value = l;
    (this.bulb.material as THREE.MeshStandardMaterial).emissiveIntensity = l * 6;
    (this.pool.material as THREE.ShaderMaterial).uniforms.uLit.value = l * (this.opts.only ? 0 : 1);
    this.bloom.strength = this.opts.bloom === false ? 0 : l * 0.5;
  }

  private resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // put the lamp at `screenCenter` of a full-screen canvas: the glow and shadow never hit a canvas edge
    this.camera.setViewOffset(w, h, (0.5 - this.screenCenter.x) * w, (0.5 - this.screenCenter.y) * h, w, h);
    this.camera.updateProjectionMatrix();
    if (this.config) this.frame(true);
    this.loop();
  }

  private loop = () => {
    if (this.raf || !this.visible) return;
    this.raf = requestAnimationFrame(this.tick);
  };

  private tick = () => {
    this.raf = 0;
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);
    let moving = false;
    const approach = (cur: number, target: number, rate: number) => {
      const next = cur + (target - cur) * (1 - Math.exp(-rate * dt));
      if (Math.abs(target - next) > 1e-4) moving = true;
      return Math.abs(target - next) > 1e-4 ? next : target;
    };
    this.lit = approach(this.lit, this.litTarget, 4);
    this.explode = approach(this.explode, this.explodeTarget, 6);
    if (this.opts.autoRotate) {
      this.root.rotation.y += this.opts.autoRotate * dt;
      moving = true;
    }
    if (this.camTween) {
      const t = (this.camTween.t = Math.min(1, this.camTween.t + dt * 2.2));
      const k = t * t * (3 - 2 * t);
      this.camera.position.lerpVectors(this.camTween.from, this.camTween.to, k);
      const tgt = new THREE.Vector3().lerpVectors(this.camTween.tFrom, this.camTween.tTo, k);
      if (this.controls) this.controls.target.copy(tgt);
      else this.camera.lookAt(tgt);
      if (t >= 1) this.camTween = undefined;
      moving = true;
    }
    if (this.controls?.update()) moving = true;
    this.layout();
    this.applyLight();
    this.scene.updateMatrixWorld();
    if (this.lit < 1) this.floorShadow.update(this.renderer, this.scene, [this.floorShadow.mesh, this.pool]);
    this.composer.render();
    this.onFrame?.();
    if (moving || this.controls) this.loop();
  };

  /** Small JPEG of the current view (cart thumbnail). Rendered and read in the same task, no preserveDrawingBuffer. */
  snapshot(width = 160, height = 200): string {
    this.composer.render();
    const src = this.renderer.domElement;
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = this.lit > 0.5 ? NIGHT_BG : DAY_BG;
    ctx.fillRect(0, 0, width, height);
    const scale = Math.max(width / src.width, height / src.height);
    const w = src.width * scale;
    const h = src.height * scale;
    ctx.drawImage(src, (width - w) / 2, (height - h) / 2, w, h);
    return out.toDataURL("image/jpeg", 0.8);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.resizeObs.disconnect();
    this.controls?.dispose();
    this.composer.dispose();
    this.floorShadow.dispose();
    this.renderer.dispose();
  }
}
