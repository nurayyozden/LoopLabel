"""
Smart Tag sorting machine: printable parts (CadQuery).

Run:  python3 sorter.py      -> writes STEP + STL for every part into ./out/

Coordinate system (whole machine):
  X = along the pivot axis (housing length), Y = across (tilt direction), Z = up.
  The housing floor sits on Z = 0, centred on Y = 0, from X = 0 (pin end)
  to X = L (servo end).

Everything that depends on your actual parts is a variable in PARAMETERS.
Measure your servo, horn and PN532 with calipers and update these before
printing; print the fit-test coupon first.
"""
import math
import os
import cadquery as cq

# ---------------------------------------------------------------- PARAMETERS
# Housing
L = 170.0            # outer length along the pivot (fits a 180 mm bed)
W = 70.0             # outer width
H = 60.0             # height of the side walls (top of the lid)
WALL = 2.4           # side wall thickness
FLOOR = 2.4          # floor thickness
END_T = 5.0          # end wall / tower thickness
EDGE_R = 3.0         # rounding of the vertical outside edges

# Pivot and platform
PIVOT_H = 14.0       # pivot axis height above the lid top
PLAT_ABOVE_AXIS = 12.0   # platform underside height above the pivot axis
TILT_DEG = 30.0      # design tilt (used only for the clearance check)
PLAT_T = 3.0         # platform thickness (acrylic / foam board / cardboard)

# MG996R servo (check with calipers)
SERVO_BODY_L = 40.7      # body length (mounted vertically)
SERVO_BODY_W = 19.7      # body width
SERVO_HOLE_SPACING = 49.5    # centre-to-centre of the two mounting-tab holes
SERVO_HOLE_D = 4.5       # tab hole size (slotted +-1 mm for tolerance)
SERVO_SHAFT_OFFSET = 10.0    # shaft centre to the nearer end of the body
SERVO_INSIDE = 11.0      # how far the body pokes through to the inside
CLEAR = 0.25             # fit clearance per side for holes and pockets

# Servo horn (the round disc horn supplied with the servo)
HORN_D = 21.0        # horn disc diameter
HORN_POCKET = 2.0    # pocket depth in the hub
HORN_GAP = 6.0       # distance from tower inner face to the horn face, beyond SERVO_INSIDE

# Pivot pin end
PIN_D = 5.0          # pin diameter (printed pin, 5 mm dowel or nylon bolt)
BOSS_D = 14.0        # bearing boss outside diameter
BOSS_LEN = 8.0       # how far the boss reaches inwards

# Hubs (connect the platform to the servo horn and to the pin)
HUB_T = 5.0          # hub plate thickness
HUB_R = 13.0         # hub plate radius around the axis
FLANGE_LEN = 30.0    # flange length along X under the platform
FLANGE_W = 40.0      # flange width (Y)
FLANGE_T = 4.0       # flange thickness
FLANGE_SCREW_D = 3.2 # holes for M3 screws (or glue) into the platform

# Lid and reader
LID_T = 3.0          # lid thickness
LID_SERVO_GAP = 14.0 # lid stops this far short of the servo tower (servo body + cables)
LEDGE_W = 2.0        # lid support ledge inside the side walls
PN532_L = 42.7       # PN532 board size (check yours)
PN532_W = 40.4
READER_LIFT = 8.0    # pedestal height: lifts the reader closer to the platform
POCKET_DEPTH = 1.8
WIRE_SLOT = (5.0, 32.0)  # slot under one board edge for the header wires

# Wall openings
USB_SLOT = (14.0, 14.0, 11.0)   # width (Y), height (Z), centre height, in the pin-end wall
POWER_NOTCH = (130.0, 12.0, 15.0)  # X centre, width, bottom height: open-top notch in the +Y side
                                   # wall for the power lead (plug goes into the breadboard power
                                   # module inside; the lid closes the top of the notch)

# Mounting (you build the support; the housing bolts on top of it)
PIVOT_FROM_GROUND = 610.0    # wanted pivot axis height above the floor (2 ft)
MOUNT_D = 4.4                # M4 bolt holes in the housing floor
MOUNT_XS = (30.0, 150.0)     # bolt positions along X (clear of the ESP32 and breadboard)
MOUNT_Y = 28.6               # +- across Y

# ---------------------------------------------------------------- DERIVED
Z_LID = H                         # lid top
Z_P = H + PIVOT_H                 # pivot axis height
Z_PLAT = Z_P + PLAT_ABOVE_AXIS    # platform underside
SERVO_TOP = Z_P + SERVO_SHAFT_OFFSET + CLEAR         # top of the servo cut-out
SERVO_CENTRE = SERVO_TOP - (SERVO_BODY_L + 2 * CLEAR) / 2
TOWER_TOP = SERVO_CENTRE + SERVO_HOLE_SPACING / 2 + 7.0   # room above the top tab hole
X_TOWER_IN_SERVO = L - END_T                          # inner face of the servo tower
X_HORN = X_TOWER_IN_SERVO - SERVO_INSIDE - HORN_GAP   # horn face (servo side of the hub)
X_PINHUB = END_T + BOSS_LEN + 1.0                     # pin hub inner start
PLAT_X0 = END_T + 2.0                                 # platform start (pin end)
PLAT_X1 = X_TOWER_IN_SERVO - SERVO_INSIDE - 3.0       # platform must stop before the servo body
READER_X = (PLAT_X0 + PLAT_X1) / 2                    # reader under the platform centre

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")


# ---------------------------------------------------------------- PARTS
def housing():
    # Outer: box plus the two end towers, rounded vertical edges.
    outer = (cq.Workplane("XY").box(L, W, TOWER_TOP, centered=(False, True, False)))
    # Remove the space above the side walls between the towers.
    outer = outer.cut(cq.Workplane("XY").box(L - 2 * END_T, W + 2, TOWER_TOP,
                                             centered=(False, True, False))
                      .translate((END_T, 0, H)))
    try:
        outer = outer.edges("|Z").fillet(EDGE_R)
    except Exception:
        pass

    # Hollow out the inside.
    inner = (cq.Workplane("XY").box(L - 2 * END_T, W - 2 * WALL, H,
                                    centered=(False, True, False))
             .translate((END_T, 0, FLOOR)))
    body = outer.cut(inner)

    # Ledges the lid rests on.
    for s in (1, -1):
        # Triangular ledge (sloped underneath) so it prints without supports.
        yw = s * (W / 2 - WALL)               # inner face of the side wall
        zt = H - LID_T                        # lid rests here
        tri = [(yw + s * 0.5, zt - 2 * LEDGE_W - 0.5), (yw + s * 0.5, zt), (yw - s * LEDGE_W, zt)]
        ledge = (cq.Workplane("YZ").polyline(tri).close().extrude(L - 2 * END_T)
                 .translate((END_T, 0, 0)))
        body = body.union(ledge)

    # Servo cut-out and slotted tab holes in the servo tower.
    cut_h = SERVO_BODY_L + 2 * CLEAR
    cut_w = SERVO_BODY_W + 2 * CLEAR
    servo_cut = (cq.Workplane("XY").box(END_T + 2, cut_w, cut_h)
                 .translate((L - END_T / 2, 0, SERVO_CENTRE)))
    body = body.cut(servo_cut)
    for s in (1, -1):
        slot = (cq.Workplane("YZ").slot2D(SERVO_HOLE_D + 2.0, SERVO_HOLE_D, angle=90)
                .extrude(END_T + 2)
                .translate((L - END_T - 1, 0, SERVO_CENTRE + s * SERVO_HOLE_SPACING / 2)))
        body = body.cut(slot)

    # Pin bearing: boss on the inside of the pin tower, hole through both.
    # Teardrop boss (45 deg point underneath) plus a gusset, so no supports are needed.
    r = BOSS_D / 2
    boss = (cq.Workplane("YZ").circle(r).extrude(END_T + BOSS_LEN)
            .union(cq.Workplane("YZ").polyline([(-r * 0.7071, -r * 0.7071), (0, -r * 1.4142), (r * 0.7071, -r * 0.7071), (0, 0)]).close()
                   .extrude(END_T + BOSS_LEN))
            .translate((0, 0, Z_P)))
    zt = Z_P - r * 1.4142
    gus = (cq.Workplane("XZ").polyline([(END_T - 0.5, zt + 0.5), (END_T + BOSS_LEN, zt + 0.5), (END_T - 0.5, zt - BOSS_LEN - 0.5)]).close()
           .extrude(1.5, both=True))
    boss = boss.union(gus)
    body = body.union(boss)
    pin_hole = (cq.Workplane("YZ").circle(PIN_D / 2 + CLEAR).extrude(END_T + BOSS_LEN + 2)
                .translate((-1, 0, Z_P)))
    body = body.cut(pin_hole)

    # USB access in the pin-end wall.
    uw, uh, uz = USB_SLOT
    body = body.cut(cq.Workplane("XY").box(END_T + 2, uw, uh).translate((END_T / 2, 0, uz)))

    # Floor bolt holes for fixing the housing to your support.
    for mx in MOUNT_XS:
        for sy in (1, -1):
            body = body.cut(cq.Workplane("XY").circle(MOUNT_D / 2).extrude(FLOOR + 2)
                            .translate((mx, sy * MOUNT_Y, -1)))

    # Open-top notch in the +Y side wall for the power lead (and spare wires).
    nx, nw, nz = POWER_NOTCH
    notch = (cq.Workplane("XY").box(nw, WALL + LEDGE_W + 2, H - nz + 1, centered=(True, True, False))
             .translate((nx, W / 2 - (WALL + LEDGE_W) / 2, nz)))
    body = body.cut(notch)
    try:
        body = body.edges("|Y").edges(cq.selectors.BoxSelector((nx - nw/2 - .1, W/2 - 6, nz - .1), (nx + nw/2 + .1, W/2 + 1, nz + .1))).fillet(nw / 2 - 0.5)
    except Exception:
        pass
    return body


def lid():
    x0, x1 = END_T + CLEAR, X_TOWER_IN_SERVO - LID_SERVO_GAP
    w = W - 2 * WALL - 2 * CLEAR
    plate = (cq.Workplane("XY").box(x1 - x0, w, LID_T, centered=(False, True, False))
             .translate((x0, 0, Z_LID - LID_T)))
    pl, pw = PN532_L + 2 * CLEAR, PN532_W + 2 * CLEAR
    ped = (cq.Workplane("XY").box(pl + 4, pw + 4, READER_LIFT, centered=(True, True, False))
           .translate((READER_X, 0, Z_LID)))
    part = plate.union(ped)
    pocket = (cq.Workplane("XY").box(pl, pw, POCKET_DEPTH + 1, centered=(True, True, False))
              .translate((READER_X, 0, Z_LID + READER_LIFT - POCKET_DEPTH)))
    part = part.cut(pocket)
    sw, sl = WIRE_SLOT
    slot = (cq.Workplane("XY").box(sw, sl, READER_LIFT + LID_T + 2, centered=(True, True, False))
            .translate((READER_X - pl / 2 + sw / 2 + 1.5, 0, Z_LID - LID_T - 1)))
    part = part.cut(slot)
    return part


def _hub_plate(x_start, toward):
    """Vertical plate around the axis plus a flange under the platform.
    x_start: X of the plate face nearest the platform middle side.
    toward: +1 if the flange extends in +X, -1 if in -X."""
    plate = (cq.Workplane("YZ").circle(HUB_R).extrude(HUB_T)
             .union(cq.Workplane("YZ").rect(2 * HUB_R, PLAT_ABOVE_AXIS)
                    .extrude(HUB_T).translate((0, 0, PLAT_ABOVE_AXIS / 2)))
             .translate((x_start, 0, Z_P)))
    # Trim anything above the platform underside.
    plate = plate.cut(cq.Workplane("XY").box(HUB_T + 2, 2 * HUB_R + 2, 40,
                                             centered=(False, True, False))
                      .translate((x_start - 1, 0, Z_PLAT)))
    fx = x_start if toward > 0 else x_start + HUB_T - FLANGE_LEN
    flange = (cq.Workplane("XY").box(FLANGE_LEN, FLANGE_W, FLANGE_T, centered=(False, True, False))
              .translate((fx, 0, Z_PLAT - FLANGE_T)))
    part = plate.union(flange)
    for dx in (0.35, 0.8):
        hx = fx + FLANGE_LEN * dx if toward > 0 else fx + FLANGE_LEN * (1 - dx)
        for sy in (1, -1):
            part = part.cut(cq.Workplane("XY").circle(FLANGE_SCREW_D / 2).extrude(20)
                            .translate((hx, sy * (FLANGE_W / 2 - 6), Z_PLAT - 10)))
    return part


def servo_hub():
    x_start = X_HORN - HUB_T
    part = _hub_plate(x_start, toward=-1)
    # Pocket for the horn disc on the servo-facing side, and a screwdriver hole.
    pocket = (cq.Workplane("YZ").circle(HORN_D / 2 + CLEAR).extrude(HORN_POCKET + 1)
              .translate((X_HORN - HORN_POCKET, 0, Z_P)))
    hole = (cq.Workplane("YZ").circle(4.0).extrude(HUB_T + 2).translate((x_start - 1, 0, Z_P)))
    return part.cut(pocket).cut(hole)


def pin_hub():
    part = _hub_plate(X_PINHUB, toward=+1)
    hole = (cq.Workplane("YZ").circle(PIN_D / 2 - 0.05).extrude(HUB_T + 2)
            .translate((X_PINHUB - 1, 0, Z_P)))
    return part.cut(hole)


def pin():
    length = X_PINHUB + HUB_T + 1.0   # through the tower, boss and pin hub
    shaft = cq.Workplane("YZ").circle(PIN_D / 2).extrude(length)
    head = cq.Workplane("YZ").circle(PIN_D / 2 + 2.5).extrude(2.0).translate((-2.0, 0, 0))
    return shaft.union(head).translate((0, 0, Z_P))


def fit_test():
    """Small coupon: servo cut-out with tab slots, horn pocket and pin hole."""
    t = END_T
    cut_h = SERVO_BODY_L + 2 * CLEAR
    cut_w = SERVO_BODY_W + 2 * CLEAR
    plate_h = SERVO_HOLE_SPACING + SERVO_HOLE_D + 12
    plate = cq.Workplane("XY").box(cut_w + 50, plate_h, t, centered=(False, True, False))
    plate = plate.cut(cq.Workplane("XY").box(cut_w, cut_h, t + 2).translate((cut_w / 2 + 6, 0, t / 2)))
    for s in (1, -1):
        plate = plate.cut(cq.Workplane("XY").slot2D(SERVO_HOLE_D + 2.0, SERVO_HOLE_D, angle=90)
                          .extrude(t + 2).translate((cut_w / 2 + 6, s * SERVO_HOLE_SPACING / 2, -1)))
    cx = cut_w + 6 + 24
    plate = plate.cut(cq.Workplane("XY").circle(HORN_D / 2 + CLEAR).extrude(HORN_POCKET)
                      .translate((cx, 12, t - HORN_POCKET)))
    plate = plate.cut(cq.Workplane("XY").circle(PIN_D / 2 + CLEAR).extrude(t + 2)
                      .translate((cx, -14, -1)))
    return plate


PLAT_W = 250.0   # platform width across the tilt (cut from sheet; too big to print)


def _flange_hole_xs():
    xs = []
    fx = X_PINHUB
    xs += [fx + FLANGE_LEN * d for d in (0.35, 0.8)]
    fx = X_HORN - FLANGE_LEN
    xs += [fx + FLANGE_LEN * (1 - d) for d in (0.35, 0.8)]
    return xs


def platform():
    """Not printed: cut from 3 mm acrylic, foam board or card. Exported as a
    DXF cutting template (1:1) with holes matching the two hub flanges."""
    plate = (cq.Workplane("XY").box(PLAT_X1 - PLAT_X0, PLAT_W, PLAT_T, centered=(False, True, False))
             .translate((PLAT_X0, 0, Z_PLAT)))
    for x in _flange_hole_xs():
        for sy in (1, -1):
            plate = plate.cut(cq.Workplane("XY").circle(FLANGE_SCREW_D / 2).extrude(PLAT_T + 2)
                              .translate((x, sy * (FLANGE_W / 2 - 6), Z_PLAT - 1)))
    return plate


PARTS = {
    "housing": housing,
    "lid": lid,
    "servo_hub": servo_hub,
    "pin_hub": pin_hub,
    "pin": pin,
    "fit_test": fit_test,
}


# ---------------------------------------------------------------- CHECKS
def clearance_report():
    th = math.radians(TILT_DEG)
    # Distance of a fixed point (y, z relative to the axis) above the tilted
    # platform underside; negative = clear by that many mm.
    def gap(y, z):
        return (abs(y) * math.sin(th) + z * math.cos(th)) - PLAT_ABOVE_AXIS
    pts = {
        "housing top edge": (W / 2, Z_LID - Z_P),
        "reader pedestal edge": ((PN532_L + 2 * CLEAR + 4) / 2, Z_LID + READER_LIFT - Z_P),
    }
    lines = [f"Tilt {TILT_DEG:.0f} deg, platform underside {PLAT_ABOVE_AXIS} mm above the axis:"]
    for name, (y, z) in pts.items():
        g = gap(y, z)
        lines.append(f"  {name:38s} {'clear by ' + format(-g, '.1f') + ' mm' if g < 0 else 'INTERSECTS by ' + format(g, '.1f') + ' mm'}")
    lines.append("  (servo body and towers sit beyond the platform ends, so they can't touch it)")
    tag_z = Z_PLAT + PLAT_T
    reader_top = Z_LID + READER_LIFT - POCKET_DEPTH + 1.6
    lines.append(f"  read gap: reader top to tag lying on the platform ~ {tag_z - reader_top:.1f} mm (+ tag casing)")
    lines.append(f"  platform: X {PLAT_X0:.1f} to {PLAT_X1:.1f} -> {PLAT_X1 - PLAT_X0:.0f} mm along the pivot")
    lines.append(f"  mounting: for the pivot to be {PIVOT_FROM_GROUND:.0f} mm above the floor, the housing's underside "
                 f"must sit {PIVOT_FROM_GROUND - Z_P:.0f} mm above the floor")
    lines.append(f"  floor bolt holes: M4 at X {MOUNT_XS[0]:.0f} and {MOUNT_XS[1]:.0f} mm from the pin end, "
                 f"+-{MOUNT_Y:.1f} mm either side of the centre line ({MOUNT_XS[1]-MOUNT_XS[0]:.0f} x {2*MOUNT_Y:.1f} mm pattern)")
    lines.append(f"  tower top {TOWER_TOP:.1f} mm, pivot {Z_P:.1f} mm, platform underside {Z_PLAT:.1f} mm above the housing underside")
    return "\n".join(lines)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name, fn in PARTS.items():
        shape = fn()
        cq.exporters.export(shape, os.path.join(OUT, f"{name}.step"))
        cq.exporters.export(shape, os.path.join(OUT, f"{name}.stl"), tolerance=0.05, angularTolerance=0.1)
        bb = shape.val().BoundingBox()
        print(f"{name:10s} {bb.xlen:6.1f} x {bb.ylen:6.1f} x {bb.zlen:6.1f} mm")
    plat = platform()
    cq.exporters.export(plat, os.path.join(OUT, "platform.step"))
    cq.exporters.export(plat.section(Z_PLAT + PLAT_T / 2).translate((0, 0, -(Z_PLAT + PLAT_T / 2))),
                        os.path.join(OUT, "platform_template.dxf"))
    print(f"platform   {PLAT_X1 - PLAT_X0:6.1f} x {PLAT_W:6.1f} x {PLAT_T:6.1f} mm (cut, not printed)")
    print(clearance_report())
