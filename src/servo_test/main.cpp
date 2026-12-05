// Servo test: move the MG996R from the serial monitor to find the angle at
// which the platform is level (the baseline), and try the tilts. Then copy
// the two numbers it prints into ANGLE_LEVEL / TILT_DEG in
// src/nfc_station/main.cpp.
//
// Upload with:  pio run -e servo_test -t upload
// Monitor with: pio device monitor -e servo_test
// Type a command and press Enter:
//   90        go to 90 degrees (any number 0-180)
//   +  /  -   nudge 1 degree
//   +10 / -10 move by that many degrees
//   V         save the current angle as LEVEL (the baseline)
//   v         go to LEVEL
//   l  /  r   go to LEFT / RIGHT (LEVEL -/+ the tilt)
//   t40       set the tilt to 40 degrees each way (any number 1-90)
//   s         sweep left -> level -> right -> level, 3 times
//   ?         show this help and the numbers for main.cpp
//
// Moves are slowed to 1 degree every 12 ms so a cardboard or printed
// platform isn't jerked around.

#include <Arduino.h>
#include <ESP32Servo.h>

#define SERVO_PIN 13

Servo servo;
int current = 90;
int levelAngle = 90;   // the baseline: platform flat
int tilt = 28;         // degrees either side of level, as in nfc_station

int leftAngle()  { return constrain(levelAngle - tilt, 0, 180); }
int rightAngle() { return constrain(levelAngle + tilt, 0, 180); }

void moveTo(int target) {
  target = constrain(target, 0, 180);
  int step = (target > current) ? 1 : -1;
  while (current != target) {
    current += step;
    servo.write(current);
    delay(12);
  }
  Serial.printf("-> %d deg\n", current);
}

void help() {
  Serial.println();
  Serial.println("Servo test. Commands: <0-180>, +, -, V, v, l, r, t<deg>, s, ?");
  Serial.printf("Current %d | LEFT %d | LEVEL %d | RIGHT %d\n",
                current, leftAngle(), levelAngle, rightAngle());
  Serial.printf("For src/nfc_station/main.cpp:  ANGLE_LEVEL = %d;  TILT_DEG = %d;\n",
                levelAngle, tilt);
}

void setup() {
  Serial.begin(115200);
  delay(500);
  servo.setPeriodHertz(50);
  servo.attach(SERVO_PIN, 500, 2400);
  servo.write(current);   // start level
  help();
}

// Runs one typed command.
void handle(String cmd) {
  if (isDigit(cmd[0])) {
    moveTo(cmd.toInt());
  } else if (cmd[0] == '+' || cmd[0] == '-') {
    int by = (cmd.length() > 1) ? cmd.substring(1).toInt() : 1;
    moveTo(current + (cmd[0] == '+' ? by : -by));
  } else if (cmd == "V") {
    levelAngle = current;
    Serial.printf("LEVEL saved as %d (LEFT %d, RIGHT %d)\n", levelAngle, leftAngle(), rightAngle());
    Serial.printf("For src/nfc_station/main.cpp:  ANGLE_LEVEL = %d;  TILT_DEG = %d;\n",
                  levelAngle, tilt);
  } else if (cmd == "v") {
    moveTo(levelAngle);
  } else if (cmd == "l") {
    moveTo(leftAngle());
  } else if (cmd == "r") {
    moveTo(rightAngle());
  } else if (cmd[0] == 't' && cmd.length() > 1) {
    tilt = constrain(cmd.substring(1).toInt(), 1, 90);
    Serial.printf("Tilt %d each way (LEFT %d, RIGHT %d)\n", tilt, leftAngle(), rightAngle());
  } else if (cmd == "s") {
    for (int i = 0; i < 3; i++) {
      moveTo(leftAngle());  delay(800);
      moveTo(levelAngle);   delay(500);
      moveTo(rightAngle()); delay(800);
      moveTo(levelAngle);   delay(500);
    }
  } else {
    Serial.printf("Unknown command \"%s\"\n", cmd.c_str());
    help();
  }
}

// Collects typed characters into a line. Accepts Enter as \n, \r or both,
// and ignores any other invisible characters the terminal sends.
void loop() {
  static String line;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      line.trim();
      if (line.length()) handle(line);
      line = "";
    } else if (isPrintable(c) && line.length() < 20) {
      line += c;
    }
  }
}
