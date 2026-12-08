// LoopLabel NFC station: one ESP32 + PN532, two modes.
//
//   WRITE mode (tagging station)
//     Gets the oldest garment saved by the website (tag_status =
//     'pending') as a compact record, e.g.
//       {"id":"a81f2c3d","cat":3,"col":"BLU","f":[["CO",60],["PES",40]]}
//     and writes it to the next blank NTAG tapped on the reader. After
//     reading it back to check, the garment is set to tag_status =
//     'written' with its tag_uid, so the website shows "Tag written ✓".
//
//     Two ways to reach Supabase (USE_WIFI below):
//       false (default): USB. tools/usb_bridge.py on the laptop talks to
//              Supabase and sends jobs over the serial cable:
//                laptop -> ESP32   JOB <clothing_id> <record>   |  CLEAR
//                ESP32 -> laptop   @READY  |  @WROTE <clothing_id> <uid>
//       true:  Wi-Fi. The ESP32 talks to Supabase itself (secrets.h).
//
//   SORT mode (sorting machine)
//     Reads the record from a tapped tag and tilts the MG996R platform:
//     RIGHT if the garment is feedstock for mechanical recycling, LEFT if
//     not, LEVEL if the tag can't be read or the composition is unknown.
//
//   TEST mode (reading range, e.g. through the box's wood)
//     Tries to read the tag twice a second and prints the result of every
//     try. No servo, and the same tag counts every time, so one tag can be
//     moved further away until the reads stop.
//
// Switching mode: press the BOOT button on the ESP32 board (WRITE <-> SORT),
// or type  w  (write)  /  s  (sort)  /  t  (test)  + Enter in the serial
// monitor / bridge. The blue on-board LED shows the mode: on = WRITE,
// off = SORT, blinking = TEST.
//
// Wiring is unchanged from nfc_reader: PN532 on I2C (GPIO21 SDA, GPIO22
// SCL), servo signal on GPIO13.

#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <PN532_I2C.h>
#include <PN532.h>
#include <ESP32Servo.h>
#include <Preferences.h>
#include <esp_system.h>

#include "secrets.h"
#include "ntag.h"
#include "supabase.h"

#define SERVO_PIN 13
#define MODE_BUTTON_PIN 0  // the BOOT button on most ESP32 dev boards
#define MODE_LED_PIN 2     // the blue on-board LED: on = WRITE, off = SORT

// ---- Settings ---------------------------------------------------
enum Mode { MODE_WRITE, MODE_SORT, MODE_TEST };
const Mode START_MODE = MODE_WRITE;  // first start only: after that it starts in the last mode used

// Write mode
const bool USE_WIFI = false;          // false = jobs come over USB from tools/usb_bridge.py
const unsigned long POLL_MS = 3000;   // how often to check Supabase for new garments
const bool ALLOW_OVERWRITE = true;    // false = refuse tags that already hold another garment

// Sort mode. Mechanical recycling accepts monocolour garments (any colour
// but MLT) made of at least one of these fibres -> RIGHT; anything else ->
// LEFT. Removable disruptors (zips, buttons) are also required, but aren't
// recorded: they're assumed removed by hand before sorting.
struct FibreMin { const char* code; int minPct; };
const FibreMin MECHANICAL_FIBRES[] = { { "CO", 80 }, { "PAN", 95 }, { "WO", 80 } };

// LEVEL is the servo angle at which the platform is flat: find it with
// src/servo_test (type angles until it's level, then V). LEFT and RIGHT are
// TILT_DEG either side of it, so changing the baseline is one number.
const int ANGLE_LEVEL = 90;
const int TILT_DEG    = 28;
const int ANGLE_LEFT  = ANGLE_LEVEL - TILT_DEG;
const int ANGLE_RIGHT = ANGLE_LEVEL + TILT_DEG;
static_assert(ANGLE_LEFT >= 0 && ANGLE_RIGHT <= 180,
              "ANGLE_LEVEL leaves no room to tilt TILT_DEG each way (servo range is 0-180): "
              "re-mount the servo horn so the platform is flat nearer 90");
const unsigned long TILT_HOLD_MS = 1500;
// The servo moves 1 degree every SERVO_STEP_MS instead of jumping. A jump
// draws a big burst of current, which can drop the supply voltage enough to
// restart the ESP32 (it then came back in WRITE mode and stopped sorting).
const unsigned long SERVO_STEP_MS = 8;


// Test mode
const unsigned long TEST_EVERY_MS = 500;  // one read attempt this often

// All modes
const unsigned long TAG_GONE_MS = 1000;  // tag must be away this long before it counts again
const unsigned long NFC_CHECK_MS = 5000; // how often to check the PN532 still answers
// -----------------------------------------------------------------

PN532_I2C pn532i2c(Wire);
PN532 nfc(pn532i2c);
Servo servo;

Mode mode = START_MODE;
Preferences prefs;  // remembers the mode across restarts and power cuts
int servoAngle = ANGLE_LEVEL;

// Tag debounce
uint8_t lastUid[7];
uint8_t lastUidLen = 0;
unsigned long lastSeenMs = 0;

// Write-mode state
supa::Job job;
bool haveJob = false;
bool needMark = false;         // tag written, Supabase not yet updated
String writtenUid;
unsigned long lastPollMs = 0;
bool pollNow = true;

// ---- Set-up ------------------------------------------------------

// If the ESP32 restarted in the middle of an I2C message, the PN532 can be
// left holding the data line low, waiting for clock pulses that never
// come. Sending nine clock pulses lets it finish and release the bus.
void recoverI2CBus() {
  const int SDA_PIN = 21, SCL_PIN = 22;
  pinMode(SDA_PIN, INPUT_PULLUP);
  pinMode(SCL_PIN, OUTPUT_OPEN_DRAIN);
  for (int i = 0; i < 9; i++) {
    digitalWrite(SCL_PIN, LOW);
    delayMicroseconds(10);
    digitalWrite(SCL_PIN, HIGH);
    delayMicroseconds(10);
  }
}

void initNFC() {
  recoverI2CBus();
  Wire.begin();
  Wire.setClock(100000);
  delay(3000);  // remove once RSTPDN is wired (see nfc_reader)

  // The PN532 sometimes misses the first attempt after a reset, so try a
  // few times before giving up.
  for (int attempt = 1; attempt <= 5; attempt++) {
    nfc.begin();
    if (nfc.getFirmwareVersion()) {
      nfc.SAMConfig();
      // By default the PN532 keeps searching until a tag appears, so each
      // look with no tag took about 2 s. A few tries then "no tag" makes
      // every look quick, and a tag on the reader is still found at once.
      nfc.setPassiveActivationRetries(0x10);
      Serial.println("NFC ready");
      return;
    }
    Serial.printf("PN532 not answering (attempt %d of 5)\n", attempt);
    delay(1000);
  }

  // Still nothing: restart and try again rather than hanging forever.
  Serial.println("ERROR: PN532 not found. Check its wiring and I2C switches; "
                 "restarting in 5 s (unplug the USB cable to power-cycle it if this repeats).");
  delay(5000);
  ESP.restart();
}

// After a power dip (e.g. the servo moving) the PN532 can stop answering
// while the ESP32 keeps running, so no tag is ever seen again. This checks
// it now and then and sets it up again if it has gone quiet.
void checkNFC() {
  static unsigned long lastCheckMs = 0;
  if (millis() - lastCheckMs < NFC_CHECK_MS) return;
  lastCheckMs = millis();
  if (nfc.getFirmwareVersion()) return;

  Serial.println("PN532 stopped answering - setting it up again");
  for (int attempt = 1; attempt <= 5; attempt++) {
    recoverI2CBus();
    Wire.begin();
    Wire.setClock(100000);
    delay(200);
    nfc.begin();
    if (nfc.getFirmwareVersion()) {
      nfc.SAMConfig();
      nfc.setPassiveActivationRetries(0x10);
      Serial.println("NFC ready again");
      lastUidLen = 0;
      return;
    }
    delay(500);
  }
  Serial.println("ERROR: PN532 still not answering, restarting");
  delay(500);
  ESP.restart();
}

void initWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("Connecting to Wi-Fi \"%s\"", WIFI_SSID);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
    delay(500);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf(" connected (%s)\n", WiFi.localIP().toString().c_str());
  } else {
    Serial.println(" not connected yet; will keep trying (sort mode works offline)");
  }
}

void announceMode() {
  digitalWrite(MODE_LED_PIN, mode == MODE_WRITE ? HIGH : LOW);
  if (mode == MODE_WRITE) {
    Serial.println("\n=== WRITE mode: writing tags for garments saved on the website ===");
    pollNow = true;
  } else if (mode == MODE_TEST) {
    Serial.println("\n=== TEST mode: reading the tag twice a second. Move it away until the reads stop. ===\n"
                   "  OK   = tag found and its data read\n"
                   "  ID   = tag found, but its data couldn't be read (on the edge of range)\n"
                   "  --   = no tag\n"
                   "Type w or s to leave TEST mode.");
  } else {
    Serial.println("\n=== SORT mode: RIGHT = mechanical recycling feedstock, LEFT = not. Tap a tag. ===");
  }
}

// ---- Serial input and mode switching ------------------------------

void showJob() {
  Serial.printf("\nNext garment %s\n  record: %s (%u bytes)\n  -> tap a blank tag\n",
                job.clothingId.substring(0, 8).c_str(), job.record.c_str(),
                (unsigned)job.record.length());
}

// Handles one line from the serial port. Returns the mode it asks for.
Mode handleLine(String line, Mode wanted) {
  line.trim();
  if (line.equalsIgnoreCase("w")) return MODE_WRITE;
  if (line.equalsIgnoreCase("s")) return MODE_SORT;
  if (line.equalsIgnoreCase("t")) return MODE_TEST;

  if (!USE_WIFI && line.startsWith("JOB ")) {
    int space = line.indexOf(' ', 4);
    if (space < 0) return wanted;
    String id = line.substring(4, space);
    String record = line.substring(space + 1);
    if (!haveJob || id != job.clothingId || record != job.record) {
      job.clothingId = id;
      job.record = record;
      haveJob = true;
      showJob();
    }
  } else if (!USE_WIFI && line == "CLEAR") {
    if (haveJob) Serial.println("\nQueue empty - save a garment on the website.");
    haveJob = false;
  }
  return wanted;
}

void checkModeInput() {
  static int lastButton = HIGH;
  static unsigned long lastChangeMs = 0;
  static String line;

  Mode wanted = mode;

  int b = digitalRead(MODE_BUTTON_PIN);
  if (b != lastButton && millis() - lastChangeMs > 50) {
    lastChangeMs = millis();
    lastButton = b;
    if (b == LOW) wanted = (mode == MODE_WRITE) ? MODE_SORT : MODE_WRITE;
  }

  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (line.length()) wanted = handleLine(line, wanted);
      line = "";
    } else if (line.length() < 400) {
      line += c;
    }
  }

  if (wanted != mode) {
    if (needMark) {
      Serial.println("(finishing the Supabase update before switching)");
      return;
    }
    mode = wanted;
    // In SORT and TEST, a tag already on the reader counts straight away.
    // WRITE keeps the debounce, so a tag left lying there is never
    // overwritten with the next garment by accident.
    if (mode != MODE_WRITE) lastUidLen = 0;
    prefs.putUChar("mode", (uint8_t)mode);
    announceMode();
  }
}

// ---- Tag detection -------------------------------------------------

// Returns true when a tag that wasn't just handled is on the reader.
bool newTag(uint8_t* uid, uint8_t& uidLen) {
  if (!nfc.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &uidLen, 200)) return false;

  bool sameTag = (uidLen == lastUidLen) && memcmp(uid, lastUid, uidLen) == 0;
  unsigned long now = millis();
  if (sameTag && now - lastSeenMs < TAG_GONE_MS) {
    lastSeenMs = now;
    return false;
  }
  memcpy(lastUid, uid, uidLen);
  lastUidLen = uidLen;
  lastSeenMs = now;
  return true;
}

// ---- WRITE mode ----------------------------------------------------

// Pulls "id":"..." out of a record, or "" if absent.
String recordId(const String& s) {
  int a = s.indexOf("\"id\":\"");
  if (a < 0) return "";
  a += 6;
  int b = s.indexOf('"', a);
  return (b < 0) ? "" : s.substring(a, b);
}

void tryMark() {
  String error;
  supa::MarkResult r = supa::markWritten(job.clothingId, writtenUid, error);
  if (r == supa::MARK_OK) {
    Serial.printf("  Supabase updated - the website now shows \"Tag written\" (%s)\n",
                  writtenUid.c_str());
  } else if (r == supa::MARK_NOT_PENDING) {
    Serial.printf("  WARNING: %s\n", error.c_str());
  } else {
    Serial.printf("  Supabase update failed, retrying: %s\n", error.c_str());
    return;  // keep needMark set and try again later
  }
  needMark = false;
  haveJob = false;
  pollNow = true;
}

void pollQueue() {
  if (!pollNow && millis() - lastPollMs < POLL_MS) return;
  lastPollMs = millis();
  pollNow = false;

  if (WiFi.status() != WL_CONNECTED) {
    static unsigned long lastWarnMs = 0;
    if (millis() - lastWarnMs > 10000) {
      Serial.println("  waiting for Wi-Fi...");
      lastWarnMs = millis();
    }
    return;
  }

  supa::Job next;
  String error;
  if (supa::fetchNextJob(next, error)) {
    if (!haveJob || next.clothingId != job.clothingId || next.record != job.record) {
      job = next;
      haveJob = true;
      showJob();
    }
  } else if (error.length()) {
    Serial.printf("  couldn't check Supabase: %s\n", error.c_str());
  } else if (haveJob) {
    haveJob = false;
    Serial.println("\nQueue empty - save a garment on the website.");
  }
}

// writes the tag!!!!!
void loopWrite() {
  if (USE_WIFI && needMark) {
    static unsigned long lastTryMs = 0;
    if (millis() - lastTryMs > POLL_MS) {
      lastTryMs = millis();
      tryMark();
    }
    return;
  }

  if (USE_WIFI) pollQueue();

  uint8_t uid[7];
  uint8_t uidLen;
  if (!newTag(uid, uidLen)) return;

  String uidStr = ntag::uidToString(uid, uidLen);
  Serial.printf("Tag %s\n", uidStr.c_str());

  if (!haveJob) {
    Serial.println(USE_WIFI
        ? "  nothing to write - save a garment on the website first"
        : "  nothing to write - save a garment on the website, and check usb_bridge.py is running");
    return;
  }

  // A tag that already belongs to another garment is refused, or (with
  // ALLOW_OVERWRITE) overwritten with a note saying which garment it held.
  String existing;
  if (ntag::readText(nfc, existing, false)) {
    String oldId = recordId(existing);
    String newId = job.clothingId.substring(0, 8);
    if (oldId.length() && oldId != newId) {
      if (!ALLOW_OVERWRITE) {
        Serial.printf("  this tag already holds garment %s - use a blank tag\n"
                      "  (or set ALLOW_OVERWRITE = true)\n", oldId.c_str());
        return;
      }
      Serial.printf("  overwriting garment %s on this tag\n", oldId.c_str());
    }
  }

  Serial.println("  writing...");
  if (!ntag::writeText(nfc, job.record)) {
    lastUidLen = 0;  // let the same tag be retried straight away
    return;
  }
  Serial.printf("  written and checked: %s\n", job.record.c_str());
  lastSeenMs = millis();

  if (!USE_WIFI) {
    // The laptop bridge updates Supabase and then sends the next job.
    // Characters can get lost on the USB cable while the reader's radio is
    // busy, so wait for things to settle, then send the confirmation three
    // times; the bridge acts on the first copy that arrives intact.
    Serial.flush();
    delay(150);
    for (int i = 0; i < 3; i++) {
      Serial.printf("@WROTE %s %s\n", job.clothingId.c_str(), uidStr.c_str());
      Serial.flush();
      delay(30);
    }
    haveJob = false;
    return;
  }

  writtenUid = uidStr;
  needMark = true;
  tryMark();
  lastSeenMs = millis();
}

// ---- SORT mode -----------------------------------------------------

enum Decision { GO_LEFT, GO_RIGHT, STAY_LEVEL };

String jsonString(const String& s, const char* key) {
  String k = String("\"") + key + "\":\"";
  int a = s.indexOf(k);
  if (a < 0) return "";
  a += k.length();
  int b = s.indexOf('"', a);
  return (b < 0) ? "" : s.substring(a, b);
}

int maxFibrePct(const String& s) {
  int a = s.indexOf("\"f\":[");
  if (a < 0) return -1;
  int end = s.indexOf("]]", a);
  if (end < 0) return -1;
  int best = -1;
  int i = a;
  while ((i = s.indexOf(',', i)) >= 0 && i < end) {
    i++;
    if (isDigit(s[i])) {
      int pct = s.substring(i).toInt();
      if (pct > best) best = pct;
    }
  }
  return best;
}

// The percentage of one fibre in a record, e.g. 80 for "CO" in
// "f":[["CO",80],["PES",20]], or 0 if it isn't there.
int fibrePct(const String& s, const char* code) {
  String key = String("[\"") + code + "\",";
  int a = s.indexOf(key);
  return (a < 0) ? 0 : s.substring(a + key.length()).toInt();
}

// applies the recycling logic!!!
Decision decide(const String& text) {
  String col = jsonString(text, "col");
  if (col.equalsIgnoreCase("MLT")) {
    Serial.println("  colour: multicoloured -> not suitable");
    return GO_LEFT;
  }
  if (col.length()) Serial.printf("  colour: %s (monocolour)\n", col.c_str());
  if (maxFibrePct(text) < 0) {
    Serial.println("  fibre: unknown");
    return STAY_LEVEL;
  }
  for (const FibreMin& f : MECHANICAL_FIBRES) {
    int pct = fibrePct(text, f.code);
    if (pct >= f.minPct) {
      Serial.printf("  fibre: %s %d%% (needs %d%%) -> suitable\n", f.code, pct, f.minPct);
      return col.length() ? GO_RIGHT : STAY_LEVEL;
    }
  }
  Serial.println("  fibre: below 80% cotton / 95% acrylic / 80% wool -> not suitable");
  return GO_LEFT;
}

// Moves the servo gradually (see SERVO_STEP_MS).
void moveServo(int target) {
  int step = (target > servoAngle) ? 1 : -1;
  while (servoAngle != target) {
    servoAngle += step;
    servo.write(servoAngle);
    delay(SERVO_STEP_MS);
  }
}

// tilting the platform!!!!
void tilt(Decision d) {
  if (d == STAY_LEVEL) {
    Serial.println("  -> stay level (needs manual check)");
    return;
  }
  int angle = (d == GO_LEFT) ? ANGLE_LEFT : ANGLE_RIGHT;
  Serial.printf("  -> tilt %s (%d deg)\n", d == GO_LEFT ? "LEFT" : "RIGHT", angle);
  moveServo(angle);
  delay(TILT_HOLD_MS);
  moveServo(ANGLE_LEVEL);
}

// Tells the bridge about a sort, which it saves in Supabase's sort_log:
//   @SORTED <n> <tag uid> <garment id or -> <left|right|level> <rule_id> <read ok 1/0>
// rule_id matches the sort_rule table: 7 = feedstock (right), 8 = not
// (left); 0 = no rule (platform stayed level). Sent three times
// like @WROTE, because characters can get lost on the cable; <n> lets the
// bridge keep only one copy.
void reportSort(const String& uid, const String& garmentId, Decision d, bool readOk) {
  static unsigned long n = 0;
  n++;
  int rule = (d == GO_RIGHT) ? 7 : (d == GO_LEFT) ? 8 : 0;
  const char* dir = (d == GO_LEFT) ? "left" : (d == GO_RIGHT) ? "right" : "level";
  Serial.flush();
  delay(50);
  for (int i = 0; i < 3; i++) {
    Serial.printf("@SORTED %lu %s %s %s %d %d\n", n, uid.c_str(),
                  garmentId.length() ? garmentId.c_str() : "-", dir, rule, readOk ? 1 : 0);
    Serial.flush();
    delay(30);
  }
}

void loopSort() {
  uint8_t uid[7];
  uint8_t uidLen;
  if (!newTag(uid, uidLen)) return;

  String uidStr = ntag::uidToString(uid, uidLen);
  Serial.printf("Tag %s\n", uidStr.c_str());

  String text;
  if (!ntag::readText(nfc, text)) {
    reportSort(uidStr, "", STAY_LEVEL, false);
    tilt(STAY_LEVEL);
    return;
  }
  Serial.printf("  data: %s\n", text.c_str());
  Decision d = decide(text);
  reportSort(uidStr, recordId(text), d, true);
  tilt(d);
  lastSeenMs = millis();  // don't re-sort straight away if it's still on the platform
}

// ---- TEST mode -----------------------------------------------------

void loopTest() {
  static unsigned long lastTryMs = 0;
  static int lastResult = -1;  // 0 = no tag, 1 = ID only, 2 = OK
  static int streak = 0;
  if (millis() - lastTryMs < TEST_EVERY_MS) return;
  lastTryMs = millis();
  digitalWrite(MODE_LED_PIN, !digitalRead(MODE_LED_PIN));  // blink

  uint8_t uid[7];
  uint8_t uidLen;
  String text;
  int result = 0;
  if (nfc.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &uidLen, 100)) {
    result = ntag::readText(nfc, text, false) ? 2 : 1;
  }
  streak = (result == lastResult) ? streak + 1 : 1;
  lastResult = result;

  if (result == 2) {
    Serial.printf("  OK   %s  %s  (%d in a row)\n",
                  ntag::uidToString(uid, uidLen).c_str(), text.c_str(), streak);
  } else if (result == 1) {
    Serial.printf("  ID   %s  data not read  (%d in a row)\n",
                  ntag::uidToString(uid, uidLen).c_str(), streak);
  } else {
    Serial.printf("  --   no tag  (%d in a row)\n", streak);
  }
}

// ---- Main ----------------------------------------------------------

void setup() {
  Serial.begin(115200);
  pinMode(MODE_BUTTON_PIN, INPUT_PULLUP);
  pinMode(MODE_LED_PIN, OUTPUT);
  digitalWrite(MODE_LED_PIN, LOW);

  servo.setPeriodHertz(50);
  servo.attach(SERVO_PIN, 500, 2400);
  servo.write(ANGLE_LEVEL);

  // A restart caused by the supply voltage dropping (usually the servo
  // drawing too much current) is shown with 10 quick blinks, so it can be
  // seen without the serial monitor.
  esp_reset_reason_t why = esp_reset_reason();
  if (why == ESP_RST_BROWNOUT) {
    Serial.println("\nWARNING: restarted because the supply voltage dropped (brownout). "
                   "Check the servo's power wiring; a 470-1000 uF capacitor across it helps.");
    for (int i = 0; i < 10; i++) {
      digitalWrite(MODE_LED_PIN, HIGH); delay(80);
      digitalWrite(MODE_LED_PIN, LOW);  delay(80);
    }
  } else if (why == ESP_RST_PANIC || why == ESP_RST_TASK_WDT || why == ESP_RST_INT_WDT) {
    Serial.printf("\nWARNING: restarted after a crash (reset reason %d)\n", (int)why);
  }

  prefs.begin("station", false);
  mode = (Mode)prefs.getUChar("mode", (uint8_t)START_MODE);
  if (mode > MODE_TEST) mode = START_MODE;

  initNFC();
  if (USE_WIFI) initWiFi();
  else Serial.println("USB mode: jobs come from tools/usb_bridge.py");

  Serial.println("Press BOOT or type w / s / t to switch between WRITE, SORT and TEST mode.");
  announceMode();
  Serial.println("@READY");  // tells the bridge it can send the current job
}

void loop() {
  checkModeInput();
  checkNFC();
  if (mode == MODE_WRITE) loopWrite();
  else if (mode == MODE_TEST) loopTest();
  else loopSort();
}
