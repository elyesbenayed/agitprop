# Gym or Home

Personal Android app: log gym workouts, or follow a guided session at home. Works offline. The log stays on the phone and,
once linked, on your own PC. It is separate from the Agitprop application in this repository and shares no code with it.

- `web/` – the app (plain HTML, CSS and JavaScript), used by the phone and by the PC page. Open `web/index.html` in a browser to try it.
- `web/programs.js` – the ready-made gym and home sessions. Edit this to change them.
- `web/plan.js` – the personal plan: exercises, sets and reps from the answers (goal, experience, days, how the squat looks,
  push-ups, pain), and `SCIENCE`, the studies shown in the app with how sure each point is. Rules without good studies are
  marked as coaching habit. `web/coach.js` picks the next session and the next weight.
- `server.mjs`, `pc/` – the PC side: keeps the same log, serves the app, syncs with the phone. Node 22, nothing to install.
- `mcp/gym-mcp.mjs` – lets an AI assistant read the log and prepare sessions, through the server.
- `tools/exercises.txt` – which exercises are included; `tools/build_data.py` regenerates `web/data.js` and `web/img`.
- `android/` – the Android shell. `android/build.sh` builds the signed APK into `dist/` (requirements are listed in the script).
- `tests/` – `node tests/rules.test.js`, `node tests/pc.test.mjs`, and end to end in a browser `node tests/app.test.js`.

## On the PC

1. `node server.mjs`, then open http://127.0.0.1:4192. The log is `data/log.json`; `data/trash.jsonl` keeps what was replaced or deleted.
   Restart the server after changing anything in `web/`. Update the PC and the phone together: an older one does not know
   the plan's answers and drops them from its copy. Keep the `data` folder when you replace the files.
2. To let the phone reach it: Tailscale on both, signed in with the same account, then once on the PC
   `tailscale serve --bg --https=6443 http://127.0.0.1:4192`.
3. In the PC page's settings, scan the QR code with the phone's camera, or paste the code in the app's settings.

Changes go both ways whenever the app is open; the newest change of each session wins. Settings of the server, as environment
variables: `PORT`, `HOST`, `GYM_DATA` (data folder), `GYM_PUBLIC_URL` (the address for phones, when it is not found by itself).
For an assistant, run `node mcp/gym-mcp.mjs` as an MCP server over stdio; `GYM_URL` if the server is elsewhere.

The app has the internet permission only for this. It talks to the linked PC and nothing else, and plain http is accepted
only for home-network and Tailscale addresses. A phone needs the token inside the code; "Unlink all phones" replaces it.

## Updating the app

Updates install over the old version only when signed with the same key (`~/.gym-or-home/`, never committed) and with a
higher `android:versionCode` in `android/AndroidManifest.xml`. With a different key: save a backup in the app's settings,
uninstall, install, restore, and link the PC again.

## Credits

[Exercise data by RepDB (repdb.co)](https://repdb.co) – instructions and illustrations from the free tier, licensed for use
inside applications with this credit; they may not be republished as a dataset. Typeface: Archivo, SIL Open Font License
(`web/fonts/OFL.txt`).
