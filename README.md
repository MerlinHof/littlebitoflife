# Little Bit of Life

A self-contained, password-protected Python/SQLite blog built as a true single-page app. Public pages, article reading, search, and the entire private studio transition instantly without document reloads.

## Run locally

Double-click `start.command`, or open a terminal in this folder and run:

```sh
python3 app.py
```

The site opens at <http://127.0.0.1:8004> and the private editor is at <http://127.0.0.1:8004/studio>.

On the first run, a secure random studio password is created. It is stored locally in `data/.studio_password` and printed in the terminal. Keep this file private.

## Publishing later

The app has no third-party Python dependencies. Put it behind an HTTPS reverse proxy, set `BIND_HOST=0.0.0.0` and `COOKIE_SECURE=1`, then point `little-bit-of-life.com` at the server. Keep the entire `data` folder private and backed up; it contains the SQLite database, uploaded images, session signing key, and password hash.

Security features include a strongly iterated PBKDF2-SHA256 password hash, signed HttpOnly studio sessions, CSRF protection, login throttling, parameterized database queries, upload type/size validation, escaped article and comment content, a restrictive content security policy, and local-only binding by default. Public comments and reversible likes use a separate double-submit CSRF token, same-origin checks, persistent hourly rate limits, and one-like-per-story enforcement. Visitor identities are stored only as keyed hashes derived from network and request context; raw IP addresses are never written to the database. The browser app communicates with a same-origin JSON API; uploaded images remain in SQLite rather than a public uploads folder.

## Design assets

The sky, scanned paper surface, satin bow, heart sticker, pressed flowers, masking tape, pink washi, dry-brush navigation and heading strokes, floral stickers, paperclip, and hand-drawn cloud doodle are project-local production assets under `static/`. Every article receives its own deterministic, smoothly generated SVG cloud silhouette. Its photo window is a mathematical inset of that exact silhouette, including the organic dividing seam, so the narrow paper margin stays aligned at every curve.

## Content storage

Articles, authors, gallery images, playlists, cover art, reader comments, likes, moderation blocks, the site name, and the sidebar reminder are stored inside `data/littlebitoflife.db`. Story URLs are generated automatically from titles, with clean numeric suffixes for collisions. Article bodies support Markdown, and each article can include a cover plus four additional captioned photographs per save. Portrait, square, and landscape gallery photographs are measured before the gallery appears, preventing masonry reflow and flicker. Comments can be deleted and visitors blocked or unblocked from `/studio`. To back up everything, stop the app and copy the complete `data` folder.
