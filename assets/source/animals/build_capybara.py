"""Rebuild Fluffa's articulated capybara hero with Blender 5.1+.

Run from any directory:
  blender --background --python assets/source/animals/build_capybara.py
No downloaded assets, textures, add-ons or remote generation are required.
All helper positions/sizes use game coordinates: +X forward, +Y up, +Z left.
"""
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / "assets/source/animals"
EXPORT = ROOT / "assets/export/animals"
PUBLIC = ROOT / "client/public/models/animals"
RENDERS = ROOT / "docs/art/renders"
for directory in (SOURCE, EXPORT, PUBLIC, RENDERS):
    directory.mkdir(parents=True, exist_ok=True)
bpy.context.preferences.filepaths.save_version = 0

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
for material in list(bpy.data.materials):
    bpy.data.materials.remove(material)


def xyz(game):
    return Vector((game[0], -game[2], game[1]))


def srgb(value):
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def material(name, color, roughness=0.84):
    rgb = [srgb(int(color[i:i + 2], 16) / 255) for i in (1, 3, 5)]
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


M = {name: material(name, color, roughness) for name, color, roughness in [
    ("Fur", "#a77747", 0.88), ("Muzzle", "#91603c", 0.9),
    ("InnerEar", "#785036", 0.9), ("Nostril", "#3c2b23", 0.86),
    ("EyeWhite", "#fff9e9", 0.48), ("EyeDark", "#251c17", 0.28),
    ("EyeHighlight", "#ffffff", 0.22), ("KitJersey", "#ffdd36", 0.82),
    ("KitAccent", "#18834c", 0.86), ("KitShorts", "#164a9c", 0.88),
    ("KitSocks", "#f8d440", 0.88), ("Cleats", "#242929", 0.82),
    ("CleatDetail", "#535956", 0.88),
]}


def parent_at_world(obj, parent):
    bpy.context.view_layer.update()
    world = obj.matrix_world.copy()
    obj.parent = parent
    obj.matrix_world = world


def pivot(name, at, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.location = xyz(at)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = 0.15
    if parent:
        parent_at_world(obj, parent)
    return obj


def finish(obj, name, mat, parent, smooth=True):
    obj.name = name
    obj.data.materials.append(M[mat])
    for face in obj.data.polygons:
        face.use_smooth = smooth
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    parent_at_world(obj, parent)
    return obj


def ellipsoid(name, at, radii, mat, parent, segments=12, rings=8, squash=1, smooth=True):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=1, location=xyz(at))
    obj = bpy.context.object
    if squash != 1:
        for vertex in obj.data.vertices:
            vertex.co = Vector(math.copysign(abs(v) ** squash, v) for v in vertex.co)
    obj.scale = (radii[0], radii[2], radii[1])
    return finish(obj, name, mat, parent, smooth)


def rounded(name, at, size, radius, mat, parent):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz(at))
    obj = bpy.context.object
    obj.scale = (size[0], size[2], size[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = obj.modifiers.new("Soft construction edges", "BEVEL")
    bevel.width = radius
    bevel.segments = 3
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    obj = finish(obj, name, mat, parent)
    normal = obj.modifiers.new("Broad toy surface normals", "WEIGHTED_NORMAL")
    normal.keep_sharp = True
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=normal.name)
    return obj


def line(name, points, radius, mat, parent):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 1
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for vertex, point in zip(spline.points, points):
        vertex.co = (*xyz(point), 1)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    obj = finish(bpy.context.object, name, mat, parent)
    obj.select_set(False)
    return obj


root = pivot("CapybaraRoot", (0, 0, 0))
root["forward_axis"] = "+X"
root["up_axis_export"] = "+Y"
root["species"] = "capybara"
root["animation_contract"] = "Named rigid nodes; no baked clips. Game y/z axes preserved by glTF export."
rig = pivot("Rig", (0, 0, 0), root)
upper = pivot("Upper", (0, 0.72, 0), rig)
head = pivot("Head", (0.06, 2.21, 0), upper)

# Jersey and shorts are independent material surfaces for arbitrary national kits.
rounded("Jersey", (0, 1.34, 0), (0.93, 0.99, 1.14), 0.24, "KitJersey", upper)
for side, suffix in ((1, "L"), (-1, "R")):
    rounded("Shorts" + suffix, (0, 0.81, side * 0.285), (0.98, 0.43, 0.57), 0.12, "KitShorts", upper)
# V-neck front + continuous back/side collar, made from real geometry.
collar_points = [(0.35, 1.79, 0.34), (0.48, 1.70, 0), (0.35, 1.79, -0.34),
                 (-0.12, 1.81, -0.40), (-0.35, 1.80, -0.28), (-0.38, 1.80, 0.28),
                 (-0.12, 1.81, 0.40), (0.35, 1.79, 0.34)]
line("Collar", collar_points, 0.043, "KitAccent", upper)

# Broad capybara skull and low projecting muzzle, with no generic bear snout.
ellipsoid("Skull", (0.035, 2.28, 0), (0.54, 0.51, 0.58), "Fur", head, 20, 12, 0.78)
ellipsoid("MuzzleBridge", (0.43, 2.12, 0), (0.51, 0.30, 0.45), "Fur", head, 16, 10, 0.82)
ellipsoid("NosePad", (0.87, 2.14, 0), (0.18, 0.205, 0.35), "Muzzle", head, 16, 10, 0.80)
for side, suffix in ((1, "L"), (-1, "R")):
    ellipsoid("Nostril" + suffix, (1.016, 2.218, side * 0.205), (0.027, 0.037, 0.059), "Nostril", head)
    ear = pivot("Ear" + suffix, (-0.065, 2.695, side * 0.435), head)
    ellipsoid("EarShell" + suffix, (-0.065, 2.695, side * 0.435), (0.12, 0.145, 0.12), "Fur", ear)
    ellipsoid("EarInset" + suffix, (0.030, 2.708, side * 0.435), (0.03, 0.095, 0.078), "InnerEar", ear)
    eye = pivot("Eye" + suffix, (0.50, 2.385, side * 0.365), head)
    ellipsoid("EyeSocket" + suffix, (0.50, 2.385, side * 0.365), (0.070, 0.127, 0.106), "EyeWhite", eye, 16, 10)
    pupil = pivot("Pupil" + suffix, (0.55, 2.381, side * 0.373), eye)
    ellipsoid("Iris" + suffix, (0.55, 2.381, side * 0.373), (0.038, 0.092, 0.078), "EyeDark", pupil, 16, 10)
    ellipsoid("Catchlight" + suffix, (0.583, 2.417, side * 0.373 + 0.023), (0.014, 0.025, 0.022), "EyeHighlight", pupil)
    brow = pivot("Brow" + suffix, (0.487, 2.56, side * 0.35), head)
    line("BrowMesh" + suffix, [(0.478, 2.536, side * 0.28), (0.487, 2.56, side * 0.35), (0.463, 2.547, side * 0.43)], 0.021, "Muzzle", brow)
line("Smile", [(1.034, 2.049 + 0.025 * (abs(z) / 0.13) ** 2, z) for z in (-0.13, -0.07, 0, 0.07, 0.13)], 0.012, "Nostril", head)
line("MuzzleSplit", [(1.041, 2.18, 0), (1.052, 2.09, 0), (1.04, 2.053, 0)], 0.010, "Muzzle", head)

# Short rigid limbs share the procedural renderer's pivot heights and directions.
for side, suffix in ((1, "L"), (-1, "R")):
    arm = pivot("Arm" + suffix, (0, 1.77, side * 0.65), upper)
    rounded("Sleeve" + suffix, (0, 1.59, side * 0.65), (0.38, 0.42, 0.36), 0.105, "KitJersey", arm)
    rounded("SleeveTrim" + suffix, (0, 1.391, side * 0.65), (0.37, 0.065, 0.35), 0.027, "KitAccent", arm)
    ellipsoid("Forearm" + suffix, (0, 1.18, side * 0.65), (0.175, 0.25, 0.17), "Fur", arm)
    ellipsoid("Paw" + suffix, (0.055, 0.98, side * 0.65), (0.195, 0.18, 0.19), "Fur", arm, 12, 8, 0.86)
    # Two broad paw creases are deliberate silhouette-scale detail, not fur texture.
    for dz in (-0.06, 0.06):
        line("PawCrease" + suffix, [(0.227, 1.035, side * 0.65 + dz), (0.235, 0.963, side * 0.65 + dz)], 0.008, "Muzzle", arm)
    leg = pivot("Leg" + suffix, (0, 0.72, side * 0.30), rig)
    rounded("Sock" + suffix, (0, 0.48, side * 0.30), (0.35, 0.54, 0.36), 0.10, "KitSocks", leg)
    rounded("Boot" + suffix, (0.105, 0.155, side * 0.30), (0.56, 0.23, 0.41), 0.08, "Cleats", leg)
    rounded("Sole" + suffix, (0.105, 0.062, side * 0.30), (0.56, 0.085, 0.42), 0.025, "Cleats", leg)
    for x in (-0.07, 0.25):
        for z in (-0.12, 0.12):
            rounded("Stud" + suffix, (x, 0.016, side * 0.30 + z), (0.075, 0.032, 0.065), 0.012, "Cleats", leg)
    for y, x in ((0.284, 0.10), (0.277, 0.20)):
        rounded("Lace" + suffix, (x, y, side * 0.30), (0.047, 0.029, 0.19), 0.012, "CleatDetail", leg)

# Capybaras have no visible tail. The empty preserves a stable animation seam.
pivot("Tail", (-0.46, 0.92, 0), upper)
bpy.context.view_layer.update()

# Consolidate meshes per rigid pivot. Kit materials remain named material slots,
# while eyebrows retain individual pivots and eyes remain independently blinkable.
nodes = [obj for obj in bpy.context.scene.objects if obj.type == "EMPTY"]
for node in nodes:
    meshes = [obj for obj in node.children if obj.type == "MESH"]
    if len(meshes) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.join()
        meshes[0].name = node.name + "Mesh"

model_objects = list(bpy.context.scene.objects)
meshes = [obj for obj in model_objects if obj.type == "MESH"]
triangles = sum(sum(len(poly.vertices) - 2 for poly in obj.data.polygons) for obj in meshes)
vertices = sum(len(obj.data.vertices) for obj in meshes)
corners = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
minimum = [min(point[i] for point in corners) for i in range(3)]
maximum = [max(point[i] for point in corners) for i in range(3)]
metadata = {
    "generator": "Blender " + bpy.app.version_string, "forward": "+X", "up": "+Y",
    "triangles": triangles, "vertices_before_export_seam_splits": vertices,
    "rigid_meshes": len(meshes), "material_primitive_upper_bound": sum(len(obj.data.materials) for obj in meshes),
    "dimensions_game_xyz": [maximum[0] - minimum[0], maximum[2] - minimum[2], maximum[1] - minimum[1]],
    "bounds_game_min": [minimum[0], minimum[2], -maximum[1]],
    "bounds_game_max": [maximum[0], maximum[2], -minimum[1]],
    "nodes": [obj.name for obj in nodes], "materials": list(M),
    "notes": ["No armature or baked clips: animate named rigid pivots.", "Capybara has no visible tail; Tail node is intentionally empty.", "Hero proof only: in-game loading, kit remapping and 22-player performance are separate acceptance checks."],
}
(EXPORT / "capybara-hero.json").write_text(json.dumps(metadata, indent=2) + "\n")

# Export model-only hierarchy. Blender's glTF exporter converts Z-up into Y-up.
bpy.ops.object.select_all(action="SELECT")
for target in (EXPORT / "capybara-hero.glb", PUBLIC / "capybara-hero.glb"):
    bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", use_selection=True,
                              export_yup=True, export_animations=False, export_extras=True,
                              export_cameras=False, export_lights=False)

# Save the editable source with a reusable studio, excluded from the exported GLB.
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 700
scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.world.use_nodes = True
scene.world.node_tree.nodes.get("Background").inputs["Color"].default_value = (0.65, 0.68, 0.60, 1)
scene.world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.65
scene.view_settings.view_transform = "AgX"
ground_mat = material("StudioGround", "#e7ecdf", 1)
bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.003))
ground = bpy.context.object
ground.name = "StudioGround"
ground.data.materials.append(ground_mat)


def area(name, pos, energy, size):
    bpy.ops.object.light_add(type="AREA", location=xyz(pos))
    obj = bpy.context.object
    obj.name = name
    obj.data.energy = energy
    obj.data.shape = "DISK"
    obj.data.size = size
    obj.rotation_euler = (xyz((0, 1.4, 0)) - obj.location).to_track_quat("-Z", "Y").to_euler()


area("StudioKey", (4.0, 6.0, 4.0), 420, 5)
area("StudioFill", (1.0, 3.0, -5.0), 260, 4)
area("StudioRim", (-4.0, 4.0, 2.0), 320, 3)
bpy.ops.object.camera_add(location=xyz((6, 3.8, 5)))
camera = bpy.context.object
camera.name = "StudioCamera"
camera.data.type = "ORTHO"
camera.data.ortho_scale = 3.55
scene.camera = camera


def set_camera(position):
    camera.location = xyz(position)
    camera.rotation_euler = (xyz((0.13, 1.40, 0)) - camera.location).to_track_quat("-Z", "Y").to_euler()


set_camera((6, 3.8, 4.4))
bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE / "capybara-hero.blend"))
for label, position in (() if "--skip-renders" in sys.argv else (("front", (7, 3.5, 2.8)), ("side", (0, 3.2, 7)), ("back", (-7, 3.5, 2.8)))):
    set_camera(position)
    scene.render.filepath = str(RENDERS / ("capybara-hero-" + label + ".png"))
    bpy.ops.render.render(write_still=True)
print("FLUFFA_HERO_METADATA=" + json.dumps(metadata))
