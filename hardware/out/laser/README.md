# Laser-cut sorter housing (3 mm sheet)

Files
- sorter_laser.svg / .dxf: every part on one 600 x 299 mm sheet, including the optional platform
- sorter_laser_no_platform.svg / .dxf: the same without the platform (600 x 230 mm), if the platform stays cardboard
- Cut lines are red, 0.1 mm. The blue labels are for reference only: delete them or set blue to "ignore" (or engrave them lightly)
- Sized for 3 mm plywood, MDF or acrylic, with a 0.1 mm kerf allowance. For a different thickness or kerf, change T / KERF in hardware/laser.py and re-run it

Parts (21 + platform): base, 2 side walls (one has the power-lead notch), pin tower + doubler, servo tower + doubler,
2 boss discs, lid, 2 lid cleats, 2 reader spacers, reader frame, servo hub (horn layer, back layer, flange),
pin hub (2 layers, flange), platform (optional)

Assembly (glue: PVA for wood, acrylic cement for acrylic)
1. Glue each doubler to the inside of its tower, holes lined up. Glue the 2 boss discs onto the pin doubler, over the pin hole.
2. Slot the towers and side walls into the base and into each other (finger joints), then glue. The side wall with the
   U-notch goes on the side where your power lead comes in.
3. Glue the 2 cleats under the lid, about 2 mm in from each end, so they sit just inside the side walls.
4. Stack the 2 spacers, then the frame, on the lid, with the wire slots lined up; glue. The PN532 drops into the frame.
5. Servo hub: glue the horn layer (C-shaped, horn sits in it) to the back layer, then push the back layer's tabs into the flange.
   Pin hub: glue the 2 layers together, then into the flange.
6. Pin: a 5 mm wooden dowel or M5 bolt, about 25 mm long, through the tower, doubler, boss discs and pin hub.
Same geometry as the 3D-printed version: pivot 74 mm above the underside, same servo cut-out, same platform screw holes.
