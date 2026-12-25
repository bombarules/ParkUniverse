# All41

Everything for Bomba Live in one place. Each app has its own folder, so you
can update one without touching the others.

| Folder | What it is |
|---|---|
| `Orbit/` | The Park Universe Android app: a 3D map home of all 72 Central Park parks and 7 pools with fly-overs, plus the app drawer, Live screens and phone sharing |
| `bomba-live/` | The Overlook / Bomba Live web page for computers, phones and tablets |
| `OverLook/` | `bomba-wall.js` to add to OverLook when it's wired in |

All of them join the same wall: same wall code = same screens. See CONNECTING.md.

## Get the Park Universe app
- **Easiest:** on the phone, open the repo's **Releases** → newest → tap **ParkUniverse.apk** → Install.
- Or: Actions tab → newest green run → download **ParkUniverse-apk** → unzip → install `app-debug.apk`.
- Once v2.7 is on a phone it tells you when a newer build is ready (see "Update banner" below).

## Update later
- Edit any file on GitHub (open it → pencil icon → Commit). The app rebuilds by itself.
- Or upload a new `All41.zip` to the main page of the repo; it unpacks itself and rebuilds.
- `bomba-wall.js` is in three places (Orbit assets, bomba-live, OverLook). Keep them identical.
  The build checks this and stops with a clear message if one copy is different.
- The build recipe (`.github/workflows/build.yml`) is the one file a zip upload never changes. Edit it on GitHub by hand.

## The 3D map (Park Universe home)
- **80238Bubble 3D** (default): 80238Bubble's Mapbox street map tilted into 3D with standing buildings, the same coloured park dots and names, low-poly trees and the park models.
- **Realistic 3D**: Mapbox's real 3D buildings, trees, roads, shops and companies.
  **Satellite** (menu ⋮): aerial photo with 3D buildings, plus low-poly trees grown from the real parks and streets.
- Every park and pool has a MetroGovernor-style 3D model built from its real amenity list in 80238Bubble
  (benches, playgrounds, courts, pergolas, grills, fire pits, garden plots and more). Lamps glow at night.
- **Fly over** tours all 79 places; the Places list can tour just pools, saved places or a filter.
- Files: `Orbit/app/src/main/assets/index.html` (map, parks and pools lists), `parks3d.js` (3D models),
  `assets.js` (asset inventory), `vendor/` (Mapbox + three.js, built in).
- To add or fix a park: edit `var P=` (parks) or `var POOLS=` (pools) in `index.html`.
- The Mapbox key must allow `https://bombarules.github.io` (same key as 80238Bubble). The app loads its pages
  from that address inside the phone.

## Asset inventory
- 17 types: bench, trash can, dog station, BBQ grill, bathroom, fire pit, fountain, light, mailbox,
  newspaper box, picnic table, playground, athletic field, park sign, structure, flower pot, other.
- **Add**: Assets → ＋ Add (or a park's card → ＋ Add asset) → pick the type → stand next to it and
  **Save GPS spot** (live accuracy shown; wait for "good" or "excellent") or tap the map.
- Each asset: map icon (red ring = needs repair / out of service), 3D model, condition, name/ID tag,
  notes, and a dated photo history (camera photos are also saved to the phone's Pictures/Park Universe).
- **Place on satellite map** / **Move on satellite map**: the real satellite photo opens straight down at full zoom
  with a + crosshair. Drag the map until the + sits on the item, then **Place here**. **My GPS** jumps the + to
  where you're standing; **Street map** switches the background. Park pins (📍 on a park card) work the same way.
- **Update GPS here** re-captures the location; **Export** gives a spreadsheet (CSV) or map file (GeoJSON).
- Everything is stored on the phone. Export regularly to keep a copy.

## App tray (Apps button)
All41 apps with 3D icons, then your phone apps: Live screens (bomba-live), Metro Governor,
PoolCommand (ParkCommand), Pool Plant 3D (AquaticsTech), Aquatics Tech, Reports (field reports).
They live in `Orbit/app/src/main/assets/apps/` and all work offline.

## Park layers (v1.8)
Each park card has tabs: **Assets, Trees, Irrigation, Fields, Snow**, plus **⬇ Map**.
A tab opens a top-down map of the park with that layer's tools along the bottom.
- **Points** (heads, trees, backflow, gear…): tap the tool, then tap the map to drop as many as you need.
  Tap the tool again to stop. Press and hold any point to drag it. Tap a point to edit it.
- **Lines** (laterals, mainline, plow routes) and **outlines** (ball fields, batting cages, snow areas):
  tap along the line or around the outline; a ruler shows feet / square feet / acres. Undo, ＋ Point at +, Satellite.
- **Irrigation**: sprinkler heads (red, sized by type, with zone, nozzle and throw radius shown as a coverage circle),
  backflow devices (turquoise, test dates), timer clocks (yellow), zone valves, quick couplers,
  lateral lines (blue) and mainline (dark blue) with pipe size and material.
- **Trees**: species, caliper, height, tag, planted date, replacement date, health (red ring = poor or dead),
  dated photo history. Stumps and planting sites too. Real trees appear in 3D sized by caliper.
- **Fields**: ball field and batting cage outlines (quick names: West, Burnett, East, Practice, Batting cages);
  decorative 3D trees disappear inside them. Field gear: bases, portable cages, paint, chalk, drag screens,
  spike drags, racks, tampers, paint machines.
- **Snow** (also the ❄ button on a park card): sidewalks to shovel and plow routes (lines), handicap ramps,
  mailboxes, entrance gates, exit gates, steps, ice-melt spots and other shovel spots (points), parking lots,
  snow storage and do-not-plow areas (outlines). Each has method (shovel, plow, blower, ice melt), ice melt yes/no
  and priority. **Rules** opens the snow guidelines page for that park.
- While mapping in any tab the header, 3D park models and decorative 3D trees are hidden for a clean top-down view.
- **Menu ⋮ → Map layers**: switch each layer, the 3D models, decorative trees and park names on or off.
- **⬇ Map / Menu → Download map**: pick a park and layers; save a map image (PNG, with legend, scale bar and
  north arrow), the map data (GeoJSON for GIS) or a spreadsheet (CSV).

## Team sync (v2.0) — Supabase project "ParkUniverse"
Menu ⋮ → **Team sync**.
- **First time (owners only):** "First-time owner setup", enter the setup code, your owner email
  (dchagolla@mca80238.com or bombarules@gmail.com) and a password. That makes your admin account.
  Anything already on that phone uploads automatically.
- **Add people (admins):** Team sync → Add a person: name, email, starting password, role.
  They sign in from Team sync on their own phone. Roles: Admin (everything + people), Editor (add/change),
  Viewer (look only), Pending (sees nothing until approved). Change roles, reset passwords or remove people anytime.
- **Syncing:** every item and photo in every layer uploads and appears on everyone's phone, live.
  Offline changes wait on the phone and upload when signal returns. Photos from teammates download when opened.
- **Backup (OneDrive):** "Back up everything" or "Back up with photos" saves one file; pick OneDrive in the
  save screen. "Restore a backup" adds anything missing from the phone.
- **Forgot password:** crew tap "Forgot password?" on the sign-in screen; admins see a 🔑 next to them in People and
  tap "Set new password". Owners use "Owner setup or new password" with the setup code to reset their own.
- Server pieces: tables `profiles`, `items`, `photos`; private storage bucket `pu-photos`; edge function `pu-admin`.
  Row-level security enforces the roles on the server.

## Properties (v2.1)
84 places: the original 79 plus West Baseball Field (2500 Dayton St, Aurora — exact GPS), East Baseball Field
(9901 E 25th Ave, Aurora), Burnett Baseball Field (exact GPS), The Cube (8371 E Northfield Blvd) and
MCA Office (8351 E Northfield Blvd). East field, The Cube and MCA Office find their exact spot from the address the
first time the app is online. To add more: Places → ＋ Property (name, type, address, amenities, optional MCA page),
then use GPS or line up the + on the satellite map. Edit or delete with ✎ on the property's card.
Added properties sync to the whole team.

## Turning parks and assets (v2.2)
Park card → 📍 opens "line up the + and turn": drag the map to put the + on the real spot and use ⟲ 15° / 15° ⟳
until the 3D model matches (it follows the + and turns live). Place here saves the spot and direction; Cancel puts it back.
Moved/turned original parks are saved as team-synced park pins. Asset cards have Direction buttons (15°/45°) and
"Move / turn on map". If satellite photos don't load, the app shows the reason and the menu status line keeps it.

## Baseball diamonds (v2.3)
Burnett, East, West and Practice fields (anything with "baseball" or "softball" in the name or amenities)
show as 3D baseball diamonds: outfield fan and fence, skinned infield, grass infield, bases, home plate, mound,
foul lines, backstop, dugout benches and bleachers. On any sports field, 📍 → "⚾ Diamond / ▭ Rectangle" switches
the shape; ⟲ ⟳ aims home plate. The choice syncs to the team.
- Practice Field (v2.4): baseball diamond with two batting cage lanes attached parallel to the third-base line
  (turf, frame, batter's mat, pitching machine). Starts as an approximate pin near E 26th Ave & Elmira St, Aurora:
  tap 📍 to place and turn it. Any diamond field whose amenities include "Batting cages" gets cages.
- Practice Field (v2.5): "Infield only" style — all-dirt infield, no outfield or outfield fence; batting cages right beside
  the dirt along the third-base line. Shape button on any sports field cycles ⚾ Diamond → ◆ Infield only → ▭ Rectangle.
  Ball fields and cages are no-tree zones for every park's 3D trees.
- v2.6: batting cages start at third base and run outward parallel to the left-field line, in foul ground.
  West Baseball Field faces northeast (home plate southwest); Practice Field sits just past West's outfield fence,
  home plate at its northeast corner with the infield facing West (approximate until placed with 📍).

## Work (v2.7)
The **Work** button in the bottom bar (also Menu ⋮ → Work). The number on it is what's overdue, due this week and open tasks.
Everything here is saved as ordinary items, so it syncs to the team, backs up and restores like assets do. Nothing new on the server.
- **What's due**: backflow tests (the "Next test due" date, or a year after "Last test"), tree replacement and plant-by dates,
  and task due dates, for every place, grouped overdue / next 7 days / next 30 days. **Tested today** on a backflow sets
  last test to today and next test a year out. **CSV** exports the list. Once a day the phone shows one notification if
  anything is overdue or due this week; tapping it opens the list.
- **Tasks**: marking an item Needs repair, Out of service, Leaking, Needs replacing, Missing (or a tree Dead) opens a
  repair task by itself. Or add one from an item's card (🔧 Repair task) or the Tasks list. Each task: who it's for, due date,
  priority (Normal / High / Safety), notes, before and after photos, status (Open → In progress → Done). Closing a task
  offers to set the item back to Good and take the after photo. An item's card shows its open tasks and past repairs.
- **Snow storm**: Start storm when crews head out. Every sidewalk, plow route, ramp, mailbox, gate, steps, ice-melt spot
  and parking lot mapped in a park's Snow tab becomes a check-off, in priority order, stamped with the time and who.
  Parks with nothing mapped get one check for the whole park. End storm closes the log; **CSV** is the proof-of-service record.
  While a storm is running each park card shows "Storm 2/5".
- **Irrigation checklists**: Spring startup and Fall blowout per park, built from that park's backflows, timers, quick
  couplers and zone valves. One shared list per park per year. The park screen also shows a **coverage check**: heads with
  no throw radius set, and heads whose nearest neighbour is farther away than their throw.
- **QR tags**: Print QR tags makes sticker sheets (10 per sheet for Avery 5163, 30 per sheet for Avery 5160, or plain paper and tape) for a park, a layer or one
  item (item card → 🏷 QR tag). **Scan a tag** takes a picture of a tag and opens that item's card. The scan picture is
  not kept in the gallery.
- **Monthly summary**: one report for the board: repairs opened and closed (with before / after photos), still open,
  snow events, backflow tests, trees planted and removed, what's due next month. Print / PDF saves it as a PDF.
  Arrows change the month.

## Pools, parks and Field Reports linked up (v2.7)
- A pool's card on the map has **Plant 3D**, **PoolCommand** and **Aquatics Tech** buttons that open straight to that pool.
- Every park card has **Reports** (count of that property's field reports; opens them, or starts a new one) plus
  **Due**, **Tasks** and, during a storm, **Storm**.
- An item's card has **📝 Field report**: starts a report for that park with the item's name filled in. Reports made this
  way are listed on the item's card afterwards.
- The counts refresh each time Field Reports is opened (it stays a phone-only app; its reports do not sync).

## Update banner (v2.7)
When a newer build has been published, the app shows "A newer Park Universe is ready" with an **Update** button that
downloads the APK; open it and tap Install. Menu ⋮ → **Check for update** checks right now. It checks at most every 6 hours.
This needs the newer `build.yml` (it publishes each build under Releases and keeps the newest 5).

## Web map (v2.7)
The same map as a web page: `https://bombarules.github.io/ParkUniverse/` once Pages is on
(repo Settings → Pages → Source: **GitHub Actions**). Anyone can open the page, but it shows nothing of yours until they
sign in with a Team sync account. Give the board and office staff the **Viewer** role: they can look at every layer,
What's due, tasks, storm logs and the monthly summary, and change nothing. Phone-only things (app drawer, screen sharing,
notifications, update banner) are not on the web page.

## Housekeeping (v2.7)
- `Orbit/app/src/main/assets/three.min.js` (an unused second copy of the 3D library) is now a one-line placeholder.
  You can delete that file on GitHub.

## Sign in first (v2.8)
Park Universe now opens on a sign-in page. Nothing of the team's map shows until you sign in with your Team sync account.
- After the first sign-in the phone remembers you, so later starts go straight to the map, with or without signal.
- **Forgot password?** and **Owner setup** are on the sign-in page.
- A new account waits on "Waiting for approval" until an admin sets its role (Menu ⋮ → Team sync → People).
- Because Park Universe can be the phone's home screen, the sign-in page keeps **Apps** and **Home screen** buttons, so the
  phone is never locked out.
- Signing out (Team sync → Sign out) returns to the sign-in page.

## Add to the map (v2.8)
Work → **Add to the map**:
- **Walk a park**: big buttons for each kind of item; tap one as you reach the thing and it's saved where you stand, numbered
  (Bench 1, Bench 2…). Shows GPS accuracy, Undo, and an optional photo after each. Also a 🚶 Walk button in every layer's bar.
- **Photos → items**: pick photos already on the phone; each one becomes an item at the spot it was taken, with the photo
  attached. The app asks once for permission to read photo locations (Android hides them otherwise).
- **Trace on the satellite photo**: pick a park and what to trace; the map switches to satellite, and after each line is saved
  the next one starts until you tap ✕. Lines drawn from a layer's bar also chain now.
- **Sidewalks from OpenStreetMap**: finds the paths already on the public map around a park; tap lines to leave them out,
  then Add. They become *Sidewalk to shovel* items (steps get priority 1) and appear in the next storm's check-offs.
- **Import a file**: CSV (needs Latitude and Longitude columns), GeoJSON or KML from Google Earth. Types are recognised from
  names ("Backflow", "Trash can", "Sidewalk"…), the rest you choose. Details like Species, Serial # and Next test due carry
  over, and ones already on the map are skipped. CSV and GeoJSON exported from this app import back in.

## Winter (v2.8)
- **Storm warnings**: when the National Weather Service has a winter storm, blizzard or ice warning or watch for Central Park,
  a banner (and one phone notification) offers **Start storm**. Checked about every 20 minutes while the app is open.
- **Crew hours and ice melt**: each park in a storm has Crew hours and Ice melt bags. Set **cost per bag** and **crew rate**
  once on the storm screen and the storm log and monthly summary show an estimated cost.
- **Pool checklists**: Work → Pool checklists → Winterizing or Opening, one shared list per pool per year (13 steps each).
  **＋ Add step** adds your own steps to every pool's list.

## Team (v2.8)
- **Repeating tasks**: Work → Repeating tasks. Every N days, weeks, months or years, for one park, every pool, or every park
  that has a certain item (playground, restroom, ball field…). Each task is created a week ahead (adjustable) and shows up in
  Tasks and What's due. Quick starts: monthly playground safety check, weekly restroom check, spring field prep, monthly pool
  safety equipment check, quarterly backflow look-over.
- **Field Reports sync**: reports are now saved in the same store as the map's items, so Team sync shares them with everyone.
  Reports from the old phone-only version are moved over the first time Field Reports opens. Reports are signed with your
  team name. Viewers can read but not add.
- **Resident reports**: `report.html` is a public form (no app, no account) with the park filled in from the QR code.
  Residents pick a kind of problem, describe it, and can add a photo, their location and a way to reach them.
  Work → **Resident reports** shows what came in: **Add to Field Reports** or **Dismiss**. Admins and editors get a phone
  notification for new ones. **🖨 Signs** prints two QR signs per page, one per park. At most 40 reports an hour are accepted.
  The form lives at `https://bombarules.github.io/ParkUniverse/report.html`, so it needs GitHub Pages turned on.
  Server side: table `public_reports` (anyone can send, only the team can read and handle).

## Offline and smaller (v2.8)
- No signal: the map switches to a plain dark background and still shows every park and mapped item; the normal map comes back
  when the signal does. Map areas you've looked at recently can also come from the phone's saved copy.
  (A full offline map download isn't included: Mapbox's terms don't allow bulk saving of their map for this kind of app.)
- Aquatics Tech's 3D pages are now separate files that open on demand (the page itself went from 3.2 MB to 8 KB) and they use
  the 3D library inside the app, so they work without internet.

## Water meters (v2.9)
- New item type in the **Irrigation** layer: **Water meter (MXU)** (teal "M" pin). Add it like any point: stand next to it and
  Save GPS spot, or place it on the satellite map.
- Details: MXU / radio ID (e.g. Sensus RadioRead 510R2 "P1 MXU ID"), meter serial #, make / model, size, reading units
  (gallons, cubic feet, CCF, kgal), multiplier, MXU port, utility / account #, and **Read every (days)**.
- The item's card has **Meter readings**: date, reading, how it was read (visual dial, TouchReader, utility bill, other) and a note.
  It shows the last reading, use since the one before, use per day and a small trend line. A reading lower than the one before
  asks first (meters only count up unless replaced or rolled over). **CSV** exports every reading with use and days between.
- Readings are stored on the item, so they sync to the team, back up and restore like everything else.
- With **Read every (days)** set, the next read shows in **What's due** (and on the park's ⏰ Due button).
- Import: rows named "meter", "water meter", "MXU" or "RadioRead" become water meters.

## Tag scanners (v2.9)
- A USB or Bluetooth QR scanner in keyboard mode works with Park Universe (web map and app): with no text box selected, scan a
  sticker and that item's card opens. Web map links: `#due`, `#tasks`, `#storm`, `#work`, `#tags`, `#summary`, `#impact`.

## In the next update: uses less mobile data
- The live connection closes when you leave the app and reconnects, with a catch-up sync, when you come back.
- Opening Apps downloads a private page (Bambi, Jefe, OverLook) only when it has changed.
- PPPCheck v2.12.1: GPS off and nothing new fetched while you're in another app; waiting work still gets sent.

## v2.46.1: small laptop screens
- In the handheld layout the bottom bar sits above the Mapbox logo and credits, and the + button is smaller and clear of the other buttons.

## v2.44.0
- **All photos on a report**: Reports shows every before and after photo of a report, from Park Pool Check or added here; tap one to see it full size. Editing a report has *Add before photos* and *Add after photos* (several at once).
  They upload the next time the map syncs. Park Pool Check v2.12 can change a saved issue and its photos too, and those changes land on the same report.
- Editing a report keeps its map spot and photo count (both used to be cleared).

## v2.43.1
- **Report form, Property**: a search box. The list now has every place added on the map (USPS, IC2, MCA Yard...), not only the fixed names.
- **Planned response** is gone from the form, the list, the home line and the spreadsheet export (no report ever used it).

## v2.43.0
- **Pictures on resident comments**: "In their words" on the Impact report shows the pictures sent with a comment from Park Pool Check, prints them, and puts the first one on the slide. Editors can add one with *＋ Photo*.
  Faces are blurred like every Impact photo (*Blur faces* fixes what it missed). Pictures added here get no stamp and no GPS, because someone sent them in.

## v2.42.1
- **Bambi AI tile**: uses Bambi's own icon, the silver B.

## v2.42.0
- **Bambi runs inside Park Universe** (admin only). The tile opens her straight away, no install and no pairing.
  Her page comes from the private bucket (`bambi.html`, sent by her own repo), her brain is the edge function `bambi`, and `BambiVoice.java` is her voice and ears.
  The admin's sign-in gets her key by itself (`pu_bambi_pair` makes a one-time code). The mic is on only while her page is open.

## v2.41.25
- **Apps tray**: Bambi AI is back. It opens the phone app, or installs it when it isn't on the phone (admin only).

## v2.41.24
- **Park report PDF** (Park Pool Check v2.10.4): each issue uses the page, with its writing on top and all its full-size photos as large as they fit.

## v2.41.23
- **Apps tray**: Team is off the tray.

## v2.41.22
- **Apps tray**: Bambi AI is off the tray.

## v2.41.21
- **Bambi AI tile**: when Bambi isn't on the phone, the tile installs it (from the private bucket, admin only) instead of opening a private GitHub page.
  The BambiAiUiOs repo sends each new build's `.apk` there.

## v2.41.20
- **Apps open faster**. A tap shows the app's icon at once.
- Orbit: planets are saved pictures (`apps/orbit/img`) instead of being drawn on every open, and 750 KB of unused photos is gone.
- Orbit, Bomba Argus, Pool Plant 3D and Aquatics Tech: fonts are in `fonts/`, so nothing waits for Google.
- Metro Governor: the map library loads after the city shows. OverLook and Jefe open from the kept copy and update in the background.

## v2.41.19
- **Apps tray**: a tap opens the app, with no download pages. Orbit and Bomba Argus run inside Park Universe (`apps/orbit`, `apps/bomba-argus`).
- Private apps (OverLook, Jefe) open inside too, for the admin. Their pages are **not** in this public repo: each private repo's build sends its page
  to the private storage bucket `pu-private-apps` (edge function `pu-app-upload`, admin-only reads) and `apps/mine.html` shows it.
- Team opens its Claude page. Bambi AI opens the phone app.

## v2.41.18
- **Apps tray**: 80238 Bubble added. It opens the phone app, or the web page when the app isn't installed.
- Jefe (`com.alltogether.jefe`) and Team (`com.alltogether.team`) have their own app ids now, so they install next to Bambi.

## v2.41.17
- **Apps tray**: Reports is off the tray (reports are still under Work and the + button).
- New tiles: Pool Rules (runs inside Park Universe, copied from the PoolRules repo into `apps/pool-rules`), Orbit, OverLook, Bomba Argus, Bambi AI, Jefe and Team (open the app on the phone).
- Bambi, Jefe and Team share the Android app id `com.alltogether.app`, so a phone holds one of them at a time.

## v2.41.16
- **Mapbox logo and credits**: moved to a strip at the very bottom of the screen, below the bar.

## v2.41.15
- **Opening fly-in**: the map starts a little further out and zooms in to the start view. Touching the map stops it.

## v2.41.14
- **Start view**: opens on the view picked on the phone, Quebec St to Peoria St, and the globe button returns to it.
- The ⋮ menu, the bell list and the + menu open centered just above the bottom bar, on phones and computers.
- **Log out** in the ⋮ menu. It logs out this device only.
- The map no longer moves by itself after loading, so it can be dragged right away on the web page.

## v2.41.13
- **Start view**: the map opens flat, north up, with every place centered above the dock. The globe button returns to the same view.

## v2.41.12
- **⋮ menu**: has a ✕ that stays in view, and closes when you tap the map.
- **Add / Edit property**: full page on phones, with the buttons fixed at the bottom.

## v2.41.11
- **Check In → Safety check**: one that fails only on homeless trash arrives named *Homeless trash*.

## v2.41.10
- **Check In → Report issue** has a *Homeless trash* choice. It arrives in the private *Homeless* category.

## v2.41.9
- **Reports**: tapping *Done* (or Open / In progress) no longer throws the page off the screen and leaves it blank. The status you picked also stays picked if the app syncs before you tap *Add update*.

## v2.41.8
- Rebuilt so the *Snow removal* choice (Park Pool Check v2.10.1) is really in the app; v2.41.7 was built just before it was merged.

## v2.41.7
- **Check In → Report issue** has a *Snow removal* choice. It arrives under *Snow*.

## v2.41.6
- **Check In → Snow depth** takes photos. They arrive in Reports under *Snow* with the depth, already Done.

## v2.41.5
- **Check In → Settings**: *Off* is on the right of the Auto check-in switch, like the others.

## v2.41.4
- **Check In → Pools**: GPS check-in pop-ups are off by default too, and switched off once on every phone.

## v2.41.3
- **Check In**: Auto check-in is now *Off* or *Auto*. Off is the default and never pops up a question. The page title no longer gets cut off.

## v2.41.2
- **Automatic check-ins are off** on every phone, so visits are not counted twice now that *Check In* logs them. The background visit log (and its notification) stops too. To use it again: Reports → Check-in history → *Log my visits automatically*.

## v2.41.1
- The *Park Check* button in Work → Today is now called **Check In**, with a pin icon that matches the others.

## v2.41.0
- **Crew mode is now Park Check**: Work → *Park Check* opens the real Park Pool Check app (v2.9) inside Park Universe instead of the four-button page. It uses the Park Universe sign-in and syncs by itself; *‹ Map* comes back. To make a phone start there: Park Check → More → Settings → *Start on this page*, or open the web link with `#crew` once.
- The copy in `assets/parkpoolcheck/` is refreshed from the PhoneParkPoolCheck repo at every build.
- Repeating **rounds**: the stops are ticked right on the task screen.

## v2.40.3
- **Assets** opens with just the type buttons (All, Bench, Trash can, Water meter…). Tap one to see its items; the arrow goes back. Searching shows matches from every type.

## v2.40.2
- **Assets** list: full page on phones, one row of filters with icon and count (the second row of the same counts is gone), and three or more of the same item at one park fold into one row you tap to open.

## v2.40.1
- **Places** opens as a full page on phones, with all eight filters showing in two rows. Filter buttons on every other screen wrap too, so nothing slides sideways.

## v2.40.0
- **Crew mode** (Work → Crew mode, or open the app link with `#crew`): a simple home with four big buttons, *Check in*, *Today's jobs*, *Report a problem* and *Done*. It is remembered per phone; *Open the full app* turns it off. Check-ins feed the same time sheets.
- **Repeating tasks** now work without mapping items first: pick the parks, or use every park that has a playground, field, court and so on. Weekly jobs can run on chosen days (Mon, Wed, Fri). A **round** is one job with a stop to tick at each park. Daily and weekly jobs no longer pile up: no new one is made while the last is still open. New quick start: *Trash round*.
- **Weekly backup** (admins, Team sync → Weekly backup): every Sunday night the server saves all records and photos to a private file, then practices restoring it and compares every row. Keeps 8 weeks. *Save a copy off the server* downloads the newest one. A late or failed backup shows up in the red waiting list. Server code: `server/pu-backup`.
- Names with a stray space no longer keep assigned tasks out of *Mine*.

## v2.39.0
- **Linked with 80238Bubble.** Park Universe now reads 80238Bubble's data (signed-in team members only; photos are never downloaded):
  - **Park card**: 🫧 *Open in 80238Bubble* plus that park's money spent this year, resident happiness, visitors counted and open 80238Bubble issues.
  - **One list of places**: a place removed in 80238Bubble is hidden here too. Putting it back (Places → Removed places) puts it back in both apps.
  - **Storm screen**: "🫧 cleared 7:42 AM by … in 80238Bubble" next to each park during a storm.
  - **Facilities Monthly Impact**: a *Money, happiness and visitors* section and slide.
  - **Links**: `#park=<park-name>` opens a park's card (80238Bubble's *Open in Park Universe* uses it).
  - Problem reports from 80238Bubble arrive in **Reports from residents** like the park-sign reports.
- **Bomba**: new `bubble` tool (pu-mcp 1.9.0) for spending, happiness and visitor numbers.

## v2.38.2
- Bubble is now called by its new name, **80238Bubble**, everywhere in the app (menu: Map look: 80238Bubble 3D).

## v2.38.1
- Two new record types from the ParkPoolCheck phone app (v2.7) are known now, so they stay off the map and asset lists: **Vault pack** (one record the BombaVault refresh saves for the phone: how-tos, repeat problems, equipment service dates, season playbooks, today's route) and **Equipment service** (a "Serviced" tap on the phone, which the vault adds to that equipment's Service log).

## v2.38.0
- **📖 Guide** on the irrigation and pool checklists opens the matching note in your Obsidian vault (BombaVault): the Fall blowout or Spring startup playbook, the Pool opening playbook, or that pool's winterizing page. Tap *change* under it if your vault has another name.

## v2.37.1
- Fix: on the sign-in screen with Colors set to Original, the Park Universe title and the Sign in heading were dark text on the dark background. They're light now.

## v2.37.1
- Removed the old field-report seed file (it carried photos). Those reports are already synced to the team database, so nothing changes in the app.

## v2.37.0
- **Voice-to-report**: 🎤 Speak it on a new report (or ➕ > Speak a report on the map). Say what's wrong and where; the place, category, priority and title fill in, and everything you said goes in Notes. Uses the phone's own speech recognizer.
- **Signatures**: a contractor signs off a pool visit (Pool reports > a visit), and finished tasks can be signed off. The signature syncs with the record and prints on the visit PDF.
- **Face blur, on the phone**: Impact photos (screen and slides) blur faces automatically; 🙂 Blur faces lets an editor tap to fix what it missed. Photo viewer has 🙂 Share without faces. Originals are never changed and nothing is uploaded.

## v2.36.1
- Smaller ➕ button on the map (42 px instead of 56).

## v2.36.0
- **➕ button on the map**: Report a problem, Task, Add to the map, and Start a snow storm (snow season only). Each starts at the open park, or the park you're standing in.
- **Forecast heads-ups** (NWS forecast, checked every 2 hours): *Snow likely* in the next 48 hours offers to start the storm log before any official warning. A *hard freeze* (28°F or colder) warns ONLY mid-September to the end of October, and only while a park's fall blowout isn't done. Each heads-up shows once.
- **Backflows go to the shop**: fall blowout step is now "disconnect it and take it to the shop"; spring startup is "bring it from the shop and reinstall it". Irrigation checklists show Mar–mid-Jun and Sep–mid-Nov.

## v2.35.0
- **Amenity icons** in the Places list and on park cards (bench, playground, fountain, trail, dog bags, pickleball...). Tap an icon on a card to see its name; sizes like "80 acres" stay as words.
- **Out-of-season tiles hide** on the Work screen: Snow storm Oct–Apr, Irrigation checklists Mar–mid-Jun and mid-Aug–Nov, Pool checklists mid-Apr–mid-Jun and mid-Aug–Oct. Anything active or with a count still shows; a button at the bottom shows them all.
- **Encounter hotspots** (admin): the busiest places with a bar per month for the last 12 months and "last 3 months vs the 3 before".

## v2.34.0
- Menu → **Colors**: Original, Flexoki Light, Flexoki Dark or Flexoki Auto (follows the phone's light/dark setting). Each phone keeps its own choice. The sign-in screen follows it too.

## v2.33.1
- Homeless encounters on the map (admin only): every spot is the same size dot with the number of encounters written inside ("23", "4"), instead of dots that grew with the count and made one spot by I-70 cover the map.

## v2.33.0
- **Remove a park from the map.** A park or pool card has a 🗑 button (editors and admins): it takes that place off the map, the Places list, Fly over, Today's plan and every park list, for the whole team. Its mapped items, reports and history stay. **Places › Removed places** (at the bottom of the list) puts it back. Places you added yourself are still deleted with ✎ Edit.

## v2.32.1
- Fix: the Reports screen could get stuck with its bottom bar halfway up and blank space below (Android sometimes misses the "keyboard closed" resize). The page now measures the real screen height on every change, when you come back to the app, and on the first tap; the Android app also tells the system to resize pages for the keyboard (`adjustResize`).

## v2.32.0
- **🔔 Waiting on you** (new bell at the top right of the map): one number for everything that needs someone, and one list saying what each thing is, where, and how long it has waited. Tap a line to go straight to it: field reports not Done, overdue dates (tasks, backflow tests, meter reads, trees), open Safety tasks, resident reports to review, low supplies, changes that couldn't upload. Colors: green new, amber 3+ days, red a week+ or safety. `waiting.js`.
- Work tiles: the **Reports** tile names the oldest open report and its age ("2 open · oldest: Bathroom hook · The Cube · 11 days"); its badge is green, amber or red by age; tap a badge to go straight to what it counts (one report opens directly).

## v2.31.1
- Fix: a bulk edit no longer opens a repair task for every item by itself. Setting several items to Needs repair (or worse) now asks once whether to open a task for each. Supplies never get repair tasks. (20 stray "Repair:" tasks for supplies, made on Dec 18, were deleted.)

## v2.31.0
- **Fly over is a mini pill** at the top, between the planet and globe buttons, instead of a big card: pause / play (the ring around it fills as the tour goes), the place name, count (14/85) and up to four **picture icons** for its amenities (bench, playground, splash pad, shade, dog bags, trail...), next and close. Tap the pill for Back, speed and the place's details in words. 20 more amenity icons in `icons/3d/`; `window.PU_amIcons` maps amenity words to icons for reuse.

## v2.30.3
- Slides say just **Facilities** (was Central Park Facilities in v2.30.2).

## v2.30.2
- Facilities Monthly Impact slides say **Facilities** (title slide, the footer on every slide, and the file's author and company) instead of Central Park MCA.

## v2.30.1
- The director's report is now **Facilities Monthly Impact** everywhere in the app too (Work tile, page heading, browser tab, PDF and PowerPoint names, title slide), matching the web page at `/facilities-impact/`. The `#impact` link still works.

## v2.30.0
- **Record history.** The database now logs every add, edit and removal of an item (who, when, what changed: condition, name, notes, park, moved, shape, photos and form fields), from every phone, T-Deck and Bomba (table `pu_item_history`, trigger `items_history`; you see history only for items you can see). **🕘 History** on each item's card.
- **Activity** (Work › Office): the team's latest changes, filter by range, person, park or kind of change, tap one to open the item, **CSV** export.
- **Photo stamps.** New photos get the date, time, park, item and GPS burned into the bottom. Switch on each item's card (on by default).
- **Bulk edits.** Assets list › **Select**: tick items (or Select all), then set their condition, move them to another park, or remove them together.
- The Mapbox logo and credits button moved from behind the dock to the top left (they must stay on the map).

## v2.29.1
- Readable on the light theme: the pool buttons on a pool's card (Plant 3D, PoolCommand, Aquatics Tech) were pale cyan on white; now dark teal on light blue. Also fixed pale leftovers from the dark themes: the red urgent card button, walk GPS and saved / not saved labels, offline status chips, the team-sync request note, and the USB GPS panel (now a light sheet).

## v2.29.0
- **Edit lines on any property.** The park layer bar has a **✏️ Edit** switch: with it on, tap any line or outline (for example sidewalks from OpenStreetMap) to edit it right on the map. Drag a point to move it, drag a small midpoint dot to bend the line, tap a point then **Delete point**, or **Remove line**. Undo steps back through every change. Edit turns on by itself after adding sidewalks from OpenStreetMap. The same point dragging works in Edit shape for every line and outline.
- **Work screen**: opens to just the four headings (Today, Field, Pools, Office), no Most used row. Today's plan is under Today; Reports and Resident reports moved to Office. An active snow storm opens Field by itself.
- **Faster map**: the map no longer keeps a copy of every frame (it was only needed for the Download map picture, which is now taken at the moment of drawing). Smoother panning, especially with 3D models.
- **Sync fix**: if the server turns down one record, the rest of the batch still uploads (before, one bad record failed the whole batch every minute and left its photos with nothing to attach to). Records it can't take are set aside, retried after 6 hours or when edited, and shown in Team sync. Photos wait until their item is uploaded.
- Bomba's server (pu-mcp 1.6.1) remembers a checked key for 10 minutes, so voice answers skip a database trip.

## v2.28.0
- **Impact photo stars**: the ParkPoolCheck phone app lets crews star their best issue photo (`doc.star` on the Field Report). The Impact report now picks starred photos first for each area.
- **Today's plan for the T-Deck**: opening Work › Today's plan saves its top 5 parks as one record (`plan-today`, new work type `plan`), which the T-Deck (v1.8) and the phone app read after syncing. The phone writes the same record after each sync.

## v2.27.1
- Fix: the **Link for the director** on MCA Monthly Impact (and the Live screens share link) gave a 404 when copied from the phone app, because the app runs its pages at a private address (`/park-universe/`) that only exists on the phone. Both links now always point at the public web map, `https://bombarules.github.io/ParkUniverse/`.

## v2.27.0
- **More picture icons**: every item in the ⋮ menu (map look, 3D models, team sync, Work, map layers, download, offline map, copy pins, USB GPS, home screen, update) and the Reports home (New report, Check-in history, Today, Safety and high, Open, In progress, Done, and each plan theme). 16 more 3D icons in `icons/3d/`.

## v2.26.0
- **Sage light theme** on every screen: soft gray-green background, white cards, forest green main buttons (replaces Cobalt). Reports stays light even when the phone is in dark mode. Easier to read in sun.
- **Picture icons**: 3D icons (Microsoft Fluent Emoji 3D, MIT license, in `icons/3d/`) on the dock, the park-card layer buttons, every Work tile and the Work section headings, added by `icons3d.js`. Anything without a picture keeps its symbol.

## v2.25.0
- **Work in sections.** Work opens to your **4 most-used tiles** (it learns from what you tap; starts with What's due, Today's plan, Tasks and Reports) and four headings: **Today, Field, Pools, Office**. Tap a heading to open or close it; the app remembers which are open. A heading shows the total count of its tiles and turns red if anything inside is urgent. An active snow storm always shows on top.

## v2.24.1
- Fewer colors: every Work tile is the same navy with silver icons, and the Reports count tiles are plain cards. Cobalt blue is kept for main buttons only; red still marks urgent badges.

## v2.24.0
- **Cobalt redesign** on every screen: midnight navy, cobalt main buttons, silver Fly / Add buttons (replaces Graphite lime).
- New font, **Manrope** (bundled in `fonts/`, works offline; SIL Open Font License), on the map, Work, Reports and Live screens.
- Bigger, roomier panels: taller Places and Assets sheets with larger headings, bigger list rows, search and filter chips, a taller dock with bigger icons, bigger park-card buttons, larger Work tiles, larger app icons and menu rows.

## v2.23.0
- **Graphite lime theme** replaces Orchid Dusk on every screen (map buttons and dock, Places, Assets, park card, Fly over, Apps, Work, Today's plan, Park visits, Reports, Live screens): steel gray, electric lime main buttons, steel Fly / Add buttons. High contrast for reading outdoors. Map markers keep their colors.

## v2.22.0
- **Orchid Dusk theme** across the whole app: the map buttons and dock, Places, Assets, the park card, Fly over, the Apps drawer, Work (and Today's plan, Park visits), Reports and Live screens all share one look: plum night background, orchid-to-periwinkle main buttons and rose for Fly / Add. Replaces the teal map buttons and the Sunrise orange on Work and Reports. Map markers keep their colors.

## v2.21.0
- **Work** opens borderless and full screen (no rounded edges or border), on phones and computers.

## v2.20.1
- The Impact report is now called **MCA Monthly Impact** (Work tile, page heading, browser tab, slides title and PDF / PowerPoint file names). The `#impact` link is unchanged.

## v2.20.0
- Impact report → **⬇ Slides**: a PowerPoint deck in the director's format for the month or year shown. Title, At a glance,
  one slide per area (one number that matters with the change from the period before, a photo, the "who it helped" sentence,
  top highlights and a quote from that area; the whole-year deck adds a bar chart by month), testimonials ("In their
  words") and a closing slide. Areas with nothing logged get a slide to fill in. Speaker notes carry the highlights.
  Built on the phone with PptxGenJS (`vendor/pptxgen.bundle.js`); on Android it opens "Save as".
- **Testimonials** ("In their words" on the Impact report): admins and editors add what residents, visitors and staff said,
  who said it, the area, park and date, and must confirm the person said it's OK to share. Stored as `testimonial`
  records, so they sync, print and go into the slides.

## v2.19.0
- **Today's plan** (Work › 🧭 Today's plan):
  - **Needs attention**: every park and pool gets a score from the last 30 days, with the reasons listed: open repair
    tasks (safety and high count more), open field reports, mapped items needing work, days since the crew last checked
    in, and park-sign visits compared with the crew time the park got.
  - **Route for today**: the top 5, 8 or 12 parks in driving order from your location (nearest next, then untangled so the
    route doesn't cross itself), ticked off by today's check-ins, with Google Maps directions and Show on map.
  - Tap a park for its numbers, its tasks, or Park visits.

## v2.18.0
- **Park visits** (Work › Park visits): visitor counts from the QR code on park signs. Opening the sign page counts one visit
  per phone per park every 2 hours (Supabase `pu_visits`, written only through `pu_visit_log` / `pu_visit_party`); residents
  can add who's with them (adults, kids, dogs) and what brought them. Nothing personal is stored.
  - Parks ranked by visits for a month, change from last month and the same month last year (same days while a month is
    still going), rank and comparison with the average park, busiest days and times, 12-month chart, crew time on site.
  - **Zones**: name a zone and draw it on the map (new "Park zone" shape). Each zone can have its own sign
    (`report.html?p=Park&z=Zone`), so big parks show which parts get used; zone rows also count mapped items inside.
  - **Neighborhood** card: US Census ACS 5-year data for the census tracts within 800 m of the park (people, kids, median
    age, households, owners and renters, who moved in during the last year, population change since 2022), fetched on the
    phone from api.census.gov and tigerweb.geo.census.gov and kept for 30 days.
- Park signs now say "Welcome! Scan me" (count a visit or report a problem). Existing signs keep working and start counting.
- Today card on Reports no longer counts park pin moves as "park issues".

## v2.17.0
- **Impact report** for the executive director: Work → **🌟 Impact report**, or the link
  `https://bombarules.github.io/ParkUniverse/#impact` (add `=2026-11` for one month or `=2026` for the whole year).
  One page set out by his six areas: Aquatics, Communications, Administration / Finance, General community changes,
  Maintenance / public spaces and Events. Each area shows one number that matters, the change from last month, a photo,
  a sentence about who it helped and the top highlights. The whole-year view adds a bar per month for each area.
- Built from what the team already logs: field reports by category (Pools → Aquatics; Signs, Contacts, Maps →
  Communications; HR, Days, Cool → Administration; Residence, Graffiti, Security, Cops, Homeless, Abandoned vehicles →
  Community; Events → Events; everything else → Maintenance), plus check-ins (crew hours, pool visits), repairs,
  storms, backflow tests, supply uses and resident reports from park signs.
- Admins and editors can tap **✎ Who it helped** to write each area's sentence and 📷 next to a highlight to pick its
  photo. Both sync to the team. The director signs in with a **Viewer** account: he can read and Print / PDF, nothing else.

## v2.16.0
- Reports home: a **Today** card lists everything logged today, not only reports: places checked in (duplicates from two
  loggers count once), new reports, park issues, checklist steps, supply uses and T-Deck marks.
- The Done tile counts reports finished **this month** ("Done in December · 406 all time"), so the 2026 photo backlog
  doesn't hide recent work.
- Also includes Time sheets, Daily wrap-up and Supplies (#35), which shipped as build b57 without a version bump.

## v2.15.1
- Check-in history shows **one row per visit** when two loggers recorded it (Park Universe's background check-in and the
  Park Check phone app): same person, same place (e.g. "F-15" and "F-15 Pool"), overlapping times. The row runs from the
  first arrival to the last departure and keeps both notes. Nothing is deleted; it's only shown merged.

## v2.15.0
- **USB GPS with WAAS** for the web map on the UMPC or a Windows PC (Edge or Chrome): Menu ⋮ → USB GPS (WAAS)…
  See "USB GPS with WAAS on the UMPC / a Windows PC" below.

## v2.14.2
- Pool reports: a contractor visit says "GPS with WAAS" when the T-Deck clocked in with WAAS satellite corrections (Pool Check v4.5).

## v2.14.1
- **Page icons.** Each web page now has its own icon, so Chrome shortcuts and tabs no longer all show the site's
  default icon: Park Universe, Reports and the resident report form use the app's planet icon, the Central Park MCA
  parks map has a green map pin, and Aquatics, Pool Plant, PoolCommand, Metro Governor and Bomba Live use their
  launcher icons. Icons live in `assets/icons/`.

## v2.14.0
- **Sunrise safety theme** for the Work screen and Reports: warm charcoal with safety orange, so the two match.
  Work tiles are tinted by kind (amber for what's due and reports, blue for irrigation, green for pools, red for
  homeless encounters and resident reports). Reports keeps a warm light version when the phone is in light mode.

## v2.13.1
- A T-Deck mark whose GPS fix used WAAS (free satellite corrections, `props.fix = "waas"`) shows "GPS ±m · WAAS" on its card.

## v2.13.0
- **Contractor role** for people who map irrigation with an Irrigation Check T-Deck. Set it in Team sync → People.
  A contractor sees only irrigation marks and the park outlines, can add irrigation marks only from a T-Deck
  (`td…` ids), can change or delete only their own marks that nobody has touched since, and never sees the rest
  (tasks, reports, homeless encounters). In the app a contractor account is view only.
- Irrigation list: **📟 T-Deck**, **Needs review** and one chip per contractor to filter the marks sent from T-Decks.
  Rows show "📟 company" (with ✓ once reviewed).
- A T-Deck mark's sheet shows who sent it, its GPS accuracy (±m), and **✓ Mark reviewed** (saves who and when; Undo).
  Once reviewed, the contractor's T-Deck can no longer change or delete it.
- Pool Check T-Decks still sign in with an **editor** account (their check-ins and pool records are outside the irrigation
  layer); don't switch those logins to Contractor.

## v2.12.0
- Pool Reports for the boss: a pool's 📝 Reports shows each contractor visit sent from the Pool Check T-Decks (who, clock in
  and out, time on site, GPS) with the readings, checklist steps and log entries made during it, and Print / PDF.
  Work → Pool reports shows who is on site now at every pool. See "Pool reports from the contractors' T-Decks".

## v2.11.2
- Check-in history shows whether your visit log is running (and where you are), or why not (old app version, website,
  switched off, not started yet). It also picks up visits the phone logged with the screen off right away, without
  waiting for the map to open.

## v2.11.1
- **Sync fix:** downloading changes from the team could skip rows when a big upload gave hundreds of rows the same
  time stamp (a computer showed 56 open reports while the server had 3). Paging now goes by time stamp and id, and every
  phone and browser reads everything once more after this update to pick up anything it missed. Unsent local changes
  are kept.

## v2.11.0
- **Visits are logged with the screen off (Android app).** A location foreground service (`VisitService`, with a
  "Park Universe is logging visits" notification showing where you are) runs the same arrive/leave rules as before.
  Each visit is sent to the team right away with your last sign-in token; if that has expired or there's no signal it
  waits on the phone and is saved the next time the app opens. Turning off **Log my visits automatically** (Reports ›
  Check-in history) or signing out stops it. On the website it still only works while the map is open.
- Permissions: location (and notifications on Android 13+) are asked for once. No "all the time" location permission
  is needed: the service is started while the app is open.

## v2.10.20
- **Automatic check-ins** fill Reports › Check-in history. While Park Universe is open on a signed-in phone it records a
  visit when you arrive at a park or pool (2+ readings within 150 m over 2 minutes) and ends it when you leave (no
  reading within 250 m for 3 minutes, or arriving somewhere else). A visit left open when the app closed ends at the
  last time you were seen there. Only arrival and leaving times are kept, never a trail; nothing runs in the background.
  Each person can turn it off with **Log my visits automatically** in Check-in history.

## v2.10.19
- **Check-in history is back** in Reports (history only, no icon): who is checked in now and the history by person,
  dates and property. There is still no check-in tile, so it fills only once check-ins are recorded again.

## v2.10.18
- **Crew check-in removed:** no Work hub tile and no Check-in history in Reports. (No check-ins had been made.)

## v2.10.17
- The Check-in history tile in Reports has no icon, just its name.

## v2.10.16
- Reports › **Check-in history** is history only: who is checked in now and the history (by person, dates, property).
  No check-in buttons there. Checking in is back on the **🙋 Crew check-in** tile in the Work hub, right after Reports.

## v2.10.15
- Reports › **Check-in history** (renamed from Crew check-in): a **History** section near the top lists check-ins by day
  with in/out times, hours and a total per day. Pick **Me**, **Everyone** or one person, the last 7 days, 30 days or all
  time, and filter by property. Still open ones are marked **Now**. The property list with Check in buttons follows.

## v2.10.14
- **Check-in is its own screen inside Reports** (tap 🙋 Crew check-in on the Reports home screen):
  - Every property in the report list (7 pools, 72 parks) with a **Check in** button (or **Move here** if you're checked
    in somewhere else). Each shows when you were last there, when the crew was last there, and visits this week.
  - Filters: All, **Nearest** (sorted by distance from where you are), **Not visited this week**, **Where I've been**.
  - **Where I've been:** your own history by day, with in/out times and hours, and this week's total.
  - Who is checked in now, and **Check out** for yourself. Uses the same synced check-ins as the map's check-in screen
    (weekly hours and the printable timesheet stay there). `field-reports.html#crew` opens it directly.

## v2.10.13
- **Crew check-in moved into Reports:** a 🙋 Crew check-in tile sits under **New report** on the Reports home screen and
  shows who is checked in (and where you are). It opens the check-in screen on the map, which has a **📝 Reports** button
  to go back. It is no longer a Work hub tile. The map also opens any added tool from a link: `index.html#tool=<id>`.

## v2.10.12
- **🙋 Crew check-in** sits right after **Reports** in the Work hub (hub tiles can now be placed after another tile).

## v2.10.11
- VoluntTold is renamed **Reports** (Work hub tile, Apps tray, page title, CSV file name).
- Reports has a **‹ Map** button at the top of its home screen that goes back to the map; other screens keep their
  Home / Reports / Cancel back button.

## v2.10.10
- **Field Reports is now VoluntTold.** The Work hub tile, the Apps tray and the page itself use the VoluntTold look and
  name, and keep everything Field Reports did: reports sync with the team, the 2026 photo reports are all there, park
  cards and map items still open it, and OneDrive backup and restore are still on its home screen.
- The old stand-alone VoluntTold app (phone only) now opens the synced one. Any reports made in it are moved into the
  shared reports once, the first time VoluntTold opens on that phone.

## v2.10.9
- **🙋 Crew check-in** (first tile in the Work hub): check in when you start at a park (it suggests the nearest one from
  your location) with an optional note, check out when you leave, or **Move to another park** to do both at once.
  Everyone sees who is checked in where right now, today's visits, and hours per person for this week and last, with a
  printable timesheet (Mon–Sun). Admins can check someone out; anyone can close a check-in left open over 14 hours
  (it closes at 8 hours). Location is read once at check-in; nobody is tracked. Check-ins sync like tasks.

## v2.10.8
- **🏕 Homeless** is now a row in Map layers (admins only), so the encounters layer turns on and off with the others.
- **Move pins:** tap a purple circle and choose **Move this spot** to move every encounter at that place, or open one
  encounter and choose **Drag the pin on the map**. Drag the pin or tap the map, then **Save spot**. A moved pin is no
  longer marked as guessed.

## v2.10.7
- **Homeless encounters (admins only):** a Work hub tile and a purple map layer, one circle per place sized by how many
  encounters were logged there (a hollow circle means the place was guessed from a photo description). Tap a circle for
  the dates, or open the list to filter by month, add one at your location or the map center, edit or delete.
  They live in their own server table (`pu_encounters`) that only admins can read or change, so they never reach
  editors, viewers, the shared sync or the offline cache. Starts with the 51 encounters from the 2026 photos.

## v2.10.6
- Sync sends big batches in pieces of about 1.5 MB, so restoring a large Field Reports backup (hundreds of reports with
  photos) uploads reliably.

## v2.10.5
- Desktop and tablet: the park card sits at the bottom center like on the phone (it was a small box in the top right),
  a little larger on big screens, and the map keeps the chosen park in view above it.

## v2.10.4
- Ended storms can be edited: open a park in the storm and tap **✏️ Edit boxes** (admins and editors) to tick or untick
  its boxes and change crew hours and ice melt. Boxes ticked after the storm ended say "added after the storm",
  on screen and in the storm log CSV.

## v2.10.3
- Snow storms: **Mailboxes cleared** is its own check, next to Whole park cleared (or after the mapped items), at the parks
  whose mailboxes the crew clears: Harvest, Pizza, Wicker, Butterfly, Spectator, Quilted Garden and Maverick Pool.
  To change the list, open a park in a storm and use **Mailboxes here to clear** (shared with the team).
  It appears in the storm log CSV too.

## v2.10.2
- The ⋮ menu scrolls when it is taller than the screen, so Check for update and the version line are always reachable.

## Pool reports from the contractors' T-Decks (Pool Check)
Park Universe is the boss view. Contractors carry a T-Deck Plus running **Pool Check** (private repo `PoolCheck`).
It clocks them in and out at each pool by GPS (with WAAS corrections), and **Send** on the T-Deck uploads into the `items` table.
Pool Check needs an **editor** login: a Contractor login can only write irrigation `td…` marks (Irrigation Check) and Pool Check refuses it.
It never overwrites a row: new records use ignore-duplicates, and a visit sent while on site is closed by a patch that only matches while `props.outAt` is still null:
- every clock in / out as a **check-in** (`checkin`, props `who, inAt, outAt, minutes, inBy, outBy, source: "pool-check"`, GPS in lat/lng).
  A T-Deck that sends while clocked in shows as **on site now**; its next Send closes the visit;
- readings, shift log / parts / incidents, opening checks, filter and flow, water balance, bather counts, visits and each pool's status
  (`poolread, poollog, poolcheck, poolvisit, poolfilter, poolwater, poolcount, poolstatus`);
- Winterizing / Opening checklist ticks (same records as Work → Pool checklists).

Where the boss sees them:
- A pool's card → **📝 Reports** ("· on site" when a contractor is there): each visit is a report (who, clock in and out,
  time on site, GPS and whether WAAS was in use, by GPS or by tap) with what was done during it: readings, checklist steps, log and parts, filter,
  water balance, bather counts. Tap a visit for the full report and **Print / PDF**. The pool's Field reports are one row inside.
  Tabs list every reading, log entry and so on, newest first.
- **Work → Pool reports**: who is on site now and every pool with its last visit, status and latest chlorine and pH.
- **Reports → Check-in history** lists the T-Deck visits with the phones' check-ins.
- Code: `Orbit/app/src/main/assets/pooldata.js` (types are in `assets.js`, the card button in `ops.js`).

## T-Deck Plus: ParkCheck (v2.3)
`ParkCheck-T-Deck/` is the firmware for the LilyGO T-Deck Plus that goes with Park Universe: GPS check-in and
check-out at the 72 parks and 7 pools, safety checks, issues and notes, and mapping assets with the app's own layers,
types, icons and condition words. To install, flash `ParkCheck-T-Deck-Plus-v2.3.bin` at address 0x0 with
esptool-js (steps in `ParkCheck-T-Deck/README.md`). Its `assets.csv` goes into Park Universe with
`ParkCheck-T-Deck/tools/assets_to_sql.py`, and the items show up on the next Team sync.
If types are added to the app, re-run `tools/make_icons.py` so the T-Deck matches.

## v2.10.1
- New asset types: Bike rack, Goal or hoop, Fence or gate, Hose bib; Snow depth points in the Snow layer.
- The web map's menu shows its real version (it used to say v2.0).

## Offline map with storage (v2.10)
Menu ⋮ → **Offline map…** (also a tile under **Work**).
- **Download for offline** saves the satellite photo of every park onto the phone: **Standard** (about 27 MB) or
  **Sharpest** (about 94 MB, close enough to see benches and paths). It covers 250 m around each park, 800 m around
  Central Park, anything mapped outside them, and the whole area zoomed out. It runs in the background with a progress bar
  and Cancel; **Update saved map** later fills any gaps and adds newly mapped spots.
- With no signal the map switches to the saved photo by itself, with every park, item and label drawn on top.
  Places you look at while online are kept too.
- **Preview the offline map** shows the saved version while you're online; **Delete** removes it (your work stays).
- **Your work on this phone** lists mapped items, photos, field reports, space used, and changes waiting to upload.
  Everything done without signal is saved on the phone at once and uploads by itself when you're back online.
  The app also asks Android to keep this storage so it's never cleared to make room.
- A **📴 No signal** pill at the top shows when you're offline and how many changes are waiting.
- Satellite photo: USGS The National Map (USDA NAIP orthoimagery), public domain. It's saved inside the app's private
  storage and removed if the app is uninstalled. Street names from the normal map aren't included.
- Files: `OfflineTiles.java` (saving and serving the map pieces), `offline.js` (the screen), `glyphs/` (label font,
  Open Sans, Apache 2.0). The web version shows the screen but can't save the map; that needs the phone app.

## New PoolCommand (v2.45)
- The built-in PoolCommand has the new navy and gold look: a photo card for each pool, plus Pools, Schedule, Alerts and Settings tabs.
  Readings, parts and logs already saved in Park Universe carry over.
- It is the page from the PoolCommand repo (2.2) with the link that opens straight to a pool. Files: `apps/pool-command.html` and
  `apps/pool-command/` (photos and font). It keeps its own data, separate from the standalone PoolCommand app.

## Park Pool Check on the phone
The T-Deck's Park Check and Pool Check as a phone web app: `https://bombarules.github.io/ParkUniverse/parkpoolcheck/`
(folder `Orbit/app/src/main/assets/parkpoolcheck/`, published by the same Pages job as the web map).
Open it on the phone, Add to Home Screen, allow Location. Data stays on that phone (More > Save backup).

## USB GPS with WAAS on the UMPC / a Windows PC (v2.15)
- Web map in **Edge or Chrome** on a computer: Menu ⋮ → **USB GPS (WAAS)…** → **Connect USB GPS**, pick the GPS
  (it may show as "USB Serial", "u-blox GNSS" or a COM port). Any USB GPS that sends NMEA works (u-blox, MediaTek, SiRF);
  it does **not** need to be a Windows location sensor. The baud rate is found automatically, and it reconnects by itself
  next time.
- **WAAS (free satellite corrections, built in)** is turned on each time it connects: u-blox `UBX-CFG-SBAS`
  (M9/M10 have SBAS on from the factory), MediaTek `PMTK313,1` + `PMTK301,2`, SiRF `PSRF151,01`. u-blox is also asked
  for NMEA GST, so the ± accuracy comes from the receiver instead of an HDOP estimate.
- While it has a fix, everything that uses the location (blue dot, Save GPS spot, Walk a park, photos, visits) gets the
  USB GPS position. A chip bottom-left shows **USB GPS ±m · WAAS** (green = WAAS, yellow = plain GPS, red = no fix);
  tap it for satellites, HDOP, the WAAS satellites heard (PRN 131/133/135/138 over North America) and the position.
- Items saved from a WAAS fix get `props.fix = "waas"`, the same as T-Deck marks, so their card shows "GPS ±m · WAAS".
- Not in the Android app (no Web Serial there); phones keep using their own GPS. Code: `assets/usbgps.js`.

## Handheld layout and keyboard shortcuts (v2.46)
- **Handheld layout** turns on by itself on short, wide screens (a UMPC like the UB02 at 115% scaling, a phone held
  sideways): the dock becomes a slim row, the round buttons shrink, and the ⋮ menu, park card, Places, Work and Assets
  open as side panels so the map stays visible. Menu ⋮ → **Layout** switches it: Handheld when it fits / Handheld / Standard.
  **H** hides the dock and buttons for a full-screen map (tap ▴ or press H to bring them back).
- **Keyboard shortcuts** (when you're not typing in a box): `/` search, `M` menu, `P` Places, `F` Fly over, `A` Assets,
  `W` Work, `L` Live, `1`–`6` dock buttons, `D` What's due, `S` Storm, `T` QR tags, `G` USB GPS, `C` my location,
  `V` whole community, arrows move the map (Shift = farther), `+`/`−` zoom, `H` hide bars, `Esc` close, `?` the list.
  In the menu and lists ↑/↓ move between items and Enter opens one; ↓ from the search box goes into the results.
- Code: `assets/handheld.js`.

