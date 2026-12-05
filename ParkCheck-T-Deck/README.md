# Park Check for the LilyGO T-Deck Plus (version 2.3)

Pocket check-ins for your 7 pools and 72 parks. The T-Deck's GPS notices when you
arrive at a park and asks to check you in, then asks to check you out when you leave.
Everything is saved to the microSD card as CSV files with the same columns as your
Park & Pool Check-ins tracker sheet. New in 1.5: map park assets (benches, valve boxes,
light poles...) with GPS and send them to the Park Universe map app.

## What you need
- LilyGO T-Deck Plus (with GPS)
- A microSD card (any size, FAT32 formatted)
- A USB-C data cable and a computer with Chrome or Edge

## Install (about 5 minutes)
1. Put the microSD card in the T-Deck.
2. Put the T-Deck in download mode: **hold the trackball pressed down**, then plug in
   the USB-C cable (or turn it on), then let go.
3. On your computer, open **https://espressif.github.io/esptool-js/** in Chrome or Edge.
4. Click **Connect** and pick the T-Deck's port.
5. Under Flash Address type **0x0**, choose the file **ParkCheck-T-Deck-Plus-v2.3.bin**, and click **Program**.
6. When it finishes, unplug it and turn it back on (or press the reset button).

This replaces LilyGO's demo program. To put the demo back later, flash the factory
firmware from LilyGO's GitHub page (https://github.com/Xinyuan-LilyGO/T-Deck, "firmware" folder) the same way.

## Using it
| Control | What it does |
|---|---|
| Tap the screen | Choose a menu item, park, or button |
| Swipe up or down | Scroll the park list and the entries list |
| Tap the top bar (green <) | Go back |
| Roll the trackball | Move up and down |
| Press the trackball (or Enter) | Choose |
| Backspace | Go back (or delete a letter while typing) |
| Type letters | Search the park list, or write notes |

**Home screen:** six big tiles (Check in, All sites, Assets, Recent, Download, GPS), each with a small
hint underneath (the Check in tile shows the nearest site). Roll the trackball up, down, left or right to move
between tiles and press it, or just tap a tile. While you're checked in, the first tile is **This visit**.

All the text is large (Font 4); only the hint lines at the bottom are small. Lists show about 6 rows at a
time, so swipe or roll to scroll. Long park names use short forms in lists (St, Pkwy, Fld, Pk...); the full
name shows on the check-in screen.

**Automatic check-in:** stay within about 90 m of a park for 20 seconds and it asks
"Check in?". Press to check in, or Backspace for "not now" (it won't ask again at that park for 30 minutes).

**While checked in:** Report issue (pick the type, type a note), Safety check
(Playgrounds, Gates & fences, Trash: Homeless, Trash: Public, plus Pool heat at pools;
roll right or press P for Pass, roll left or press F for Fail), Write a note, Check out.
Walk more than about 220 m away for a minute and it asks to check you out.

**GPS tab (checking and calibrating the GPS):** the top shows the fix, satellites and accuracy in meters, and the
hint line shows your Lat/Lon so you can type them into Google Maps and compare. Then:
- **Accuracy test (30 s):** hold still outside; it averages 30 seconds and grades it Good (5 m or better), OK (up to
  10 m) or Poor, and shows how far you are from the nearest park's saved spot.
- **Fix this park's spot:** stand in the middle of the park (or be checked in there); it measures for 30 seconds and
  saves that as the park's spot, replacing a bad one. It shows how far the old spot was.
- **Restart GPS:** quick restart if the fix seems stuck (back in seconds to a minute).
- **Full GPS reset:** clears everything the GPS remembers, for when positions are badly wrong. Outside, a new fix can
  take 1 to 5 minutes.

**It learns each park's real spot.** The positions that come with it are rough (taken from
the parks map). The first time you check in somewhere with GPS, it saves your exact spot, and
after that it uses a tighter 45 m circle. Splash Landing and Maverick have no position yet, so
check in to them from the list the first time.

**Mapping assets:** choose **Assets: map / nearby**, then **Map a new asset**.
1. Pick the map layer: Assets, Trees, Irrigation, Fields or Snow. These are the Park Universe app's layers.
   Then pick the type. All 47 point types from the app are there, with the same icons the map shows
   (swipe or roll to scroll the longer lists).
2. Pick the condition. The choices are the app's own words for that layer, for example Good / Fair /
   Needs repair / Out of service for Assets, Working / Needs repair / Leaking / Off for Irrigation,
   Good / Fair / Poor / Dead for Trees.
   **Snow depth** (on the Snow layer) asks for the depth in inches instead, like 6 or 6.5.
3. Type a label if you want one (like "Bench 3 north" or "Zone 12"), then press Enter. You can leave it blank.
4. Stand right next to the asset and hold still. It averages the GPS for 10 seconds, then saves.
   The screen shows the accuracy (usually 3 to 5 m outside). If there's no GPS fix within 45 seconds it gives up.

It fills in the park automatically: the park you're checked in to, or the nearest park within 300 m.
**Nearby assets** lists everything you've mapped, nearest first, with the distance and direction
(for example "12 m NE"). Tap one for details. Mapped assets also show up in **Recent entries / delete**.

**Deleting an entry:** open **Recent entries / delete**, tap the entry (or roll to it and press),
then tap the red **Delete** button. Backspace or the top bar cancels. Deleting can't be undone.

**If taps land in the wrong place:** open **GPS status** and tap the screen. The "Touch:" line shows
where it thinks you tapped; send a photo of it to Claude.

**Time:** the clock comes from GPS (Mountain Time, with daylight saving). Go outside once after
turning it on so it gets a fix. Check-ins made before the clock is set are saved with no date.

## Getting the data off
Choose **Download files (Wi-Fi)**:
- If **/parks/wifi.txt** on the SD card has your Wi-Fi name on line 1 and password on line 2,
  it joins that network and shows an address like http://192.168.1.40.
- Otherwise it makes its own Wi-Fi called **ParkCheck** (password **parks1234**). Join it from your
  phone and open **http://192.168.4.1**.

Download the CSV files and send them to Claude to add to the tracker, or import them into the
tracker yourself. Send **Assets.csv** to Claude to load it into ParkUniverse (the script that does this
is tools/assets_to_sql.py; sending the same file twice doesn't create duplicates). After the import, they show up
in the Park Universe app on its next Team sync, on the same layer and with the same type you picked.

| File | What's in it |
|---|---|
| checkins.csv | Date, arrived, site, left, minutes on site, note |
| issues.csv | Date, time, site, issue type, Open, note |
| checks.csv | Date, time, site, overall result, then Pass/Fail for Playgrounds, Gates & fences, Trash: Homeless, Trash: Public, Pool heat (blank at parks) |
| checks-old.csv, checks-old-2.csv... | Safety checks saved with an older set of items, if you had any |
| assets.csv | Mapped assets: date, time, park, type, layer, label, condition, lat, lng, accuracy (m), id, notes, app type code |
| spots.csv | The exact GPS spot learned for each site |
| current.txt | The visit you're on right now (so a restart doesn't lose it) |

## What it doesn't do (use your phone)
No camera, so no photos. The T-Deck has a microphone, but voice notes aren't in this version: type
notes on the keyboard instead.

## Building it yourself (optional)
The ready-made file was built with the ESP32 Arduino core 2.0.17, board "ESP32S3 Dev Module"
(16MB flash, OPI PSRAM, partition "16M Flash (3MB APP/9.9MB FATFS)", USB CDC on boot), using
LilyGO's copies of TFT_eSPI (already set to Setup210_LilyGo_T_Deck) and TinyGPSPlus from
https://github.com/Xinyuan-LilyGO/T-Deck/tree/master/lib. A platformio.ini is included too.
The code is in ParkCheck/app.cpp and the site list is in ParkCheck/sites.h.

Important fix for building: TFT_eSPI 2.5.x with the ESP32 core 2.0.x crashes on the ESP32-S3
(lit screen, no picture). In TFT_eSPI/Processors/TFT_eSPI_ESP32_S3.h, replace the
`#ifndef REG_SPI_BASE ... #endif` block with:

    #undef REG_SPI_BASE
    #define REG_SPI_BASE(i) (((i)>1) ? (DR_REG_SPI3_BASE) : (DR_REG_SPI2_BASE))

## Version history
- 2.3: GPS tab with live accuracy, 30-second accuracy test, fix a park's spot, quick restart and full reset
- 2.2: big text everywhere (Font 4); home screen is a grid of six tiles with small hints
- 2.1: Snow depth on the Snow layer (type the inches; goes to the app's Depth field)
- 2.0: safety check items are Playgrounds, Gates & fences, Trash: Homeless, Trash: Public, and Pool heat (pools only)
- 1.9: safety check items are now Swings & slides, Gates & fences, No broken parts, No homeless camps, and Pool heat (pools only); Surfacing and Clean (no glass) removed. An older checks.csv is renamed checks-old.csv
- 1.8: every point type from the Park Universe app (5 layers, 47 types) with the app's icons and condition words; nearby list shows icons
- 1.7: hose bib uses the irrigation condition choices; all T-Deck types now have their own type in Park Universe 2.9.2
- 1.6: condition choices and layers now match the Park Universe map app
- 1.5: asset mapping (GPS averaging, nearby assets, assets.csv for ParkUniverse); fixed a memory bug when checking in before the clock is set
- 1.4: touchscreen, Recent entries with delete, Save button for notes
- 1.3: fixed the blank screen (display library crash)
- 1.2: T-Deck Plus display start-up settings
- 1.1: start-up messages on the USB console

## Keeping the types in step with the app

ParkCheck/appicons.h is made from the Park Universe app's own code, so the T-Deck shows the app's
types and icons. If types are added to the app, re-run:

    python3 tools/make_icons.py <ParkUniverse>/Orbit/app/src/main/assets/assets.js ParkCheck/appicons.h

and rebuild. (It needs Python with Pillow and Playwright, and Google Chrome.)

