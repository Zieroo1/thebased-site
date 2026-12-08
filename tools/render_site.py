"""Product renders for the website, from the printable STLs (mochi_lamps/asm + stl) in Bambu PLA Matte colours.

Run: blender -b -P tools/render_site.py [-- hero kits parts details]  ->  renders_raw/*.png
Then: node tools/optimize_images.mjs  ->  public/img/*.webp
"""
import json
import math
import os
import sys

import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = os.path.join(os.path.dirname(ROOT), "mochi_lamps")
OUT = os.path.join(ROOT, "renders_raw")
os.makedirs(OUT, exist_ok=True)
META = json.load(open(os.path.join(MODELS, "meta.json"), encoding="utf-8"))
CAT = json.load(open(os.path.join(ROOT, "src", "data", "catalog.json"), encoding="utf-8"))
PALETTE = {c["code"]: c["hex"] for c in json.load(open(os.path.join(ROOT, "src", "data", "bambu_pla_matte.json"), encoding="utf-8"))}
LOCK = META["lock_turn"]
VELVET_CLEAR = 1.6
NIGHT_BG = (0.0035, 0.0042, 0.0055)


def albedo(code):
    """Bambu hex (sRGB) -> linear albedo of matte plastic: #FFFFFF is ~0.82, #000000 (Charcoal) is ~0.012."""
    h = PALETTE[code].lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        c = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        out.append(0.012 + 0.82 * c)
    return tuple(out)


def luminance(rgb):
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


def setup(width, height, samples, exposure=-0.6):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            if any(d.type == kind for d in prefs.devices):
                break
        except TypeError:
            continue
    for d in prefs.devices:
        d.use = d.type != "CPU"
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 8
    sc.render.resolution_x, sc.render.resolution_y = width, height
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_depth = "8"
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Punchy"
    sc.view_settings.exposure = exposure
    return sc


_mats = {}


def principled(name, rgb, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    return m, b


def shade_mat(code, lit=False):
    """Woven shade wall, 0.55 mm matte PLA. Lit: thin light colours glow through the wall (tinted), dark ones don't;
    the slots between rows are real geometry, so light always leaks through them."""
    k = ("shade", code, lit)
    if k in _mats:
        return _mats[k]
    rgb = albedo(code)
    m, b = principled(f"shade_{code}", rgb, 0.62)
    b.inputs["Sheen Weight"].default_value = 0.15
    if lit:
        nt = m.node_tree
        out = nt.nodes["Material Output"]
        tr = nt.nodes.new("ShaderNodeBsdfTranslucent")
        tr.inputs["Color"].default_value = (*[min(1.0, c * 1.15) for c in rgb], 1)
        mix = nt.nodes.new("ShaderNodeMixShader")
        mix.inputs["Fac"].default_value = min(0.32, 0.45 * luminance(rgb) ** 0.8)
        nt.links.new(b.outputs[0], mix.inputs[1])
        nt.links.new(tr.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], out.inputs["Surface"])
    _mats[k] = m
    return m


def velvet(code, seat_mm):
    """Base and plinth: fuzzy-skin velvet on the side walls below the lock, smooth tops."""
    k = ("velvet", code, round(seat_mm, 2))
    if k in _mats:
        return _mats[k]
    rgb = albedo(code)
    m, b = principled(f"velvet_{code}", rgb, 0.9)
    b.inputs["Sheen Weight"].default_value = 0.5
    b.inputs["Sheen Roughness"].default_value = 0.35
    b.inputs["Sheen Tint"].default_value = (*[min(1.0, c * 1.3 + 0.04) for c in rgb], 1)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.0
    noise.inputs["Detail"].default_value = 1.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], xyz.inputs["Vector"])
    below = nt.nodes.new("ShaderNodeMath")
    below.operation = "LESS_THAN"
    below.inputs[1].default_value = seat_mm - VELVET_CLEAR
    nt.links.new(xyz.outputs["Z"], below.inputs[0])
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    nrm = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Normal"], nrm.inputs["Vector"])
    absz = nt.nodes.new("ShaderNodeMath")
    absz.operation = "ABSOLUTE"
    nt.links.new(nrm.outputs["Z"], absz.inputs[0])
    side = nt.nodes.new("ShaderNodeMath")
    side.operation = "LESS_THAN"
    side.inputs[1].default_value = 0.95
    nt.links.new(absz.outputs[0], side.inputs[0])
    mask = nt.nodes.new("ShaderNodeMath")
    mask.operation = "MULTIPLY"
    nt.links.new(below.outputs[0], mask.inputs[0])
    nt.links.new(side.outputs[0], mask.inputs[1])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = 0.00025
    nt.links.new(mask.outputs[0], bump.inputs["Strength"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    _mats[k] = m
    return m


def load(path, mat, loc=(0, 0, 0), rot_z=0.0):
    bpy.ops.wm.stl_import(filepath=path)
    o = bpy.context.selected_objects[0]
    o.scale = (0.001, 0.001, 0.001)
    o.location = loc
    o.rotation_euler = (0, 0, math.radians(rot_z))
    o.data.materials.append(mat)
    bpy.ops.object.shade_auto_smooth(angle=math.radians(35))
    return o


def lamp(shade, base, colors, x=0.0, y=0.0, z=0.0, lit=False, lift=0.0, turn=LOCK, spin=0.0, plinth=True, base_on=True):
    """Plinth + base standing at (x, y, z), shade seated and locked. Returns the shade seat height (m)."""
    b = META["bases"][base]
    seat_mm, foot = b["height"], b["bottom"] / 1000
    if base_on:
        load(os.path.join(MODELS, "asm", f"base_{base}.stl"), velvet(colors["base"], seat_mm), (x, y, z + foot), spin)
    if plinth:
        load(os.path.join(MODELS, "asm", f"bottom_{base}.stl"), velvet(colors["plinth"], seat_mm), (x, y, z + foot), spin)
    seat = z + foot + seat_mm / 1000
    if shade:
        load(os.path.join(MODELS, "stl", f"shade_{shade}.stl"), shade_mat(colors["shade"], lit),
             (x, y, seat + lift), spin - turn)
        if lit:
            bulb(x, y, seat + lift + 0.075)
    return seat


def bulb(x, y, z, watts=22):
    bpy.ops.object.light_add(type="POINT", location=(x, y, z))
    o = bpy.context.object
    o.data.energy, o.data.shadow_soft_size = watts, 0.03
    o.data.color = (1.0, 0.70, 0.42)


def block(x, y, sx, sy, sz, rgb):
    """Matte pedestal block, beveled."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, sz / 2))
    o = bpy.context.object
    o.scale = (sx, sy, sz)
    m, _ = principled("block", rgb, 0.85)
    o.data.materials.append(m)
    mod = o.modifiers.new("bev", "BEVEL")
    mod.width, mod.segments = 0.006, 4
    return sz


def area(loc, energy, size, target=(0, 0, 0.2), color=(1, 1, 1)):
    bpy.ops.object.light_add(type="AREA", location=loc)
    light = bpy.context.object
    light.data.energy, light.data.size, light.data.color = energy, size, color
    aim(light, loc, target)


def aim(obj, loc, target):
    d = [t - l for t, l in zip(target, loc)]
    obj.rotation_euler = (math.atan2(math.hypot(d[0], d[1]), -d[2]), 0, math.atan2(d[1], d[0]) - math.pi / 2)


def world(sc, rgb, strength):
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*rgb, 1)
    bg.inputs["Strength"].default_value = strength
    sc.world = w


def camera(sc, loc, target, lens=50):
    bpy.ops.object.camera_add(location=loc)
    cam = bpy.context.object
    cam.data.lens = lens
    cam.data.sensor_fit = "AUTO"
    aim(cam, loc, target)
    sc.camera = cam


def floor(rgb=None, catcher=False):
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
    o = bpy.context.object
    o.name = "floor"
    m, _ = principled("floor", rgb or (0.5, 0.5, 0.5), 0.9)
    o.data.materials.append(m)
    o.is_shadow_catcher = catcher


def fit(sc, fill=0.8, elev=10.0, lens=85, aim_y=0.5):
    """Camera from the front (-Y), `elev` degrees above, so all meshes fill `fill` of the frame's larger side."""
    from mathutils import Vector
    pts = [o.matrix_world @ Vector(c) for o in sc.objects if o.type == "MESH" and o.name != "floor" and not o.name.startswith("block")
           for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    size = hi - lo
    w, h = sc.render.resolution_x, sc.render.resolution_y
    half_big = math.atan(18 / lens)                          # sensor AUTO: 36 mm across the larger side
    t_v = math.tan(half_big) * (min(1, h / w) if w >= h else 1)
    t_h = math.tan(half_big) * (1 if w >= h else w / h)
    a = math.radians(elev)
    vis_h = size.z * math.cos(a) + size.y * math.sin(a)
    dist = max(vis_h / fill / 2 / t_v, size.x / fill / 2 / t_h) + size.y / 2
    target = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z + size.z * aim_y))
    camera(sc, (target.x, target.y - dist * math.cos(a), target.z + dist * math.sin(a)), tuple(target), lens)


def day(sc, key=1.0):
    """Overcast cold studio on a transparent shadow-catcher floor (the site composites it on its own background):
    big soft key from front-left, fill right, top, faint cold rim."""
    floor(catcher=True)
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    area((-1.6, -1.8, 2.4), 320 * key, 2.4, color=(0.98, 0.99, 1.0))
    area((2.0, -1.0, 1.2), 70 * key, 2.0, color=(0.92, 0.96, 1.0))
    area((0.0, 0.6, 2.8), 120 * key, 3.0)
    area((0.0, 1.4, 0.6), 40 * key, 1.5, color=(0.85, 0.92, 1.0))
    world(sc, (0.80, 0.84, 0.90), 0.35)


def night(sc):
    """Dark room, endless dark floor: the lamps are the light; a faint cold rim from high behind so silhouettes read."""
    floor((0.05, 0.055, 0.065))
    area((0.3, 1.0, 1.4), 30, 0.8, target=(0, 0, 0.25), color=(0.55, 0.70, 1.0))
    area((-1.6, -1.8, 0.9), 9, 2.0, target=(0, 0, 0.1), color=(0.62, 0.72, 1.0))
    world(sc, NIGHT_BG, 1.0)


def render(sc, name):
    sc.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name, flush=True)


def kit(kid):
    return next(k for k in CAT["kits"] if k["id"] == kid)


# ======================= scenes =======================
HERO = [("lemonade", -0.62, 0.30, 0.0), ("sunset", -0.27, -0.05, 0.0), ("taiga", 0.08, 0.22, 0.09),
        ("snowdrift", 0.40, -0.12, 0.0), ("lilac", 0.72, 0.28, 0.0)]


def hero_scene(lit):
    sc = setup(2400, 1260, 220 if lit else 160, exposure=-0.2 if lit else -0.55)
    night(sc) if lit else day(sc)
    ped = (0.06, 0.065, 0.075) if lit else (0.62, 0.65, 0.69)
    for kid, x, y, h in HERO:
        k = kit(kid)
        z = block(x, y, 0.30, 0.30, h, ped) if h else 0.0
        lamp(k["shade"], k["base"], k["colors"], x, y, z, lit=lit, spin=15)
    camera(sc, (0.05, -2.05, 0.50), (0.05, 0.08, 0.22), 50)
    render(sc, f"hero_{'night' if lit else 'day'}.png")


def hero():
    hero_scene(False)
    hero_scene(True)


def kits():
    only = os.environ.get("KITS")
    for k in CAT["kits"]:
        if only and k["id"] not in only.split(","):
            continue
        for lit in (False, True):
            dark = luminance(albedo(k["colors"]["shade"])) < 0.1     # photographer's +1.3 EV for opaque dark shades
            sc = setup(1000, 1250, 200 if lit else 128, exposure=(0.6 if dark else -0.7) if lit else -0.55)
            night(sc) if lit else day(sc)
            lamp(k["shade"], k["base"], k["colors"], lit=lit, spin=15)
            fit(sc, 0.8, 9)
            render(sc, f"kit_{k['id']}_{'night' if lit else 'day'}.png")


NEUTRAL = {"shade": "11103", "base": "11103", "plinth": "11101"}   # = default colours of the parts picker


def parts():
    """Catalogue pictures: every shade alone; every base screwed into its plinth (they are sold assembled),
    turned so the engraved logo (215 deg) faces the camera. PARTS=shade or PARTS=base renders one group."""
    only = os.environ.get("PARTS")
    if only in (None, "shade"):
        for s in META["shades"]:
            sc = setup(900, 900, 96)
            day(sc)
            load(os.path.join(MODELS, "stl", f"shade_{s}.stl"), shade_mat(NEUTRAL["shade"]), (0, 0, 0), 15)
            fit(sc, 0.74, 12)
            render(sc, f"part_shade_{s}.png")
    if only in (None, "base"):
        for b in META["bases"]:
            sc = setup(900, 900, 96)
            day(sc)
            lamp(None, b, NEUTRAL, spin=270 - 215)
            fit(sc, 0.74, 12)
            render(sc, f"part_base_{b}.png")


def details():
    # 1. woven wall, lit charcoal pine (Taiga), macro
    sc = setup(1600, 1000, 360, exposure=-0.1)
    night(sc)
    k = kit("taiga")
    seat = lamp(k["shade"], k["base"], k["colors"], lit=True, spin=15)
    area((-0.7, -0.5, 0.6), 4, 1.0, target=(0, 0, seat + 0.1), color=(0.6, 0.75, 1.0))
    camera(sc, (0.16, -0.30, seat + 0.17), (0.03, -0.05, seat + 0.09), 70)
    render(sc, "detail_weave.png")
    # 2. velvet base and plinth, raking light (close lights: -1.3 EV so the real colours hold)
    sc = setup(1600, 1000, 200, exposure=-1.8)
    day(sc, 0.6)
    area((-0.6, -0.2, 0.14), 45, 0.3, target=(0, 0, 0.06))
    k = kit("sunset")
    top = lamp(k["shade"], k["base"], k["colors"], spin=15)
    camera(sc, (0.15, -0.40, 0.10), (0.0, 0.0, 0.075), 70)
    render(sc, "detail_velvet.png")
    # 3. engraved logo on the plinth rim (front-left, 215 deg), Nardo: scarlet plinth
    sc = setup(1600, 1000, 220, exposure=-2.6)
    day(sc, 0.5)
    k = kit("nardo")
    b = META["bases"][k["base"]]
    rim = b["bottom_d"] / 2000
    a = math.radians(215.0)
    d = (math.cos(a), math.sin(a))
    area((d[0] * 0.3 - 0.15, d[1] * 0.3, 0.25), 45, 0.25, target=(rim * d[0], rim * d[1], 0.01))
    lamp(k["shade"], k["base"], k["colors"])
    target = (rim * d[0], rim * d[1], 0.0112)
    camera(sc, (target[0] + 0.17 * d[0], target[1] + 0.17 * d[1], 0.05), target, 70)
    render(sc, "detail_logo.png")
    # 4. twist lock: shade lifted 60 mm off the base, notches over the lugs
    sc = setup(1600, 1000, 200)
    day(sc)
    k = kit("lilac")
    seat = lamp(k["shade"], k["base"], k["colors"], lift=0.06, turn=0)
    camera(sc, (0.30, -0.42, seat + 0.16), (0.0, 0.0, seat + 0.02), 45)
    render(sc, "detail_lock.png")


SCENES = {"hero": hero, "kits": kits, "parts": parts, "details": details}
chosen = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else list(SCENES)
for name in chosen:
    SCENES[name]()
