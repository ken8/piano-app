/**
 * audio.js — Polyphonic Web Audio API Piano Synthesizer & Studio FX Engine.
 * Zero external audio files required; generates expressive acoustic/electric tones,
 * procedural concert hall reverb, subtle stereo key panning, and a live analyser.
 */
(function (global) {
  'use strict';

  class PianoAudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.dryGain = null;
      this.wetGain = null;
      this.convolver = null;
      this.compressor = null;
      this.analyser = null;
      this.noiseBuffer = null;

      this.voiceType = 'grand'; // grand | rhodes | felt | organ
      this.masterVolume = 0.8;
      this.reverbMix = 0.28;
      this.sustainActive = false;

      // Active sounding voices keyed by MIDI note number
      this.voices = new Map();
      // Notes that were released while sustain pedal was held
      this.sustainedNotes = new Set();
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume();
        }
        return true;
      }

      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return false;

      this.ctx = new AudioCtx();

      // Master bus chain: voices -> dry/wet -> compressor -> masterGain -> analyser -> destination
      this.dryGain = this.ctx.createGain();
      this.wetGain = this.ctx.createGain();
      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this._createReverbImpulse(2.3, 2.8);

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.16;

      this.masterGain = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.82;

      this.dryGain.connect(this.compressor);
      this.convolver.connect(this.wetGain);
      this.wetGain.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.noiseBuffer = this._createHammerNoiseBuffer();
      this.setVolume(this.masterVolume);
      this.setReverb(this.reverbMix);
      return true;
    }

    _createReverbImpulse(durationSec, decay) {
      const rate = this.ctx.sampleRate;
      const length = Math.floor(rate * durationSec);
      const impulse = this.ctx.createBuffer(2, length, rate);

      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < length; i++) {
          const t = i / length;
          // Early reflections + smooth warm tail
          const env = Math.pow(1 - t, decay);
          const white = (Math.random() * 2 - 1);
          // Simple 1-pole lowpass so hall reverb sounds warm, never fizzy
          lp = lp * 0.72 + white * 0.28;
          data[i] = lp * env;
        }
      }
      return impulse;
    }

    _createHammerNoiseBuffer() {
      const rate = this.ctx.sampleRate;
      const length = Math.floor(rate * 0.045);
      const buf = this.ctx.createBuffer(1, length, rate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, 2.5);
        data[i] = (Math.random() * 2 - 1) * env;
      }
      return buf;
    }

    setVoice(voiceType) {
      this.voiceType = voiceType;
    }

    setVolume(val) {
      this.masterVolume = Math.max(0, Math.min(1, val));
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.masterVolume * 0.85, this.ctx.currentTime, 0.015);
      }
    }

    setReverb(mix) {
      this.reverbMix = Math.max(0, Math.min(1, mix));
      if (this.dryGain && this.wetGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.dryGain.gain.setTargetAtTime(1 - this.reverbMix * 0.42, now, 0.02);
        this.wetGain.gain.setTargetAtTime(this.reverbMix * 0.75, now, 0.02);
      }
    }

    setSustain(active) {
      const wasActive = this.sustainActive;
      this.sustainActive = Boolean(active);
      if (wasActive && !this.sustainActive) {
        // Damper drops back onto strings: release all notes waiting on sustain
        for (const midi of this.sustainedNotes) {
          this._stopVoice(midi, 0.22);
        }
        this.sustainedNotes.clear();
      }
    }

    noteOn(midi, velocity = 0.82) {
      if (!this.init()) return;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }

      // If note is already ringing, damp the previous instance cleanly to avoid stacking distortion
      if (this.voices.has(midi)) {
        this._stopVoice(midi, 0.04);
      }
      this.sustainedNotes.delete(midi);

      const now = this.ctx.currentTime;
      const freq = global.MusicTheory.midiToFreq(midi);
      const vel = Math.max(0.15, Math.min(1, velocity));

      // Subtle stereo spread from low notes (left) to high notes (right)
      const panVal = Math.max(-0.55, Math.min(0.55, (midi - 60) / 36));
      let outNode;
      if (typeof this.ctx.createStereoPanner === 'function') {
        const panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(panVal, now);
        panner.connect(this.dryGain);
        panner.connect(this.convolver);
        outNode = panner;
      } else {
        outNode = this.dryGain;
      }

      let voiceRecord;
      if (this.voiceType === 'rhodes') {
        voiceRecord = this._synthRhodes(freq, midi, vel, now, outNode);
      } else if (this.voiceType === 'felt') {
        voiceRecord = this._synthFeltPiano(freq, midi, vel, now, outNode);
      } else if (this.voiceType === 'organ') {
        voiceRecord = this._synthOrgan(freq, midi, vel, now, outNode);
      } else {
        voiceRecord = this._synthGrandPiano(freq, midi, vel, now, outNode);
      }

      this.voices.set(midi, voiceRecord);
    }

    noteOff(midi) {
      if (!this.voices.has(midi)) return;
      if (this.sustainActive) {
        this.sustainedNotes.add(midi);
        return;
      }
      const releaseTime = this.voiceType === 'organ' ? 0.12 : 0.28;
      this._stopVoice(midi, releaseTime);
    }

    allNotesOff() {
      this.sustainedNotes.clear();
      for (const midi of Array.from(this.voices.keys())) {
        this._stopVoice(midi, 0.08);
      }
    }

    _stopVoice(midi, releaseSec) {
      const voice = this.voices.get(midi);
      if (!voice || !this.ctx) return;
      this.voices.delete(midi);

      const now = this.ctx.currentTime;
      try {
        voice.env.gain.cancelScheduledValues(now);
        const current = Math.max(0.0001, voice.env.gain.value);
        voice.env.gain.setValueAtTime(current, now);
        voice.env.gain.exponentialRampToValueAtTime(0.0001, now + releaseSec);

        const stopAt = now + releaseSec + 0.04;
        for (const node of voice.stoppables) {
          try {
            node.stop(stopAt);
          } catch (_) {
            // Already stopped
          }
        }
        setTimeout(() => {
          try {
            voice.cleanup();
          } catch (_) {
            // Ignore cleanup errors
          }
        }, Math.ceil((releaseSec + 0.12) * 1000));
      } catch (_) {
        // Ignore teardown race
      }
    }

    /**
     * Grand Piano: Multi-harmonic partials + slight string chorus + filter pluck + hammer thump
     */
    _synthGrandPiano(freq, midi, vel, now, outNode) {
      const env = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';

      // Higher notes decay faster like real piano strings
      const registerFactor = Math.max(0.32, 1.35 - (midi - 36) * 0.017);
      const decayTime = 3.2 * registerFactor;

      const brightCutoff = Math.min(11000, freq * (4.2 + vel * 6.5));
      const warmCutoff = Math.min(4800, freq * 2.1 + 320);
      filter.frequency.setValueAtTime(brightCutoff, now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(160, warmCutoff), now + 0.38 * registerFactor);
      filter.Q.value = 0.7;

      const peak = 0.32 * vel;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.006);
      env.gain.exponentialRampToValueAtTime(peak * 0.52, now + 0.24 * registerFactor);
      env.gain.exponentialRampToValueAtTime(0.0008, now + decayTime);

      filter.connect(env);
      env.connect(outNode);

      const stoppables = [];
      // Fundamental (slight stereo string pair detune) + overtones
      const partials = [
        { mult: 1, type: 'triangle', gain: 0.68, detune: -2.2 },
        { mult: 1, type: 'sine', gain: 0.42, detune: 2.2 },
        { mult: 2, type: 'sine', gain: 0.28, detune: 1.5 },
        { mult: 3, type: 'sine', gain: 0.13, detune: -1.8 },
        { mult: 4, type: 'sine', gain: 0.055, detune: 3.0 }
      ];

      for (const p of partials) {
        if (freq * p.mult > 15500) continue;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = p.type;
        osc.frequency.setValueAtTime(freq * p.mult, now);
        osc.detune.setValueAtTime(p.detune, now);
        g.gain.setValueAtTime(p.gain, now);
        if (p.mult >= 3) {
          // Higher harmonics fade quicker than fundamental
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.65 * registerFactor);
        }
        osc.connect(g);
        g.connect(filter);
        osc.start(now);
        osc.stop(now + decayTime + 0.15);
        stoppables.push(osc);
      }

      // Subtle felt-covered wood hammer attack transient
      if (this.noiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(Math.min(4200, freq * 2.8 + 450), now);
        bp.Q.value = 1.4;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.09 * vel, now);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
        noise.connect(bp);
        bp.connect(ng);
        ng.connect(outNode);
        noise.start(now);
        stoppables.push(noise);
      }

      return {
        env,
        stoppables,
        cleanup: () => {
          env.disconnect();
          filter.disconnect();
          if (outNode !== this.dryGain) outNode.disconnect();
        }
      };
    }

    /**
     * Electric Piano (Rhodes): Warm sine tine body + bell harmonic ping + subtle tremolo
     */
    _synthRhodes(freq, midi, vel, now, outNode) {
      const env = this.ctx.createGain();
      const tremGain = this.ctx.createGain();
      tremGain.gain.value = 1.0;

      const decayTime = 3.6;
      const peak = 0.34 * vel;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.005);
      env.gain.exponentialRampToValueAtTime(peak * 0.58, now + 0.35);
      env.gain.exponentialRampToValueAtTime(0.0008, now + decayTime);

      tremGain.connect(env);
      env.connect(outNode);

      const stoppables = [];

      // Subtle classic stereo-style amplitude tremolo LFO
      const lfo = this.ctx.createOscillator();
      const lfoDepth = this.ctx.createGain();
      lfo.frequency.value = 4.6;
      lfoDepth.gain.value = 0.08;
      lfo.connect(lfoDepth);
      lfoDepth.connect(tremGain.gain);
      lfo.start(now);
      lfo.stop(now + decayTime + 0.2);
      stoppables.push(lfo);

      // Warm fundamental body
      const body = this.ctx.createOscillator();
      body.type = 'sine';
      body.frequency.setValueAtTime(freq, now);
      const bodyGain = this.ctx.createGain();
      bodyGain.gain.value = 0.85;
      body.connect(bodyGain);
      bodyGain.connect(tremGain);
      body.start(now);
      body.stop(now + decayTime + 0.15);
      stoppables.push(body);

      // Metallic tine bell overtone (quick sparkle decay)
      const tine = this.ctx.createOscillator();
      tine.type = 'sine';
      tine.frequency.setValueAtTime(freq * 4, now);
      const tineGain = this.ctx.createGain();
      tineGain.gain.setValueAtTime(0.24 * vel, now);
      tineGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.22);
      tine.connect(tineGain);
      tineGain.connect(tremGain);
      tine.start(now);
      tine.stop(now + 0.3);
      stoppables.push(tine);

      // 2nd harmonic warmth
      const h2 = this.ctx.createOscillator();
      h2.type = 'triangle';
      h2.frequency.setValueAtTime(freq * 2, now);
      const h2Gain = this.ctx.createGain();
      h2Gain.gain.setValueAtTime(0.18 * vel, now);
      h2Gain.gain.exponentialRampToValueAtTime(0.002, now + 0.9);
      h2.connect(h2Gain);
      h2Gain.connect(tremGain);
      h2.start(now);
      h2.stop(now + 1.0);
      stoppables.push(h2);

      return {
        env,
        stoppables,
        cleanup: () => {
          env.disconnect();
          tremGain.disconnect();
          if (outNode !== this.dryGain) outNode.disconnect();
        }
      };
    }

    /**
     * Felt Upright: Intimate, muted, warm cinematic lo-fi felt piano
     */
    _synthFeltPiano(freq, midi, vel, now, outNode) {
      const env = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(2600, freq * 2.4 + 420), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 1.35 + 140), now + 0.5);
      filter.Q.value = 0.5;

      const decayTime = 2.8;
      const peak = 0.36 * vel;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.014); // Soft felt attack
      env.gain.exponentialRampToValueAtTime(peak * 0.45, now + 0.4);
      env.gain.exponentialRampToValueAtTime(0.0008, now + decayTime);

      filter.connect(env);
      env.connect(outNode);

      const stoppables = [];
      const specs = [
        { mult: 1, type: 'sine', gain: 0.78, detune: -3.5 },
        { mult: 1, type: 'triangle', gain: 0.32, detune: 3.5 },
        { mult: 2, type: 'sine', gain: 0.14, detune: 0 }
      ];

      for (const s of specs) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = s.type;
        osc.frequency.setValueAtTime(freq * s.mult, now);
        osc.detune.setValueAtTime(s.detune, now);
        g.gain.value = s.gain;
        osc.connect(g);
        g.connect(filter);
        osc.start(now);
        osc.stop(now + decayTime + 0.15);
        stoppables.push(osc);
      }

      return {
        env,
        stoppables,
        cleanup: () => {
          env.disconnect();
          filter.disconnect();
          if (outNode !== this.dryGain) outNode.disconnect();
        }
      };
    }

    /**
     * Warm Drawbar Organ: Sustained harmonic drawbars (16', 8', 4', 2 2/3')
     */
    _synthOrgan(freq, midi, vel, now, outNode) {
      const env = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 3400;

      const peak = 0.24 * vel;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.012);
      env.gain.setValueAtTime(peak * 0.92, now + 0.05);

      filter.connect(env);
      env.connect(outNode);

      const stoppables = [];
      const drawbars = [
        { mult: 0.5, gain: 0.32 },
        { mult: 1, gain: 0.65 },
        { mult: 2, gain: 0.34 },
        { mult: 3, gain: 0.16 },
        { mult: 4, gain: 0.08 }
      ];

      for (const d of drawbars) {
        if (freq * d.mult > 14000) continue;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * d.mult, now);
        g.gain.value = d.gain;
        osc.connect(g);
        g.connect(filter);
        osc.start(now);
        stoppables.push(osc);
      }

      return {
        env,
        stoppables,
        cleanup: () => {
          env.disconnect();
          filter.disconnect();
          if (outNode !== this.dryGain) outNode.disconnect();
        }
      };
    }

    /**
     * Crisp studio woodblock click for the built-in metronome
     */
    playMetronomeClick(accent = false) {
      if (!this.init()) return;
      if (this.ctx.state === 'suspended') this.ctx.resume();

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(accent ? 1320 : 880, now);
      osc.frequency.exponentialRampToValueAtTime(accent ? 660 : 440, now + 0.025);

      gain.gain.setValueAtTime(accent ? 0.24 : 0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.05);
    }

    getWaveformData(targetArray) {
      if (!this.analyser) return false;
      this.analyser.getByteTimeDomainData(targetArray);
      return true;
    }
  }

  global.PianoAudioEngine = PianoAudioEngine;
})(window);
