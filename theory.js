/**
 * theory.js — Music theory utilities, real-time chord detection, scales, and demo pieces.
 */
(function (global) {
  'use strict';

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function midiToName(midi) {
    const pitchClass = ((midi % 12) + 12) % 12;
    const octave = Math.floor(midi / 12) - 1;
    return NOTE_NAMES[pitchClass] + octave;
  }

  function isBlackKey(midi) {
    const pc = ((midi % 12) + 12) % 12;
    return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
  }

  // Scale intervals (semitones from root)
  const SCALES = {
    'C-major': { root: 0, intervals: [0, 2, 4, 5, 7, 9, 11] },
    'A-minor': { root: 9, intervals: [0, 2, 3, 5, 7, 8, 10] },
    'C-pentatonic': { root: 0, intervals: [0, 2, 4, 7, 9] },
    'A-blues': { root: 9, intervals: [0, 3, 5, 6, 7, 10] },
    'G-major': { root: 7, intervals: [0, 2, 4, 5, 7, 9, 11] },
    'D-dorian': { root: 2, intervals: [0, 2, 3, 5, 7, 9, 10] },
    'F-major': { root: 5, intervals: [0, 2, 4, 5, 7, 9, 11] }
  };

  function getScalePitchClasses(scaleKey) {
    const spec = SCALES[scaleKey];
    if (!spec) return null;
    const set = new Set();
    for (const iv of spec.intervals) {
      set.add((spec.root + iv) % 12);
    }
    return { root: spec.root, pcs: set };
  }

  // Chord templates sorted by specificity
  const CHORD_PATTERNS = [
    { name: 'Maj9', intervals: [0, 2, 4, 7, 11] },
    { name: 'm9', intervals: [0, 2, 3, 7, 10] },
    { name: '9', intervals: [0, 2, 4, 7, 10] },
    { name: '13', intervals: [0, 2, 4, 9, 10] },
    { name: '7b9', intervals: [0, 1, 4, 10] },
    { name: 'Maj7', intervals: [0, 4, 7, 11] },
    { name: 'm7', intervals: [0, 3, 7, 10] },
    { name: '7', intervals: [0, 4, 7, 10] },
    { name: 'm(Maj7)', intervals: [0, 3, 7, 11] },
    { name: 'm7b5', intervals: [0, 3, 6, 10] },
    { name: 'dim7', intervals: [0, 3, 6, 9] },
    { name: '6', intervals: [0, 4, 7, 9] },
    { name: 'm6', intervals: [0, 3, 7, 9] },
    { name: 'add9', intervals: [0, 2, 4, 7] },
    { name: 'm(add9)', intervals: [0, 2, 3, 7] },
    { name: '7sus4', intervals: [0, 5, 7, 10] },
    { name: 'Major', intervals: [0, 4, 7] },
    { name: 'Minor', intervals: [0, 3, 7] },
    { name: 'dim', intervals: [0, 3, 6] },
    { name: 'aug', intervals: [0, 4, 8] },
    { name: 'sus2', intervals: [0, 2, 7] },
    { name: 'sus4', intervals: [0, 5, 7] },
    { name: '5', intervals: [0, 7] }
  ];

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  /**
   * Detect a chord or single note name from an array of currently active MIDI numbers.
   */
  function detectChord(midiNotes) {
    if (!midiNotes || midiNotes.length === 0) return '—';
    const sorted = [...new Set(midiNotes)].sort((a, b) => a - b);
    if (sorted.length === 1) {
      return midiToName(sorted[0]);
    }

    const bassPc = ((sorted[0] % 12) + 12) % 12;
    const uniquePcs = [...new Set(sorted.map((m) => ((m % 12) + 12) % 12))];

    if (uniquePcs.length === 1) {
      return NOTE_NAMES[uniquePcs[0]] + ' (Octave)';
    }

    // Try every unique pitch class as root; prefer root == bassPc
    let bestMatch = null;
    for (const root of uniquePcs) {
      const normalized = uniquePcs
        .map((pc) => (pc - root + 12) % 12)
        .sort((a, b) => a - b);

      for (const pat of CHORD_PATTERNS) {
        if (arraysEqual(normalized, pat.intervals)) {
          const isRootPosition = root === bassPc;
          const label =
            NOTE_NAMES[root] +
            (pat.name === 'Major' ? ' Major' : pat.name === 'Minor' ? 'm' : pat.name) +
            (isRootPosition ? '' : '/' + NOTE_NAMES[bassPc]);

          if (!bestMatch || (isRootPosition && !bestMatch.isRootPosition)) {
            bestMatch = { label, isRootPosition };
          }
          break;
        }
      }
    }

    if (bestMatch) return bestMatch.label;

    // Interval fallback for 2-note dyads
    if (uniquePcs.length === 2) {
      const iv = (uniquePcs[1] - uniquePcs[0] + 12) % 12;
      const ivNames = {
        1: 'm2', 2: 'M2', 3: 'm3', 4: 'M3', 5: 'P4', 6: 'Tritone',
        7: 'P5', 8: 'm6', 9: 'M6', 10: 'm7', 11: 'M7'
      };
      return `${NOTE_NAMES[bassPc]} + ${ivNames[iv] || ''}`.trim();
    }

    return sorted.map(midiToName).slice(0, 4).join(' ');
  }

  /**
   * Built-in demo & practice pieces.
   * Each step: { notes: [midi...], dur: ms, gap?: ms }
   * All positioned comfortably inside C3–E5 (MIDI 48–76).
   */
  const DEMOS = {
    odeToJoy: {
      title: 'Ode to Joy — Beethoven',
      baseOctave: 3,
      steps: [
        { notes: [64, 48], dur: 380 },
        { notes: [64], dur: 380 },
        { notes: [65], dur: 380 },
        { notes: [67, 55], dur: 380 },
        { notes: [67], dur: 380 },
        { notes: [65], dur: 380 },
        { notes: [64], dur: 380 },
        { notes: [62, 55], dur: 380 },
        { notes: [60, 48], dur: 380 },
        { notes: [60], dur: 380 },
        { notes: [62], dur: 380 },
        { notes: [64, 52], dur: 380 },
        { notes: [64], dur: 540 },
        { notes: [62, 55], dur: 220 },
        { notes: [62], dur: 760 }
      ]
    },
    furElise: {
      title: 'Für Elise — Beethoven',
      baseOctave: 3,
      steps: [
        { notes: [76], dur: 240 },
        { notes: [75], dur: 240 },
        { notes: [76], dur: 240 },
        { notes: [75], dur: 240 },
        { notes: [76], dur: 240 },
        { notes: [71], dur: 240 },
        { notes: [74], dur: 240 },
        { notes: [72], dur: 240 },
        { notes: [69, 57], dur: 520 },
        { notes: [60], dur: 240 },
        { notes: [64], dur: 240 },
        { notes: [69], dur: 240 },
        { notes: [71, 52], dur: 520 },
        { notes: [64], dur: 240 },
        { notes: [68], dur: 240 },
        { notes: [71], dur: 240 },
        { notes: [72, 57], dur: 640 }
      ]
    },
    canonInD: {
      title: 'Canon in C — Pachelbel',
      baseOctave: 3,
      steps: [
        { notes: [48, 64, 67], dur: 460 },
        { notes: [72], dur: 340 },
        { notes: [55, 62, 67], dur: 460 },
        { notes: [71], dur: 340 },
        { notes: [57, 60, 64], dur: 460 },
        { notes: [69], dur: 340 },
        { notes: [52, 59, 64], dur: 460 },
        { notes: [67], dur: 340 },
        { notes: [53, 60, 65], dur: 460 },
        { notes: [69], dur: 340 },
        { notes: [48, 60, 64], dur: 460 },
        { notes: [67], dur: 340 },
        { notes: [53, 60, 65], dur: 460 },
        { notes: [65], dur: 340 },
        { notes: [55, 59, 62], dur: 720 }
      ]
    },
    clairDeLune: {
      title: 'Clair de Lune Motif — Debussy',
      baseOctave: 3,
      steps: [
        { notes: [53, 65], dur: 620 },
        { notes: [69], dur: 520 },
        { notes: [65], dur: 440 },
        { notes: [64, 52], dur: 420 },
        { notes: [65], dur: 420 },
        { notes: [64], dur: 560 },
        { notes: [62, 50], dur: 440 },
        { notes: [64], dur: 440 },
        { notes: [62], dur: 560 },
        { notes: [60, 48], dur: 480 },
        { notes: [62], dur: 480 },
        { notes: [60, 48, 55], dur: 960 }
      ]
    },
    jazzChords: {
      title: 'Warm Jazz ii–V–I–vi Progression',
      baseOctave: 3,
      steps: [
        { notes: [50, 60, 64, 65, 69], dur: 900 }, // Dm9
        { notes: [55, 59, 64, 65, 69], dur: 900 }, // G13
        { notes: [48, 59, 62, 64, 67], dur: 950 }, // Cmaj9
        { notes: [57, 60, 64, 67, 71], dur: 950 }, // Am9
        { notes: [50, 60, 65, 69], dur: 750 },     // Dm7
        { notes: [55, 59, 65, 68], dur: 750 },     // G7b9
        { notes: [48, 55, 59, 62, 64], dur: 1200 } // Cmaj9
      ]
    }
  };

  global.MusicTheory = {
    NOTE_NAMES,
    FLAT_NAMES,
    midiToFreq,
    midiToName,
    isBlackKey,
    getScalePitchClasses,
    detectChord,
    DEMOS
  };
})(window);
