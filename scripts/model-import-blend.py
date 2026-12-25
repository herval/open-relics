# Runs in Blender for model-import-scene.mjs: exports a .blend as a .glb, and writes down for model.json what glTF has no field
# for: area lights, how large each light is, the World, exposure, the view transform and the camera's focus.
#
#   blender --background --factory-startup --disable-autoexec --python model-import-blend.py -- in.blend out.glb said.json
#
# around.hdr goes beside said.json when the World is more than one color.

import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

given = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
blend, glb, said_at = given[:3]
bpy.ops.wm.open_mainfile(filepath=blend, use_scripts=False, load_ui=False)
scene, warn = bpy.context.scene, []
said = {"lights": [], "tool": f"Blender {bpy.app.version_string}", "warn": warn}


def r4(x):
    return round(float(x), 4)


def point(v):  # Blender has z up, glTF y up.
    return [r4(v.x), r4(v.z), r4(-v.y)]


def srgb(c):
    c = min(max(c, 0.0), 1.0)
    return round(255 * (12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055))


def hexed(rgb):
    return "#" + "".join(f"{srgb(c):02x}" for c in rgb)


def slug(name, taken):
    s = "".join(c if c.isascii() and c.isalnum() else "-" for c in name.lower()).strip("-")[:56] or "x"
    n, out = 1, s
    while out in taken:
        n += 1
        out = f"{s}-{n}"
    taken.add(out)
    return out


shown = [o for o in scene.objects if o.visible_get()]
taken = set()
for o in shown:
    if o.type != "LIGHT":
        continue
    light, m = o.data, o.matrix_world
    casts = getattr(light, "use_shadow", True)
    if light.type == "AREA":
        size = m.to_scale()
        w = light.size * size.x
        h = (light.size_y if light.shape in {"RECTANGLE", "ELLIPSE"} else light.size) * size.y
        rounded = light.shape in {"DISK", "ELLIPSE"}
        area = w * h * (math.pi / 4 if rounded else 1)
        if rounded:  # As a rectangle of the same area.
            w, h = w * math.sqrt(math.pi) / 2, h * math.sqrt(math.pi) / 2
        at, ahead = m.translation, (m.to_3x3() @ Vector((0, 0, -1))).normalized()
        power = light.energy * 2 ** getattr(light, "exposure", 0)
        entry = {"id": slug(o.name, taken), "kind": "area", "at": point(at), "to": point(at + ahead), "size": [r4(w), r4(h)], "color": hexed(light.color), "strength": r4(power / (math.pi * area))}
        # How it's turned about its own line, from upright.
        right, up = (m.to_3x3() @ Vector((1, 0, 0))).normalized(), Vector((0, 0, 1))
        level = up.cross(ahead)
        if level.length > 1e-4:
            level.normalize()
            entry["turn"] = r4(math.degrees(math.atan2(ahead.dot(level.cross(right)), level.dot(right))))
            if abs(entry["turn"]) in (0, 180):
                del entry["turn"]
        if not casts:
            entry["shadow"] = False
        said["lights"].append(entry)
    else:
        soft = math.degrees(light.angle) if light.type == "SUN" else light.shadow_soft_size
        said["lights"].append({"id": slug(o.name, taken), "node": o.name, "soft": r4(min(soft, 90)), **({} if casts else {"shadow": False})})

# The World: one color stays a color. Anything else is painted all round by Cycles, with nothing in the scene.
world = scene.world
if world:
    out = next((n for n in world.node_tree.nodes if n.type == "OUTPUT_WORLD" and n.is_active_output), None) if world.node_tree else None
    top = out.inputs["Surface"].links[0].from_node if out and out.inputs["Surface"].links else None
    plain = top is not None and top.type == "BACKGROUND" and not top.inputs["Color"].links and not top.inputs["Strength"].links
    if plain:
        rgb = [c * top.inputs["Strength"].default_value for c in top.inputs["Color"].default_value[:3]]
        k = max(max(rgb), 1e-6)
        color = hexed([c / k for c in rgb])
        said["environment"] = {"top": color, "side": color, "bottom": color, "strength": r4(k)}
    elif top is not None:
        empty = bpy.data.scenes.new("around")
        empty.world, empty.render.engine = world, "CYCLES"
        data = bpy.data.cameras.new("around")
        data.type = "PANO"
        for holder in (data, getattr(data, "cycles", None)):
            if holder is not None and hasattr(holder, "panorama_type"):
                holder.panorama_type = "EQUIRECTANGULAR"
        eye = bpy.data.objects.new("around", data)
        eye.matrix_world = Matrix(((0, 0, -1, 0), (-1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # Looks along +x, upright.
        empty.collection.objects.link(eye)
        empty.camera = eye
        empty.cycles.samples, empty.cycles.use_denoising, empty.cycles.device = 16, False, "CPU"
        r = empty.render
        r.resolution_x, r.resolution_y, r.resolution_percentage = 1024, 512, 100
        r.image_settings.file_format = "HDR"
        r.filepath = os.path.join(os.path.dirname(said_at), "around.hdr")
        bpy.ops.render.render(write_still=True, scene=empty.name)
        said["environment"] = {"strength": 1}
        bpy.data.objects.remove(eye)
        bpy.data.scenes.remove(empty)
    if top is not None:
        said["background"] = "none" if scene.render.film_transparent else "environment"
    if out and out.inputs["Volume"].links:
        warn.append("the World's volume")

view = scene.view_settings
tones = {"AgX": "agx", "Khronos PBR Neutral": "neutral", "Standard": "none", "Raw": "none", "Filmic": "agx", "ACES 1.3": "aces", "ACES 2.0": "aces"}
said["tone"] = tones.get(view.view_transform, "neutral")
if view.view_transform in {"Filmic", "ACES 1.3", "ACES 2.0", "Raw"} or view.view_transform not in tones:
    warn.append(f"the view transform {view.view_transform}: {said['tone']} in its place")
if view.look not in {"None", ""}:
    warn.append(f"the look {view.look}")
if abs(view.exposure) > 1e-4:
    said["exposure"] = r4(view.exposure)

# Cameras, the one in use first.
cameras = sorted((o for o in shown if o.type == "CAMERA"), key=lambda o: o is not scene.camera)
if scene.camera and scene.camera not in cameras:
    cameras.insert(0, scene.camera)
views, ids = [], set()
for o in cameras[:50]:
    v = {"id": slug(o.name, ids), "title": o.name[:60], "camera": o.name}
    d = o.data.dof
    if d.use_dof and o.data.type == "PERSP":
        ahead = (o.matrix_world.to_3x3() @ Vector((0, 0, -1))).normalized()
        far = (d.focus_object.matrix_world.translation - o.matrix_world.translation).dot(ahead) if d.focus_object else d.focus_distance
        if far > 0:
            v["focus"], v["aperture"] = r4(far), max(r4(o.data.lens / 1000 / d.aperture_fstop), 0.0001)
    if o.data.type != "PERSP":
        warn.append(f"the camera {o.name}: only one with perspective is a view")
        continue
    views.append(v)
if views:
    said["views"] = views

# What a glTF material has no room for.
for m in {s.material for o in shown if o.type in {"MESH", "CURVE", "FONT", "SURFACE", "META"} for s in o.material_slots if s.material}:
    if not m.node_tree:
        continue
    painted = sorted({n.bl_label for n in m.node_tree.nodes if n.type.startswith("TEX_") and n.type not in {"TEX_IMAGE", "TEX_COORD"}} | {n.bl_label for n in m.node_tree.nodes if n.type in {"VALTORGB", "WAVELENGTH", "SCRIPT"}})
    if painted:
        warn.append(f"the material {m.name}'s {', '.join(painted)}: bake it to a picture first")
for o in shown:
    if o.type in {"VOLUME", "CURVES", "GREASEPENCIL", "LATTICE"} or any(p.settings.type == "HAIR" for p in getattr(o, "particle_systems", [])):
        warn.append(f"{o.name}: glTF has no {o.type.lower() if o.type != 'MESH' else 'hair'}")
if scene.rigidbody_world:
    warn.append("physics: bake it to keyframes first")

props = bpy.ops.export_scene.gltf.get_rna_type().properties
want = {"export_format": "GLB", "export_apply": True, "export_cameras": True, "export_lights": True, "export_import_convert_lighting_mode": "COMPAT", "export_extras": False, "use_visible": True, "export_yup": True, "export_image_format": "AUTO", "export_draco_mesh_compression_enable": False}
bpy.ops.export_scene.gltf(filepath=glb, **{k: v for k, v in want.items() if k in props})
if len(bpy.data.scenes) > 1:
    warn.append(f"{len(bpy.data.scenes) - 1} other scenes in the file: one a package")
with open(said_at, "w", encoding="utf8") as f:
    json.dump(said, f)
