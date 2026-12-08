// Preview only: printed parts plus stand-ins for the servo, platform, reader,
// your support and the buckets. tilt = platform angle in degrees.
tilt = 0;
lift = 536;            // housing underside above the floor (pivot at 610 mm)
Zp = 74; Zplat = 86; L = 170;
module part(n, c) color(c) import(str("out/", n, ".stl"));
translate([0,0,lift]) {
  part("housing", [0.82,0.82,0.80]);
  part("lid", [0.70,0.75,0.80]);
  part("pin", [0.9,0.6,0.3]);
  color([0.25,0.25,0.28]) translate([L-5-11, -9.85, Zp-30.95]) cube([43, 19.7, 40.7]);   // MG996R
  color([0.15,0.55,0.45]) translate([79-21.35, -20.2, 66.2]) cube([42.7, 40.4, 1.6]);   // PN532
  translate([0,0,Zp]) rotate([tilt,0,0]) translate([0,0,-Zp]) {
    part("servo_hub", [0.55,0.45,0.85]);
    part("pin_hub", [0.55,0.45,0.85]);
    color([0.95,0.95,1.0,0.6]) translate([7, -125, Zplat]) cube([144, 250, 3]);          // platform
    color([0.85,0.3,0.3]) translate([45, -30, Zplat+3]) cube([70, 60, 10]);              // garment
  }
}
color([0.75,0.62,0.45,0.45]) translate([45, -25, 0]) cube([80, 50, lift]);              // your support (any build)
for (s=[-1,1]) color([0.3,0.5,0.75,0.5]) translate([85, s*230, 0])
  difference(){ cylinder(h=380, r1=125, r2=150, $fn=60); translate([0,0,4]) cylinder(h=400, r1=121, r2=146, $fn=60); }  // buckets
