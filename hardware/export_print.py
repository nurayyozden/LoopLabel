"""Export each printed part on its own, in print orientation, sitting at the origin."""
import os, sorter as s, cadquery as cq
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "print_ready")
os.makedirs(OUT, exist_ok=True)
rot = {  # rotation about X (deg) so the part prints without supports
    "housing": 0,     # floor down
    "lid": 0,         # plate down, reader pocket up
    "servo_hub": 180, # flange down, round plate standing up
    "pin_hub": 180,
    "pin": None,      # stand on its head
}
for name, r in rot.items():
    shp = getattr(s, name)()
    if name == "pin":
        bb = shp.val().BoundingBox()
        # pin lies along X: stand it on the end with the larger footprint
        shp = shp.rotate((0, 0, 0), (0, 1, 0), -90)
    elif r:
        shp = shp.rotate((0, 0, 0), (1, 0, 0), r)
    bb = shp.val().BoundingBox()
    shp = shp.translate((-(bb.xmin + bb.xmax) / 2, -(bb.ymin + bb.ymax) / 2, -bb.zmin))
    cq.exporters.export(shp, os.path.join(OUT, f"{name}.stl"), tolerance=0.05, angularTolerance=0.1)
    bb = shp.val().BoundingBox()
    # footprint area at z=0 slice
    try:
        a = shp.section(0.2).val().Area()
    except Exception:
        a = -1
    print(f"{name:10s} {bb.xlen:6.1f} x {bb.ylen:6.1f} x {bb.zlen:6.1f}  first-layer area {a:7.0f} mm2")
