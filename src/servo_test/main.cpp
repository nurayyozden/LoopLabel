// Servo calibration: move the MG996R from the serial monitor to find the
// platform's LEVEL, LEFT and RIGHT angles. Then copy them into
// ANGLE_LEVEL / ANGLE_LEFT / ANGLE_RIGHT in src/nfc_station/main.cpp.
//
// Upload with:  pio run -e servo_test -t upload   then open the monitor.
// Type a command and press Enter:
//   90        go to 90 degrees (any number 0-180)
//   +  /  -   nudge 1 degree
//   c         centre (90)
//   l  /  r   go to the current LEFT / RIGHT test angles
//   L  /  R   save the current angle as LEFT / RIGHT
//   s         sweep left -> level -> right -> level, 3 times
//   ?         show this help and the saved angles
//
// Moves are slowed to 1 degree every 12 ms so a cardboard or printed
// platform isn't jerked around.

#include <Arduino.h>
#include <ESP32Servo.h>

#define SERVO_PIN 13

Servo servo;
int current = 90;
int leftAngle = 60;    // 30 degrees each way to start with (the printed design's limit)
int rightAngle = 120;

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
  Serial.println("Servo calibration. Commands: <0-180>, +, -, c, l, r, L, R, s, ?");
  Serial.printf("Current %d | LEFT %d | LEVEL 90 | RIGHT %d\n", current, leftAngle, rightAngle);
}

void setup() {
  Serial.begin(115200);
  delay(500);
  servo.setPeriodHertz(50);
  servo.attach(SERVO_PIN, 500, 2400);
  servo.write(current);   // start level
  help();
}

void loop() {
  if (!Serial.available()) return;
  String cmd = Serial.readStringUntil('\n');
  cmd.trim();
  if (cmd.length() == 0) return;

  if (isDigit(cmd[0])) {
    moveTo(cmd.toInt());
  } else if (cmd == "+") {
    moveTo(current + 1);
  } else if (cmd == "-") {
    moveTo(current - 1);
  } else if (cmd == "c") {
    moveTo(90);
  } else if (cmd == "l") {
    moveTo(leftAngle);
  } else if (cmd == "r") {
    moveTo(rightAngle);
  } else if (cmd == "L") {
    leftAngle = current;
    Serial.printf("LEFT saved as %d\n", leftAngle);
  } else if (cmd == "R") {
    rightAngle = current;
    Serial.printf("RIGHT saved as %d\n", rightAngle);
  } else if (cmd == "s") {
    for (int i = 0; i < 3; i++) {
      moveTo(leftAngle);  delay(800);
      moveTo(90);         delay(500);
      moveTo(rightAngle); delay(800);
      moveTo(90);         delay(500);
    }
  } else {
    help();
  }
}
