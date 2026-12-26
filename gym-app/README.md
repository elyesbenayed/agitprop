# Gym or Home

Personal Android app: log gym workouts, or follow a guided session at home. Works offline, keeps all data on the phone.
It is separate from the Agitprop application in this repository and shares no code with it.

- `web/` – the app (plain HTML, CSS and JavaScript). Open `web/index.html` in a browser to try it.
- `web/programs.js` – the ready-made gym and home sessions. Edit this to change them.
- `tools/exercises.txt` – which exercises are included; `tools/build_data.py` regenerates `web/data.js` and `web/img`.
- `android/` – the Android shell. `android/build.sh` builds the signed APK into `dist/` (requirements are listed in the script).
- `tests/app.test.js` – end-to-end test: `node tests/app.test.js`.

Updates install over the old version only when signed with the same key (`~/.gym-or-home/`, never committed) and with a
higher `android:versionCode` in `android/AndroidManifest.xml`. With a different key: save a backup in the app's settings,
uninstall, install, restore.

## Credits

[Exercise data by RepDB (repdb.co)](https://repdb.co) – instructions and illustrations from the free tier, licensed for use
inside applications with this credit; they may not be republished as a dataset. Typeface: Archivo, SIL Open Font License
(`web/fonts/OFL.txt`).
