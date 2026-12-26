#!/usr/bin/env python3
"""Generate web/data.js and web/img from the RepDB npm package.

usage: npm pack @repdb/exercises@2026.11.1 && tar xzf repdb-exercises-*.tgz
       python3 tools/build_data.py path/to/package
"""
import json, shutil, sys
from pathlib import Path

pkg = Path(sys.argv[1])
root = Path(__file__).resolve().parent.parent
img = root / "web" / "img"
img.mkdir(parents=True, exist_ok=True)
db = {e["id"]: e for e in json.loads((pkg / "exercises.json").read_text("utf-8"))["exercises"]}

# Friendlier names than the dataset's gym shorthand.
RENAME = {
    "assisted-pull-ups": "Assisted Pull-Up", "single-arm-db-row": "One-Arm Dumbbell Row",
    "hip-adduction": "Machine Hip Adduction", "ohp": "Barbell Overhead Press",
    "knee-push-ups": "Knee Push-Up", "incline-push-ups": "Incline Push-Up", "wall-push-ups": "Wall Push-Up",
    "wide-grip-push-ups": "Wide Push-Up", "diamond-push-ups": "Diamond Push-Up", "pike-push-ups": "Pike Push-Up",
    "bench-dips": "Chair Dips", "bodyweight-reverse-lunge": "Reverse Lunge", "bodyweight-calf-raise": "Calf Raise",
    "doorway-chest-stretch": "Standing Chest Stretch",
    "single-leg-glute-bridge": "Single-Leg Glute Bridge", "machine-back-extension": "Back Extension Machine",
}
# Plain words instead of anatomy Latin.
MUSCLES = {
    "pectoralis_major": "chest", "anterior_deltoid": "front shoulders", "lateral_deltoid": "side shoulders",
    "posterior_deltoid": "rear shoulders", "triceps_brachii": "triceps", "biceps_brachii": "biceps",
    "brachialis": "outer biceps", "latissimus_dorsi": "lats", "trapezius": "traps", "rhomboids": "upper back",
    "erector_spinae": "lower back", "rectus_abdominis": "abs", "transverse_abdominis": "deep abs",
    "gluteus_maximus": "glutes", "gluteus_medius": "side glutes", "gastrocnemius": "calves", "soleus": "lower calves",
    "adductors": "inner thighs", "abductors": "outer hips", "infraspinatus_teres_minor": "rotator cuff",
    "forearm_flexors": "forearms", "forearm_extensors": "forearms", "tibialis_anterior": "shins",
}
def muscles(ids):
    return list(dict.fromkeys(MUSCLES.get(m, m.replace("_", " ")) for m in ids or []))

# Done one side at a time, although the dataset does not flag them.
ONE_SIDED = {"clamshells", "side-plank", "cable-pallof-press"}
# Text corrections: (old, new), applied to description, steps and tips.
CHAIR = "a sturdy chair pushed against a wall"
TEXT = {
    "bench-dips": [
        ("hands on a bench", "hands on a chair"), ("off the bench", "off the chair"), ("close to the bench", "close to the chair"),
        ("Sit on a bench and place your hands on the edge", "Push a sturdy chair against a wall, sit on it and hold the front edge")],
    "incline-push-ups": [
        ("on a bench or step", "on a chair or step"), ("toward the bench", "toward your hands"),
        ("on a bench or elevated surface", f"on {CHAIR}, or another raised surface")],
    "leg-press": [
        ("Release the safety catches and lower the platform", "Push the platform up to take its weight, release the safety catches if it has them, then lower it"),
        ("Repeat.", "Repeat, then lock any catches again before you take your feet off.")],
    "lying-leg-raise": [
        ("hands under your lower back or gripping a stable surface behind your head", "your hands flat beside your hips, or under your glutes for support")],
}
FIRST_TIP = {"cat-cow": "Breathe out and round your back up like a cat; breathe in, let your belly sink and look up."}
# Single pictures that do not show the movement get a second position from a related exercise.
FRAMES = {"cat-cow": ("cat-cow", "cat-stretch"), "burpees": ("jump-squat", "burpees")}


def fix(id_, text):
    for old, new in TEXT.get(id_, []):
        text = text.replace(old, new)
    return text


out = []
for line in (root / "tools" / "exercises.txt").read_text().splitlines():
    if not line.strip() or line.startswith("#"):
        continue
    id_, where, group, track = line.strip().split("|")
    e = db[id_]
    files = []
    flat = e["images"]["flat"]
    for key in ("start", "peak", "main"):
        if key in flat:
            src = pkg / flat[key]
            shutil.copyfile(src, img / src.name)
            files.append(src.name)
    if id_ in FRAMES:
        files = []
        for other in FRAMES[id_]:
            flat = db[other]["images"]["flat"]
            src = pkg / (flat.get("main") or flat["peak"])
            shutil.copyfile(src, img / src.name)
            files.append(src.name)
    out.append({
        "id": id_, "name": RENAME.get(id_, e["name_en"]), "where": where, "group": group, "track": track,
        "equip": e.get("equipment") or "", "uni": id_ in ONE_SIDED or bool(e.get("is_unilateral")), "level": e["difficulty"],
        "muscles": muscles(e.get("primary_muscles")),
        "also": muscles(e.get("secondary_muscles")),
        "about": fix(id_, e["description_en"]), "steps": [fix(id_, t) for t in e["instructions_en"]],
        "tips": ([FIRST_TIP[id_]] if id_ in FIRST_TIP else []) + [fix(id_, t) for t in e.get("tips_en") or []], "img": files,
    })
(root / "web" / "data.js").write_text(
    "// Generated by tools/build_data.py. Exercise data and illustrations by RepDB (repdb.co).\n"
    "window.EXERCISES = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n", "utf-8")
print(len(out), "exercises")
