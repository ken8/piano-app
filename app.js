/**
 * app.js — Interactive Keyboard Piano controller:
 *   - 2-Row (2.5 octave) & Home-Row (1.5 octave) physical key mappings (e.code)
 *   - Mouse click + drag glissando & multi-touch support
 *   - Damper sustain pedal (Spacebar hold + Latch toggle)
 *   - Real-time chord detection & live Canvas oscilloscope
 *   - Performance recorder & playback
 *   - Built-in demo auto-player & interactive Practice Mode
 *   - Metronome & scale highlighting
 */
(function () {
  'use strict';

  const { midiToName, isBlackKey, getScalePitchClasses, detectChord, DEMOS } = window.MusicTheory;
  const audio = new window.PianoAudioEngine();

  // Physical Keyboard Layouts (semitone offsets from base C)
  const LAYOUTS = {
    twoRow: {
      name: '2-Row',
      semitoneCount: 29, // C0..E2 (2.5 octaves)
      hintHtml:
        '<kbd>Z</kbd>–<kbd>M</kbd> Lower Oct &nbsp;·&nbsp; <kbd>Q</kbd>–<kbd>P</kbd> Upper Oct &nbsp;·&nbsp; <kbd>S D G H J</kbd> / <kbd>2 3 5 6 7 9 0</kbd> Sharps',
      defaultOctave: 3,
      minOctave: 1,
      maxOctave: 5,
      map: [
        // Lower octave: C..B (offsets 0..11)
        { code: 'KeyZ', label: 'Z', offset: 0 },
        { code: 'KeyS', label: 'S', offset: 1 },
        { code: 'KeyX', label: 'X', offset: 2 },
        { code: 'KeyD', label: 'D', offset: 3 },
        { code: 'KeyC', label: 'C', offset: 4 },
        { code: 'KeyV', label: 'V', offset: 5 },
        { code: 'KeyG', label: 'G', offset: 6 },
        { code: 'KeyB', label: 'B', offset: 7 },
        { code: 'KeyH', label: 'H', offset: 8 },
        { code: 'KeyN', label: 'N', offset: 9 },
        { code: 'KeyJ', label: 'J', offset: 10 },
        { code: 'KeyM', label: 'M', offset: 11 },
        // Upper octave: C+1..E+2 (offsets 12..28)
        { code: 'KeyQ', label: 'Q', offset: 12 },
        { code: 'Digit2', label: '2', offset: 13 },
        { code: 'KeyW', label: 'W', offset: 14 },
        { code: 'Digit3', label: '3', offset: 15 },
        { code: 'KeyE', label: 'E', offset: 16 },
        { code: 'KeyR', label: 'R', offset: 17 },
        { code: 'Digit5', label: '5', offset: 18 },
        { code: 'KeyT', label: 'T', offset: 19 },
        { code: 'Digit6', label: '6', offset: 20 },
        { code: 'KeyY', label: 'Y', offset: 21 },
        { code: 'Digit7', label: '7', offset: 22 },
        { code: 'KeyU', label: 'U', offset: 23 },
        { code: 'KeyI', label: 'I', offset: 24 },
        { code: 'Digit9', label: '9', offset: 25 },
        { code: 'KeyO', label: 'O', offset: 26 },
        { code: 'Digit0', label: '0', offset: 27 },
        { code: 'KeyP', label: 'P', offset: 28 }
      ]
    },
    homeRow: {
      name: 'Home Row',
      semitoneCount: 18, // C0..F1 (1.5 octaves)
      hintHtml:
        '<kbd>A</kbd>–<kbd>\'</kbd> White Keys &nbsp;·&nbsp; <kbd>W E T Y U O P</kbd> Black Keys',
      defaultOctave: 4,
      minOctave: 1,
      maxOctave: 6,
      map: [
        { code: 'KeyA', label: 'A', offset: 0 },
        { code: 'KeyW', label: 'W', offset: 1 },
        { code: 'KeyS', label: 'S', offset: 2 },
        { code: 'KeyE', label: 'E', offset: 3 },
        { code: 'KeyD', label: 'D', offset: 4 },
        { code: 'KeyF', label: 'F', offset: 5 },
        { code: 'KeyT', label: 'T', offset: 6 },
        { code: 'KeyG', label: 'G', offset: 7 },
        { code: 'KeyY', label: 'Y', offset: 8 },
        { code: 'KeyH', label: 'H', offset: 9 },
        { code: 'KeyU', label: 'U', offset: 10 },
        { code: 'KeyJ', label: 'J', offset: 11 },
        { code: 'KeyK', label: 'K', offset: 12 },
        { code: 'KeyO', label: 'O', offset: 13 },
        { code: 'KeyL', label: 'L', offset: 14 },
        { code: 'KeyP', label: 'P', offset: 15 },
        { code: 'Semicolon', label: ';', offset: 16 },
        { code: 'Quote', label: '\'', offset: 17 }
      ]
    }
  };

  // Application State
  const state = {
    layoutKey: 'twoRow',
    baseOctave: 3,
    velocity: 0.82,
    sustainPedalDown: false,
    sustainLatched: false,
    scaleKey: 'none',
    labelMode: 'both',

    // Active note sources: midi -> Set of source tokens ('kbd:KeyQ', 'mouse', 'touch:1', 'demo', 'rec')
    pressedByMidi: new Map(),
    // Track which MIDI note each held physical keyCode triggered (handles octave shifts mid-hold cleanly)
    activeKeyCodeToMidi: new Map(),
    // Track pointer/touch id -> currently held MIDI note
    pointerToMidi: new Map(),
    isMouseDown: false,

    // Recorder
    isRecording: false,
    recStartTime: 0,
    recording: [],
    isPlayingRec: false,
    playbackTimers: [],

    // Demo & Practice
    isPlayingDemo: false,
    demoTimers: [],
    practice: null, // { demoId, stepIndex, hitInStep: Set }

    // Metronome
    metroRunning: false,
    bpm: 100,
    metroTimer: null,
    metroBeat: 0
  };

  // DOM References
  const el = {
    audioLed: document.getElementById('audioLed'),
    chordDisplay: document.getElementById('chordDisplay'),
    activeNotesDisplay: document.getElementById('activeNotesDisplay'),
    scopeCanvas: document.getElementById('scopeCanvas'),
    rangeDisplay: document.getElementById('rangeDisplay'),
    sustainIndicator: document.getElementById('sustainIndicator'),
    velocityDisplay: document.getElementById('velocityDisplay'),
    pianoKeyboard: document.getElementById('pianoKeyboard'),
    voiceGroup: document.getElementById('voiceGroup'),
    layoutGroup: document.getElementById('layoutGroup'),
    octDownBtn: document.getElementById('octDownBtn'),
    octUpBtn: document.getElementById('octUpBtn'),
    octaveValue: document.getElementById('octaveValue'),
    sustainToggleBtn: document.getElementById('sustainToggleBtn'),
    volumeSlider: document.getElementById('volumeSlider'),
    volumePct: document.getElementById('volumePct'),
    reverbSlider: document.getElementById('reverbSlider'),
    reverbPct: document.getElementById('reverbPct'),
    scaleSelect: document.getElementById('scaleSelect'),
    metroBtn: document.getElementById('metroBtn'),
    metroLed: document.getElementById('metroLed'),
    bpmValue: document.getElementById('bpmValue'),
    bpmSlider: document.getElementById('bpmSlider'),
    labelModeSelect: document.getElementById('labelModeSelect'),
    recordBtn: document.getElementById('recordBtn'),
    recordBtnText: document.getElementById('recordBtnText'),
    playRecBtn: document.getElementById('playRecBtn'),
    clearRecBtn: document.getElementById('clearRecBtn'),
    demoSelect: document.getElementById('demoSelect'),
    demoPlayBtn: document.getElementById('demoPlayBtn'),
    practiceBtn: document.getElementById('practiceBtn'),
    practiceBanner: document.getElementById('practiceBanner'),
    practiceTitle: document.getElementById('practiceTitle'),
    practiceProgress: document.getElementById('practiceProgress'),
    practiceHint: document.getElementById('practiceHint'),
    practiceStopBtn: document.getElementById('practiceStopBtn'),
    layoutHint: document.getElementById('layoutHint')
  };

  // Lookup maps rebuilt whenever keyboard renders
  let codeToEntry = new Map();
  let midiToKeyEl = new Map();
  let midiToKeyLabel = new Map();

  function getBaseMidi() {
    return (state.baseOctave + 1) * 12; // C3 = 48, C4 = 60
  }

  function isSustainEffective() {
    return state.sustainPedalDown || state.sustainLatched;
  }

  /* =========================================================
     KEYBOARD RENDERING
     ========================================================= */
  function renderKeyboard() {
    const layout = LAYOUTS[state.layoutKey];
    const baseMidi = getBaseMidi();
    const scaleInfo = getScalePitchClasses(state.scaleKey);

    codeToEntry.clear();
    midiToKeyEl.clear();
    midiToKeyLabel.clear();
    el.pianoKeyboard.innerHTML = '';

    // Pre-build lookup of offset -> key info
    const offsetToKey = new Map();
    for (const item of layout.map) {
      offsetToKey.set(item.offset, item);
      codeToEntry.set(item.code, item);
    }

    // Count white keys first for exact black-key percentage geometry
    const keys = [];
    let whiteCount = 0;
    for (let offset = 0; offset < layout.semitoneCount; offset++) {
      const midi = baseMidi + offset;
      const black = isBlackKey(midi);
      const binding = offsetToKey.get(offset);
      keys.push({
        midi,
        offset,
        black,
        whiteIndexBefore: whiteCount,
        keyLabel: binding ? binding.label : ''
      });
      if (!black) whiteCount++;
    }

    const whiteWidthPct = 100 / whiteCount;
    const blackWidthPct = whiteWidthPct * 0.62;

    for (const k of keys) {
      const keyEl = document.createElement('div');
      keyEl.className = k.black ? 'key-black' : 'key-white';
      keyEl.dataset.midi = String(k.midi);
      keyEl.setAttribute('role', 'button');
      keyEl.setAttribute('aria-label', `${midiToName(k.midi)} (${k.keyLabel})`);

      if (k.midi === 60) {
        keyEl.classList.add('is-middle-c');
      }

      if (scaleInfo) {
        const pc = ((k.midi % 12) + 12) % 12;
        if (pc === scaleInfo.root) {
          keyEl.classList.add('scale-root');
        } else if (scaleInfo.pcs.has(pc)) {
          keyEl.classList.add('scale-note');
        }
      }

      if (k.black) {
        // Slight acoustic-style horizontal offsets for authentic look
        const pc = ((k.midi % 12) + 12) % 12;
        let tweak = 0;
        if (pc === 1 || pc === 6) tweak = -0.06 * whiteWidthPct;
        else if (pc === 3 || pc === 10) tweak = 0.06 * whiteWidthPct;
        const leftPct = k.whiteIndexBefore * whiteWidthPct + tweak;
        keyEl.style.left = `${leftPct}%`;
        keyEl.style.width = `${blackWidthPct}%`;
      }

      const scaleDot = document.createElement('span');
      scaleDot.className = 'scale-dot';

      const capEl = document.createElement('span');
      capEl.className = 'key-cap';
      capEl.textContent = k.keyLabel;

      const noteEl = document.createElement('span');
      noteEl.className = 'key-note';
      noteEl.textContent = midiToName(k.midi);

      keyEl.appendChild(scaleDot);
      keyEl.appendChild(capEl);
      keyEl.appendChild(noteEl);

      // Preserve visual active/sustained classes across octave/scale re-renders
      if (state.pressedByMidi.has(k.midi)) {
        keyEl.classList.add('active');
      } else if (audio.sustainedNotes.has(k.midi)) {
        keyEl.classList.add('sustained');
      }

      el.pianoKeyboard.appendChild(keyEl);
      midiToKeyEl.set(k.midi, keyEl);
      midiToKeyLabel.set(k.midi, k.keyLabel);
    }

    // Update OLED range & octave indicators
    const firstMidi = baseMidi;
    const lastMidi = baseMidi + layout.semitoneCount - 1;
    el.rangeDisplay.textContent = `RANGE: ${midiToName(firstMidi)} – ${midiToName(lastMidi)}`;
    el.octaveValue.textContent = `C${state.baseOctave}`;
    el.layoutHint.innerHTML = layout.hintHtml;

    applyLabelMode();
    if (state.practice) {
      updatePracticeHighlight();
    }
  }

  function applyLabelMode() {
    el.pianoKeyboard.classList.remove('labels-both', 'labels-keys', 'labels-notes', 'labels-none');
    el.pianoKeyboard.classList.add(`labels-${state.labelMode}`);
  }

  /* =========================================================
     NOTE ENGINE BRIDGE & VISUAL SYNC
     ========================================================= */
  function markAudioOnline() {
    if (!el.audioLed.classList.contains('online')) {
      el.audioLed.classList.add('online');
    }
  }

  function pressNote(midi, sourceToken, velocity = state.velocity, fromPlayback = false) {
    let sources = state.pressedByMidi.get(midi);
    const alreadyHeldBySameSource = sources && sources.has(sourceToken);
    if (alreadyHeldBySameSource) return;

    if (!sources) {
      sources = new Set();
      state.pressedByMidi.set(midi, sources);
    }
    sources.add(sourceToken);

    audio.noteOn(midi, velocity);
    markAudioOnline();

    const keyEl = midiToKeyEl.get(midi);
    if (keyEl) {
      keyEl.classList.add('active');
      keyEl.classList.remove('sustained');
    }

    if (state.isRecording && !fromPlayback) {
      state.recording.push({
        type: 'on',
        midi,
        vel: velocity,
        t: performance.now() - state.recStartTime
      });
    }

    if (state.practice && !fromPlayback) {
      handlePracticeNoteHit(midi);
    }

    updateOledDisplay();
  }

  function releaseNote(midi, sourceToken, fromPlayback = false) {
    const sources = state.pressedByMidi.get(midi);
    if (!sources) return;
    sources.delete(sourceToken);

    if (sources.size > 0) return; // Still held by another input (e.g. keyboard + mouse)

    state.pressedByMidi.delete(midi);
    audio.noteOff(midi);

    const keyEl = midiToKeyEl.get(midi);
    if (keyEl) {
      keyEl.classList.remove('active');
      if (isSustainEffective()) {
        keyEl.classList.add('sustained');
      }
    }

    if (state.isRecording && !fromPlayback) {
      state.recording.push({
        type: 'off',
        midi,
        t: performance.now() - state.recStartTime
      });
    }

    updateOledDisplay();
  }

  function releaseAllNotes() {
    for (const midi of Array.from(state.pressedByMidi.keys())) {
      const keyEl = midiToKeyEl.get(midi);
      if (keyEl) {
        keyEl.classList.remove('active', 'sustained');
      }
    }
    state.pressedByMidi.clear();
    state.activeKeyCodeToMidi.clear();
    state.pointerToMidi.clear();
    state.isMouseDown = false;
    audio.allNotesOff();
    clearSustainedVisuals();
    updateOledDisplay();
  }

  function clearSustainedVisuals() {
    for (const keyEl of midiToKeyEl.values()) {
      keyEl.classList.remove('sustained');
    }
  }

  function syncSustain(fromPlayback = false) {
    const active = isSustainEffective();
    audio.setSustain(active);

    if (!active) {
      clearSustainedVisuals();
    }

    el.sustainIndicator.textContent = active
      ? state.sustainLatched && !state.sustainPedalDown
        ? 'DAMPER: LATCH'
        : 'DAMPER: ON'
      : 'DAMPER: OFF';
    el.sustainIndicator.classList.toggle('lit', active);
    el.sustainToggleBtn.classList.toggle('active', state.sustainLatched);

    if (state.isRecording && !fromPlayback) {
      state.recording.push({
        type: 'sustain',
        active,
        t: performance.now() - state.recStartTime
      });
    }

    updateOledDisplay();
  }

  function updateOledDisplay() {
    const sounding = new Set([
      ...state.pressedByMidi.keys(),
      ...audio.sustainedNotes
    ]);
    const sorted = Array.from(sounding).sort((a, b) => a - b);

    if (sorted.length === 0) {
      el.chordDisplay.textContent = '—';
      el.activeNotesDisplay.textContent = 'Press keys to play';
      return;
    }

    el.chordDisplay.textContent = detectChord(sorted);
    el.activeNotesDisplay.textContent = sorted.map(midiToName).join(' · ');
  }

  function setOctave(nextOctave) {
    const layout = LAYOUTS[state.layoutKey];
    const clamped = Math.max(layout.minOctave, Math.min(layout.maxOctave, nextOctave));
    if (clamped === state.baseOctave) return;
    state.baseOctave = clamped;
    renderKeyboard();
  }

  function setVelocity(nextVel) {
    state.velocity = Math.max(0.2, Math.min(1, nextVel));
    el.velocityDisplay.textContent = `VEL: ${Math.round(state.velocity * 100)}%`;
  }

  /* =========================================================
     COMPUTER KEYBOARD HANDLERS
     ========================================================= */
  function isEditableTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === 'INPUT' && target.type !== 'range' || tag === 'TEXTAREA' || target.isContentEditable;
  }

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isEditableTarget(e.target)) return;

    // Sustain pedal on Spacebar
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat && !state.sustainPedalDown) {
        state.sustainPedalDown = true;
        syncSustain();
      }
      return;
    }

    // Octave shifting
    if (e.code === 'ArrowLeft' || e.code === 'BracketLeft') {
      e.preventDefault();
      if (!e.repeat) setOctave(state.baseOctave - 1);
      return;
    }
    if (e.code === 'ArrowRight' || e.code === 'BracketRight') {
      e.preventDefault();
      if (!e.repeat) setOctave(state.baseOctave + 1);
      return;
    }

    // Velocity adjustment
    if (e.code === 'ArrowUp') {
      e.preventDefault();
      setVelocity(state.velocity + 0.08);
      return;
    }
    if (e.code === 'ArrowDown') {
      e.preventDefault();
      setVelocity(state.velocity - 0.08);
      return;
    }

    // Musical keys
    const entry = codeToEntry.get(e.code);
    if (!entry) return;

    e.preventDefault();
    if (e.repeat) return;

    const midi = getBaseMidi() + entry.offset;
    state.activeKeyCodeToMidi.set(e.code, midi);
    pressNote(midi, `kbd:${e.code}`);
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      if (state.sustainPedalDown) {
        state.sustainPedalDown = false;
        syncSustain();
      }
      return;
    }

    const midi = state.activeKeyCodeToMidi.get(e.code);
    if (midi !== undefined) {
      state.activeKeyCodeToMidi.delete(e.code);
      releaseNote(midi, `kbd:${e.code}`);
    }
  });

  // Prevent stuck notes if user alt-tabs away while holding keys
  window.addEventListener('blur', () => {
    if (state.sustainPedalDown) {
      state.sustainPedalDown = false;
      syncSustain();
    }
    releaseAllNotes();
  });

  /* =========================================================
     POINTER / MOUSE GLISSANDO & MULTI-TOUCH HANDLERS
     ========================================================= */
  function getMidiFromPoint(clientX, clientY) {
    const target = document.elementFromPoint(clientX, clientY);
    if (!target) return null;
    const keyEl = target.closest('[data-midi]');
    if (!keyEl) return null;
    return Number(keyEl.dataset.midi);
  }

  el.pianoKeyboard.addEventListener('pointerdown', (e) => {
    const keyEl = e.target.closest('[data-midi]');
    if (!keyEl) return;
    e.preventDefault();

    const midi = Number(keyEl.dataset.midi);
    const token = `ptr:${e.pointerId}`;
    state.pointerToMidi.set(e.pointerId, midi);
    if (e.pointerType === 'mouse') state.isMouseDown = true;

    // Velocity slightly dynamic based on vertical strike position on the key
    const rect = keyEl.getBoundingClientRect();
    const relY = Math.max(0.25, Math.min(1, (e.clientY - rect.top) / rect.height));
    const strikeVel = Math.min(1, state.velocity * (0.72 + relY * 0.35));

    pressNote(midi, token, strikeVel);
  });

  window.addEventListener('pointermove', (e) => {
    if (!state.pointerToMidi.has(e.pointerId)) return;
    if (e.pointerType === 'mouse' && !state.isMouseDown) return;

    const prevMidi = state.pointerToMidi.get(e.pointerId);
    const nextMidi = getMidiFromPoint(e.clientX, e.clientY);
    if (nextMidi === prevMidi) return;

    const token = `ptr:${e.pointerId}`;
    if (prevMidi !== null && prevMidi !== undefined) {
      releaseNote(prevMidi, token);
    }
    if (nextMidi !== null) {
      state.pointerToMidi.set(e.pointerId, nextMidi);
      pressNote(nextMidi, token);
    } else {
      state.pointerToMidi.set(e.pointerId, null);
    }
  });

  function endPointer(e) {
    if (!state.pointerToMidi.has(e.pointerId)) return;
    const midi = state.pointerToMidi.get(e.pointerId);
    state.pointerToMidi.delete(e.pointerId);
    if (e.pointerType === 'mouse') state.isMouseDown = false;
    if (midi !== null && midi !== undefined) {
      releaseNote(midi, `ptr:${e.pointerId}`);
    }
  }

  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);

  /* =========================================================
     RECORDER & PLAYBACK
     ========================================================= */
  function stopRecordingPlayback() {
    for (const id of state.playbackTimers) clearTimeout(id);
    state.playbackTimers = [];
    if (state.isPlayingRec) {
      state.isPlayingRec = false;
      el.playRecBtn.textContent = '▶ Play';
      releaseAllNotes();
    }
  }

  function updateRecorderButtons() {
    const hasRec = state.recording.length > 0;
    el.playRecBtn.disabled = !hasRec || state.isRecording;
    el.clearRecBtn.disabled = !hasRec || state.isRecording;
  }

  el.recordBtn.addEventListener('click', () => {
    el.recordBtn.blur();
    stopDemo();
    stopRecordingPlayback();

    if (!state.isRecording) {
      state.isRecording = true;
      state.recording = [];
      state.recStartTime = performance.now();
      el.recordBtn.classList.add('recording');
      el.recordBtnText.textContent = 'Stop';
    } else {
      state.isRecording = false;
      el.recordBtn.classList.remove('recording');
      el.recordBtnText.textContent = 'Rec';
    }
    updateRecorderButtons();
  });

  el.playRecBtn.addEventListener('click', () => {
    el.playRecBtn.blur();
    stopDemo();

    if (state.isPlayingRec) {
      stopRecordingPlayback();
      return;
    }
    if (state.recording.length === 0) return;

    state.isPlayingRec = true;
    el.playRecBtn.textContent = '■ Stop';

    const firstTime = state.recording[0].t;
    let maxTime = 0;

    for (const ev of state.recording) {
      const delay = Math.max(0, ev.t - firstTime);
      if (delay > maxTime) maxTime = delay;

      const timer = setTimeout(() => {
        if (!state.isPlayingRec) return;
        if (ev.type === 'on') {
          pressNote(ev.midi, 'rec', ev.vel || 0.8, true);
        } else if (ev.type === 'off') {
          releaseNote(ev.midi, 'rec', true);
        } else if (ev.type === 'sustain') {
          audio.setSustain(ev.active);
          if (!ev.active) clearSustainedVisuals();
          el.sustainIndicator.textContent = ev.active ? 'DAMPER: ON' : 'DAMPER: OFF';
          el.sustainIndicator.classList.toggle('lit', ev.active);
        }
      }, delay);
      state.playbackTimers.push(timer);
    }

    const endTimer = setTimeout(() => {
      stopRecordingPlayback();
    }, maxTime + 600);
    state.playbackTimers.push(endTimer);
  });

  el.clearRecBtn.addEventListener('click', () => {
    el.clearRecBtn.blur();
    stopRecordingPlayback();
    state.recording = [];
    updateRecorderButtons();
  });

  /* =========================================================
     DEMO AUTO-PLAY & INTERACTIVE PRACTICE MODE
     ========================================================= */
  function stopDemo() {
    for (const id of state.demoTimers) clearTimeout(id);
    state.demoTimers = [];
    if (state.isPlayingDemo) {
      state.isPlayingDemo = false;
      el.demoPlayBtn.textContent = '▶ Demo';
      releaseAllNotes();
    }
  }

  function ensureTwoRowRange(oct) {
    let changed = false;
    if (state.layoutKey !== 'twoRow') {
      state.layoutKey = 'twoRow';
      for (const btn of el.layoutGroup.querySelectorAll('.seg-btn')) {
        btn.classList.toggle('active', btn.dataset.layout === 'twoRow');
      }
      changed = true;
    }
    if (state.baseOctave !== oct) {
      state.baseOctave = oct;
      changed = true;
    }
    if (changed) renderKeyboard();
  }

  el.demoSelect.addEventListener('change', () => {
    const val = el.demoSelect.value;
    el.demoPlayBtn.disabled = !val;
    el.practiceBtn.disabled = !val;
    el.demoSelect.blur();
    stopDemo();
    if (!val && state.practice) stopPractice();
  });

  el.demoPlayBtn.addEventListener('click', () => {
    el.demoPlayBtn.blur();
    stopRecordingPlayback();
    stopPractice();

    if (state.isPlayingDemo) {
      stopDemo();
      return;
    }

    const demoId = el.demoSelect.value;
    const demo = DEMOS[demoId];
    if (!demo) return;

    ensureTwoRowRange(demo.baseOctave || 3);
    state.isPlayingDemo = true;
    el.demoPlayBtn.textContent = '■ Stop';

    let cursor = 60;
    for (const step of demo.steps) {
      const startAt = cursor;
      const releaseAt = cursor + Math.max(120, step.dur - 45);

      state.demoTimers.push(
        setTimeout(() => {
          if (!state.isPlayingDemo) return;
          for (const midi of step.notes) {
            pressNote(midi, 'demo', 0.8, true);
          }
        }, startAt)
      );

      state.demoTimers.push(
        setTimeout(() => {
          if (!state.isPlayingDemo) return;
          for (const midi of step.notes) {
            releaseNote(midi, 'demo', true);
          }
        }, releaseAt)
      );

      cursor += step.dur;
    }

    state.demoTimers.push(
      setTimeout(() => {
        stopDemo();
      }, cursor + 500)
    );
  });

  function clearPracticeHighlights() {
    for (const keyEl of midiToKeyEl.values()) {
      keyEl.classList.remove('practice-target');
    }
  }

  function updatePracticeHighlight() {
    clearPracticeHighlights();
    if (!state.practice) return;
    const demo = DEMOS[state.practice.demoId];
    const step = demo.steps[state.practice.stepIndex];
    if (!step) return;

    el.practiceTitle.textContent = demo.title;
    el.practiceProgress.textContent = `Step ${state.practice.stepIndex + 1} / ${demo.steps.length}`;

    const remaining = step.notes.filter((m) => !state.practice.hitInStep.has(m));
    const hintParts = [];
    for (const midi of remaining) {
      const keyEl = midiToKeyEl.get(midi);
      if (keyEl) keyEl.classList.add('practice-target');
      const cap = midiToKeyLabel.get(midi);
      hintParts.push(cap ? `${midiToName(midi)} (${cap})` : midiToName(midi));
    }

    el.practiceHint.innerHTML = `Press: <strong>${hintParts.join(' + ')}</strong>`;
  }

  function startPractice(demoId) {
    const demo = DEMOS[demoId];
    if (!demo) return;
    stopDemo();
    stopRecordingPlayback();
    ensureTwoRowRange(demo.baseOctave || 3);

    state.practice = {
      demoId,
      stepIndex: 0,
      hitInStep: new Set()
    };
    el.practiceBanner.hidden = false;
    el.practiceBtn.classList.add('active');
    updatePracticeHighlight();
  }

  function stopPractice() {
    state.practice = null;
    clearPracticeHighlights();
    el.practiceBanner.hidden = true;
    el.practiceBtn.classList.remove('active');
  }

  function handlePracticeNoteHit(midi) {
    if (!state.practice) return;
    const demo = DEMOS[state.practice.demoId];
    const step = demo.steps[state.practice.stepIndex];
    if (!step || !step.notes.includes(midi)) return;

    state.practice.hitInStep.add(midi);
    const allHit = step.notes.every((n) => state.practice.hitInStep.has(n));
    if (allHit) {
      state.practice.stepIndex += 1;
      state.practice.hitInStep.clear();
      if (state.practice.stepIndex >= demo.steps.length) {
        clearPracticeHighlights();
        el.practiceProgress.textContent = 'Complete!';
        el.practiceHint.innerHTML = '<strong>Nice work!</strong> Restarting…';
        setTimeout(() => {
          if (state.practice) {
            state.practice.stepIndex = 0;
            state.practice.hitInStep.clear();
            updatePracticeHighlight();
          }
        }, 1200);
      } else {
        updatePracticeHighlight();
      }
    } else {
      updatePracticeHighlight();
    }
  }

  el.practiceBtn.addEventListener('click', () => {
    el.practiceBtn.blur();
    if (state.practice) {
      stopPractice();
      return;
    }
    const demoId = el.demoSelect.value;
    if (demoId) startPractice(demoId);
  });

  el.practiceStopBtn.addEventListener('click', () => {
    el.practiceStopBtn.blur();
    stopPractice();
  });

  /* =========================================================
     METRONOME
     ========================================================= */
  function startMetronome() {
    stopMetronome();
    state.metroRunning = true;
    state.metroBeat = 0;
    el.metroBtn.classList.add('active');

    const tick = () => {
      if (!state.metroRunning) return;
      const isAccent = state.metroBeat % 4 === 0;
      audio.playMetronomeClick(isAccent);
      markAudioOnline();

      el.metroLed.classList.remove('flash', 'accent');
      void el.metroLed.offsetWidth;
      el.metroLed.classList.add(isAccent ? 'accent' : 'flash');
      setTimeout(() => {
        el.metroLed.classList.remove('flash', 'accent');
      }, 110);

      state.metroBeat += 1;
      const intervalMs = Math.round(60000 / state.bpm);
      state.metroTimer = setTimeout(tick, intervalMs);
    };

    tick();
  }

  function stopMetronome() {
    state.metroRunning = false;
    if (state.metroTimer) {
      clearTimeout(state.metroTimer);
      state.metroTimer = null;
    }
    el.metroBtn.classList.remove('active');
    el.metroLed.classList.remove('flash', 'accent');
  }

  el.metroBtn.addEventListener('click', () => {
    el.metroBtn.blur();
    if (state.metroRunning) stopMetronome();
    else startMetronome();
  });

  el.bpmSlider.addEventListener('input', () => {
    state.bpm = Number(el.bpmSlider.value);
    el.bpmValue.textContent = String(state.bpm);
  });
  el.bpmSlider.addEventListener('change', () => el.bpmSlider.blur());

  /* =========================================================
     TOOLBAR CONTROLS
     ========================================================= */
  el.voiceGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-voice]');
    if (!btn) return;
    btn.blur();
    for (const b of el.voiceGroup.querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', b === btn);
    }
    audio.setVoice(btn.dataset.voice);
  });

  el.layoutGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-layout]');
    if (!btn) return;
    btn.blur();
    const nextLayout = btn.dataset.layout;
    if (nextLayout === state.layoutKey) return;

    releaseAllNotes();
    state.layoutKey = nextLayout;
    state.baseOctave = LAYOUTS[nextLayout].defaultOctave;
    for (const b of el.layoutGroup.querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', b === btn);
    }
    renderKeyboard();
  });

  el.octDownBtn.addEventListener('click', () => {
    el.octDownBtn.blur();
    setOctave(state.baseOctave - 1);
  });

  el.octUpBtn.addEventListener('click', () => {
    el.octUpBtn.blur();
    setOctave(state.baseOctave + 1);
  });

  el.sustainToggleBtn.addEventListener('click', () => {
    el.sustainToggleBtn.blur();
    state.sustainLatched = !state.sustainLatched;
    syncSustain();
  });

  el.volumeSlider.addEventListener('input', () => {
    const pct = Number(el.volumeSlider.value);
    el.volumePct.textContent = `${pct}%`;
    audio.setVolume(pct / 100);
  });
  el.volumeSlider.addEventListener('change', () => el.volumeSlider.blur());

  el.reverbSlider.addEventListener('input', () => {
    const pct = Number(el.reverbSlider.value);
    el.reverbPct.textContent = `${pct}%`;
    audio.setReverb(pct / 100);
  });
  el.reverbSlider.addEventListener('change', () => el.reverbSlider.blur());

  el.scaleSelect.addEventListener('change', () => {
    state.scaleKey = el.scaleSelect.value;
    el.scaleSelect.blur();
    renderKeyboard();
  });

  el.labelModeSelect.addEventListener('change', () => {
    state.labelMode = el.labelModeSelect.value;
    el.labelModeSelect.blur();
    applyLabelMode();
  });

  /* =========================================================
     LIVE OLED OSCILLOSCOPE
     ========================================================= */
  function startOscilloscope() {
    const canvas = el.scopeCanvas;
    const ctx = canvas.getContext('2d');
    const data = new Uint8Array(512);

    function draw() {
      requestAnimationFrame(draw);
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Subtle center reference grid line
      ctx.strokeStyle = 'rgba(245, 166, 35, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      const hasAudio = audio.getWaveformData(data);
      ctx.strokeStyle = '#f5a623';
      ctx.lineWidth = 2.4;
      ctx.shadowColor = 'rgba(245, 166, 35, 0.65)';
      ctx.shadowBlur = 8;
      ctx.beginPath();

      if (!hasAudio) {
        ctx.moveTo(0, h / 2);
        ctx.lineTo(w, h / 2);
      } else {
        const slice = w / data.length;
        for (let i = 0; i < data.length; i++) {
          const norm = (data[i] - 128) / 128;
          const x = i * slice;
          const y = h / 2 + norm * (h * 0.44);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    requestAnimationFrame(draw);
  }

  /* =========================================================
     BOOT
     ========================================================= */
  renderKeyboard();
  setVelocity(state.velocity);
  startOscilloscope();
})();
