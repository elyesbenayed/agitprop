/* Workout programmes. Plain script: sets two globals, no dependencies.
   All times are in seconds. "ex" is an exercise id from data.js.

   GYM_PROGRAMS: reps..repsHi is the rep range per set; timed exercises use secs.
                 For one-sided lifts the reps are per side.
   HOME_PROGRAMS: interval timer. rest follows each exercise, roundRest is
                 between rounds. One-sided exercises get an even work time of
                 40 s or more so the timer can call the switch at half time. */

window.GYM_PROGRAMS = [
  {
    id: 'gym-push', name: 'Push',
    blurb: 'Chest, shoulders and triceps; do two light bench sets before the first real one.',
    items: [
      { ex: 'rowing-machine', sets: 1, secs: 300, rest: 60 },
      { ex: 'bench-press', sets: 4, reps: 6, repsHi: 10, rest: 150 },
      { ex: 'incline-db-press', sets: 3, reps: 8, repsHi: 12, rest: 120 },
      { ex: 'dumbbell-shoulder-press', sets: 3, reps: 8, repsHi: 12, rest: 120 },
      { ex: 'lateral-raise', sets: 3, reps: 10, repsHi: 15, rest: 75 },
      { ex: 'tricep-pushdown', sets: 3, reps: 10, repsHi: 15, rest: 75 }
    ]
  },
  {
    id: 'gym-pull', name: 'Pull',
    blurb: 'Back, rear shoulders and biceps; start the rows light and build up.',
    items: [
      { ex: 'rowing-machine', sets: 1, secs: 300, rest: 60 },
      { ex: 'barbell-row', sets: 3, reps: 6, repsHi: 10, rest: 120 },
      { ex: 'lat-pulldown', sets: 3, reps: 8, repsHi: 12, rest: 90 },
      { ex: 'chest-supported-machine-row', sets: 2, reps: 8, repsHi: 12, rest: 90 },
      { ex: 'face-pull', sets: 3, reps: 10, repsHi: 15, rest: 75 },
      { ex: 'bicep-curl', sets: 3, reps: 8, repsHi: 12, rest: 75 },
      { ex: 'hammer-curl', sets: 2, reps: 10, repsHi: 15, rest: 75 }
    ]
  },
  {
    id: 'gym-legs', name: 'Legs',
    blurb: 'The one that is easy to skip; do two or three light squat sets first.',
    items: [
      { ex: 'stationary-bike', sets: 1, secs: 300, rest: 60 },
      { ex: 'squat', sets: 4, reps: 6, repsHi: 10, rest: 150 },
      { ex: 'romanian-deadlift', sets: 3, reps: 8, repsHi: 12, rest: 120 },
      { ex: 'leg-press', sets: 3, reps: 8, repsHi: 12, rest: 120 },
      { ex: 'seated-leg-curl', sets: 3, reps: 10, repsHi: 15, rest: 75 },
      { ex: 'machine-calf-raise', sets: 3, reps: 10, repsHi: 15, rest: 75 },
      { ex: 'cable-crunch', sets: 3, reps: 10, repsHi: 15, rest: 75 }
    ]
  },
  {
    id: 'gym-full', name: 'Full body',
    blurb: 'The best choice up to three times a week; do two light squat sets first.',
    items: [
      { ex: 'elliptical-trainer', sets: 1, secs: 300, rest: 60 },
      { ex: 'squat', sets: 3, reps: 6, repsHi: 10, rest: 150 },
      { ex: 'db-bench-press', sets: 3, reps: 8, repsHi: 12, rest: 120 },
      { ex: 'lat-pulldown', sets: 3, reps: 8, repsHi: 12, rest: 90 },
      { ex: 'romanian-deadlift', sets: 2, reps: 8, repsHi: 12, rest: 120 },
      { ex: 'dumbbell-shoulder-press', sets: 2, reps: 8, repsHi: 12, rest: 90 },
      { ex: 'plank', sets: 3, secs: 30, rest: 45 }
    ]
  },
  {
    id: 'gym-machines', name: 'Machines only',
    blurb: 'Whole body without a barbell; sit down, move the pin, push or pull, go home.',
    items: [
      { ex: 'stationary-bike', sets: 1, secs: 300, rest: 60 },
      { ex: 'leg-press', sets: 3, reps: 8, repsHi: 12, rest: 120 },
      { ex: 'chest-press-machine', sets: 3, reps: 8, repsHi: 12, rest: 120 },
      { ex: 'lat-pulldown', sets: 3, reps: 8, repsHi: 12, rest: 90 },
      { ex: 'seated-leg-curl', sets: 3, reps: 10, repsHi: 15, rest: 75 },
      { ex: 'machine-shoulder-press', sets: 2, reps: 8, repsHi: 12, rest: 90 },
      { ex: 'chest-supported-machine-row', sets: 2, reps: 8, repsHi: 12, rest: 90 },
      { ex: 'cable-crunch', sets: 2, reps: 10, repsHi: 15, rest: 75 }
    ]
  }
];

window.HOME_PROGRAMS = [
  {
    id: 'home-barely', name: 'Barely moving',
    blurb: 'Six minutes on the floor, half of them lying on your back.',
    energy: 1, quiet: true, rounds: 1, roundRest: 0,
    items: [
      { ex: 'glute-bridge', work: 40, rest: 20 },
      { ex: 'dead-bug', work: 40, rest: 20 },
      { ex: 'supine-spinal-twist', work: 50, rest: 20 },
      { ex: 'bird-dog', work: 40, rest: 15 },
      { ex: 'cat-cow', work: 40, rest: 15 },
      { ex: 'childs-pose', work: 40, rest: 10 }
    ]
  },
  {
    id: 'home-stretch', name: 'Stretch',
    blurb: 'From your neck down to your hamstrings, slowly, ending flat on your back.',
    energy: 1, quiet: true, rounds: 1, roundRest: 0,
    items: [
      { ex: 'neck-side-stretch', work: 50, rest: 10 },
      { ex: 'cross-body-shoulder-stretch', work: 50, rest: 10 },
      { ex: 'doorway-chest-stretch', work: 30, rest: 15 },
      { ex: 'kneeling-hip-flexor-stretch', work: 60, rest: 15 },
      { ex: 'pigeon-stretch', work: 60, rest: 15 },
      { ex: 'seated-forward-fold', work: 40, rest: 15 },
      { ex: 'supine-spinal-twist', work: 60, rest: 10 }
    ]
  },
  {
    id: 'home-standing', name: 'Standing only',
    blurb: 'No getting down on the floor, just a wall and a sturdy chair pushed against it.',
    energy: 2, quiet: true, rounds: 2, roundRest: 60,
    items: [
      { ex: 'wall-push-ups', work: 40, rest: 20 },
      { ex: 'bodyweight-squat', work: 40, rest: 20 },
      { ex: 'incline-push-ups', work: 30, rest: 25 },
      { ex: 'side-lunge', work: 50, rest: 25 },
      { ex: 'bodyweight-calf-raise', work: 40, rest: 20 },
      { ex: 'wall-sit', work: 30, rest: 30 }
    ]
  },
  {
    id: 'home-abs', name: 'Abs',
    blurb: 'Three rounds without leaving the floor.',
    energy: 2, quiet: true, rounds: 3, roundRest: 45,
    items: [
      { ex: 'dead-bug', work: 40, rest: 15 },
      { ex: 'crunches', work: 30, rest: 20 },
      { ex: 'side-plank', work: 40, rest: 20 },
      { ex: 'superman', work: 30, rest: 15 },
      { ex: 'plank', work: 30, rest: 20 }
    ]
  },
  {
    id: 'home-legs', name: 'Legs and glutes',
    blurb: 'Standing work first, then the rest down on the floor.',
    energy: 2, quiet: true, rounds: 3, roundRest: 60,
    items: [
      { ex: 'bodyweight-squat', work: 40, rest: 20 },
      { ex: 'bodyweight-calf-raise', work: 30, rest: 20 },
      { ex: 'bodyweight-reverse-lunge', work: 50, rest: 25 },
      { ex: 'glute-bridge', work: 45, rest: 20 },
      { ex: 'fire-hydrant', work: 50, rest: 20 }
    ]
  },
  {
    id: 'home-pushups', name: 'Push-ups',
    blurb: 'Two kinds of push-up with core and back work in between; use your knees whenever you need.',
    energy: 2, quiet: true, rounds: 3, roundRest: 45,
    items: [
      { ex: 'push-up', work: 20, rest: 25 },
      { ex: 'dead-bug', work: 40, rest: 20 },
      { ex: 'knee-push-ups', work: 30, rest: 20 },
      { ex: 'superman', work: 30, rest: 20 }
    ]
  },
  {
    id: 'home-whole', name: 'Whole body',
    blurb: 'A proper session, quiet enough for the neighbours; have a dumbbell or a loaded backpack ready.',
    energy: 3, quiet: true, rounds: 3, roundRest: 60,
    items: [
      { ex: 'bodyweight-squat', work: 40, rest: 20 },
      { ex: 'single-arm-db-row', work: 60, rest: 25 },
      { ex: 'bodyweight-reverse-lunge', work: 50, rest: 30 },
      { ex: 'superman', work: 40, rest: 20 },
      { ex: 'push-up', work: 30, rest: 25 },
      { ex: 'glute-bridge', work: 45, rest: 15 },
      { ex: 'dead-bug', work: 40, rest: 30 }
    ]
  },
  {
    id: 'home-cardio', name: 'Cardio',
    blurb: 'Four sweaty rounds, but no burpees.',
    energy: 3, quiet: false, rounds: 4, roundRest: 60,
    items: [
      { ex: 'bodyweight-squat', work: 40, rest: 15 },
      { ex: 'jumping-jacks', work: 40, rest: 25 },
      { ex: 'mountain-climbers', work: 30, rest: 25 },
      { ex: 'high-knees', work: 30, rest: 25 },
      { ex: 'glute-bridge', work: 40, rest: 30 }
    ]
  }
];
