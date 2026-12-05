# Park Universe — start here (shared by the ParkUniverse, NewUniverse and UMPC projects)

These three Claude projects all work on the same app. They stay in sync through **GitHub**, not through each other.

## The one source of truth
- **Code:** GitHub repo **bombarules/ParkUniverse** (the old name `All41` redirects to it).
- **Latest version (Dec 5, 2026):** **v2.10.1** — offline satellite map download, bike racks, goals/hoops, fences/gates, hose bibs, snow depth.
- **Data:** Supabase project **ParkUniverse** (`obfembzzqikqufuyniuc`) — items, photos, people and roles, resident reports.
  Every phone and every project uses this same database.

## Rules for every chat, in any of the three projects
1. **Start from GitHub.** Before changing anything, get the latest code from bombarules/ParkUniverse.
   Never build on a zip from an older chat — uploading it would erase newer work.
2. **One change set at a time**, then raise the version number (`versionCode` / `versionName` in `Orbit/app/build.gradle`).
3. **Finish by putting it back on GitHub** (upload the zip or merge the pull request) and add a short section to `README.md`.
4. If two chats changed things at the same time, the GitHub version wins; redo the smaller change on top of it.

## What's in the app (by version)
- v1.x — 3D Central Park map (Bubble's Mapbox map), 79 parks + 7 pools, fly-over, asset inventory with GPS and dated photos,
  app tray, layers: Assets, Trees, Irrigation, Fields, Snow; map downloads.
- v2.0 — Team sync (Supabase), admins/editors/viewers, OneDrive backup; forgot-password.
- v2.1 — Added properties (West, East, Burnett, Practice fields; The Cube; MCA Office) and ＋ Property.
- v2.2 — Move and turn parks and assets.
- v2.3–2.6 — Baseball diamonds (Burnett, East, West full; Practice infield-only with batting cages along the third-base line,
  just behind West's outfield fence).
- v2.7 — Work, pools/parks/Field Reports linked, update banner, web map.
- v2.8 — Sign in first, add to map, winter, team, offline, resident report QR signs.
- v2.9 — Water meters (MXU) with readings log; USB/Bluetooth tag scanners. v2.9.1 — meter form fits phones.
- v2.10 — Offline map: download the satellite photo of every park to the phone; work saved offline uploads later.
- v2.10.1 — New asset types: bike rack, goal or hoop, fence or gate, hose bib; snow depth points.

## Field layout notes (from Danny's marked-up maps)
- West Baseball Field: 2500 Dayton St, Aurora (39.7531056, -104.8748157), home plate southwest, facing northeast.
- Practice Field: just east/northeast of West; West's outfield backs up to Practice's infield; home plate at Practice's
  northeast corner; batting cages start at third base and run parallel to the left-field line, by Aurora Park (Elmira St).
- East Baseball Field: 9901 E 25th Ave, Aurora. Burnett Baseball Field: (39.8027833, -104.8740027).
- The Cube: 8371 E Northfield Blvd. MCA Office: 8351 E Northfield Blvd.

## Owners
Danny Chagolla — dchagolla@mca80238.com, bombarules@gmail.com (admins). The owner setup code is kept out of this doc on purpose.
