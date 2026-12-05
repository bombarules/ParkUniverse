/*
  Park Check for the LilyGO T-Deck Plus
  Pocket check-ins for 7 pools and 72 parks.

  - GPS finds the nearest site and asks to check you in when you arrive,
    and to check you out when you leave.
  - Trackball: roll to move, press to choose. Keyboard: type notes and
    search; Backspace (when not typing) goes back.
  - While checked in: report an issue, do a 5-point safety check, write a
    note, or check out.
  - Everything saves to the microSD card in /parks/ as CSV files with the
    same columns as the tracker sheet.
  - Wi-Fi: open "Download files" to get the CSV files on your phone or PC.

  Build: see README.md. Uses LilyGO's TFT_eSPI (Setup210_LilyGo_T_Deck) and TinyGPSPlus.
*/
#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>
#include <SD.h>
#include <WiFi.h>
#include <WebServer.h>
#include <TFT_eSPI.h>
#include <TinyGPS++.h>
#include <sys/time.h>
#include <time.h>
#include "sites.h"
#include "appicons.h"   // Park Universe layers, types and icons (made by tools/make_icons.py)

void recalcDays();

// ---------- T-Deck pins (from LilyGO utilities.h) ----------
#define BOARD_POWERON       10
#define BOARD_I2C_SDA       18
#define BOARD_I2C_SCL       8
#define BOARD_BAT_ADC       4
#define BOARD_SDCARD_CS     39
#define BOARD_TFT_CS        12
#define RADIO_CS_PIN        9
#define BOARD_TFT_BACKLIGHT 42
#define BOARD_SPI_MOSI      41
#define BOARD_SPI_MISO      38
#define BOARD_SPI_SCK       40
#define TB_RIGHT            2   // BOARD_TBOX_G02
#define TB_UP               3   // BOARD_TBOX_G01
#define TB_LEFT             1   // BOARD_TBOX_G04
#define TB_DOWN             15  // BOARD_TBOX_G03
#define TB_CLICK            0   // BOARD_BOOT_PIN
#define BOARD_GPS_TX_PIN    43
#define BOARD_GPS_RX_PIN    44
#define KB_ADDR             0x55

// ---------- Settings ----------
static const char* TZ_DENVER = "MST7MDT,M3.2.0,M11.1.0";
static const float ARRIVE_M_GUESS = 90;     // radius around a guessed position
static const float ARRIVE_M_LEARNED = 45;   // radius around a learned spot
static const float LEAVE_M = 220;           // distance that counts as leaving
static const uint32_t ARRIVE_HOLD_MS = 20000;
static const uint32_t LEAVE_HOLD_MS = 60000;
static const int OVERDUE_DAYS = 14;
static const char* AP_NAME = "ParkCheck";
static const char* AP_PASS = "parks1234";

static const char* ISSUES[] = {"Trash full", "Graffiti", "Broken bench", "Leak", "Light out", "Dog waste", "Other"};
static const int ISSUE_N = 7;
// Safety check items. "Pool heat" (the last one) only shows at pools; the rest show everywhere.
static const char* CHECKS[] = {"Playgrounds", "Gates & fences", "Trash: Homeless", "Trash: Public", "Pool heat"};
static const int CHECK_MAX = 5;
static const char* CHECKS_HEADER = "Date,Time,Site,Result,Playgrounds,Gates & fences,Trash: Homeless,Trash: Public,Pool heat,Notes";

// ---------- Assets (saved in Park Universe "items" format) ----------
// Layers, types, condition words and icons all come from the Park Universe app (appicons.h).
static const char* ASSET_MENU_ITEMS[] = {"Map a new asset", "Nearby assets"};
static const int ASSET_MENU_N = 2;
static const int COND_N = 4;
int condRank(const String& c) {   // 0 good .. 3 worst, for the dot colour (same order as the app)
  for (int l = 0; l < PU_LAYER_N; l++) for (int i = 0; i < COND_N; i++) if (c == PU_LAYERS[l].cond[i]) return i;
  return c == "Poor" ? 2 : 0;
}
int typeByCode(const String& code) { for (int i = 0; i < PU_TYPE_N; i++) if (code == PU_TYPES[i].code) return i; return -1; }
int typeByName(const String& name) {   // also understands the names older T-Deck versions saved
  for (int i = 0; i < PU_TYPE_N; i++) if (name == PU_TYPES[i].name) return i;
  static const char* OLD[][2] = {{"Dog waste station", "dog"}, {"Light pole", "light"}, {"Sign", "sign"}, {"Valve box", "valve"},
    {"Controller", "timer"}, {"Backflow", "backflow"}, {"Drinking fountain", "fountain"}, {"Play equipment", "playground"},
    {"Shade structure", "structure"}};
  for (auto& o : OLD) if (name == o[0]) return typeByCode(o[1]);
  return typeByCode("other");
}
static const char* ASSETS_FILE = "/parks/assets.csv";
static const uint32_t FIX_AVG_MS = 10000;    // average GPS readings for 10 seconds
static const uint32_t FIX_GIVEUP_MS = 45000; // give up if no fix by then
static const int FIX_MIN_SAMPLES = 5;

// ---------- Colours ----------
#define C_BG     0x0841
#define C_CARD   0x18E3
#define C_INK    0xFFFF
#define C_MUT    0x9CF3
#define C_GRN    0x2D8B
#define C_ORG    0xFBE0
#define C_RED    0xD2A9
#define C_YEL    0xE5C0
#define C_SEL    0x2D8B
#define C_BLU    0x5D7F

TFT_eSPI tft;
TFT_eSprite spr(&tft);
// Draw an app icon (RGB565 + alpha) blended onto whatever is already in the screen buffer
void drawIcon(const uint8_t* d, int sz, int x0, int y0) {
  for (int y = 0; y < sz; y++) for (int x = 0; x < sz; x++) {
    const uint8_t* p = d + (y * sz + x) * 3; uint8_t a = p[2]; if (a < 8) continue;
    uint16_t c = (p[0] << 8) | p[1];
    spr.drawPixel(x0 + x, y0 + y, a > 247 ? c : spr.alphaBlend(a, c, spr.readPixel(x0 + x, y0 + y)));
  }
}
TinyGPSPlus gps;
HardwareSerial& SerialGPS = Serial1;
WebServer web(80);

// ---------- T-Deck Plus display start-up (from LilyGO's HelloWorld example) ----------
typedef struct { uint8_t cmd; uint8_t data[14]; uint8_t len; } lcd_cmd_t;
static const lcd_cmd_t LCD_PLUS_INIT[] = {
  {0x01, {0}, 0 | 0x80}, {0x11, {0}, 0 | 0x80}, {0x3A, {0x05}, 1}, {0x36, {0x55}, 1},
  {0xB2, {0x0C, 0x0C, 0x00, 0x33, 0x33}, 5}, {0xB7, {0x75}, 1}, {0xBB, {0x1A}, 1}, {0xC0, {0x2C}, 1},
  {0xC2, {0x01}, 1}, {0xC3, {0x13}, 1}, {0xC4, {0x20}, 1}, {0xC6, {0x0F}, 1}, {0xD0, {0xA4, 0xA1}, 2}, {0xD6, {0xA1}, 1},
  {0xE0, {0xD0, 0x0D, 0x14, 0x0D, 0x0D, 0x09, 0x38, 0x44, 0x4E, 0x3A, 0x17, 0x18, 0x2F, 0x30}, 14},
  {0xE1, {0xD0, 0x09, 0x0F, 0x08, 0x07, 0x14, 0x37, 0x44, 0x4D, 0x38, 0x15, 0x16, 0x2C, 0x3E}, 14},
  {0x21, {0}, 0}, {0x29, {0}, 0}, {0x2C, {0}, 0},
};
void lcdPlusInit() {
  for (unsigned i = 0; i < sizeof(LCD_PLUS_INIT) / sizeof(lcd_cmd_t); i++) {
    tft.writecommand(LCD_PLUS_INIT[i].cmd);
    for (int j = 0; j < (LCD_PLUS_INIT[i].len & 0x7f); j++) tft.writedata(LCD_PLUS_INIT[i].data[j]);
    if (LCD_PLUS_INIT[i].len & 0x80) delay(120);
  }
}

// ---------- State ----------
struct Learned { bool has; double lat; double lon; };
Learned learned[SITE_COUNT];
int lastVisitDays[SITE_COUNT];        // -1 = never
char lastVisitDate[SITE_COUNT][11];   // YYYY-MM-DD

bool sdOk = false, timeOk = false, wifiOn = false;
String wifiInfo = "";

struct Visit { bool active; int site; char date[11]; char arrived[16]; time_t ts; String note; };
Visit cur = {false, -1, "", "", 0, ""};

enum Screen { HOME, LIST, CONFIRM_IN, ONSITE, ISSUE_PICK, TEXT, SAFETY, CONFIRM_OUT, TODAY, WIFI, GPSINFO, MESSAGE, CONFIRM_DEL,
              ASSET_MENU, ASSET_CAT, ASSET_TYPE, ASSET_COND, ASSET_FIX, ASSETS_NEAR, GPS_TEST };
Screen screen = HOME;
int sel = 0, top = 0;
int listIdx[SITE_COUNT]; int listN = 0;
bool listNearest = true;
String filter = "";
int pendingSite = -1;
int issueType = -1;
String textBuf = ""; String textTitle = ""; int textPurpose = 0; // 1 = issue note, 2 = visit note, 3 = asset label, 4 = snow depth
int checkAns[CHECK_MAX]; int checkPos = 0; int CHECK_N = CHECK_MAX - 1;   // items shown at this site
String msgTitle = "", msgBody = ""; Screen msgReturn = HOME; uint32_t msgUntil = 0;
bool autoAsked = false;
uint32_t nearSince = 0; int nearSite = -1;
uint32_t farSince = 0;
uint32_t snoozeUntil[SITE_COUNT];
bool dirty = true;

// ---------- Trackball ----------
volatile int tbUp = 0, tbDown = 0, tbLeft = 0, tbRight = 0;
void IRAM_ATTR isrUp() { tbUp++; }
void IRAM_ATTR isrDown() { tbDown++; }
void IRAM_ATTR isrLeft() { tbLeft++; }
void IRAM_ATTR isrRight() { tbRight++; }

enum Input { IN_NONE, IN_UP, IN_DOWN, IN_LEFT, IN_RIGHT, IN_OK, IN_BACK, IN_CHAR };
char lastChar = 0;

Input readInput() {
  static uint32_t lastClick = 0; static bool clickDown = false;
  bool c = digitalRead(TB_CLICK) == LOW;
  if (c && !clickDown && millis() - lastClick > 250) { clickDown = true; lastClick = millis(); return IN_OK; }
  if (!c) clickDown = false;
  const int STEP = 2;
  if (tbUp >= STEP) { noInterrupts(); tbUp = 0; tbDown = 0; interrupts(); return IN_UP; }
  if (tbDown >= STEP) { noInterrupts(); tbDown = 0; tbUp = 0; interrupts(); return IN_DOWN; }
  if (tbLeft >= STEP) { noInterrupts(); tbLeft = 0; tbRight = 0; interrupts(); return IN_LEFT; }
  if (tbRight >= STEP) { noInterrupts(); tbRight = 0; tbLeft = 0; interrupts(); return IN_RIGHT; }
  static uint32_t lastKb = 0;
  if (millis() - lastKb > 30) {
    lastKb = millis();
    Wire.requestFrom(KB_ADDR, 1);
    if (Wire.available()) {
      char k = Wire.read();
      if (k != 0) {
        if (k == 0x0D || k == 0x0A) return IN_OK;
        lastChar = k; return IN_CHAR;
      }
    }
  }
  return IN_NONE;
}

// ---------- Time ----------
bool haveTime() { time_t now = time(nullptr); return now > 1700000000; }
void fmtDate(time_t t, char* out) { struct tm tmv; localtime_r(&t, &tmv); strftime(out, 11, "%Y-%m-%d", &tmv); }
void fmtClock(time_t t, char* out) { struct tm tmv; localtime_r(&t, &tmv); int h = tmv.tm_hour % 12; if (!h) h = 12; sprintf(out, "%d:%02d %s", h, tmv.tm_min, tmv.tm_hour < 12 ? "AM" : "PM"); }
String usDate(const char* iso) { if (strlen(iso) < 10) return ""; int y = atoi(iso), m = atoi(iso + 5), d = atoi(iso + 8); return String(m) + "/" + d + "/" + y; }
long daysFromIso(const char* iso) { struct tm t = {}; t.tm_year = atoi(iso) - 1900; t.tm_mon = atoi(iso + 5) - 1; t.tm_mday = atoi(iso + 8); t.tm_hour = 12; return (long)(mktime(&t) / 86400); }

void syncTimeFromGps() {
  if (timeOk || !gps.date.isValid() || !gps.time.isValid() || gps.date.year() < 2024) return;
  struct tm t = {}; t.tm_year = gps.date.year() - 1900; t.tm_mon = gps.date.month() - 1; t.tm_mday = gps.date.day();
  t.tm_hour = gps.time.hour(); t.tm_min = gps.time.minute(); t.tm_sec = gps.time.second();
  setenv("TZ", "UTC0", 1); tzset();
  time_t utc = mktime(&t);
  setenv("TZ", TZ_DENVER, 1); tzset();
  struct timeval tv = {utc, 0}; settimeofday(&tv, nullptr);
  timeOk = true; dirty = true;
}

// ---------- Geometry ----------
double distM(double la1, double lo1, double la2, double lo2) {
  const double R = 6371000.0, k = PI / 180.0;
  double dla = (la2 - la1) * k, dlo = (lo2 - lo1) * k;
  double a = sin(dla / 2) * sin(dla / 2) + cos(la1 * k) * cos(la2 * k) * sin(dlo / 2) * sin(dlo / 2);
  return 2 * R * atan2(sqrt(a), sqrt(1 - a));
}
bool siteHasPos(int i) { return learned[i].has || (SITES[i].lat != 0.0); }
double siteLat(int i) { return learned[i].has ? learned[i].lat : SITES[i].lat; }
double siteLon(int i) { return learned[i].has ? learned[i].lon : SITES[i].lon; }
bool gpsFix() { return gps.location.isValid() && gps.location.age() < 5000; }
double siteDist(int i) { if (!gpsFix() || !siteHasPos(i)) return -1; return distM(gps.location.lat(), gps.location.lng(), siteLat(i), siteLon(i)); }
String fmtDist(double m) { if (m < 0) return ""; if (m < 1000) return String((int)m) + " m"; return String(m / 1609.34, 1) + " mi"; }
int nearestSite(double* outD) {
  int best = -1; double bd = 1e12;
  for (int i = 0; i < SITE_COUNT; i++) { double d = siteDist(i); if (d >= 0 && d < bd) { bd = d; best = i; } }
  if (outD) *outD = best >= 0 ? bd : -1; return best;
}

// ---------- SD files ----------
String csvq(const String& v) {
  String s = v; bool inj = s.length() && (s[0] == '=' || s[0] == '+' || s[0] == '-' || s[0] == '@');
  if (inj || s.indexOf(',') >= 0 || s.indexOf('"') >= 0 || s.indexOf('\n') >= 0) { s.replace("\"", "\"\""); return "\"" + String(inj ? "'" : "") + s + "\""; }
  return s;
}
// If a CSV still has an older column layout, rename it (e.g. checks-old.csv) so new rows don't land in the wrong columns
void retireOldLayout(const char* path, const char* header, const char* oldPath) {
  if (!sdOk || !SD.exists(path)) return;
  File f = SD.open(path); if (!f) return;
  String first = f.readStringUntil('\n'); f.close(); first.trim();
  if (first == header) return;
  String dest = oldPath;
  for (int n = 2; SD.exists(dest) && n < 100; n++) { dest = String(oldPath); dest.replace(".csv", String("-") + n + ".csv"); }
  bool ok = SD.rename(path, dest);
  Serial.printf("ParkCheck: %s has an old layout, renamed to %s (%s)\n", path, dest.c_str(), ok ? "ok" : "failed");
}
void ensureFile(const char* path, const char* header) {
  if (!sdOk || SD.exists(path)) return;
  File f = SD.open(path, FILE_WRITE); if (f) { f.println(header); f.close(); }
}
bool appendLine(const char* path, const String& line) {
  if (!sdOk) return false; File f = SD.open(path, FILE_APPEND); if (!f) return false; f.println(line); f.close(); return true;
}
// Split one CSV line (handles quotes)
int splitCsv(const String& line, String* out, int maxF) {
  int n = 0; String cur = ""; bool q = false;
  for (unsigned i = 0; i < line.length(); i++) {
    char c = line[i];
    if (q) { if (c == '"') { if (i + 1 < line.length() && line[i + 1] == '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c == '"') q = true;
    else if (c == ',') { if (n < maxF) out[n++] = cur; cur = ""; }
    else if (c != '\r') cur += c;
  }
  if (n < maxF) out[n++] = cur; return n;
}
int siteByName(const String& n) { for (int i = 0; i < SITE_COUNT; i++) if (n == SITES[i].name) return i; return -1; }
String isoFromUs(const String& us) { // m/d/yyyy -> yyyy-mm-dd
  int a = us.indexOf('/'), b = us.indexOf('/', a + 1); if (a < 0 || b < 0) return "";
  char o[11]; sprintf(o, "%04d-%02d-%02d", us.substring(b + 1).toInt(), us.substring(0, a).toInt(), us.substring(a + 1, b).toInt()); return String(o);
}

void loadVisits() {
  for (int i = 0; i < SITE_COUNT; i++) { lastVisitDays[i] = -1; lastVisitDate[i][0] = 0; }
  if (!sdOk) return; File f = SD.open("/parks/checkins.csv"); if (!f) return;
  String fields[8]; bool first = true;
  while (f.available()) {
    String line = f.readStringUntil('\n'); if (first) { first = false; continue; }
    if (splitCsv(line, fields, 8) < 3) continue;
    int s = siteByName(fields[2]); String iso = isoFromUs(fields[0]); if (s < 0 || iso.length() != 10) continue;
    if (strcmp(iso.c_str(), lastVisitDate[s]) > 0) strcpy(lastVisitDate[s], iso.c_str());
  }
  f.close();
  recalcDays();
}
void recalcDays() {
  long today = haveTime() ? (long)(time(nullptr) / 86400) : -1;
  char iso[11]; if (haveTime()) { fmtDate(time(nullptr), iso); today = daysFromIso(iso); }
  for (int i = 0; i < SITE_COUNT; i++) lastVisitDays[i] = (lastVisitDate[i][0] && today >= 0) ? (int)(today - daysFromIso(lastVisitDate[i])) : (lastVisitDate[i][0] ? 0 : -1);
}
void loadSpots() {
  for (int i = 0; i < SITE_COUNT; i++) learned[i].has = false;
  if (!sdOk) return; File f = SD.open("/parks/spots.csv"); if (!f) return;
  String fields[3]; bool first = true;
  while (f.available()) {
    String line = f.readStringUntil('\n'); if (first) { first = false; continue; }
    if (splitCsv(line, fields, 3) < 3) continue; int s = siteByName(fields[0]); if (s < 0) continue;
    learned[s].has = true; learned[s].lat = fields[1].toDouble(); learned[s].lon = fields[2].toDouble();
  }
  f.close();
}
void learnSpot(int s) {
  if (!gpsFix() || learned[s].has) return;
  learned[s] = {true, gps.location.lat(), gps.location.lng()};
  appendLine("/parks/spots.csv", csvq(SITES[s].name) + "," + String(gps.location.lat(), 6) + "," + String(gps.location.lng(), 6));
}
void saveCurrent() {
  if (!sdOk) return; SD.remove("/parks/current.txt"); if (!cur.active) return;
  File f = SD.open("/parks/current.txt", FILE_WRITE); if (!f) return;
  f.println(SITES[cur.site].name); f.println(cur.date); f.println(cur.arrived); f.println((long)cur.ts); f.println(cur.note); f.close();
}
void loadCurrent() {
  if (!sdOk) return; File f = SD.open("/parks/current.txt"); if (!f) return;
  String n = f.readStringUntil('\n'); n.trim(); int s = siteByName(n);
  String d = f.readStringUntil('\n'); d.trim(); String a = f.readStringUntil('\n'); a.trim();
  String t = f.readStringUntil('\n'); t.trim(); String note = f.readStringUntil('\n'); note.trim(); f.close();
  if (s < 0) return;
  cur.active = true; cur.site = s; strncpy(cur.date, d.c_str(), 10); cur.date[10] = 0; strncpy(cur.arrived, a.c_str(), 15); cur.arrived[15] = 0; cur.ts = (time_t)t.toInt(); cur.note = note;
}

// ---------- Actions ----------
void showMessage(const String& t, const String& b, Screen ret, uint32_t ms = 1800) { msgTitle = t; msgBody = b; msgReturn = ret; msgUntil = millis() + ms; screen = MESSAGE; dirty = true; }

void checkIn(int s) {
  time_t now = time(nullptr);
  cur.active = true; cur.site = s; cur.ts = haveTime() ? now : 0; cur.note = "";
  if (haveTime()) { fmtDate(now, cur.date); fmtClock(now, cur.arrived); } else { strcpy(cur.date, ""); strcpy(cur.arrived, "time unknown"); }
  learnSpot(s); saveCurrent();
  farSince = 0; autoAsked = false;
  showMessage("Checked in", SITES[s].name, ONSITE);
  sel = 0;
}
void checkOut() {
  if (!cur.active) return;
  time_t now = time(nullptr); char left[12] = ""; long mins = 0;
  if (haveTime()) { fmtClock(now, left); if (cur.ts) mins = (now - cur.ts) / 60; }
  String line = csvq(usDate(cur.date)) + "," + csvq(cur.arrived) + "," + csvq(SITES[cur.site].name) + "," + csvq(left) + "," + String(mins) + "," + csvq(cur.note) + ",,";
  bool ok = appendLine("/parks/checkins.csv", line);
  if (cur.date[0]) { strcpy(lastVisitDate[cur.site], cur.date); }
  String name = SITES[cur.site].name;
  cur.active = false; cur.site = -1; saveCurrent(); recalcDays();
  snoozeUntil[siteByName(name)] = millis() + 30UL * 60 * 1000;
  showMessage(ok ? "Checked out" : "Not saved: check SD card", name + (mins ? "  " + String(mins) + " min" : ""), HOME, 2200);
  sel = 0;
}
void saveIssue(const String& note) {
  time_t now = time(nullptr); char d[11] = "", c[12] = ""; if (haveTime()) { fmtDate(now, d); fmtClock(now, c); }
  String line = csvq(usDate(d)) + "," + csvq(c) + "," + csvq(SITES[cur.site].name) + "," + csvq(ISSUES[issueType]) + ",Open,,," + csvq(note);
  bool ok = appendLine("/parks/issues.csv", line);
  showMessage(ok ? "Issue saved" : "Not saved: check SD card", ISSUES[issueType], ONSITE);
}
void saveCheck() {
  time_t now = time(nullptr); char d[11] = "", c[12] = ""; if (haveTime()) { fmtDate(now, d); fmtClock(now, c); }
  bool fail = false; for (int i = 0; i < CHECK_N; i++) if (checkAns[i] == 2) fail = true;
  String line = csvq(usDate(d)) + "," + csvq(c) + "," + csvq(SITES[cur.site].name) + "," + (fail ? "Fail" : "Pass");
  for (int i = 0; i < CHECK_MAX; i++) line += String(",") + (i >= CHECK_N ? "" : checkAns[i] == 2 ? "Fail" : "Pass");   // Pool heat blank at parks
  line += ",";
  bool ok = appendLine("/parks/checks.csv", line);
  showMessage(ok ? "Safety check saved" : "Not saved: check SD card", fail ? "Result: Fail" : "Result: Pass", ONSITE);
}

// ---------- Asset mapping ----------
int aCat = 0, aType = 0, aCond = 0; String aLabel = "";   // aCat = layer, aType = index in PU_TYPES
int ltypes[PU_TYPE_N]; int ltypeN = 0;
String aDepth = "";   // Snow depth reading in inches (saved in the Notes column)
bool isDepth() { return strcmp(PU_TYPES[aType].code, "depth") == 0; }
String condText() { return isDepth() ? aDepth + " in deep" : String(PU_LAYERS[aCat].cond[aCond]); }
void askLabel() { textBuf = ""; textPurpose = 3; textTitle = String(PU_TYPES[aType].name) + ": label (optional)"; screen = TEXT; }
bool validDepth(const String& t) {   // a number like 6 or 6.5
  if (!t.length() || t.length() > 6) return false; int dots = 0;
  for (unsigned i = 0; i < t.length(); i++) { char ch = t[i]; if (ch == '.') { if (++dots > 1) return false; } else if (ch < '0' || ch > '9') return false; }
  return t != ".";
}
void buildLayerTypes() { ltypeN = 0; for (int i = 0; i < PU_TYPE_N; i++) if (PU_TYPES[i].layer == aCat) ltypes[ltypeN++] = i; }
// GPS averaging: offsets in metres from the first reading, so doubles stay precise
uint32_t aEnter = 0, aStart = 0; int aN = 0;
double aLat0 = 0, aLon0 = 0, aSx = 0, aSy = 0, aSxx = 0, aSyy = 0, aHdopSum = 0;
const double M_PER_DEG = 111320.0;

void fixReset() { aEnter = millis(); aStart = 0; aN = 0; aSx = aSy = aSxx = aSyy = aHdopSum = 0; }
void fixSample() {
  if (!gps.location.isUpdated()) return;
  double la = gps.location.lat(), lo = gps.location.lng();   // reading these clears the "updated" flag
  if (!gpsFix()) return;
  if (aN == 0) { aLat0 = la; aLon0 = lo; aStart = millis(); }
  double y = (la - aLat0) * M_PER_DEG, x = (lo - aLon0) * M_PER_DEG * cos(aLat0 * PI / 180.0);
  aSx += x; aSy += y; aSxx += x * x; aSyy += y * y; aN++;
  aHdopSum += gps.hdop.isValid() ? gps.hdop.hdop() : 2.0;
}
double fixLat() { return aLat0 + (aSy / aN) / M_PER_DEG; }
double fixLon() { return aLon0 + (aSx / aN) / (M_PER_DEG * cos(aLat0 * PI / 180.0)); }
float fixAcc() {                 // rough estimate in metres: receiver error from HDOP plus how much the readings wandered
  if (aN < 1) return -1;
  double mx = aSx / aN, my = aSy / aN;
  double spread = sqrt(max(0.0, aSxx / aN - mx * mx) + max(0.0, aSyy / aN - my * my));
  double rx = max(2.0, (aHdopSum / aN) * 2.5);
  return (float)sqrt(rx * rx + spread * spread);
}
const char* compass(double la1, double lo1, double la2, double lo2) {
  double k = PI / 180.0, dl = (lo2 - lo1) * k;
  double b = atan2(sin(dl) * cos(la2 * k), cos(la1 * k) * sin(la2 * k) - sin(la1 * k) * cos(la2 * k) * cos(dl)) / k;
  if (b < 0) b += 360;
  static const char* D[] = {"N", "NE", "E", "SE", "S", "SW", "W", "NW"};
  return D[(int)((b + 22.5) / 45) % 8];
}
void startAssetFix(); // below
void loadAssets();
void saveAsset() {
  time_t now = time(nullptr); char d[11] = "", c[12] = ""; if (haveTime()) { fmtDate(now, d); fmtClock(now, c); }
  String park = "";
  if (cur.active) park = SITES[cur.site].name;
  else { double dd; int n = nearestSite(&dd); if (n >= 0 && dd <= 300) park = SITES[n].name; }
  char id[24]; sprintf(id, "td-%08lx%04x", haveTime() ? (unsigned long)now : (unsigned long)millis(), (unsigned)(esp_random() & 0xFFFF));
  const PuType& pt = PU_TYPES[aType]; const PuLayer& pl = PU_LAYERS[pt.layer];
  double la = fixLat(), lo = fixLon(); float acc = fixAcc();
  String line = csvq(usDate(d)) + "," + csvq(c) + "," + csvq(park) + "," + csvq(pt.name) + "," + pl.id + "," + csvq(aLabel) + "," +
                (isDepth() ? String("") : String(pl.cond[aCond])) + "," + String(la, 7) + "," + String(lo, 7) + "," + String(acc, 1) + "," + id + "," +
                (isDepth() ? aDepth : String("")) + "," + pt.code;
  bool ok = appendLine(ASSETS_FILE, line);
  loadAssets();
  Serial.printf("ParkCheck: asset %s %s at %.7f,%.7f (+/-%.1f m, %d readings)\n", pt.name, aLabel.c_str(), la, lo, acc, aN);
  showMessage(ok ? "Asset saved" : "Not saved: check SD card", String(pt.name) + (isDepth() ? " " + aDepth + " in" : String("")) + "  +/-" + String((int)(acc + 0.5)) + " m", ASSET_MENU, 2200);
}
void assetFixTick() {
  if (screen != ASSET_FIX) return;
  fixSample();
  uint32_t now = millis();
  if (aStart && now - aStart >= FIX_AVG_MS && aN >= FIX_MIN_SAMPLES) { saveAsset(); return; }
  if (now - aEnter > FIX_GIVEUP_MS) showMessage("No GPS fix", "Go outside and try again", ASSET_MENU, 2600);
}

// GPS tab: accuracy test (mode 0) or re-learn a park's spot (mode 1), using the same averaging as asset mapping
const uint32_t GT_AVG_MS = 30000, GT_GIVEUP_MS = 75000; const int GT_MIN = 15;
int gtMode = 0, gtSite = -1; bool gtDone = false; double gtLat = 0, gtLon = 0; float gtAcc = 0;
const char* gtGrade(float acc) { return acc <= 5 ? "Good" : acc <= 10 ? "OK" : "Poor"; }
void startGpsTest(int mode, int site) { gtMode = mode; gtSite = site; gtDone = false; fixReset(); screen = GPS_TEST; sel = 0; dirty = true; }
void gpsTestTick() {
  if (screen != GPS_TEST || gtDone) return;
  fixSample();
  uint32_t now = millis();
  if (aStart && now - aStart >= GT_AVG_MS && aN >= GT_MIN) { gtDone = true; gtLat = fixLat(); gtLon = fixLon(); gtAcc = fixAcc(); dirty = true; return; }
  if (now - aEnter > GT_GIVEUP_MS) showMessage("No GPS fix", "Go outside and try again", GPSINFO, 2600);
}
void saveLearnedSpot() {
  if (gtSite < 0 || !gtDone) return;
  double moved = siteHasPos(gtSite) ? distM(siteLat(gtSite), siteLon(gtSite), gtLat, gtLon) : -1;
  learned[gtSite] = {true, gtLat, gtLon};
  bool ok = appendLine("/parks/spots.csv", csvq(SITES[gtSite].name) + "," + String(gtLat, 6) + "," + String(gtLon, 6));   // the newest line wins
  showMessage(ok ? "Park spot saved" : "Not saved: check SD card", String(SITES[gtSite].name) + (moved >= 0 ? ", moved " + fmtDist(moved) : String("")), GPSINFO, 3000);
}

// Nearby assets (loaded from assets.csv)
struct AssetRow { String type; String label; String cond; String park; double lat; double lon; double d; int ti; };
const int ASSET_MAX = 300;
AssetRow* assets = nullptr; int assetN = 0; int assetTotal = 0;
void loadAssets() {
  if (!assets) assets = new AssetRow[ASSET_MAX];
  assetN = 0; assetTotal = 0; if (!sdOk) return;
  File f = SD.open(ASSETS_FILE); if (!f) return;
  String fl[13]; bool first = true;
  while (f.available()) {
    String line = f.readStringUntil('\n'); if (first) { first = false; continue; }
    if (line.length() < 5) continue;
    for (int k = 0; k < 13; k++) fl[k] = "";
    if (splitCsv(line, fl, 13) < 9) continue;
    assetTotal++;
    if (assetN >= ASSET_MAX) continue;
    AssetRow& a = assets[assetN++];
    a.park = fl[2]; a.type = fl[3]; a.label = fl[5]; a.cond = fl[6];
    if (fl[12] == "depth" && fl[11].length()) { a.type += " " + fl[11] + " in"; a.cond = "Active"; } a.lat = fl[7].toDouble(); a.lon = fl[8].toDouble(); a.d = -1;
    a.ti = fl[12].length() ? typeByCode(fl[12]) : -1; if (a.ti < 0) a.ti = typeByName(fl[3]);
  }
  f.close();
}
void sortAssets() {
  if (!gpsFix()) return;
  double la = gps.location.lat(), lo = gps.location.lng();
  for (int i = 0; i < assetN; i++) assets[i].d = distM(la, lo, assets[i].lat, assets[i].lon);
  for (int i = 1; i < assetN; i++) { AssetRow a = assets[i]; int j = i - 1; while (j >= 0 && assets[j].d > a.d) { assets[j + 1] = assets[j]; j--; } assets[j + 1] = a; }
}


// ---------- Recent entries (view and delete) ----------
struct Entry { uint8_t file; uint16_t line; long key; String site; String when; String what; };
static const char* ENTRY_FILES[] = {"/parks/checkins.csv", "/parks/issues.csv", "/parks/checks.csv", "/parks/assets.csv"};
static const char* ENTRY_TAGS[] = {"Visit", "Issue", "Check", "Asset"};
static const int ENTRY_FILE_N = 4;
const int ENTRY_MAX = 60;
Entry entries[ENTRY_MAX]; int entryN = 0; int delPick = -1;
int clockMinutes(const String& c) { // "9:05 AM" -> minutes
  int colon = c.indexOf(':'); if (colon < 0) return 0;
  int h = c.substring(0, colon).toInt() % 12, m = c.substring(colon + 1, colon + 3).toInt();
  if (c.indexOf("PM") >= 0) h += 12; return h * 60 + m;
}
void loadEntries() {
  entryN = 0; if (!sdOk) return;
  for (int fi = 0; fi < ENTRY_FILE_N; fi++) {
    File f = SD.open(ENTRY_FILES[fi]); if (!f) continue;
    String fl[12]; int ln = 0;
    while (f.available()) {
      String line = f.readStringUntil('\n'); ln++; if (ln == 1) continue;
      if (line.length() < 3 || splitCsv(line, fl, 12) < 4) continue;
      String iso = isoFromUs(fl[0]);
      long key = (iso.length() == 10 ? daysFromIso(iso.c_str()) : 0) * 1440L + clockMinutes(fl[1]);
      Entry e; e.file = fi; e.line = ln; e.key = key; e.site = fl[2];
      e.when = (fl[0].lastIndexOf('/') > 0 ? fl[0].substring(0, fl[0].lastIndexOf('/')) : fl[0]) + " " + fl[1];
      e.what = fi == 0 ? (fl[4].length() ? fl[4] + " min" : String("")) : fi == 3 ? fl[3] + (fl[5].length() ? " " + fl[5] : String("")) : fl[3];
      if (fi == 3 && fl[2].length() == 0) e.site = fl[3];   // asset with no park: show its type instead
      if (entryN < ENTRY_MAX) entries[entryN++] = e;
      else { int o = 0; for (int i = 1; i < entryN; i++) if (entries[i].key < entries[o].key) o = i; if (entries[o].key <= key) entries[o] = e; }
    }
    f.close();
  }
  for (int i = 1; i < entryN; i++) { Entry e = entries[i]; int j = i - 1; while (j >= 0 && entries[j].key < e.key) { entries[j + 1] = entries[j]; j--; } entries[j + 1] = e; }
}
bool deleteLine(const char* path, int lineNo) {
  if (!sdOk) return false;
  File in = SD.open(path); if (!in) return false;
  const char* tmp = "/parks/tmp.csv"; SD.remove(tmp);
  File out = SD.open(tmp, FILE_WRITE); if (!out) { in.close(); return false; }
  int ln = 0; bool removed = false;
  while (in.available()) {
    String line = in.readStringUntil('\n'); ln++;
    if (ln == lineNo) { removed = true; continue; }
    line.replace("\r", "");
    if (!in.available() && line.length() == 0) break;
    out.println(line);
  }
  in.close(); out.close();
  if (!removed) { SD.remove(tmp); return false; }
  SD.remove(path); bool ok = SD.rename(tmp, path);
  Serial.printf("ParkCheck: deleted line %d of %s: %s\n", lineNo, path, ok ? "ok" : "rename failed");
  return ok;
}

// ---------- Touchscreen (GT911) ----------
#define BOARD_TOUCH_INT 16
uint8_t touchAddr = 0;
int touchRawX = -1, touchRawY = -1, touchX = -1, touchY = -1;
bool gtRead(uint16_t reg, uint8_t* buf, uint8_t n) {
  Wire.beginTransmission(touchAddr); Wire.write(reg >> 8); Wire.write(reg & 0xFF);
  if (Wire.endTransmission() != 0) return false;
  if (Wire.requestFrom(touchAddr, n) != n) return false;
  for (int i = 0; i < n; i++) buf[i] = Wire.read(); return true;
}
void gtWrite(uint16_t reg, uint8_t v) { Wire.beginTransmission(touchAddr); Wire.write(reg >> 8); Wire.write(reg & 0xFF); Wire.write(v); Wire.endTransmission(); }
void touchBegin() {
  pinMode(BOARD_TOUCH_INT, INPUT);
  const uint8_t addrs[] = {0x5D, 0x14};
  for (int a = 0; a < 2 && !touchAddr; a++) {
    touchAddr = addrs[a]; uint8_t id[3];
    if (!(gtRead(0x8140, id, 3) && id[0] == '9')) touchAddr = 0;
  }
  Serial.printf("ParkCheck: touch %s (0x%02X)\n", touchAddr ? "found" : "NOT found", touchAddr);
}
enum Gesture { G_NONE, G_TAP, G_SWIPE };
int gX = 0, gY = 0, gDy = 0;
Gesture pollTouch() {
  static uint32_t last = 0; static bool down = false; static int sx = 0, sy = 0, lx = 0, ly = 0;
  if (!touchAddr || millis() - last < 20) return G_NONE; last = millis();
  uint8_t st; if (!gtRead(0x814E, &st, 1)) return G_NONE;
  if (!(st & 0x80)) return G_NONE;
  int n = st & 0x0F; Gesture g = G_NONE;
  if (n > 0) {
    uint8_t b[4];
    if (gtRead(0x8150, b, 4)) {
      touchRawX = b[0] | (b[1] << 8); touchRawY = b[2] | (b[3] << 8);
      int x = touchRawY, y = 240 - touchRawX;               // T-Deck: swap X/Y, mirror Y
      x = constrain(x, 0, 319); y = constrain(y, 0, 239);
      if (!down) { sx = x; sy = y; } lx = x; ly = y; down = true;
    }
  } else if (down) {
    down = false; touchX = lx; touchY = ly;
    int dy = ly - sy, dx = lx - sx;
    if (abs(dy) > 25 && abs(dy) > abs(dx)) { gDy = dy; g = G_SWIPE; }
    else { gX = sx; gY = sy; g = G_TAP; }
    Serial.printf("ParkCheck: touch %s at %d,%d (raw %d,%d)\n", g == G_TAP ? "tap" : "swipe", lx, ly, touchRawX, touchRawY);
  }
  gtWrite(0x814E, 0);
  return g;
}

// ---------- Lists ----------
void buildList() {
  listN = 0; String f = filter; f.toLowerCase();
  for (int i = 0; i < SITE_COUNT; i++) {
    if (f.length()) { String n = SITES[i].name; n.toLowerCase(); if (n.indexOf(f) < 0) continue; }
    listIdx[listN++] = i;
  }
  for (int a = 1; a < listN; a++) {            // insertion sort
    int v = listIdx[a], b = a - 1;
    while (b >= 0) {
      int u = listIdx[b]; bool swap;
      if (listNearest && gpsFix()) { double du = siteDist(u), dv = siteDist(v); if (du < 0) du = 1e12; if (dv < 0) dv = 1e12; swap = dv < du; }
      else if (listNearest) { int ou = lastVisitDays[u] < 0 ? 99999 : lastVisitDays[u], ov = lastVisitDays[v] < 0 ? 99999 : lastVisitDays[v]; swap = ov > ou || (ov == ou && SITES[v].route < SITES[u].route); }
      else swap = strcasecmp(SITES[v].name, SITES[u].name) < 0;
      if (!swap) break; listIdx[b + 1] = u; b--;
    }
    listIdx[b + 1] = v;
  }
  if (sel >= listN) sel = listN ? listN - 1 : 0;
}

// ---------- Drawing ----------
int batteryPct() {
  uint32_t mv = analogReadMilliVolts(BOARD_BAT_ADC) * 2;
  int p = (int)((mv - 3300) * 100 / 900); if (mv < 3300) p = 0; if (p > 100) p = 100; return p;
}
uint16_t visitColor(int d) { return d < 0 ? C_MUT : d < 7 ? C_GRN : d < OVERDUE_DAYS ? C_YEL : C_RED; }
String visitLabel(int d) { return d < 0 ? "never" : d == 0 ? "today" : String(d) + "d"; }

void header(const String& title) {
  spr.fillSprite(C_BG);
  spr.fillRect(0, 0, 320, 22, C_CARD);
  spr.setTextFont(2); spr.setTextColor(C_INK, C_CARD); spr.setTextDatum(ML_DATUM);
  char clk[12] = "--:--"; if (haveTime()) fmtClock(time(nullptr), clk);
  if (screen != HOME) { spr.setTextColor(C_GRN, C_CARD); spr.drawString("<", 4, 11); spr.setTextColor(C_INK, C_CARD); }
  spr.drawString(clk, screen != HOME ? 16 : 6, 11);
  spr.setTextDatum(MR_DATUM);
  String g = gpsFix() ? String("GPS ") + gps.satellites.value() : String("GPS ...");
  spr.setTextColor(gpsFix() ? C_GRN : C_MUT, C_CARD); spr.drawString(g + "  " + batteryPct() + "%", 314, 11);
  spr.setTextColor(C_INK, C_CARD); spr.setTextDatum(MC_DATUM); spr.drawString(title, 160, 11);
  if (!sdOk) { spr.fillRect(0, 22, 320, 16, C_RED); spr.setTextColor(C_INK, C_RED); spr.drawString("No SD card: nothing will be saved", 160, 30); }
}
void footer(const String& hint) { spr.setTextFont(1); spr.setTextColor(C_MUT, C_BG); spr.setTextDatum(BC_DATUM); spr.drawString(hint, 160, 238); }

// ---------- Big-text layout (Font 4 everywhere; Font 1 for hints) ----------
const int ROW = 32;          // list row pitch
const int MENU = 34;         // menu/button pitch (box is MENU - 3 tall)
const int BOTTOM = 228;      // lowest pixel for content; the hint line sits below it
int top0() { return sdOk ? 25 : 41; }   // first content line under the status bar (and the red "No SD card" bar)
int listY0 = 25, listRows = 6;          // set by list screens, used by taps and swipes
int menuY0 = 25, menuFirst = 0, menuVis = 6;
// Draw text in Font 4. If it's too wide: cut it short with "." (or, with shrink, drop to Font 2 first)
void fit(String t, int x, int y, int maxW, bool shrink = false) {
  spr.setTextFont(4);
  if (spr.textWidth(t) > maxW) {
    if (shrink) spr.setTextFont(2);
    while (t.length() > 1 && spr.textWidth(t) > maxW) t = t.substring(0, t.length() - 2) + ".";
  }
  spr.drawString(t, x, y);
}
// Common short forms, used only when a name won't fit on one row
static const char* SHORT_FORMS[][2] = {{" Street", " St"}, {" Parkway", " Pkwy"}, {"Amphitheater", "Amph"}, {"Conservatory", "Consv"},
  {" Passageway", " Psgwy"}, {" Sports", " Spts"}, {" Sport", " Spt"}, {" Field", " Fld"}, {" Garden", " Gdn"}, {" Plaza", " Plz"},
  {" Prairie", " Pr"}, {" Meadows", " Mdws"}, {" Meadow", " Mdw"}, {" Pavilion", " Pav"}, {" Parklet", " Pklet"}, {" Park", " Pk"},
  {"Cottonwood", "Cottonwd"}, {" Clearing", " Clrg"}, {" Gallery", " Gall"}, {" Basin", " Bsn"}, {" Place", " Pl"}, {" Lane", " Ln"},
  {" Drive", " Dr"}, {" Jumper", " Jmpr"}, {" Stream", " Strm"}, {" West", " W"}, {" East", " E"}, {"Founders'", "Fndrs'"}, {" Spokes", " Spks"}};
String shorten(String t, int maxW) {
  spr.setTextFont(4);
  for (auto& f : SHORT_FORMS) { if (spr.textWidth(t) <= maxW) break; t.replace(f[0], f[1]); }
  return t;
}
// A list row: name on the left, short info (distance, time) on the right, both Font 4 when they fit.
// If not: shorten the name, then make the right-hand info smaller, and only then cut the name.
void rowText(const String& name, const String& right, int x, int yMid, uint16_t fg, uint16_t fgRight, uint16_t bg) {
  spr.setTextFont(4); int rw = right.length() ? spr.textWidth(right) + 8 : 0;
  int room = 310 - x - rw;
  String t = name; bool small = false;
  if (spr.textWidth(t) > room) { t = shorten(name, room); spr.setTextFont(4); }
  if (spr.textWidth(t) > room && right.length()) {
    spr.setTextFont(2); rw = spr.textWidth(right) + 8; small = true; room = 310 - x - rw;
    t = shorten(name, room); spr.setTextFont(4);
  }
  if (right.length()) {
    spr.setTextFont(small ? 2 : 4); spr.setTextDatum(MR_DATUM); spr.setTextColor(fgRight, bg); spr.drawString(right, 310, yMid);
  }
  spr.setTextDatum(ML_DATUM); spr.setTextColor(fg, bg); fit(t, x, yMid, room);
}
// Font 4 centred, wrapped onto up to 2 lines at a space; returns the y after the last line
int wrap2(const String& t, int y) {
  spr.setTextFont(4); spr.setTextDatum(MC_DATUM);
  if (spr.textWidth(t) <= 304) { spr.drawString(t, 160, y); return y + 28; }
  int cut = -1;
  for (int k = t.length() - 1; k > 0; k--) if (t[k] == ' ' && spr.textWidth(t.substring(0, k)) <= 304) { cut = k; break; }
  if (cut < 0) { fit(t, 160, y, 304, true); return y + 28; }
  spr.drawString(t.substring(0, cut), 160, y);
  fit(t.substring(cut + 1), 160, y + 28, 304);
  return y + 56;
}
void menuItems(const char* const* items, int n, int y0) {
  menuY0 = y0; menuVis = max(1, (BOTTOM - y0 + 3) / MENU);
  menuFirst = sel >= menuVis ? sel - menuVis + 1 : 0;
  spr.setTextDatum(ML_DATUM);
  for (int r = 0; r < menuVis && menuFirst + r < n; r++) {
    int i = menuFirst + r, y = y0 + r * MENU; bool s = i == sel;
    spr.fillRoundRect(8, y, 304, MENU - 3, 6, s ? C_SEL : C_CARD);
    spr.setTextColor(C_INK, s ? C_SEL : C_CARD); fit(items[i], 18, y + (MENU - 3) / 2, 286);
  }
  if (n > menuVis) { spr.setTextFont(1); spr.setTextDatum(TR_DATUM); spr.setTextColor(C_MUT, C_BG); spr.drawString(String(sel + 1) + "/" + n, 314, BOTTOM - 8); }
}
// Start a scrolling list: works out how many rows fit and keeps the selection visible
void listStart(int y0) {
  listY0 = y0; listRows = max(1, (BOTTOM - y0 + 2) / ROW);
  if (sel < top) top = sel; if (sel >= top + listRows) top = sel - listRows + 1;
}

static const char* HOME_LABELS[] = {"Check in", "All sites", "Assets", "Recent", "Download", "GPS"};   // GPS = status + calibration
static const int HOME_N = 6;
static const char* HOME_ACTIVE_LABELS[] = {"This visit", "Assets", "Recent", "Download", "GPS"};
static const int HOME_ACTIVE_N = 5;
static const char* ONSITE_ITEMS[] = {"Report issue", "Safety check", "Write a note", "Check out"};
static const int ONSITE_N = 4;
static const char* GPS_ITEMS[] = {"Accuracy test (30 s)", "Fix this park's spot", "Restart GPS", "Full GPS reset"};
static const int GPS_N = 4;
int homePitch() { return (BOTTOM + 4 - top0()) / 3; }

void draw() {
  dirty = false;
  switch (screen) {
    case HOME: {
      header("Park Check");
      double d; int ns = nearestSite(&d);
      const char* const* labels = cur.active ? HOME_ACTIVE_LABELS : HOME_LABELS;
      int n = cur.active ? HOME_ACTIVE_N : HOME_N, pitch = homePitch(), y0 = top0();
      for (int i = 0; i < n; i++) {
        int x = 6 + (i % 2) * 156, y = y0 + (i / 2) * pitch, h = pitch - 4; bool s = i == sel;
        uint16_t bg = s ? C_SEL : C_CARD;
        spr.fillRoundRect(x, y, 152, h, 8, bg);
        spr.setTextDatum(TL_DATUM); spr.setTextColor(C_INK, bg); fit(labels[i], x + 10, y + 8, 136);
        // the small hint under each label
        String h1 = "", h2 = "";
        int choice = cur.active ? (i == 0 ? 10 : i + 1) : i;
        if (choice == 10) { h1 = SITES[cur.site].name; h2 = String("Since ") + cur.arrived; }
        else if (choice == 0) {
          if (ns >= 0) { h1 = "Nearest first"; h2 = String(SITES[ns].name) + " " + fmtDist(d); }
          else h1 = gpsFix() ? "No known site nearby" : "Waiting for GPS";
        }
        else if (choice == 1) { h1 = "A to Z list"; h2 = "Type to search"; }
        else if (choice == 2) { h1 = "Map an asset"; h2 = "Nearby assets"; }
        else if (choice == 3) { h1 = "Saved entries"; h2 = "Tap one to delete"; }
        else if (choice == 4) { h1 = "Get the files"; h2 = "over Wi-Fi"; }
        else if (choice == 5) { h1 = gpsFix() ? String(gps.satellites.value()) + " satellites, fix OK" : String("No fix yet"); h2 = "Test, calibrate, restart"; }
        spr.setTextFont(1); spr.setTextColor(s ? C_INK : C_MUT, bg);
        if (h1.length() > 24) h1 = h1.substring(0, 23) + ".";
        if (h2.length() > 24) h2 = h2.substring(0, 23) + ".";
        spr.drawString(h1, x + 10, y + h - 22); spr.drawString(h2, x + 10, y + h - 12);
      }
      break; }
    case LIST: {
      header(listNearest ? (gpsFix() ? "Nearest first" : "Most overdue first") : "A to Z");
      int y0 = top0();
      if (filter.length()) {
        spr.setTextDatum(TL_DATUM); spr.setTextColor(C_YEL, C_BG); fit(String("Search: ") + filter, 10, y0, 300); y0 += 30;
      }
      listStart(y0);
      for (int r = 0; r < listRows && top + r < listN; r++) {
        int i = listIdx[top + r], y = listY0 + r * ROW; bool s = top + r == sel; uint16_t bg = s ? C_SEL : C_BG;
        spr.fillRect(6, y, 308, ROW - 2, bg);
        spr.fillCircle(15, y + 15, 5, visitColor(lastVisitDays[i]));
        double dd = siteDist(i); String right = dd >= 0 ? fmtDist(dd) : visitLabel(lastVisitDays[i]);
        rowText(SITES[i].name, right, 26, y + 15, C_INK, s ? C_INK : C_MUT, bg);
      }
      if (!listN) { spr.setTextDatum(MC_DATUM); spr.setTextColor(C_MUT, C_BG); fit("No matches", 160, 120, 300); }
      footer(filter.length() ? "Tap a site to check in   Backspace: clear search" : "Tap a site to check in   Type to search   Swipe to scroll");
      break; }
    case CONFIRM_IN: case CONFIRM_OUT: {
      bool in = screen == CONFIRM_IN; int s = in ? pendingSite : cur.site;
      header(in ? "Check in?" : "Check out?");
      spr.setTextColor(C_INK, C_BG);
      int y = wrap2(SITES[s].name, top0() + 26);
      spr.setTextColor(C_MUT, C_BG); spr.setTextDatum(MC_DATUM);
      fit(String(SITES[s].type) + (SITES[s].playground ? ", playground" : ""), 160, y, 304);
      double dd = siteDist(s); if (dd >= 0) fit(fmtDist(dd) + " away", 160, y + 28, 304);
      spr.fillRoundRect(30, 164, 260, 40, 8, in ? C_GRN : C_ORG);
      spr.setTextDatum(MC_DATUM); spr.setTextColor(in ? C_INK : TFT_BLACK, in ? C_GRN : C_ORG); fit(in ? "Check in" : "Check out", 160, 184, 250);
      footer("Press or tap the button   Backspace: not now");
      break; }
    case ONSITE: {
      header("On site");
      int y = top0();
      spr.setTextDatum(TL_DATUM); spr.setTextColor(C_GRN, C_BG); fit(shorten(SITES[cur.site].name, 300), 10, y, 300);
      spr.setTextColor(C_MUT, C_BG); fit(String("Since ") + cur.arrived + (cur.note.length() ? ", note saved" : ""), 10, y + 28, 300);
      menuItems(ONSITE_ITEMS, ONSITE_N, y + 58);
      footer("Backspace: home screen");
      break; }
    case ISSUE_PICK: {
      header("What's the issue?");
      menuItems(ISSUES, ISSUE_N, top0());
      footer("Press to choose   Backspace: cancel");
      break; }
    case TEXT: {
      header(textTitle);
      spr.fillRoundRect(8, top0() + 4, 304, 150, 8, C_CARD);
      spr.setTextFont(4); spr.setTextColor(C_INK, C_CARD); spr.setTextDatum(TL_DATUM);
      // wrap by width so Font 4 fits the box; show the last lines if it gets long
      String t = textBuf + "_"; String lines[12]; int nl = 0, start = 0;
      while (start < (int)t.length() && nl < 12) {
        int end = start + 1;
        while (end < (int)t.length() && spr.textWidth(t.substring(start, end + 1)) <= 284) end++;
        if (end < (int)t.length()) { int sp = t.lastIndexOf(' ', end); if (sp > start) end = sp + 1; }
        lines[nl++] = t.substring(start, end); start = end;
      }
      int first = max(0, nl - 5), y = top0() + 12;
      for (int k = first; k < nl; k++) { spr.drawString(lines[k], 18, y); y += 28; }
      spr.fillRoundRect(100, 186, 120, 36, 8, C_GRN); spr.setTextDatum(MC_DATUM); spr.setTextColor(C_INK, C_GRN); fit("Save", 160, 204, 110);
      footer("Type   Enter or press: save   Backspace on empty: back");
      break; }
    case SAFETY: {
      header("Safety check");
      int y0 = top0(), pitch = min(MENU, (BOTTOM - y0 + 3) / (CHECK_N + 1));
      for (int i = 0; i < CHECK_N; i++) {
        int y = y0 + i * pitch; bool s = i == checkPos; uint16_t bg = s ? C_SEL : C_CARD;
        spr.fillRoundRect(8, y, 304, pitch - 3, 6, bg);
        const char* a = checkAns[i] == 1 ? "Pass" : checkAns[i] == 2 ? "Fail" : "-";
        uint16_t ac = checkAns[i] == 1 ? 0x07E0 : checkAns[i] == 2 ? C_RED : C_MUT;
        spr.setTextFont(4); spr.setTextDatum(MR_DATUM); spr.setTextColor(s && checkAns[i] != 2 ? C_INK : ac, bg); spr.drawString(a, 302, y + (pitch - 3) / 2);
        spr.setTextDatum(ML_DATUM); spr.setTextColor(C_INK, bg); fit(CHECKS[i], 18, y + (pitch - 3) / 2, 220);
      }
      bool done = true; for (int i = 0; i < CHECK_N; i++) if (!checkAns[i]) done = false;
      int y = y0 + CHECK_N * pitch; bool s = checkPos == CHECK_N;
      spr.fillRoundRect(8, y, 304, pitch - 3, 6, s ? C_GRN : C_CARD);
      spr.setTextDatum(MC_DATUM); spr.setTextColor(done ? C_INK : C_MUT, s ? C_GRN : C_CARD);
      fit(done ? String("Save safety check") : String("Answer all ") + CHECK_N + " first", 160, y + (pitch - 3) / 2, 290);
      footer("P = pass   F = fail   (or roll right / left)");
      break; }
    case TODAY: {
      header(cur.active ? "Recent (on site)" : "Recent entries");
      listStart(top0());
      for (int r = 0; r < listRows && top + r < entryN; r++) {
        Entry& e = entries[top + r]; int y = listY0 + r * ROW; bool s = top + r == sel; uint16_t bg = s ? C_SEL : C_BG;
        spr.fillRect(6, y, 308, ROW - 2, bg);
        uint16_t tc = e.file == 0 ? C_GRN : e.file == 1 ? C_ORG : e.file == 2 ? C_YEL : C_BLU;
        spr.fillRoundRect(8, y + 3, 22, ROW - 8, 4, tc);
        spr.setTextFont(2); spr.setTextDatum(MC_DATUM); spr.setTextColor(TFT_BLACK, tc); spr.drawString(String(ENTRY_TAGS[e.file][0]), 19, y + 15);
        rowText(e.site, e.when, 38, y + 15, C_INK, s ? C_INK : C_MUT, bg);
      }
      if (!entryN) { spr.setTextDatum(MC_DATUM); spr.setTextColor(C_MUT, C_BG); fit(sdOk ? "No saved entries yet" : "No SD card", 160, 120, 300); }
      footer("V visit  I issue  C check  A asset   Tap to delete");
      break; }
    case CONFIRM_DEL: {
      header("Delete this entry?");
      if (delPick >= 0 && delPick < entryN) {
        Entry& e = entries[delPick];
        spr.setTextDatum(MC_DATUM); spr.setTextColor(C_MUT, C_BG); fit(ENTRY_TAGS[e.file], 160, top0() + 14, 300);
        spr.setTextColor(C_INK, C_BG); int y = wrap2(e.site, top0() + 44);
        spr.setTextDatum(MC_DATUM); spr.setTextColor(C_MUT, C_BG); fit(e.when + (e.what.length() ? "  " + e.what : String("")), 160, y, 304);
        if (y < 140) fit("Can't be undone", 160, y + 28, 304);
      }
      spr.fillRoundRect(30, 164, 260, 40, 8, C_RED);
      spr.setTextDatum(MC_DATUM); spr.setTextColor(C_INK, C_RED); fit("Delete", 160, 184, 250);
      footer("Press or tap Delete   Backspace or <: keep it");
      break; }
    case WIFI: {
      header("Download files");
      spr.setTextDatum(TL_DATUM); spr.setTextColor(C_INK, C_BG);
      int y = top0() + 4;
      String w = wifiInfo + "\n"; int a = 0, n = 0;
      while (n < 7) { int b = w.indexOf('\n', a); if (b < 0) break; fit(w.substring(a, b), 10, y, 304, true); y += 28; a = b + 1; n++; }
      footer("Backspace: turn Wi-Fi off");
      break; }
    case GPSINFO: {
      header("GPS");
      int y = top0();
      float acc = gps.hdop.isValid() ? max(2.0, gps.hdop.hdop() * 2.5) : -1;
      spr.setTextDatum(TL_DATUM);
      spr.setTextColor(gpsFix() ? C_GRN : C_YEL, C_BG);
      fit(gpsFix() ? String("Fix OK, ") + gps.satellites.value() + " satellites" : String("No fix (") + gps.satellites.value() + " sats)", 10, y, 304, true);
      spr.setTextColor(C_INK, C_BG);
      fit(gpsFix() && acc > 0 ? String("Accuracy about ") + String(acc, acc < 10 ? 1 : 0) + " m" : String("Go outside, wait 1-2 min"), 10, y + 28, 304, true);
      menuItems(GPS_ITEMS, GPS_N, y + 60);
      if (gpsFix()) footer(String("Lat ") + String(gps.location.lat(), 6) + "  Lon " + String(gps.location.lng(), 6) + "  (type into Google Maps)");
      else footer("Backspace: home screen");
      break; }
    case GPS_TEST: {
      bool relearn = gtMode == 1;
      header(relearn ? "Fix park spot" : "Accuracy test");
      int y0 = top0();
      spr.setTextDatum(MC_DATUM);
      if (relearn) { spr.setTextColor(C_INK, C_BG); fit(shorten(SITES[gtSite].name, 304), 160, y0 + 16, 304); }
      if (!gtDone) {
        int yy = y0 + (relearn ? 50 : 24);
        if (!aN) {
          spr.setTextColor(C_YEL, C_BG); fit(gpsFix() ? "Getting readings..." : "Waiting for GPS", 160, yy, 304, true);
          spr.setTextColor(C_MUT, C_BG); fit(String("Gives up in ") + (int)((GT_GIVEUP_MS - min((uint32_t)GT_GIVEUP_MS, (uint32_t)(millis() - aEnter))) / 1000) + " s", 160, yy + 30, 304);
        } else {
          uint32_t el = millis() - aStart; int left = el >= GT_AVG_MS ? 0 : (int)((GT_AVG_MS - el + 999) / 1000);
          spr.setTextColor(C_GRN, C_BG); fit(relearn ? "Stand in the middle of the park" : "Hold still outside", 160, yy, 304, true);
          spr.setTextColor(C_INK, C_BG); fit(String(aN) + " readings, " + left + " s left", 160, yy + 30, 304, true);
          fit(String("About ") + String(fixAcc(), 1) + " m so far", 160, yy + 60, 304, true);
          int w = (int)(260.0 * min(el, GT_AVG_MS) / GT_AVG_MS);
          spr.drawRoundRect(30, yy + 84, 260, 14, 5, C_MUT); spr.fillRoundRect(30, yy + 84, max(10, w), 14, 5, C_GRN);
        }
        footer("Backspace or <: cancel");
      } else {
        const char* g = gtGrade(gtAcc);
        int yy = y0 + (relearn ? 46 : 18);
        spr.setTextColor(gtAcc <= 5 ? C_GRN : gtAcc <= 10 ? C_YEL : C_RED, C_BG);
        fit(String(g) + ": about " + String(gtAcc, 1) + " m", 160, yy, 304, true);
        spr.setTextColor(C_INK, C_BG);
        fit(String("Lat ") + String(gtLat, 6), 160, yy + 30, 304); fit(String("Lon ") + String(gtLon, 6), 160, yy + 58, 304);
        spr.setTextColor(C_MUT, C_BG);
        if (relearn) {
          double moved = siteHasPos(gtSite) ? distM(siteLat(gtSite), siteLon(gtSite), gtLat, gtLon) : -1;
          fit(moved >= 0 ? String("Old spot is ") + fmtDist(moved) + " away" : String("No spot saved yet"), 160, yy + 88, 304, true);
          uint16_t bc = gtAcc <= 10 ? C_GRN : C_ORG;
          spr.fillRoundRect(30, 186, 260, 36, 8, bc); spr.setTextColor(gtAcc <= 10 ? C_INK : TFT_BLACK, bc); fit("Save this spot", 160, 204, 250);
          footer(gtAcc <= 10 ? "Press or tap to save   Backspace: don't save" : "Accuracy is poor: move somewhere open and try again");
        } else {
          int ns = -1; double best = 1e12;
          for (int k = 0; k < SITE_COUNT; k++) if (siteHasPos(k)) { double dd = distM(siteLat(k), siteLon(k), gtLat, gtLon); if (dd < best) { best = dd; ns = k; } }
          if (ns >= 0) fit(shorten(SITES[ns].name, 200) + ": " + fmtDist(best) + (learned[ns].has ? "" : " (rough spot)"), 160, yy + 88, 304, true);
          footer("Check Lat/Lon on your phone's map   Press: done");
        }
      }
      break; }
    case ASSET_MENU: {
      header("Assets");
      int y = top0();
      spr.setTextDatum(TL_DATUM); spr.setTextColor(C_MUT, C_BG); fit(String("Mapped so far: ") + assetTotal, 10, y, 300);
      menuItems(ASSET_MENU_ITEMS, ASSET_MENU_N, y + 32);
      spr.setTextDatum(TL_DATUM); spr.setTextColor(C_MUT, C_BG);
      fit("Stand next to the asset", 10, y + 32 + 2 * MENU + 8, 300, true);
      footer("Saved to /parks/assets.csv   Backspace: home screen");
      break; }
    case ASSET_CAT: {
      header("Which map layer?");
      int y0 = top0(), pitch = min(MENU, (BOTTOM - y0 + 3) / PU_LAYER_N);
      for (int i = 0; i < PU_LAYER_N; i++) {
        int y = y0 + i * pitch; bool s = i == sel; uint16_t bg = s ? C_SEL : C_CARD;
        spr.fillRoundRect(8, y, 304, pitch - 3, 6, bg);
        drawIcon(PU_LAYERS[i].icS, PU_ICON_S, 16, y + (pitch - 3 - PU_ICON_S) / 2);
        int n = 0; for (int k = 0; k < PU_TYPE_N; k++) if (PU_TYPES[k].layer == i) n++;
        spr.setTextFont(4); spr.setTextDatum(MR_DATUM); spr.setTextColor(s ? C_INK : C_MUT, bg); spr.drawString(String(n), 302, y + (pitch - 3) / 2);
        spr.setTextDatum(ML_DATUM); spr.setTextColor(C_INK, bg); fit(PU_LAYERS[i].name, 46, y + (pitch - 3) / 2, 220);
      }
      footer("Number = how many types   Backspace: back");
      break; }
    case ASSET_TYPE: {
      header(PU_LAYERS[aCat].name);
      listStart(top0());
      for (int r = 0; r < listRows && top + r < ltypeN; r++) {
        const PuType& t = PU_TYPES[ltypes[top + r]]; int y = listY0 + r * ROW; bool s = top + r == sel; uint16_t bg = s ? C_SEL : C_BG;
        spr.fillRect(6, y, 308, ROW - 2, bg);
        drawIcon(t.icS, PU_ICON_S, 10, y + (ROW - 2 - PU_ICON_S) / 2);
        spr.setTextDatum(ML_DATUM); spr.setTextColor(C_INK, bg); fit(t.name, 38, y + 15, 272);
      }
      footer(String("Pick the type (") + (sel + 1) + " of " + ltypeN + ")   Swipe to scroll   Backspace: back");
      break; }
    case ASSET_COND: {
      header(String(PU_TYPES[aType].name) + ": condition");
      menuItems(PU_LAYERS[aCat].cond, COND_N, top0());
      footer("Press to choose   Backspace: back");
      break; }
    case ASSET_FIX: {
      header("Mapping asset");
      int y0 = top0();
      drawIcon(PU_TYPES[aType].icB, PU_ICON_B, 10, y0 + 2);
      spr.setTextDatum(ML_DATUM); spr.setTextColor(C_INK, C_BG); fit(PU_TYPES[aType].name, 62, y0 + 24, 250, true);
      spr.setTextColor(C_MUT, C_BG); spr.setTextDatum(MC_DATUM);
      fit((aLabel.length() ? aLabel + ", " : String("")) + condText(), 160, y0 + 62, 304, true);
      if (!aN) {
        spr.setTextColor(C_YEL, C_BG);
        fit(gpsFix() ? "Getting readings..." : "Waiting for GPS", 160, y0 + 100, 304, true);
        spr.setTextColor(C_MUT, C_BG);
        fit(String("Gives up in ") + (int)((FIX_GIVEUP_MS - min((uint32_t)FIX_GIVEUP_MS, (uint32_t)(millis() - aEnter))) / 1000) + " s", 160, y0 + 130, 304);
      } else {
        uint32_t el = millis() - aStart; int left = el >= FIX_AVG_MS ? 0 : (int)((FIX_AVG_MS - el + 999) / 1000);
        spr.setTextColor(C_GRN, C_BG); fit("Hold still", 160, y0 + 94, 304);
        spr.setTextColor(C_INK, C_BG);
        fit(String(aN) + " readings, " + left + " s left", 160, y0 + 122, 304, true);
        fit(String("About ") + String(fixAcc(), 1) + " m", 160, y0 + 150, 304);
        int w = (int)(260.0 * min(el, FIX_AVG_MS) / FIX_AVG_MS);
        spr.drawRoundRect(30, y0 + 172, 260, 14, 5, C_MUT); spr.fillRoundRect(30, y0 + 172, max(10, w), 14, 5, C_GRN);
      }
      footer("Stand right next to it   Backspace or <: cancel");
      break; }
    case ASSETS_NEAR: {
      header(gpsFix() ? "Nearby assets" : "Assets (no GPS yet)");
      listStart(top0());
      for (int r = 0; r < listRows && top + r < assetN; r++) {
        AssetRow& a = assets[top + r]; int y = listY0 + r * ROW; bool s = top + r == sel; uint16_t bg = s ? C_SEL : C_BG;
        spr.fillRect(6, y, 308, ROW - 2, bg);
        drawIcon(PU_TYPES[a.ti].icS, PU_ICON_S, 8, y + (ROW - 2 - PU_ICON_S) / 2);
        { int rk = condRank(a.cond); spr.fillCircle(27, y + 23, 4, rk == 0 ? C_GRN : rk == 1 ? C_YEL : rk == 2 ? C_ORG : C_RED); }
        String dist = a.d >= 0 ? fmtDist(a.d) + " " + compass(gps.location.lat(), gps.location.lng(), a.lat, a.lon) : String("");
        rowText(a.type + (a.label.length() ? " " + a.label : String("")), dist, 36, y + 15, C_INK, s ? C_INK : C_MUT, bg);
      }
      if (!assetN) { spr.setTextDatum(MC_DATUM); spr.setTextColor(C_MUT, C_BG); fit("No assets mapped yet", 160, 120, 300); }
      footer(String(assetTotal) + " mapped" + (assetTotal > assetN ? String(" (showing ") + assetN + ")" : String("")) + "   Tap for details   Swipe to scroll");
      break; }
    case MESSAGE: {
      header("");
      spr.setTextColor(C_GRN, C_BG); int y = wrap2(msgTitle, 92);
      spr.setTextDatum(MC_DATUM); spr.setTextColor(C_INK, C_BG); fit(msgBody, 160, y + 8, 304, true);
      break; }
  }
  spr.pushSprite(0, 0);
}

// ---------- Wi-Fi download page ----------
void sendFile(const char* path, const char* name) {
  if (!sdOk || !SD.exists(path)) { web.send(404, "text/plain", "No file yet"); return; }
  File f = SD.open(path); web.sendHeader("Content-Disposition", String("attachment; filename=\"") + name + "\"");
  web.streamFile(f, "text/csv"); f.close();
}
void startWifi() {
  String ssid = "", pass = "";
  if (sdOk && SD.exists("/parks/wifi.txt")) { File f = SD.open("/parks/wifi.txt"); ssid = f.readStringUntil('\n'); pass = f.readStringUntil('\n'); f.close(); ssid.trim(); pass.trim(); }
  if (ssid.length()) {
    WiFi.mode(WIFI_STA); WiFi.begin(ssid.c_str(), pass.c_str());
    uint32_t t = millis(); while (WiFi.status() != WL_CONNECTED && millis() - t < 12000) delay(200);
  }
  if (WiFi.status() == WL_CONNECTED) {
    wifiInfo = String("Connected to ") + ssid + "\nOn a phone or PC on the same Wi-Fi, open:\nhttp://" + WiFi.localIP().toString() + "\n\nThen download the CSV files.";
    if (!timeOk) { configTzTime(TZ_DENVER, "pool.ntp.org"); }
  } else {
    WiFi.mode(WIFI_AP); WiFi.softAP(AP_NAME, AP_PASS);
    wifiInfo = String("Join Wi-Fi \"") + AP_NAME + "\"\nPassword: " + AP_PASS + "\nThen open http://" + WiFi.softAPIP().toString() + "\n\nTip: put your Wi-Fi name and password on\ntwo lines in /parks/wifi.txt to join it.";
  }
  web.on("/", []() {
    String h = "<!doctype html><meta name=viewport content='width=device-width'><title>Park Check files</title><body style='font:18px system-ui;margin:24px'><h2>Park Check files</h2><p>Download these and send them to Claude, or import them into the tracker sheet.</p><ul>"
               "<li><a href='/checkins.csv'>Check-ins.csv</a><li><a href='/issues.csv'>Issues.csv</a><li><a href='/checks.csv'>Safety checks.csv</a><li><a href='/assets.csv'>Assets.csv</a> (for ParkUniverse)<li><a href='/spots.csv'>Learned spots.csv</a>";
    if (sdOk) for (int n = 1; n < 10; n++) {
      String f = n == 1 ? String("checks-old.csv") : String("checks-old-") + n + ".csv";
      if (SD.exists("/parks/" + f)) h += "<li><a href='/" + f + "'>Safety checks, older layout " + n + ".csv</a>";
    }
    h += "</ul></body>";
    web.send(200, "text/html", h);
  });
  web.on("/checkins.csv", []() { sendFile("/parks/checkins.csv", "Check-ins.csv"); });
  web.on("/issues.csv", []() { sendFile("/parks/issues.csv", "Issues.csv"); });
  web.on("/checks.csv", []() { sendFile("/parks/checks.csv", "Safety checks.csv"); });
  static String oldNames[10];
  for (int n = 1; n < 10; n++) {
    oldNames[n] = n == 1 ? String("checks-old.csv") : String("checks-old-") + n + ".csv";
    web.on(("/" + oldNames[n]).c_str(), [n]() { sendFile(("/parks/" + oldNames[n]).c_str(), oldNames[n].c_str()); });
  }
  web.on("/spots.csv", []() { sendFile("/parks/spots.csv", "Learned spots.csv"); });
  web.on("/assets.csv", []() { sendFile(ASSETS_FILE, "Assets.csv"); });
  web.begin(); wifiOn = true;
}
void stopWifi() { web.stop(); WiFi.disconnect(true); WiFi.mode(WIFI_OFF); wifiOn = false; }

// ---------- GPS ----------
bool gpsBegin(uint32_t baud) {
  SerialGPS.end(); SerialGPS.begin(baud, SERIAL_8N1, BOARD_GPS_RX_PIN, BOARD_GPS_TX_PIN);
  uint32_t t = millis(); uint32_t ok0 = gps.passedChecksum();
  while (millis() - t < 2500) { while (SerialGPS.available()) gps.encode(SerialGPS.read()); if (gps.passedChecksum() > ok0 + 2) return true; delay(5); }
  return false;
}
void gpsSetup() {
  if (!gpsBegin(9600)) { if (!gpsBegin(38400)) gpsBegin(9600); }
}
// Restart the GPS receiver. The T-Deck Plus has shipped with a u-blox or a Quectel L76K chip,
// so send the command in both formats; each chip ignores the other's.
//   full = false: quick restart (keeps what it knows, fix back in seconds)
//   full = true : full reset (forgets satellites and last position; can take minutes outside)
void gpsRestart(bool full) {
  // Quectel / CASIC: $PCAS10,<0 hot | 2 cold>*CS
  String body = String("PCAS10,") + (full ? "2" : "0"); uint8_t cs = 0; for (unsigned i = 0; i < body.length(); i++) cs ^= body[i];
  char tail[6]; sprintf(tail, "*%02X\r\n", cs); SerialGPS.print("$" + body + tail);
  // u-blox UBX-CFG-RST: navBbrMask 0x0000 (hot) or 0xFFFF (cold), resetMode 0x02 (restart GNSS only)
  uint8_t m = full ? 0xFF : 0x00;
  uint8_t pkt[12] = {0xB5, 0x62, 0x06, 0x04, 0x04, 0x00, m, m, 0x02, 0x00, 0, 0};
  uint8_t a = 0, b = 0; for (int i = 2; i < 10; i++) { a += pkt[i]; b += a; } pkt[10] = a; pkt[11] = b;
  SerialGPS.write(pkt, 12); SerialGPS.flush();
  Serial.printf("ParkCheck: GPS %s restart sent\n", full ? "full" : "quick");
}

// ---------- Auto arrive / leave ----------
void autoCheck() {
  if (!gpsFix() || screen == TEXT || screen == SAFETY || screen == ISSUE_PICK || screen == CONFIRM_IN || screen == CONFIRM_OUT || screen == MESSAGE ||
      screen == CONFIRM_DEL || screen == ASSET_CAT || screen == ASSET_TYPE || screen == ASSET_COND || screen == ASSET_FIX || screen == GPS_TEST) return;
  if (!cur.active) {
    double d; int n = nearestSite(&d);
    float r = (n >= 0 && learned[n].has) ? ARRIVE_M_LEARNED : ARRIVE_M_GUESS;
    if (n >= 0 && d <= r && millis() > snoozeUntil[n]) {
      if (nearSite != n) { nearSite = n; nearSince = millis(); }
      else if (millis() - nearSince > ARRIVE_HOLD_MS) { pendingSite = n; screen = CONFIRM_IN; dirty = true; nearSince = millis(); }
    } else nearSite = -1;
  } else if (siteHasPos(cur.site)) {
    double d = siteDist(cur.site);
    if (d > LEAVE_M) { if (!farSince) farSince = millis(); else if (millis() - farSince > LEAVE_HOLD_MS && !autoAsked) { autoAsked = true; screen = CONFIRM_OUT; dirty = true; } }
    else { farSince = 0; autoAsked = false; }
  }
}

// ---------- Input handling ----------
void goHome() { screen = HOME; sel = 0; dirty = true; }
void openAssetMenu() { loadAssets(); screen = ASSET_MENU; sel = 0; dirty = true; }
void startAssetFix() { aLabel = textBuf; fixReset(); screen = ASSET_FIX; dirty = true; }
void openNearby() { loadAssets(); sortAssets(); sel = 0; top = 0; screen = ASSETS_NEAR; dirty = true; }
void openList(bool nearest) { listNearest = nearest; filter = ""; sel = 0; top = 0; buildList(); screen = LIST; dirty = true; }

void handle(Input in) {
  if (in == IN_NONE) return;
  bool back = in == IN_CHAR && lastChar == 0x08;
  dirty = true;
  switch (screen) {
    case HOME: {
      int n = cur.active ? HOME_ACTIVE_N : HOME_N;   // 2 columns of tiles
      if (in == IN_UP) { if (sel >= 2) sel -= 2; }
      else if (in == IN_DOWN) { if (sel + 2 < n) sel += 2; else if (sel % 2 == 1 && sel + 1 < n) sel += 1; }
      else if (in == IN_LEFT) { if (sel % 2 == 1) sel--; }
      else if (in == IN_RIGHT) { if (sel % 2 == 0 && sel + 1 < n) sel++; }
      else if (in == IN_OK) {
        int choice = cur.active ? (sel == 0 ? 10 : sel + 1) : sel;
        if (choice == 10) { screen = ONSITE; sel = 0; }
        else if (choice == 0) openList(true); else if (choice == 1) openList(false);
        else if (choice == 2) openAssetMenu();
        else if (choice == 3) { loadEntries(); sel = 0; top = 0; screen = TODAY; }
        else if (choice == 4) { startWifi(); screen = WIFI; }
        else if (choice == 5) { screen = GPSINFO; sel = 0; }
      }
      break; }
    case LIST:
      if (back && filter.length() == 0) goHome();
      else if (back) { filter.remove(filter.length() - 1); sel = 0; top = 0; buildList(); }
      else if (in == IN_UP && sel > 0) sel--;
      else if (in == IN_DOWN && sel < listN - 1) sel++;
      else if (in == IN_LEFT) goHome();
      else if (in == IN_OK && listN) { if (cur.active) showMessage("Check out first", SITES[cur.site].name, ONSITE); else { pendingSite = listIdx[sel]; screen = CONFIRM_IN; } }
      else if (in == IN_CHAR && lastChar >= 32 && lastChar < 127) { filter += lastChar; sel = 0; top = 0; buildList(); }
      break;
    case CONFIRM_IN:
      if (in == IN_OK) checkIn(pendingSite);
      else if (back || in == IN_LEFT) { if (pendingSite >= 0) snoozeUntil[pendingSite] = millis() + 30UL * 60 * 1000; goHome(); }
      break;
    case CONFIRM_OUT:
      if (in == IN_OK) checkOut();
      else if (back || in == IN_LEFT) { farSince = 0; screen = ONSITE; sel = 0; }
      break;
    case ONSITE:
      if (in == IN_UP) sel = (sel + ONSITE_N - 1) % ONSITE_N; else if (in == IN_DOWN) sel = (sel + 1) % ONSITE_N;
      else if (back || in == IN_LEFT) goHome();
      else if (in == IN_OK) {
        if (sel == 0) { screen = ISSUE_PICK; sel = 0; }
        else if (sel == 1) {
          CHECK_N = strcmp(SITES[cur.site].type, "Pool") == 0 ? CHECK_MAX : CHECK_MAX - 1;
          for (int i = 0; i < CHECK_MAX; i++) checkAns[i] = 0; checkPos = 0; screen = SAFETY;
        }
        else if (sel == 2) { textBuf = cur.note; textTitle = "Note for this visit"; textPurpose = 2; screen = TEXT; }
        else if (sel == 3) screen = CONFIRM_OUT;
      }
      break;
    case ISSUE_PICK:
      if (in == IN_UP) sel = (sel + ISSUE_N - 1) % ISSUE_N; else if (in == IN_DOWN) sel = (sel + 1) % ISSUE_N;
      else if (back || in == IN_LEFT) { screen = ONSITE; sel = 0; }
      else if (in == IN_OK) { issueType = sel; textBuf = ""; textTitle = String(ISSUES[sel]) + ": add a note"; textPurpose = 1; screen = TEXT; }
      break;
    case TEXT:
      if (in == IN_OK) {
        textBuf.trim();
        if (textPurpose == 1) saveIssue(textBuf);
        else if (textPurpose == 3) startAssetFix();
        else if (textPurpose == 4) {
          if (validDepth(textBuf)) { aDepth = textBuf; askLabel(); }
          else { textTitle = "Numbers only, e.g. 6 or 6.5 (inches)"; dirty = true; return; }
        }
        else { cur.note = textBuf; saveCurrent(); showMessage("Note saved", "", ONSITE); }
        sel = 0;
      } else if (back) {
        if (textBuf.length()) textBuf.remove(textBuf.length() - 1);
        else if (textPurpose == 3 && isDepth()) { textBuf = aDepth; textPurpose = 4; textTitle = "Snow depth in inches (e.g. 6.5)"; }
        else if (textPurpose == 3) { screen = ASSET_COND; sel = aCond; }
        else if (textPurpose == 4) { screen = ASSET_TYPE; sel = 0; for (int k = 0; k < ltypeN; k++) if (ltypes[k] == aType) sel = k; }
        else { screen = ONSITE; sel = 0; }
      }
      else if (in == IN_CHAR && lastChar >= 32 && lastChar < 127 && textBuf.length() < 280) textBuf += lastChar;
      break;
    case SAFETY:
      if (in == IN_UP && checkPos > 0) checkPos--;
      else if (in == IN_DOWN && checkPos < CHECK_N) checkPos++;
      else if (back) { screen = ONSITE; sel = 1; }
      else if (checkPos < CHECK_N && (in == IN_RIGHT || (in == IN_CHAR && (lastChar == 'p' || lastChar == 'P')))) { checkAns[checkPos] = 1; if (checkPos < CHECK_N) checkPos++; }
      else if (checkPos < CHECK_N && (in == IN_LEFT || (in == IN_CHAR && (lastChar == 'f' || lastChar == 'F')))) { checkAns[checkPos] = 2; if (checkPos < CHECK_N) checkPos++; }
      else if (in == IN_OK) {
        if (checkPos < CHECK_N) { checkAns[checkPos] = checkAns[checkPos] == 1 ? 2 : 1; }
        else { bool done = true; for (int i = 0; i < CHECK_N; i++) if (!checkAns[i]) done = false; if (done) saveCheck(); }
      }
      break;
    case GPSINFO:
      if (in == IN_UP) sel = (sel + GPS_N - 1) % GPS_N; else if (in == IN_DOWN) sel = (sel + 1) % GPS_N;
      else if (back || in == IN_LEFT) goHome();
      else if (in == IN_OK) {
        if (sel == 0) startGpsTest(0, -1);
        else if (sel == 1) {
          double d; int n = nearestSite(&d);
          int site = cur.active ? cur.site : (n >= 0 && d <= 300 ? n : -1);
          if (site < 0) showMessage("No park here", "Check in first, or stand in the park", GPSINFO, 2800);
          else startGpsTest(1, site);
        }
        else if (sel == 2) { gpsRestart(false); showMessage("GPS restarting", "Fix should be back in under a minute", GPSINFO, 2600); }
        else if (sel == 3) { gpsRestart(true); showMessage("GPS fully reset", "Outside, a new fix can take 1-5 minutes", GPSINFO, 3200); }
      }
      break;
    case GPS_TEST:
      if (back || in == IN_LEFT) { screen = GPSINFO; sel = gtMode == 1 ? 1 : 0; }
      else if (in == IN_OK && gtDone) {
        if (gtMode == 1) { if (gtAcc <= 10) saveLearnedSpot(); }
        else { screen = GPSINFO; sel = 0; }
      }
      break;
    case TODAY:
      if (back || in == IN_LEFT) goHome();
      else if (in == IN_UP && sel > 0) sel--;
      else if (in == IN_DOWN && sel < entryN - 1) sel++;
      else if (in == IN_OK && entryN) { delPick = sel; screen = CONFIRM_DEL; }
      break;
    case CONFIRM_DEL:
      if (back || in == IN_LEFT) screen = TODAY;
      else if (in == IN_OK && delPick >= 0 && delPick < entryN) {
        Entry e = entries[delPick];
        bool ok = deleteLine(ENTRY_FILES[e.file], e.line);
        if (ok && e.file == 0) loadVisits();
        if (ok && e.file == 3) loadAssets();
        loadEntries();
        showMessage(ok ? "Deleted" : "Couldn't delete", ok ? e.site : String("Check the SD card"), TODAY);
      }
      break;
    case WIFI:
      if (back || in == IN_LEFT) { stopWifi(); goHome(); }
      break;
    case ASSET_MENU:
      if (in == IN_UP) sel = (sel + ASSET_MENU_N - 1) % ASSET_MENU_N; else if (in == IN_DOWN) sel = (sel + 1) % ASSET_MENU_N;
      else if (back || in == IN_LEFT) goHome();
      else if (in == IN_OK) { if (sel == 0) { screen = ASSET_CAT; sel = aCat; } else openNearby(); }
      break;
    case ASSET_CAT:
      if (in == IN_UP) sel = (sel + PU_LAYER_N - 1) % PU_LAYER_N; else if (in == IN_DOWN) sel = (sel + 1) % PU_LAYER_N;
      else if (back || in == IN_LEFT) { screen = ASSET_MENU; sel = 0; }
      else if (in == IN_OK) {
        aCat = sel; buildLayerTypes(); sel = 0; top = 0;
        for (int k = 0; k < ltypeN; k++) if (ltypes[k] == aType) sel = k;   // keep the last type picked on this layer
        screen = ASSET_TYPE;
      }
      break;
    case ASSET_TYPE: {
      int n = ltypeN;
      if (in == IN_UP) sel = (sel + n - 1) % n; else if (in == IN_DOWN) sel = (sel + 1) % n;
      else if (back || in == IN_LEFT) { screen = ASSET_CAT; sel = aCat; }
      else if (in == IN_OK && n) {
        aType = ltypes[sel];
        if (isDepth()) { textBuf = ""; textPurpose = 4; textTitle = "Snow depth in inches (e.g. 6.5)"; screen = TEXT; }
        else { screen = ASSET_COND; sel = 0; }
      }
      break; }
    case ASSET_COND:
      if (in == IN_UP) sel = (sel + COND_N - 1) % COND_N; else if (in == IN_DOWN) sel = (sel + 1) % COND_N;
      else if (back || in == IN_LEFT) { screen = ASSET_TYPE; sel = 0; for (int k = 0; k < ltypeN; k++) if (ltypes[k] == aType) sel = k; }
      else if (in == IN_OK) {
        aCond = sel; askLabel();
      }
      break;
    case ASSET_FIX:
      if (back || in == IN_LEFT) { screen = ASSET_MENU; sel = 0; }
      break;
    case ASSETS_NEAR:
      if (back || in == IN_LEFT) { screen = ASSET_MENU; sel = 1; }
      else if (in == IN_UP && sel > 0) sel--;
      else if (in == IN_DOWN && sel < assetN - 1) sel++;
      else if (in == IN_OK && assetN) {
        AssetRow& a = assets[sel];
        String where = a.d >= 0 ? fmtDist(a.d) + " " + compass(gps.location.lat(), gps.location.lng(), a.lat, a.lon) : String("no GPS yet");
        showMessage(a.type + (a.label.length() ? " " + a.label : String("")), a.cond + "  -  " + where + (a.park.length() ? "  -  " + a.park : String("")), ASSETS_NEAR, 3500);
      }
      break;
    case MESSAGE:
      if (in == IN_OK || back) { if (msgReturn != ASSETS_NEAR) sel = 0; screen = msgReturn; }
      break;
  }
}


// ---------- Touch actions ----------
int hitRow(int y, int y0, int pitch, int h, int n) { if (y < y0) return -1; int i = (y - y0) / pitch; if (i >= n || (y - y0) % pitch > h) return -1; return i; }
void doBack() {
  dirty = true;
  if (screen == LIST) goHome();
  else if (screen == TEXT && (textPurpose == 3 || textPurpose == 4)) { textBuf = ""; lastChar = 0x08; handle(IN_CHAR); }
  else if (screen == TEXT) { screen = ONSITE; sel = 0; }
  else { lastChar = 0x08; handle(IN_CHAR); }
}
void handleTap(int x, int y) {
  dirty = true;
  if (y < 24) { if (screen != HOME) doBack(); return; }
  int i;
  int listN_ = screen == LIST ? listN : screen == TODAY ? entryN : screen == ASSET_TYPE ? ltypeN : assetN;
  switch (screen) {
    case HOME: {
      int n = cur.active ? HOME_ACTIVE_N : HOME_N, pitch = homePitch();
      if (y < top0()) break;
      int row = (y - top0()) / pitch; i = row * 2 + (x >= 160 ? 1 : 0);
      if (row < 3 && i < n) { sel = i; handle(IN_OK); }
      break; }
    case ONSITE: case ISSUE_PICK: case ASSET_MENU: case ASSET_COND: case GPSINFO: {
      int n = screen == ONSITE ? ONSITE_N : screen == ISSUE_PICK ? ISSUE_N : screen == ASSET_MENU ? ASSET_MENU_N : screen == GPSINFO ? GPS_N : COND_N;
      i = hitRow(y, menuY0, MENU, MENU - 3, menuVis); if (i >= 0 && menuFirst + i < n) { sel = menuFirst + i; handle(IN_OK); } break; }
    case LIST: case TODAY: case ASSETS_NEAR: case ASSET_TYPE:
      i = hitRow(y, listY0, ROW, ROW - 2, listRows); if (i >= 0 && top + i < listN_) { sel = top + i; handle(IN_OK); } break;
    case CONFIRM_IN: case CONFIRM_OUT: case CONFIRM_DEL:
      if (y >= 156 && y <= 212 && x >= 20 && x <= 300) handle(IN_OK); break;
    case SAFETY: {
      int pitch = min(MENU, (BOTTOM - top0() + 3) / (CHECK_N + 1));
      i = hitRow(y, top0(), pitch, pitch - 3, CHECK_N + 1); if (i >= 0) { checkPos = i; handle(IN_OK); } break; }
    case TEXT: if (y >= 180 && x >= 90 && x <= 230) handle(IN_OK); break;
    case MESSAGE: handle(IN_OK); break;
    case GPS_TEST: if (gtDone && (gtMode == 0 || (y >= 180 && x >= 20 && x <= 300))) handle(IN_OK); break;
    case ASSET_CAT: {
      int pitch = min(MENU, (BOTTOM - top0() + 3) / PU_LAYER_N);
      i = hitRow(y, top0(), pitch, pitch - 3, PU_LAYER_N); if (i >= 0) { sel = i; handle(IN_OK); } break; }
    default: break;
  }
}
void handleSwipe(int dy) {
  if (screen != LIST && screen != TODAY && screen != ASSETS_NEAR && screen != ASSET_TYPE) return;
  int n = screen == LIST ? listN : screen == TODAY ? entryN : screen == ASSET_TYPE ? ltypeN : assetN; if (!n) return;
  int rows = -dy / ROW; if (!rows) rows = dy < 0 ? 1 : -1;
  top = constrain(top + rows, 0, max(0, n - listRows));
  sel = constrain(sel, top, min(n - 1, top + listRows - 1));
  dirty = true;
}

// ---------- Setup / loop ----------
void setup() {
  Serial.begin(115200);
  pinMode(BOARD_POWERON, OUTPUT); digitalWrite(BOARD_POWERON, HIGH);
  pinMode(BOARD_SDCARD_CS, OUTPUT); pinMode(RADIO_CS_PIN, OUTPUT); pinMode(BOARD_TFT_CS, OUTPUT);
  digitalWrite(BOARD_SDCARD_CS, HIGH); digitalWrite(RADIO_CS_PIN, HIGH); digitalWrite(BOARD_TFT_CS, HIGH);
  pinMode(BOARD_SPI_MISO, INPUT_PULLUP);
  SPI.begin(BOARD_SPI_SCK, BOARD_SPI_MISO, BOARD_SPI_MOSI);

  pinMode(TB_CLICK, INPUT_PULLUP);
  pinMode(TB_UP, INPUT_PULLUP); pinMode(TB_DOWN, INPUT_PULLUP); pinMode(TB_LEFT, INPUT_PULLUP); pinMode(TB_RIGHT, INPUT_PULLUP);
  attachInterrupt(TB_UP, isrUp, CHANGE); attachInterrupt(TB_DOWN, isrDown, CHANGE);
  attachInterrupt(TB_LEFT, isrLeft, CHANGE); attachInterrupt(TB_RIGHT, isrRight, CHANGE);

  Serial.println("ParkCheck: boot");
  pinMode(BOARD_TFT_BACKLIGHT, OUTPUT); digitalWrite(BOARD_TFT_BACKLIGHT, HIGH);
  tft.begin();
  Serial.println("ParkCheck: tft.begin done");
  lcdPlusInit();
  Serial.println("ParkCheck: T-Deck Plus display settings sent");
  tft.setRotation(1); tft.fillScreen(TFT_BLACK);
  digitalWrite(BOARD_TFT_BACKLIGHT, HIGH);
  tft.fillRect(0, 0, 320, 6, TFT_GREEN);
  tft.setTextColor(TFT_WHITE, TFT_BLACK); tft.setTextFont(2); tft.drawString("Park Check v2.3 starting...", 10, 14);
  Serial.printf("ParkCheck: display ok, PSRAM %s, free heap %u\n", psramFound() ? "found" : "NOT found", ESP.getFreeHeap());
  spr.setColorDepth(16);
  if (!spr.createSprite(320, 240)) { Serial.println("ParkCheck: 16-bit screen buffer failed, trying 8-bit"); spr.setColorDepth(8); if (!spr.createSprite(320, 240)) { tft.drawString("Not enough memory for the screen buffer", 10, 40); Serial.println("ParkCheck: screen buffer failed"); } }
  Serial.println("ParkCheck: screen buffer ready");
  spr.fillSprite(C_BG); spr.setTextDatum(MC_DATUM); spr.setTextFont(4); spr.setTextColor(C_INK, C_BG);
  spr.drawString("Park Check", 160, 110); spr.setTextFont(2); spr.setTextColor(C_MUT, C_BG); spr.drawString("Starting GPS and SD card...", 160, 140); spr.pushSprite(0, 0);

  Wire.begin(BOARD_I2C_SDA, BOARD_I2C_SCL);
  touchBegin();
  setenv("TZ", TZ_DENVER, 1); tzset();

  sdOk = SD.begin(BOARD_SDCARD_CS, SPI, 800000U);
  Serial.printf("ParkCheck: SD card %s\n", sdOk ? "ok" : "not found");
  if (sdOk) {
    if (!SD.exists("/parks")) SD.mkdir("/parks");
    ensureFile("/parks/checkins.csv", "Date,Arrived,Site,Left,Minutes on site,Voice note,Before photo,After photo");
    ensureFile("/parks/issues.csv", "Date,Time,Site,Issue,Status,Fixed on,Photo,Notes");
    retireOldLayout("/parks/checks.csv", CHECKS_HEADER, "/parks/checks-old.csv");
    ensureFile("/parks/checks.csv", CHECKS_HEADER);
    ensureFile("/parks/spots.csv", "Site,Lat,Lon");
    ensureFile(ASSETS_FILE, "Date,Time,Park,Type,Layer,Label,Condition,Lat,Lng,Acc m,Id,Notes,Code");
  }
  for (int i = 0; i < SITE_COUNT; i++) snoozeUntil[i] = 0;
  loadSpots(); loadVisits(); loadCurrent();
  gpsSetup();
  Serial.printf("ParkCheck: GPS chars %u, sentences ok %u\n", gps.charsProcessed(), gps.passedChecksum());
  screen = cur.active ? ONSITE : HOME; dirty = true;
  Serial.println("ParkCheck: ready");
}

void loop() {
  while (SerialGPS.available()) gps.encode(SerialGPS.read());
  syncTimeFromGps();
  if (wifiOn) web.handleClient();

  static uint32_t lastTick = 0, lastDay = 0;
  if (millis() - lastTick > 1000) {
    lastTick = millis(); autoCheck();
    if (screen == HOME || screen == LIST || screen == CONFIRM_IN || screen == CONFIRM_OUT || screen == GPSINFO || screen == ONSITE || screen == ASSET_FIX || screen == ASSETS_NEAR || screen == GPS_TEST) dirty = true;
    if (screen == ASSETS_NEAR && gpsFix()) sortAssets();
    if (screen == LIST && listNearest && gpsFix()) buildList();
  }
  if (millis() - lastDay > 60000) { lastDay = millis(); if (haveTime()) recalcDays(); }
  if (screen == MESSAGE && millis() > msgUntil) { if (msgReturn != ASSETS_NEAR) sel = 0; screen = msgReturn; dirty = true; }

  assetFixTick();
  gpsTestTick();
  handle(readInput());
  Gesture g = pollTouch();
  if (g == G_TAP) handleTap(gX, gY); else if (g == G_SWIPE) handleSwipe(gDy);
  if (dirty) draw();
  delay(5);
}
