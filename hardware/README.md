# Sorting machine: 3D-printed parts

Printable housing and mechanism for the tilting sorter. The ESP32 sits inside
the housing, the PN532 sits on a raised pocket in the lid, the MG996R bolts
to one end tower, and a sheet platform pivots between the two towers. The
housing bolts on top of a support you build, so the pivot is about 2 ft
(610 mm) off the floor and garments drop into a bucket on either side.

![Mounted at 2 ft, tilted](preview_tilted.png)

## Parts

| File | Print | Size (mm) | Notes |
| --- | --- | --- | --- |
| `fit_test` | **Print first** (~20 min) | 70 × 66 × 5 | Checks the servo cut-out, tab holes, horn pocket and pin hole |
| `housing` | 1 | 170 × 70 × 95 | Print upright, floor on the bed |
| `lid` | 1 | 146 × 65 × 11 | Flat side down; the reader pocket faces up |
| `servo_hub` | 1 | 30 × 40 × 25 | Flange (platform side) down on the bed |
| `pin_hub` | 1 | 30 × 40 × 25 | Flange down on the bed |
| `pin` | 1 | 22 × 10 × 10 | Lay it on its side; or use a 5 mm wooden dowel |
| `platform` | **Cut, don't print** | 144 × 250 × 3 | 3 mm acrylic, foam board or stiff card; `platform_template.dxf` is a 1:1 cutting template |

Each part has an `.stl` (for Bambu Studio) and a `.step` (editable in Fusion 360).
Everything fits a 180 × 180 mm bed (A1 mini and up). The support and buckets aren't printed.

## Measure before printing

The model uses typical part sizes. Check yours with calipers and change the
values at the top of `sorter.py`, then run `python3 sorter.py` to rebuild.

| Variable | Default | What to measure |
| --- | --- | --- |
| `SERVO_BODY_L`, `SERVO_BODY_W` | 40.7, 19.7 | MG996R body, not including the tabs |
| `SERVO_HOLE_SPACING` | 49.5 | Centre to centre of the two tab holes |
| `SERVO_SHAFT_OFFSET` | 10.0 | Shaft centre to the nearer end of the body |
| `SERVO_INSIDE` | 11.0 | From the underside of the tabs to the top face of the body, minus 5 mm (the tower thickness) |
| `HORN_D` | 21.0 | Diameter of the round horn you'll use |
| `HORN_GAP` | 6.0 | Spline + horn thickness beyond the body (adjust if the hub doesn't line up) |
| `PN532_L`, `PN532_W` | 42.7, 40.4 | Your PN532 board |
| `PIN_D` | 5.0 | Your pin or dowel |

Print `fit_test` and check: the servo body slides into the rectangle, the tab
holes line up, the horn drops into the round pocket, and the pin turns freely in
the small hole. Adjust `CLEAR` (0.25 mm) if things are too tight or too loose.

**If you'd rather edit in Fusion 360:** open the `.step` files with File → Open
(or upload them to a Fusion project). They're solid bodies, so you can modify holes and
sizes directly. Changes made in Fusion won't flow back into `sorter.py`.

## Print settings (Bambu Studio)

- PLA, 0.2 mm layers, 3 walls, 25–40% infill
- Housing and lid: no supports needed (the servo cut-out and USB slot bridge fine)
- Hubs: enable supports only if the slicer flags the horn pocket overhang

## Other hardware

- 8 × M3 screws (8–10 mm) and nuts to fix the platform to the hub flanges, or glue
- The screws that came with the servo, for its tabs and horn
- Double-sided foam tape for the ESP32 and breadboard inside the housing

## Assembly

1. **Electronics:** stick the ESP32 inside near the pin end, USB-C lined up with
   the slot, and the breadboard end to end with it towards the servo end (about 147 of the 149 mm free). Run the power lead in through the open notch in the side wall and plug it into the breadboard power module.
2. **Servo:** push the servo through the cut-out from the outside, shaft facing
   inwards, and screw its tabs to the tower. Run its cable inside.
3. **Reader:** set the PN532 in the lid pocket, antenna up, header wires down
   through the slot. Connect it, then drop the lid onto its ledges. The gap at
   the servo end lets the servo body and cables through.
4. **Centre the servo:** power it with the firmware's level angle (90°) before
   fitting the horn, so level really is 90°.
5. **Hubs:** fix the horn into the servo hub's pocket (screws through the horn's
   holes, or glue), then press it onto the servo shaft and add the centre screw
   through the access hole. Push the pin through the far tower and boss into the
   pin hub (glue the pin to the hub; it should turn in the boss).
6. **Platform:** screw or glue the cut platform onto both flanges. Check it's
   level and turns freely.
7. **Mount:** bolt the housing onto your support (see below), then stand a
   bucket on each side with its rim below the platform edges.

## Mounting on your support

- **Height:** for the pivot to be 610 mm (2 ft) off the floor, the housing's
  underside must sit **536 mm** above the floor. Change `PIVOT_FROM_GROUND` in
  `sorter.py` and rerun it to get the number for a different height.
- **Bolt holes:** four M4 holes in the housing floor, in a 120 × 57.2 mm
  rectangle centred under the housing (30 mm and 150 mm from the pin end,
  28.6 mm either side of the centre line). Bolt heads go inside the housing;
  use nuts underneath, or wood screws straight into a wooden top.
- **Top of the support:** flat, and at least 140 × 66 mm so all four holes
  land on it (the housing footprint is 170 × 70 mm).
- **Stability:** the platform tilting and garments landing push sideways, so
  give the support a wide base (e.g. a 300 × 300 mm board) or weigh it down.
- **Cables:** the USB slot is in the pin-end wall and the power-lead notch is in a
  side wall, so cables can run straight down the support.
- **Buckets:** put them either side across the tilt direction, close to the
  support. The platform edges reach about 110 mm out from the centre when
  tilted, so the bucket rims should start within that.

## Built-in clearance check

Running `sorter.py` prints a check of the design at a 30° tilt. With the defaults:

```
housing top edge        clear by 6.6 mm
reader pedestal edge    clear by 5.4 mm
read gap: reader top to tag on the platform ~ 21 mm (+ tag casing)
platform: 144 mm along the pivot
```

![Mounted at 2 ft, level](preview_level.png)

If tags don't read reliably at about 21 mm, raise `READER_LIFT` (rerun to check
the pedestal still clears) or reduce `PLAT_ABOVE_AXIS` slightly. If garments
don't slide off, use a steeper tilt in the firmware and rerun the check with a
matching `TILT_DEG`.

## Files

- `sorter.py`: the parametric model (CadQuery); `pip install cadquery`, then `python3 sorter.py`
- `assembly.scad`: preview of the mounted machine in OpenSCAD (set `tilt` and `lift`)
- `out/`: generated STL, STEP and DXF files
