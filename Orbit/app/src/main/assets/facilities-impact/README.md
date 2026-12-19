# Facilities Monthly Impact

The executive director's monthly impact report, as a small web page that opens on a phone.

- Pick a month, or a whole year (handy for the annual meeting), with the menu at the top.
- Six areas: Aquatics, Communications, Administration / Finance, General community changes, Maintenance / public spaces, Events.
- **Print / PDF** prints the page or saves it as a PDF (choose "Save as PDF" in the print window).
- Links open a period directly: `…/#2026-11` is November 2026, `…/#2026` is the whole year.

## Who can open it

Anyone with a Park Universe account that has the **Viewer**, **Editor** or **Admin** role. Sign in with the same email and password as Park Universe.
Editors and Admins also see **✎ Who it helped** (write a sentence for each area) and 📷 next to each highlight (use that report's photo for the area). These are saved with the team's Park Universe data, so the report inside Park Universe (Work > Facilities Monthly Impact) shows the same sentences and photos.

## Where the numbers come from

Everything is read from the Park Universe team database (Supabase): field reports and their status updates, crew check-ins, seasonal runs (pool closings, irrigation blowouts, snow events) and resident reports from the park-sign QR form. Field report categories are grouped into the six areas as listed at the bottom of the report. No data is stored in this repository.

## Where it's online

It lives in the ParkUniverse repository, in `Orbit/app/src/main/assets/facilities-impact/`, and is published with the Park Universe web map at
**https://bombarules.github.io/ParkUniverse/facilities-impact/**. Every change to `main` republishes it (the `web` job in `.github/workflows/build.yml`).

## Files

- `index.html`, `style.css`, `app.js`: the whole site, no build step.
- `vendor/supabase.js`: the Supabase client, copied from Park Universe.
