"""
Laser-cut version of the sorter housing (flat-pack, 3 mm sheet).

Same geometry as sorter.py (pivot 74 mm above the housing underside, same servo
cut-out, reader position and platform hub screw holes), rebuilt as flat parts
with finger joints. Glue it (PVA for plywood/MDF, acrylic cement for acrylic).

Outputs in out/laser/:
  sorter_laser.svg / .dxf   all parts laid out on one sheet (cut lines red, 0.1 mm)
  assembly_check.png        3D render of the parts assembled (for checking only)

Change T to your sheet thickness and KERF to your cutter's kerf, then re-run.
"""
import os, math
from shapely.geometry import box, Point, Polygon
from shapely.ops import unary_union
from shapely import affinity
import sorter as S

T = 3.0          # sheet thickness (plywood / MDF / acrylic)
KERF = 0.10      # laser kerf; outlines grow and holes shrink by KERF/2 for a snug fit
GAP = 4.0        # spacing between parts on the sheet

L, W = S.L, S.W                  # 170 x 70 outer footprint (unchanged)
H_SIDE = S.H - T                 # side walls stop here; lid sits on top -> lid top at S.H (60)
Z_TOP = S.TOWER_TOP              # 95.4
Z_P = S.Z_P                      # pivot height 74
Z_PLAT = S.Z_PLAT                # platform underside 86
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "laser")


def R(x0, y0, x1, y1):
    return box(min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1))


def slot(cx, cy, w, h):
    """Rounded slot, centre cx,cy, total w x h (long axis = larger one)."""
    r = min(w, h) / 2
    if w >= h:
        return unary_union([R(cx - w / 2 + r, cy - r, cx + w / 2 - r, cy + r),
                            Point(cx - w / 2 + r, cy).buffer(r), Point(cx + w / 2 - r, cy).buffer(r)])
    return unary_union([R(cx - r, cy - h / 2 + r, cx + r, cy + h / 2 - r),
                        Point(cx, cy - h / 2 + r).buffer(r), Point(cx, cy + h / 2 - r).buffer(r)])


# Joint layout -----------------------------------------------------------------
SIDE_TABS_X = (45.0, 85.0, 125.0)    # side wall -> base tabs (centres), 20 wide
SIDE_TAB_W = 20.0
TOWER_TABS_Y = (20.0, 50.0)          # tower -> base tabs (centres), 16 wide
TOWER_TAB_W = 16.0
CORNER_TABS_Z = ((10.0, 22.0), (34.0, 46.0))   # side wall -> tower tabs (z ranges)

# ------------------------------------------------------------------------ PARTS
# Each part: (name, polygon in local u,v, count, placement for the 3D check)
# placement: ("XY", z0) -> u=x, v=y at height z0 (thickness up)
#            ("XZ", y0) -> u=x, v=z, occupies y0..y0+T
#            ("YZ", x0) -> u=y, v=z, occupies x0..x0+T
parts = []


def base():
    p = R(0, 0, L, W)
    cuts = []
    for xc in SIDE_TABS_X:
        cuts += [R(xc - SIDE_TAB_W / 2, 0, xc + SIDE_TAB_W / 2, T),
                 R(xc - SIDE_TAB_W / 2, W - T, xc + SIDE_TAB_W / 2, W)]
    for yc in TOWER_TABS_Y:
        cuts += [R(0, yc - TOWER_TAB_W / 2, T, yc + TOWER_TAB_W / 2),
                 R(L - T, yc - TOWER_TAB_W / 2, L, yc + TOWER_TAB_W / 2)]
    for mx in S.MOUNT_XS:
        for sy in (1, -1):
            cuts.append(Point(mx, W / 2 + sy * S.MOUNT_Y).buffer(S.MOUNT_D / 2))
    return p.difference(unary_union(cuts))


def side_wall(power_notch):
    # u = x (3..167 plus end tabs), v = z (T..H_SIDE plus bottom tabs)
    p = R(T, T, L - T, H_SIDE)
    adds = [R(xc - SIDE_TAB_W / 2, 0, xc + SIDE_TAB_W / 2, T) for xc in SIDE_TABS_X]
    for z0, z1 in CORNER_TABS_Z:
        adds += [R(0, z0, T, z1), R(L - T, z0, L, z1)]
    p = unary_union([p] + adds)
    if power_notch:
        nx, nw, nz = S.POWER_NOTCH
        p = p.difference(unary_union([R(nx - nw / 2, nz + nw / 2, nx + nw / 2, H_SIDE + 1),
                                      Point(nx, nz + nw / 2).buffer(nw / 2)]))
    return p


def tower(kind):
    # u = y (0..70), v = z (T..Z_TOP plus bottom tabs)
    p = R(0, T, W, Z_TOP)
    p = unary_union([p] + [R(yc - TOWER_TAB_W / 2, 0, yc + TOWER_TAB_W / 2, T) for yc in TOWER_TABS_Y])
    cuts = []
    for z0, z1 in CORNER_TABS_Z:
        cuts += [R(0, z0, T, z1), R(W - T, z0, W, z1)]
    cuts += tower_holes(kind, W / 2)
    return p.difference(unary_union(cuts))


def doubler(kind):
    # sits inside the tower, between the side walls: u = y (T..W-T), v = z (T..Z_TOP)
    p = R(T, T, W - T, Z_TOP)
    return p.difference(unary_union(tower_holes(kind, W / 2, tabs=False)))


def tower_holes(kind, yc, tabs=True):
    if kind == "pin":
        uw, uh, uz = S.USB_SLOT
        return [Point(yc, Z_P).buffer(S.PIN_D / 2 + S.CLEAR, 64),
                R(yc - uw / 2, T - 1, yc + uw / 2, uz + uh / 2)]       # USB slot, open at the floor
    cut_w = S.SERVO_BODY_W + 2 * S.CLEAR
    cut_h = S.SERVO_BODY_L + 2 * S.CLEAR
    h = [R(yc - cut_w / 2, S.SERVO_CENTRE - cut_h / 2, yc + cut_w / 2, S.SERVO_CENTRE + cut_h / 2)]
    if tabs:
        for s in (1, -1):
            h.append(slot(yc, S.SERVO_CENTRE + s * S.SERVO_HOLE_SPACING / 2,
                          S.SERVO_HOLE_D, S.SERVO_HOLE_D + 2.0))
    return h


def boss_disc():
    return Point(0, 0).buffer(S.BOSS_D / 2, 64).difference(Point(0, 0).buffer(S.PIN_D / 2 + S.CLEAR, 64))


LID_X0, LID_X1 = 2 * T, S.X_TOWER_IN_SERVO - S.LID_SERVO_GAP   # 6 .. 151
PL, PW = S.PN532_L + 2 * S.CLEAR, S.PN532_W + 2 * S.CLEAR
FRAME = 4.0
SW, SL = S.WIRE_SLOT


def wire_slot(cx):
    return R(cx - PL / 2 + 1.5, -SL / 2, cx - PL / 2 + 1.5 + SW, SL / 2)


def lid():
    # u = x, v = y - W/2 ; rests on top of both side walls
    p = R(LID_X0, -W / 2, LID_X1, W / 2)
    return p.difference(wire_slot(S.READER_X))


def lid_cleat():
    # glued under the lid at each end, fits between the side walls so the lid can't slide
    return R(0, 0, W - 2 * T - 0.6, 8)


def spacer():
    p = R(-PL / 2 - FRAME, -PW / 2 - FRAME, PL / 2 + FRAME, PW / 2 + FRAME)
    return p.difference(wire_slot(0))


def reader_frame():
    p = R(-PL / 2 - FRAME, -PW / 2 - FRAME, PL / 2 + FRAME, PW / 2 + FRAME)
    return p.difference(R(-PL / 2, -PW / 2, PL / 2, PW / 2))


# Hubs: upright plate(s) in the YZ plane + flange under the platform.
HUB_UP_TOP = Z_PLAT - T          # flange underside
HUB_TAB_Y = 7.0                  # tab centres +-7, 6 wide
HUB_TAB_W = 6.0


def hub_upright(hole_d, tabs=True):
    # u = y, v = z
    r = S.HUB_R
    p = unary_union([Point(0, Z_P).buffer(r, 64), R(-r, Z_P, r, HUB_UP_TOP)])
    p = p.intersection(R(-r - 1, 0, r + 1, HUB_UP_TOP))      # nothing above the flange except the tabs
    if tabs:
        p = unary_union([p] + [R(s * HUB_TAB_Y - HUB_TAB_W / 2, HUB_UP_TOP - 0.5,
                                 s * HUB_TAB_Y + HUB_TAB_W / 2, Z_PLAT) for s in (1, -1)])
    return p.difference(Point(0, Z_P).buffer(hole_d / 2, 64))


def hub_flange(kind):
    # u = x (global), v = y
    n_up = 2  # two upright layers
    if kind == "servo":
        x1 = S.X_HORN + 1.0
        x0 = x1 - (S.FLANGE_LEN + 3.0)
        up0, up1 = S.X_HORN - n_up * T, S.X_HORN - T     # only the back layer has tabs
        holes_x = [S.X_HORN - S.FLANGE_LEN * d for d in (0.35, 0.8)]
    else:
        x0 = S.X_PINHUB - 1.0
        x1 = x0 + S.FLANGE_LEN + 3.0
        up0, up1 = S.X_PINHUB, S.X_PINHUB + n_up * T
        holes_x = [S.X_PINHUB + S.FLANGE_LEN * d for d in (0.35, 0.8)]
    p = R(x0, -S.FLANGE_W / 2, x1, S.FLANGE_W / 2)
    cuts = [R(up0 - 0.1, s * HUB_TAB_Y - HUB_TAB_W / 2, up1 + 0.1, s * HUB_TAB_Y + HUB_TAB_W / 2) for s in (1, -1)]
    cuts += [Point(hx, s * (S.FLANGE_W / 2 - 6)).buffer(S.FLANGE_SCREW_D / 2, 32) for hx in holes_x for s in (1, -1)]
    return p.difference(unary_union(cuts)), (up0, up1)


def platform():
    p = R(S.PLAT_X0, -S.PLAT_W / 2, S.PLAT_X1, S.PLAT_W / 2)
    holes = [Point(x, s * (S.FLANGE_W / 2 - 6)).buffer(S.FLANGE_SCREW_D / 2, 32)
             for x in S._flange_hole_xs() for s in (1, -1)]
    return p.difference(unary_union(holes))


# --------------------------------------------------------------- PART LIST
sf, (sup0, sup1) = hub_flange("servo")
pf, (pup0, pup1) = hub_flange("pin")
PARTS = [
    # name, shape, placements (one per copy), label
    ("base", base(), [("XY", 0, 0, 0)]),
    ("side wall (power notch)", side_wall(True), [("XZ", W - T, 0, 0)]),
    ("side wall", side_wall(False), [("XZ", 0, 0, 0)]),
    ("pin tower", tower("pin"), [("YZ", 0, 0, 0)]),
    ("pin doubler", doubler("pin"), [("YZ", T, 0, 0)]),
    ("servo tower", tower("servo"), [("YZ", L - T, 0, 0)]),
    ("servo doubler", doubler("servo"), [("YZ", L - 2 * T, 0, 0)]),
    ("boss disc", boss_disc(), [("YZd", 2 * T, W / 2, Z_P), ("YZd", 3 * T, W / 2, Z_P)]),
    ("lid", lid(), [("XY", S.H - T, 0, W / 2)]),
    ("lid cleat", lid_cleat(), [("XYc", S.H - 2 * T, LID_X0 + 2, T + 0.3), ("XYc", S.H - 2 * T, LID_X1 - 10, T + 0.3)]),
    ("reader spacer", spacer(), [("XY", S.H, S.READER_X, W / 2), ("XY", S.H + T, S.READER_X, W / 2)]),
    ("reader frame", reader_frame(), [("XY", S.H + 2 * T, S.READER_X, W / 2)]),
    ("servo hub, horn layer", hub_upright(S.HORN_D + 2 * S.CLEAR, tabs=False), [("YZ", S.X_HORN - T, W / 2, 0)]),
    ("servo hub, back layer", hub_upright(8.0), [("YZ", sup0, W / 2, 0)]),
    ("servo hub flange", sf, [("XY", Z_PLAT - T, 0, W / 2)]),
    ("pin hub layer", hub_upright(S.PIN_D - 0.1), [("YZ", pup0, W / 2, 0), ("YZ", pup0 + T, W / 2, 0)]),
    ("pin hub flange", pf, [("XY", Z_PLAT - T, 0, W / 2)]),
]
PLATFORM = ("platform (optional: or cardboard)", platform(), [("XY", Z_PLAT, 0, W / 2)])


# ---------------------------------------------------------------- LAYOUT
def layout(parts, sheet_w=600.0):
    """Simple shelf packing; returns list of (name, placed polygon) and sheet size."""
    items = []
    for name, shp, places in parts:
        for _ in places:
            g = shp
            bx = g.bounds
            if (bx[3] - bx[1]) > (bx[2] - bx[0]) * 1.4 and (bx[3] - bx[1]) > 100:
                g = affinity.rotate(g, 90, origin=(0, 0))
            items.append((name, g))
    items.sort(key=lambda it: -(it[1].bounds[3] - it[1].bounds[1]))
    x = y = GAP
    shelf_h = 0
    placed = []
    for name, g in items:
        b = g.bounds
        w, h = b[2] - b[0], b[3] - b[1]
        if x + w + GAP > sheet_w:
            x = GAP
            y += shelf_h + GAP
            shelf_h = 0
        placed.append((name, affinity.translate(g, x - b[0], y - b[1])))
        x += w + GAP
        shelf_h = max(shelf_h, h)
    return placed, (sheet_w, y + shelf_h + GAP)


def kerf(g):
    return g.buffer(KERF / 2, join_style=2, mitre_limit=3) if KERF else g


def rings(g):
    gs = getattr(g, "geoms", [g])
    for p in gs:
        yield list(p.exterior.coords)
        for i in p.interiors:
            yield list(i.coords)


def write_svg(placed, size, path, labels=True):
    w, h = size
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:.1f}mm" height="{h:.1f}mm" viewBox="0 0 {w:.1f} {h:.1f}">']
    for name, g in placed:
        d = ""
        for ring in rings(kerf(g)):
            d += "M" + " L".join(f"{px:.3f},{h - py:.3f}" for px, py in ring) + " Z "
        out.append(f'<path d="{d}" fill="none" stroke="#ff0000" stroke-width="0.1"><title>{name}</title></path>')
    if labels:  # engrave/ignore layer: blue text, not cut
        for name, g in placed:
            c = g.representative_point()
            out.append(f'<text x="{c.x:.1f}" y="{h - c.y:.1f}" font-size="3" fill="#0000ff" '
                       f'text-anchor="middle" font-family="sans-serif">{name}</text>')
    out.append("</svg>")
    open(path, "w").write("\n".join(out))


def write_dxf(placed, path):
    import ezdxf
    doc = ezdxf.new("R2010", setup=True)
    doc.units = ezdxf.units.MM
    doc.layers.add("CUT", color=1)
    msp = doc.modelspace()
    for name, g in placed:
        for ring in rings(kerf(g)):
            msp.add_lwpolyline([(px, py) for px, py in ring], close=True, dxfattribs={"layer": "CUT"})
    doc.saveas(path)


# ------------------------------------------------------------- 3D CHECK
def assembly_check(path):
    import cadquery as cq
    solids = []
    for name, shp, places in PARTS:
        for pl in places:
            plane, a, b, c = pl
            for poly in getattr(shp, "geoms", [shp]):
                wp = cq.Workplane("XY").polyline(list(poly.exterior.coords)[:-1]).close()
                for i in poly.interiors:
                    wp = wp.polyline(list(i.coords)[:-1]).close()
                w = wp.extrude(T).val()
                M = {"XY":  [[1, 0, 0, b], [0, 1, 0, c], [0, 0, 1, a]],
                     "XYc": [[0, 1, 0, b], [1, 0, 0, c], [0, 0, 1, a]],
                     "XZ":  [[1, 0, 0, b], [0, 0, 1, a], [0, 1, 0, c]],
                     "YZ":  [[0, 0, 1, a], [1, 0, 0, b], [0, 1, 0, c]],
                     "YZd": [[0, 0, 1, a], [1, 0, 0, b], [0, 1, 0, c]]}[plane]
                s = cq.Workplane("XY").add(w.transformGeometry(cq.Matrix(M + [[0, 0, 0, 1]])))
                solids.append(s)
    comp = cq.Compound.makeCompound([o for s in solids for o in s.vals()])
    cq.exporters.export(cq.Workplane("XY").add(comp), path)
    # interference check (pairwise volume of overlap)
    vals = [o for s in solids for o in s.vals()]
    bad = []
    for i in range(len(vals)):
        for j in range(i + 1, len(vals)):
            bi, bj = vals[i].BoundingBox(), vals[j].BoundingBox()
            if bi.xmax <= bj.xmin or bj.xmax <= bi.xmin or bi.ymax <= bj.ymin or bj.ymax <= bi.ymin \
                    or bi.zmax <= bj.zmin or bj.zmax <= bi.zmin:
                continue
            v = vals[i].intersect(vals[j]).Volume()
            if v > 0.5:
                bad.append((i, j, round(v, 1)))
    return bad


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    placed, size = layout(PARTS + [PLATFORM])
    write_svg(placed, size, os.path.join(OUT, "sorter_laser.svg"))
    write_dxf(placed, os.path.join(OUT, "sorter_laser.dxf"))
    placed2, size2 = layout(PARTS)
    write_svg(placed2, size2, os.path.join(OUT, "sorter_laser_no_platform.svg"))
    write_dxf(placed2, os.path.join(OUT, "sorter_laser_no_platform.dxf"))
    n = sum(len(p[2]) for p in PARTS)
    print(f"{n} parts (+ optional platform); sheet with platform {size[0]:.0f} x {size[1]:.0f} mm, "
          f"without {size2[0]:.0f} x {size2[1]:.0f} mm; T={T} mm, kerf {KERF} mm")
    bad = assembly_check(os.path.join(OUT, "assembly_check.step"))
    print("interferences:", bad if bad else "none")
