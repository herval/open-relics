# Runs in Blender for model-import-scene.mjs: exports a .blend as a .glb, and writes down for model.json what glTF has no field
# for: area lights, how large each light is, the World, exposure, the view transform and the camera's focus.
#
#   blender --background --factory-startup --disable-autoexec --python model-import-blend.py -- in.blend out.glb said.json
#
# With `pictures at-most in…` in place of the rest, writes each picture again beside itself, as a WebP no wider than that.
#
# around.hdr goes beside said.json when the World is more than one color.

import array
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

given = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
if given[0] == "pictures":
    for at in given[2:]:
        was = bpy.data.images.load(at)
        was.colorspace_settings.name = "Non-Color"  # The numbers as they are, whatever they stand for.
        k = min(1, int(given[1]) / max(was.size))
        if k < 1:
            was.scale(*(max(1, round(x * k)) for x in tuple(was.size)))
        numbers = array.array("f", [0]) * len(was.pixels)
        was.pixels.foreach_get(numbers)
        new = bpy.data.images.new("new", *was.size, alpha=was.depth in {32, 64, 128})
        new.colorspace_settings.name = "Non-Color"
        new.pixels.foreach_set(numbers)
        new.file_format = "WEBP"
        new.save(filepath=at + ".webp", quality=88)
        bpy.data.images.remove(was)
        bpy.data.images.remove(new)
    sys.exit()
blend, glb, said_at = given[:3]
bpy.ops.wm.open_mainfile(filepath=blend, use_scripts=False, load_ui=False)
scene, warn = bpy.context.scene, []
said = {"lights": [], "tool": f"Blender {bpy.app.version_string}", "warn": warn}


def r4(x):
    return round(float(x), 4)


def r6(x):  # A frame's second: 1/30 is far from 0.0333 after a minute of them.
    return round(float(x), 6)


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


fps = scene.render.fps / scene.render.fps_base


def curves(owner):  # What's keyed on something: actions had their curves in one list until Blender 5.
    held = getattr(owner, "animation_data", None)
    action = held and held.action
    if not action:
        return []
    return curves_of(action, held.action_slot)


def curves_of(action, slot=None):
    if hasattr(action, "fcurves"):
        return list(action.fcurves)
    return [c for layer in action.layers for strip in layer.strips for bag in strip.channelbags if slot is None or bag.slot == slot for c in bag.fcurves]


# What's in the scene is what Blender would render of it, on some frame. Hiding in the viewport is for whoever works there.
rendered = set()


def walk(layer):
    if layer.exclude or layer.collection.hide_render:
        return
    layer.hide_viewport = layer.collection.hide_viewport = False
    rendered.update(layer.collection.objects)
    for x in layer.children:
        walk(x)


walk(bpy.context.view_layer.layer_collection)
first, last, shown, on_stage = scene.frame_start, scene.frame_end, [], {}
for o in scene.objects:
    keyed = next((c for c in curves(o) if c.data_path == "hide_render"), None)
    if o in rendered and keyed:  # glTF can't key what's hidden, so who is on stage when is written down, in seconds.
        at = sorted({first, *(math.ceil(k.co.x) for k in keyed.keyframe_points if first < k.co.x <= last)})
        spans = []
        for a, b in zip(at, at[1:] + [last]):
            if keyed.evaluate(a) > 0.5:
                continue
            if spans and spans[-1][1] == a:
                spans[-1][1] = b
            else:
                spans.append([a, b])
        if spans and spans != [[first, last]]:
            on_stage[o.name] = [[r6((a - first) / fps), None if b == last else r6((b - first) / fps)] for a, b in spans]
        there = bool(spans)
    else:
        there = o in rendered and not o.hide_render
    for c in curves(o):
        if c.data_path in {"hide_render", "hide_viewport"}:
            c.mute = True
    o.hide_render = o.hide_viewport = not there
    o.hide_set(not there)
    if there:
        shown.append(o)


def pattern(m):
    """Whether what's seen of a material is up to a pattern or a volume, such as fog: solid is all that glTF could make of it."""
    out = next((n for n in m.node_tree.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output), None) if m and m.node_tree else None
    if not out:
        return False
    if not out.inputs["Surface"].links:
        return bool(out.inputs["Volume"].links)
    n = out.inputs["Surface"].links[0].from_node
    lets = n.inputs[0] if n.type == "MIX_SHADER" and any(i.links and i.links[0].from_node.type == "BSDF_TRANSPARENT" for i in n.inputs[1:]) else n.inputs.get("Alpha")
    if not lets or not lets.links:
        return False
    seen, todo = set(), [lets.links[0].from_node]
    while todo:
        x = todo.pop()
        if x.type == "TEX_IMAGE":
            return False
        if x not in seen:
            seen.add(x)
            todo += [l.from_node for i in x.inputs for l in i.links]
    return any(x.type.startswith("TEX_") for x in seen)


out_of = [o for o in shown if o.material_slots and all(pattern(s.material) for s in o.material_slots)]
for o in out_of:
    shown.remove(o)
    on_stage.pop(o.name, None)
    o.hide_render = o.hide_viewport = True
    o.hide_set(True)
if out_of:
    warn.append(f"{out_of[0].name}{f' and {len(out_of) - 1} more' if len(out_of) > 1 else ''}, seen through by a pattern or a volume")
bpy.context.view_layer.update()
taken = set()
# A lamp with nodes goes out as bright and as colored as the nodes alone say, so what they say goes on the lamp. Cycles takes the two
# times each other. EEVEE doesn't look at a lamp's nodes.
for lamp in {o.data for o in shown if o.type == "LIGHT"}:
    glow = next((n for n in lamp.node_tree.nodes if n.type == "EMISSION"), None) if lamp.use_nodes and lamp.node_tree else None
    if glow and scene.render.engine == "CYCLES":
        if glow.inputs["Color"].links or (glow.inputs["Strength"].links and glow.inputs["Strength"].links[0].from_node.type != "LIGHT_FALLOFF"):
            warn.append(f"what the nodes of the light {lamp.name} do")
        else:
            lamp.color = [a * b for a, b in zip(lamp.color, glow.inputs["Color"].default_value)]
            lamp.energy *= (glow.inputs["Strength"].links[0].from_node if glow.inputs["Strength"].links else glow).inputs["Strength"].default_value
    if getattr(lamp, "use_temperature", False):
        lamp.color = [a * b for a, b in zip(lamp.color, lamp.temperature_color)]
        lamp.use_temperature = False
    lamp.use_nodes = False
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
contrasts = {"AgX - Very High Contrast": 1.57, "AgX - High Contrast": 1.4, "AgX - Medium High Contrast": 1.2, "AgX - Base Contrast": 1, "AgX - Medium Low Contrast": 0.9, "AgX - Low Contrast": 0.8}
if contrasts.get(view.look, 1) != 1:
    said["contrast"] = contrasts[view.look]
elif view.look not in {"None", "", "AgX - Base Contrast"}:
    warn.append(f"the look {view.look}")
if abs(view.exposure) > 1e-4:
    said["exposure"] = r4(view.exposure)

# Cameras, the one in use first.
cameras = [(o, None) for o in sorted((o for o in shown if o.type == "CAMERA"), key=lambda o: o is not scene.camera)]
if scene.camera and scene.camera not in [o for o, _ in cameras]:
    cameras.insert(0, (scene.camera, None))
# A film that cuts between cameras has a marker for each shot. Its views are the shots, at their seconds.
shots = sorted((k for k in scene.timeline_markers if k.camera and k.frame <= last), key=lambda k: k.frame)
if shots:
    cameras = [(k.camera, r6(max(k.frame - first, 0) / fps)) for i, k in enumerate(shots) if i + 1 == len(shots) or shots[i + 1].frame > max(k.frame, first)]
if len(cameras) > 50:
    warn.append(f"{len(cameras) - 50} of {len(cameras)} cameras: 50 views at most")
views, ids, stands, inside = [], set(), scene.frame_current, set(shown)


def ahead_of(o):
    """How far off a camera sees something in the middle of its frame, or None. What a render leaves out is looked through."""
    turned = o.matrix_world.to_3x3()
    # A frame moved off the lens's axis has its middle there too.
    way = (turned @ Vector((o.data.shift_x * o.data.sensor_width / o.data.lens, o.data.shift_y * o.data.sensor_width / o.data.lens, -1) if o.data.type == "PERSP" else (0, 0, -1))).normalized()
    at, start = o.matrix_world.translation.copy(), o.matrix_world.translation.copy()
    for _ in range(200):
        hit, where, _n, _i, thing, _m = scene.ray_cast(bpy.context.evaluated_depsgraph_get(), at, way)
        if not hit:
            return None
        if thing.original in inside and not thing.original.hide_render:
            return (where - start).dot((turned @ Vector((0, 0, -1))).normalized())
        at = where + way * max((where - start).length * 1e-5, 1e-6)
    return None


for o, when in cameras[:50]:
    if when is not None:
        scene.frame_set(first + round(when * fps))
    v = {"id": slug(o.name, ids), "title": o.name[:60], "camera": o.name, **({} if when is None else {"at": when})}
    d = o.data.dof
    if d.use_dof and o.data.type == "PERSP" and not any(c.data_path.startswith("dof") for c in curves(o.data)):  # One that's keyed is right for a moment.
        ahead = (o.matrix_world.to_3x3() @ Vector((0, 0, -1))).normalized()
        far = (d.focus_object.matrix_world.translation - o.matrix_world.translation).dot(ahead) if d.focus_object else d.focus_distance
        if far > 0:
            v["focus"], v["aperture"] = r4(far), max(r4(o.data.lens / 1000 / d.aperture_fstop), 0.0001)
    if "focus" not in v:  # What the view turns round.
        far = ahead_of(o)
        if far and far > 1e-3:
            v["focus"] = r4(far)
    if o.data.type not in {"PERSP", "ORTHO"}:
        warn.append(f"the camera {o.name}: glTF has no {o.data.type.lower()} camera")
        continue
    views.append(v)
scene.frame_set(stands)
if views:
    said["views"] = views

# glTF lays a picture by a mesh's UVs. Blender also lays one by where a point is, in the room or on its object, from the side a
# face looks to (a box): the way to cover ground and walls that nobody unwrapped. Those become UVs, as Cycles works them out.


def laid(node):
    """How a picture is laid where that isn't by UVs: (kind, matrix, box). None: by UVs. False: some other way."""
    if not node.inputs["Vector"].links:
        return None
    at, m = node.inputs["Vector"].links[0], Matrix()
    if at.from_node.type == "MAPPING":
        n = at.from_node
        if any(n.inputs[k].links for k in ("Location", "Rotation", "Scale") if k in n.inputs) or not n.inputs["Vector"].links:
            return False
        move = Matrix.Translation(n.inputs["Location"].default_value) if n.inputs["Location"].enabled else Matrix()
        m = move @ n.inputs["Rotation"].default_value.to_matrix().to_4x4() @ Matrix.Diagonal((*n.inputs["Scale"].default_value, 1))
        if n.vector_type == "TEXTURE":
            m = m.inverted_safe()
        elif n.vector_type == "NORMAL":
            return False
        at = n.inputs["Vector"].links[0]
    n, out = at.from_node, at.from_socket.name
    kind = {("NEW_GEOMETRY", "Position"): "room", ("TEX_COORD", "Object"): "object", ("TEX_COORD", "Generated"): "generated"}.get((n.type, out))
    if n.type in {"UVMAP"} or (n.type, out) == ("TEX_COORD", "UV"):
        return None if node.projection == "FLAT" else False
    if not kind or (kind == "object" and n.object) or node.projection not in {"BOX", "FLAT"}:
        return False
    return kind, m, node.projection == "BOX"


def spread(mesh, world, ways):
    """UVs for the faces of each material in `ways`: {place in the mesh's materials: [(kind, matrix, box)]}."""
    count, corners = len(mesh.vertices), len(mesh.loops)
    co, of, face = np.empty(count * 3, np.float32), np.empty(corners, np.int32), np.empty(len(mesh.polygons) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    mesh.loops.foreach_get("vertex_index", of)
    mesh.polygons.foreach_get("normal", face)
    many, which = np.empty(len(mesh.polygons), np.int32), np.empty(len(mesh.polygons), np.int32)
    mesh.polygons.foreach_get("loop_total", many)
    mesh.polygons.foreach_get("material_index", which)
    co, face, which = co.reshape(-1, 3), np.repeat(face.reshape(-1, 3), many, axis=0), np.repeat(which, many)
    low, high = co.min(axis=0), co.max(axis=0)
    for k in range(max(len(w) for w in ways.values())):
        uv = np.zeros((corners, 2), np.float32)
        for slot, w in ways.items():
            if k >= len(w):
                continue
            kind, m, box = w[k]
            mine = which == slot
            p = co[of[mine]].astype(np.float64)
            if kind == "generated":
                p = (p - low) / np.maximum(high - low, 1e-9)
            full = np.array(m @ world if kind == "room" else m)
            p, n = p @ full[:3, :3].T + full[:3, 3], face[mine]
            u, v = p[:, 0], p[:, 1]
            if box:
                x, y, z = np.abs(n).T
                by_x, by_y = (x >= y) & (x >= z), (y > x) & (y >= z)
                u = np.where(by_x, np.where(n[:, 0] < 0, 1 - p[:, 1], p[:, 1]), np.where(by_y, np.where(n[:, 1] > 0, 1 - p[:, 0], p[:, 0]), np.where(n[:, 2] > 0, 1 - p[:, 1], p[:, 1])))
                v = np.where(by_x | by_y, p[:, 2], p[:, 0])
            uv[mine] = np.stack([u, v], axis=1)
        layer = mesh.uv_layers.new(name=f"laid {k + 1}", do_init=False)
        if not layer:
            return False
        layer.data.foreach_set("uv", uv.ravel())
    return True


# A Bump node's height has no place in glTF, and the exporter would write a picture of heights as one of directions. Here it's
# worked out: which way the surface faces at each pixel, for a tile as large as it is in the room.
def tile_of(node, m):
    """How many metres one turn of a picture covers."""
    w = laid(node)
    for o in shown:
        slot = next((i for i, s in enumerate(o.material_slots) if s.material == m), None)
        if slot is None:
            continue
        size = o.matrix_world.median_scale
        if w and w[0] != "generated":
            k = w[1].median_scale
            return (1 if w[0] == "room" else size) / k if k else None
        if w is None and o.type == "MESH" and o.data.uv_layers.active:
            uv, area, flat = o.data.uv_layers.active.data, 0.0, 0.0
            for f in o.data.polygons:
                if f.material_index == slot:
                    c = [uv[i].uv for i in f.loop_indices]
                    area += f.area
                    flat += abs(sum(a.x * b.y - b.x * a.y for a, b in zip(c, c[1:] + c[:1]))) / 2
            if flat > 0:
                return math.sqrt(area / flat) * size
    return None


for m in {s.material for o in shown for s in o.material_slots if s.material and s.material.node_tree}:
    tree = m.node_tree
    for bsdf in [n for n in tree.nodes if n.type == "BSDF_PRINCIPLED"]:
        for socket in [i for i in bsdf.inputs if i.name in {"Normal", "Coat Normal"} and i.links and i.links[0].from_node.type == "BUMP"]:
            bump = socket.links[0].from_node
            under, high = bump.inputs["Normal"].links, bump.inputs["Height"].links
            source, channel = (high[0].from_node, None) if high else (None, None)
            if source and source.type in {"SEPARATE_COLOR", "SEPRGB"} and source.inputs[0].links:
                channel, source = [o.name for o in source.outputs].index(high[0].from_socket.name), source.inputs[0].links[0].from_node
            strength, deep = bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value * (-1 if bump.invert else 1)
            tile = tile_of(source, m) if source and source.type == "TEX_IMAGE" and source.image and source.image.size[0] else None
            tree.links.remove(socket.links[0])
            if under:  # The normal map underneath says most of it.
                tree.links.new(under[0].from_socket, socket)
            if not tile:
                if high and strength > 0:
                    warn.append(f"the material {m.name}'s bumps: bake them to a normal map first")
                continue
            if under:
                warn.append(f"the material {m.name}'s bumps, over a normal map")
                continue
            w, h = source.image.size
            px = np.empty(w * h * source.image.channels, np.float32)
            source.image.pixels.foreach_get(px)
            px = px.reshape(h, w, -1)
            up = px[:, :, channel] if channel is not None else px[:, :, :3].mean(axis=2)
            if source.image.colorspace_settings.name == "sRGB" and not source.image.is_float:
                up = np.where(up <= 0.04045, up / 12.92, ((up + 0.055) / 1.055) ** 2.4)
            du = (np.roll(up, -1, axis=1) - np.roll(up, 1, axis=1)) * w / 2 * deep / tile
            dv = (np.roll(up, -1, axis=0) - np.roll(up, 1, axis=0)) * h / 2 * deep / tile
            way = np.stack([-du, -dv, np.ones_like(du)], axis=2)
            way /= np.linalg.norm(way, axis=2, keepdims=True)
            way = way * strength + np.array([0, 0, 1 - strength], np.float32)
            way /= np.maximum(np.linalg.norm(way, axis=2, keepdims=True), 1e-6)
            image = bpy.data.images.new(f"{m.name} bumps", w, h, alpha=False)
            image.colorspace_settings.name = "Non-Color"
            image.pixels.foreach_set(np.concatenate([way * 0.5 + 0.5, np.ones((h, w, 1))], axis=2).astype(np.float32).ravel())
            image.pack()
            picture, facing = tree.nodes.new("ShaderNodeTexImage"), tree.nodes.new("ShaderNodeNormalMap")
            picture.image, picture.projection, picture.extension = image, source.projection, source.extension
            if source.inputs["Vector"].links:
                tree.links.new(source.inputs["Vector"].links[0].from_socket, picture.inputs["Vector"])
            tree.links.new(picture.outputs["Color"], facing.inputs["Color"])
            tree.links.new(facing.outputs["Normal"], socket)

ways, odd = {}, {}
for m in {s.material for o in shown for s in o.material_slots if s.material}:
    for n in m.node_tree.nodes if m.node_tree else []:
        if n.type != "TEX_IMAGE":
            continue
        w = laid(n)
        if w is False:
            odd[m.name] = True
        elif w:
            mine = ways.setdefault(m, [])
            if not any(w[0] == x[0] and w[2] == x[2] and all(abs(a - b) < 1e-6 for p, q in zip(w[1], x[1]) for a, b in zip(p, q)) for x, _ in mine):
                mine.append((w, []))
            next(ns for x, ns in mine if w[0] == x[0] and w[2] == x[2] and all(abs(a - b) < 1e-6 for p, q in zip(w[1], x[1]) for a, b in zip(p, q))).append(n)
if ways:
    seen = {}
    todo = [o for o in shown if o.type in {"MESH", "CURVE", "FONT", "SURFACE"} and any(s.material in ways for s in o.material_slots)]
    for o in todo:  # A curve holds no UVs of its own, so it becomes the mesh it draws.
        if o.type != "MESH":
            try:
                with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
                    bpy.ops.object.convert(target="MESH")
            except RuntimeError:
                pass
    # Where something grows or moves, its picture is laid for where it ends up.
    current, solid = scene.frame_current, {}
    scene.frame_set(last)
    ends = {o: o.matrix_world.copy() for o in todo}
    scene.frame_set(current)
    dg = bpy.context.evaluated_depsgraph_get()
    for o in todo:  # As it's drawn, modifiers and all, unless bones or shape keys move it.
        if o.type == "MESH" and (o.modifiers and not any(x.type == "ARMATURE" for x in o.modifiers) and not o.data.shape_keys):
            solid[o] = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    for o in todo:
        slots = {i: [w for w, _ in ways[s.material]] for i, s in enumerate(o.material_slots) if s.material in ways}
        if o.type != "MESH":
            warn.append(f"the pictures on {o.name}: make it a mesh first")
            continue
        room = any(w[0] == "room" for l in slots.values() for w in l)
        key = (o.data, tuple(sorted((i, o.material_slots[i].material.name) for i in slots)), tuple(round(x, 5) for r in ends[o] for x in r) if room else None)
        if o in solid:
            o.data = solid[o]
            o.modifiers.clear()
        elif key in seen:
            o.data = seen[key]
            continue
        elif o.data.users > 1:
            o.data = o.data.copy()
        if not spread(o.data, ends[o], slots):
            warn.append(f"the pictures on {o.name}: no room for more UVs")
        seen[key] = o.data
    for m, mine in ways.items():
        for k, (_, ns) in enumerate(mine):
            for n in ns:
                uv = m.node_tree.nodes.new("ShaderNodeUVMap")
                uv.uv_map, n.projection = f"laid {k + 1}", "FLAT"
                m.node_tree.links.new(uv.outputs["UV"], n.inputs["Vector"])
for name in odd:
    warn.append(f"the material {name}'s pictures, laid some way that isn't by UVs: unwrap and bake first")

# A picture tinted by nodes, a hue shifted or two of them mixed: glTF has room for the picture alone. So Cycles draws what comes
# out of the nodes, once, onto a square as wide as the picture.
TINTS = {"MIX", "MIX_RGB", "HUE_SAT", "MATH", "MAP_RANGE", "VALTORGB", "RGB", "VALUE", "OBJECT_INFO", "SEPARATE_COLOR", "COMBINE_COLOR", "GAMMA", "BRIGHTCONTRAST", "CURVE_RGB", "INVERT", "RGBTOBW", "CLAMP", "REROUTE", "VECT_MATH"}


def uv_of(node):
    """Which UVs a picture is laid by, and how those are turned: the same for all of a chain, or it can't be one picture."""
    links, how = node.inputs["Vector"].links, ()
    if links and links[0].from_node.type == "MAPPING":
        n = links[0].from_node
        if any(n.inputs[k].links for k in ("Location", "Rotation", "Scale")):
            return None
        how, links = (n.vector_type, *(round(x, 5) for k in ("Location", "Rotation", "Scale") for x in n.inputs[k].default_value)), n.inputs["Vector"].links
    if not links or (links[0].from_node.type, links[0].from_socket.name) == ("TEX_COORD", "UV"):
        return "", how
    return (links[0].from_node.uv_map, how) if links[0].from_node.type == "UVMAP" else None


def own(top):
    """One color over a picture or a mesh's own colors: glTF has that itself."""
    plain = [i for i in top.inputs if i.enabled]
    return top.type in {"MIX", "MIX_RGB"} and top.blend_type == "MULTIPLY" and not plain[0].links and plain[0].default_value == 1 and all(i.links[0].from_node.type in {"TEX_IMAGE", "VERTEX_COLOR", "ATTRIBUTE"} if i.links else max(i.default_value[:3]) <= 1 for i in plain[1:])


def tinted(socket):
    """The pictures under a socket, where all that's between is a tint that glTF can't hold."""
    top, seen, todo, pictures = socket.links[0].from_node, set(), [socket.links[0].from_node], []
    if top.type == "TEX_IMAGE":
        return []
    while todo:
        n = todo.pop()
        if n in seen:
            continue
        seen.add(n)
        if n.type == "TEX_IMAGE":
            if not n.image or not n.image.size[0]:
                return []
            pictures.append(n)
        elif n.type not in TINTS:
            return []
        else:
            todo += [l.from_node for i in n.inputs if i.enabled for l in i.links]
    if len(seen) == 2 and own(top):
        return []
    ways_in = {uv_of(n) for n in pictures}
    return pictures if len(ways_in) == 1 and None not in ways_in else []


def steady(socket):
    """Whether what comes in is the same all over: numbers and colors worked out by nodes, with no picture and no pattern."""
    seen, todo = set(), [socket.links[0].from_node]
    while todo:
        n = todo.pop()
        if n in seen:
            continue
        if n.type not in TINTS - {"OBJECT_INFO"}:
            return False
        seen.add(n)
        todo += [l.from_node for i in n.inputs if i.enabled for l in i.links]
    return True


tints = [(m, i, tinted(i)) for m in {s.material for o in shown for s in o.material_slots if s.material and s.material.node_tree} for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED" for i in n.inputs if i.name in {"Base Color", "Emission Color", "Roughness", "Metallic", "Alpha", "Emission Strength", "Transmission Weight"} and i.links]
tints = [t for t in tints if (t[2] and t[1].type == "RGBA") or steady(t[1])]
if tints:
    bench = bpy.data.scenes.new("tints")
    bench.render.engine, bench.cycles.samples, bench.cycles.device, bench.cycles.use_denoising = "CYCLES", 4, "CPU", False
    bench.cycles.pixel_filter_type = "BOX"
    bench.frame_set(scene.frame_current)
    bench.view_settings.view_transform, bench.view_settings.look, bench.render.dither_intensity = "Standard", "None", 0
    bench.render.resolution_percentage = 100
    square = bpy.data.meshes.new("square")
    square.from_pydata([(-0.5, -0.5, 0), (0.5, -0.5, 0), (0.5, 0.5, 0), (-0.5, 0.5, 0)], [], [(0, 1, 2, 3)])
    square.uv_layers.new(name="square")
    square.uv_layers[0].data.foreach_set("uv", [0, 0, 1, 0, 1, 1, 0, 1])
    sheet, eye = bpy.data.objects.new("square", square), bpy.data.objects.new("eye", bpy.data.cameras.new("eye"))
    eye.data.type, eye.data.ortho_scale, eye.location, bench.camera = "ORTHO", 1, (0, 0, 1), eye
    for o in (sheet, eye):
        bench.collection.objects.link(o)
    for k, (m, socket, pictures) in enumerate(tints):
        copy = m.copy()
        tree, source = copy.node_tree, socket.links[0]
        flat = tree.nodes.new("ShaderNodeUVMap")
        flat.uv_map = "square"
        for n in pictures:
            tree.links.new(flat.outputs["UV"], tree.nodes[n.name].inputs["Vector"])
        glow = tree.nodes.new("ShaderNodeEmission")
        tree.links.new(tree.nodes[source.from_node.name].outputs[list(source.from_node.outputs).index(source.from_socket)], glow.inputs["Color"])
        for n in tree.nodes:
            if n.type == "OUTPUT_MATERIAL":
                for i in n.inputs:
                    for l in list(i.links):
                        tree.links.remove(l)
                tree.links.new(glow.outputs[0], n.inputs["Surface"])
        square.materials.clear()
        square.materials.append(copy)
        w, h = max((n.image.size for n in pictures), key=lambda s: s[0] * s[1], default=(4, 4))
        less = min(1, 2048 / max(w, h))
        bench.render.resolution_x, bench.render.resolution_y = max(1, round(w * less)), max(1, round(h * less))
        square.vertices.foreach_set("co", [c for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)) for c in (x * w / max(w, h) / 2, y * h / max(w, h) / 2, 0)])
        bench.render.filepath = os.path.join(os.path.dirname(said_at), f"tint-{k}{'.png' if pictures else '.exr'}")
        bench.render.image_settings.file_format, bench.render.image_settings.color_mode = "PNG" if pictures else "OPEN_EXR", "RGB"
        bpy.ops.render.render(write_still=True, scene=bench.name)
        if not pictures:
            swatch = bpy.data.images.load(bench.render.filepath)
            rgb = [max(0, c) for c in swatch.pixels[:3]]
            m.node_tree.links.remove(socket.links[0])
            socket.default_value = (*rgb, 1) if socket.type == "RGBA" else rgb[0]
            bpy.data.images.remove(swatch)
            bpy.data.materials.remove(copy)
            continue
        drawn = m.node_tree.nodes.new("ShaderNodeTexImage")
        drawn.image, drawn.extension = bpy.data.images.load(bench.render.filepath), pictures[0].extension
        drawn.image.name = f"{m.name} {socket.name.lower()}"
        drawn.image.pack()
        if pictures[0].inputs["Vector"].links:
            m.node_tree.links.new(pictures[0].inputs["Vector"].links[0].from_socket, drawn.inputs["Vector"])
        m.node_tree.links.new(drawn.outputs["Color"], socket)
        bpy.data.materials.remove(copy)
    for o in (sheet, eye):
        bpy.data.objects.remove(o)
    bpy.data.scenes.remove(bench)

# Leaves and wires on a picture: glTF has glass, sorted from back to front and with no shadow, and cut-outs. A picture that's nearly
# all or nothing is a cut-out.
for m in {s.material for o in shown for s in o.material_slots if s.material and s.material.node_tree}:
    for n in [n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED" and n.inputs["Alpha"].links]:
        l = n.inputs["Alpha"].links[0]
        if l.from_node.type != "TEX_IMAGE" or not l.from_node.image or not l.from_node.image.size[0]:
            continue
        dots = np.empty(len(l.from_node.image.pixels), "f")
        l.from_node.image.pixels.foreach_get(dots)
        a = dots[3 if l.from_socket.name == "Alpha" else 0 :: 4]
        there = np.count_nonzero(a > 0.1)
        if there and np.count_nonzero((a > 0.1) & (a < 0.9)) < there / 4:
            cut = m.node_tree.nodes.new("ShaderNodeMath")
            cut.operation, cut.inputs[1].default_value = "GREATER_THAN", 0.5
            m.node_tree.links.new(l.from_socket, cut.inputs[0])
            m.node_tree.links.new(cut.outputs[0], n.inputs["Alpha"])

# What a glTF material has no room for.
for m in {s.material for o in shown if o.type in {"MESH", "CURVE", "FONT", "SURFACE", "META"} for s in o.material_slots if s.material}:
    if not m.node_tree:
        continue
    live, todo = set(), [n for n in m.node_tree.nodes if n.type == "OUTPUT_MATERIAL"]
    while todo:  # Only what still leads somewhere.
        n = todo.pop()
        if n not in live:
            live.add(n)
            todo += [l.from_node for i in n.inputs for l in i.links]
    painted = sorted({n.bl_label for n in live if n.type.startswith("TEX_") and n.type not in {"TEX_IMAGE", "TEX_COORD"}} | {n.bl_label for n in live if n.type in {"VALTORGB", "WAVELENGTH", "SCRIPT"}})
    if painted:
        warn.append(f"the material {m.name}'s {', '.join(painted)}: bake it to a picture first")
    elif any(n.type == "BSDF_PRINCIPLED" and n.inputs["Base Color"].links and (top := n.inputs["Base Color"].links[0].from_node).type not in {"TEX_IMAGE", "VERTEX_COLOR", "ATTRIBUTE"} and not own(top) for n in live):
        warn.append(f"the material {m.name}'s color, which nodes work out: bake it to a picture first")
for o in shown:
    if o.type in {"VOLUME", "CURVES", "GREASEPENCIL", "LATTICE"} or any(p.settings.type == "HAIR" for p in getattr(o, "particle_systems", [])):
        warn.append(f"{o.name}: glTF has no {o.type.lower() if o.type != 'MESH' else 'hair'}")
lost = [im.name for im in bpy.data.images if im.source == "FILE" and im.users and not im.packed_file and im.filepath and not os.path.exists(bpy.path.abspath(im.filepath, library=im.library))]
if lost:
    warn.append(f"{len(lost)} picture{'s' if len(lost) > 1 else ''} that aren't where the file says, such as {lost[0]}")
if scene.rigidbody_world:
    warn.append("physics: bake it to keyframes first")
for o in shown:
    if o.type == "LIGHT" and o.name in on_stage:
        warn.append(f"the light {o.name}, going on and off")
for what, of in (("light", [o.data for o in shown if o.type == "LIGHT"]), ("camera's lens", [o.data for o in shown if o.type == "CAMERA"]), ("material", [m.node_tree or m for m in bpy.data.materials if m.users]), ("World", [w for w in [world, world and world.node_tree] if w])):
    moving = sum(1 for x in of if curves(x))
    if moving:
        warn.append(f"keys on {moving} {what}{'s' if moving > 1 else ''}")

# Blender has one timeline, and what's keyed on it moves together: one clip. A lone figure with actions that aren't on the
# timeline, a walk and a run, is a set of clips.
acting = [o for o in shown if o.animation_data and (o.animation_data.action or (o.animation_data.use_nla and any(not t.mute and t.strips for t in o.animation_data.nla_tracks)))]
mine = {o.animation_data.action for o in acting} | {x.action for o in acting for t in o.animation_data.nla_tracks for x in t.strips}
spare = [a for a in bpy.data.actions if a not in mine and a.users and not any(c.data_path.startswith("hide_") for c in curves_of(a))]
figure = next((o for o in acting if o.type == "ARMATURE"), None)
timeline = bool(acting or on_stage) and not (figure and spare and len(acting) == 1)
if timeline:
    said["timeline"] = {"start": r6(first / fps), "end": r6((last - first) / fps), "now": r6(min(max(scene.frame_current - first, 0), last - first) / fps), "shown": on_stage}

# A mesh goes with its modifiers applied or with its shape keys, never both. How it moves says more than how thick it is.
for o in shown:
    if o.type == "MESH" and o.data.shape_keys and len(o.data.shape_keys.key_blocks) > 1:
        over = [x for x in o.modifiers if x.type != "ARMATURE" and x.show_render]
        if over:
            warn.append(f"{o.name}'s {', '.join(x.name for x in over)}, for its shape keys")
        for x in over:
            o.modifiers.remove(x)

props = bpy.ops.export_scene.gltf.get_rna_type().properties
want = {"export_format": "GLB", "export_apply": True, "export_cameras": True, "export_lights": True, "export_import_convert_lighting_mode": "COMPAT", "export_extras": False, "use_visible": True, "export_yup": True, "export_image_format": "AUTO", "export_draco_mesh_compression_enable": False}
# Strips laid on a track, constraints and drivers aren't actions, so there each frame is worked out for everything.
worked = any(o.constraints or (o.animation_data and (o.animation_data.drivers or (o.animation_data.use_nla and any(not t.mute and t.strips for t in o.animation_data.nla_tracks)))) or (o.type == "ARMATURE" and any(b.constraints for b in o.pose.bones)) for o in shown)
if timeline:
    want.update({"export_animation_mode": "SCENE" if worked else "ACTIVE_ACTIONS", "export_anim_scene_split_object": False, "export_nla_strips_merged_animation_name": "Timeline", "export_frame_range": True, "export_negative_frame": "CROP"})
bpy.ops.export_scene.gltf(filepath=glb, **{k: v for k, v in want.items() if k in props})
if len(bpy.data.scenes) > 1:
    warn.append(f"{len(bpy.data.scenes) - 1} other scenes in the file: one a package")
with open(said_at, "w", encoding="utf8") as f:
    json.dump(said, f)
