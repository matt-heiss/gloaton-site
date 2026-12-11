# gloaton.com

The website for Gloaton (formerly HybridSplits), served by GitHub Pages at https://gloaton.com: the landing page, Support, Privacy Policy and Community Terms.

- **Shared app links are on go.gloaton.com and go.hybridsplits.gloaton.com** (repo `matt-heiss/hybridsplits-links`). Gloaton 2.4 and later open both; earlier versions open only the old one. That site keeps the link file (`.well-known/apple-app-site-association`) and the page for links opened without the app, and forwards its other pages here.
- **The Gloaton mark and wordmark** are inline SVG in `index.html` and `404.html`, drawn from the app's `Shared/SplitMark.swift` and `Shared/Wordmark.swift`. The icon images (`img/icon-256.png`, the favicons and `img/og.png`) come from the app's `Icon/AppIcon.icon`.
- **Launch day:** change `data-store="soon"` to `"live"` in `index.html` and `404.html` to show Apple's App Store badge and a desktop QR code.
- **Privacy and Terms** are written from the app repo's `docs/` by `tools/policy-pages.py`. Run it against this folder after changing either doc.
- **`admin/`** is the admin dashboard (numbers, growth charts, push notifications, gym page claims, Verified Coach badges and, from 2.1, counts of messages and message requests, never their text, and, from 2.2, counts of races sent to coaches and of race plans and sessions coaches sent, never the splits or plans themselves), for accounts in the backend's `private.admins` only; the database enforces that, so the page holds no secrets. It's kept out of search engines (`robots.txt` and a `noindex` tag). See the app repo's `supabase/README.md`, "Admin dashboard".
- **Gym names in `admin/`** come from Apple Maps through MapKit JS once `MAPKIT_TOKEN` in `admin/admin.js` holds a MapKit JS token restricted to gloaton.com (never a private key). Until then gyms show by Apple place ID with an Apple Maps link.
- **Near Me in `admin/`** (from 2.3) lists each metro's counts against the bar the database sets (`admin_discovery`) and has the switch that turns Near Me's map on or off there (`admin_set_discovery`). Counts and metro names only. Until that database update is live, the tab says so.
