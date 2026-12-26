#!/usr/bin/env bash
# Builds the signed "Gym or Home" APK. No Gradle and no Android SDK needed.
#
#   ./build.sh [output.apk]          default: ../dist/gym-or-home.apk
#
# On Debian/Ubuntu:
#   apt install aapt zipalign apksigner dalvik-exchange openjdk-21-jdk-headless zip unzip curl openssl
#
# Environment (all optional):
#   GYM_KEYSTORE  signing key, default ~/.gym-or-home/release.jks. Created with a random
#                 password in <keystore>.pass if missing. BACK UP BOTH FILES: Android only
#                 installs an update over the app if it is signed with the same key, and
#                 uninstalling the app deletes the training log.
#   ANDROID_JAR   Android 14 framework jar, default ~/.gym-or-home/android-all-14.jar.
#                 Downloaded from Maven Central if missing.
#   WEB_DIR       web app folder, default ../web
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
out=$(realpath -m "${1:-$here/../dist/gym-or-home.apk}")
web=$(realpath -m "${WEB_DIR:-$here/../web}")
keystore=$(realpath -m "${GYM_KEYSTORE:-$HOME/.gym-or-home/release.jks}")
framework=$(realpath -m "${ANDROID_JAR:-$HOME/.gym-or-home/android-all-14.jar}")
jar_url=https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
jar_sha256=6be2218c6a53fe3c57bc22ebdc723edcb7270a8a6f187545708aa5c0ed813977

say() { printf '\n== %s\n' "$*"; }
die() { printf 'build.sh: %s\n' "$*" >&2; exit 1; }

for tool in aapt zipalign apksigner dalvik-exchange javac keytool zip unzip curl openssl; do
  command -v "$tool" >/dev/null || die "missing tool: $tool"
done
[[ -f $web/index.html ]] || die "no index.html in $web"

repo=$(git -C "$here" rev-parse --show-toplevel 2>/dev/null || realpath "$here/..")
[[ $keystore/ != "$repo"/* ]] || die "the signing key must not live inside the repository: $keystore"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [[ ! -f $framework ]]; then
  say "Downloading the Android framework jar (about 130 MB, once)"
  mkdir -p "$(dirname "$framework")"
  for attempt in 1 2 3 4 5 6; do
    if curl -fsSL --connect-timeout 20 -o "$framework.part" "$jar_url"; then break; fi
    [[ $attempt -lt 6 ]] || die "download failed: $jar_url"
    sleep $((attempt * attempt * 3)) # Maven Central answers 429 when asked too often
  done
  echo "$jar_sha256  $framework.part" | sha256sum -c --quiet || die "downloaded jar has the wrong checksum"
  mv "$framework.part" "$framework"
fi

say "Resources and assets"
# aapt only needs these two files; handing it the whole jar is slower.
(cd "$work" && unzip -q "$framework" AndroidManifest.xml resources.arsc && zip -q0 framework.zip AndroidManifest.xml resources.arsc)
mkdir -p "$work"/{gen,classes,assets}
cp -RL "$web"/. "$work/assets/"
find "$work/assets" -name '.*' -mindepth 1 -prune -exec rm -rf {} +
# The empty ignore pattern stops aapt from silently dropping files such as _name or name~.
aapt package -f -m \
  -M "$here/AndroidManifest.xml" -S "$here/res" -A "$work/assets" -I "$work/framework.zip" \
  --ignore-assets '' -0 arsc -0 png -0 webp -0 woff2 \
  -J "$work/gen" -F "$work/app.apk"
(cd "$work/assets" && find . -type f -printf 'assets/%P\n' | LC_ALL=C sort) >"$work/want.txt"
unzip -Z1 "$work/app.apk" | grep '^assets/' | LC_ALL=C sort >"$work/got.txt"
diff "$work/want.txt" "$work/got.txt" || die "web files are missing from the APK"
echo "$(wc -l <"$work/want.txt") web files"

say "Java"
find "$here/src" "$work/gen" -name '*.java' -printf '"%p"\n' >"$work/sources.txt"
javac --release 8 -encoding UTF-8 -Xlint:all,-options,-deprecation,-classfile,-processing -Werror \
  -proc:none -classpath "$framework" -d "$work/classes" "@$work/sources.txt"
dalvik-exchange --dex --min-sdk-version=26 --output="$work/classes.dex" "$work/classes"
if grep -q LambdaMetafactory "$work/classes.dex"; then
  die "lambdas and method references crash on Android when built with dx; use anonymous classes"
fi
(cd "$work" && zip -qX app.apk classes.dex)

say "Align and sign"
if [[ ! -f $keystore ]]; then
  echo "Creating a new signing key: $keystore (keep it and its .pass file safe)"
  mkdir -p "$(dirname "$keystore")"
  (
    umask 077
    openssl rand -hex 24 >"$keystore.pass"
    keytool -genkeypair -keystore "$keystore" -storetype PKCS12 -storepass:file "$keystore.pass" \
      -alias gymorhome -keyalg RSA -keysize 3072 -sigalg SHA256withRSA -validity 18250 \
      -dname 'CN=Gym or Home'
  )
fi
[[ -f $keystore.pass ]] || die "password file missing: $keystore.pass"
# -p 4: resources.arsc must be stored uncompressed and 4-byte aligned for target 30+.
zipalign -f -p 4 "$work/app.apk" "$work/aligned.apk"
apksigner sign --ks "$keystore" --ks-pass "file:$keystore.pass" --min-sdk-version 26 \
  --v1-signing-enabled false --v2-signing-enabled true --v3-signing-enabled true \
  --out "$work/signed.apk" "$work/aligned.apk"

say "Verify"
zipalign -c -p 4 "$work/signed.apk" || die "alignment check failed"
unzip -Zv "$work/signed.apk" resources.arsc | grep 'compression method: *none' >/dev/null || die "resources.arsc is compressed"
apksigner verify --min-sdk-version 26 --verbose --print-certs "$work/signed.apk" >"$work/verify.txt" || die "bad signature"
grep -E '^Verif|scheme|SHA-256 digest' "$work/verify.txt"
grep -q 'v2 scheme.*true' "$work/verify.txt" && grep -q 'v3 scheme.*true' "$work/verify.txt" || die "v2/v3 signature missing"
aapt dump badging "$work/signed.apk" >"$work/badging.txt"
grep -E '^(package|sdkVersion|targetSdkVersion|application-label:|uses-permission|launchable)' "$work/badging.txt"
if grep -q android.permission.INTERNET "$work/badging.txt"; then die "INTERNET permission must not be there"; fi

mkdir -p "$(dirname "$out")"
mv -f "$work/signed.apk" "$out"
say "Done: $out ($(du -h "$out" | cut -f1))"
