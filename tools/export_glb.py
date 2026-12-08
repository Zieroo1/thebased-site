"""Web meshes of the bases and plinths (screw-on bottoms), from the assembly STLs.

Run: blender -b -P tools/export_glb.py  ->  public/models/base_<name>.glb (meshes "base" and "plinth", metres,
origin at the base/plinth joint, +Z up in Blender = +Y up in glTF). Decimated to ~40k / ~20k triangles, Draco.
"""
import json
import math
import os

import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = os.path.join(os.path.dirname(ROOT), "mochi_lamps")
META = json.load(open(os.path.join(MODELS, "meta.json"), encoding="utf-8"))
OUT = os.path.join(ROOT, "public", "models")
os.makedirs(OUT, exist_ok=True)


def part(path, name, tris):
    bpy.ops.wm.stl_import(filepath=path)
    o = bpy.context.selected_objects[0]
    o.name = o.data.name = name
    have = len(o.data.polygons)
    if have > tris:
        mod = o.modifiers.new("dec", "DECIMATE")
        mod.ratio = tris / have
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    o.scale = (0.001, 0.001, 0.001)
    bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.shade_auto_smooth(angle=math.radians(40))
    bpy.ops.object.modifier_apply(modifier=o.modifiers[-1].name)
    o.data.materials.append(bpy.data.materials.new(name))
    return o


for base in META["bases"]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    a = part(os.path.join(MODELS, "asm", f"base_{base}.stl"), "base", 44000)
    b = part(os.path.join(MODELS, "asm", f"bottom_{base}.stl"), "plinth", 22000)
    path = os.path.join(OUT, f"base_{base}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=False, export_apply=True,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                              export_draco_position_quantization=14, export_draco_normal_quantization=10,
                              export_materials="PLACEHOLDER", export_texcoords=False)
    print(base, len(a.data.polygons), len(b.data.polygons), os.path.getsize(path) // 1024, "KB", flush=True)
