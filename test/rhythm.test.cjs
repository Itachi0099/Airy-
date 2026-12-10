'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { newRhythm, trackRhythm, detectMusicProfile, estimateTempo } = require('../rhythm.js');

for (const bpm of [112, 130, 150]) {
  test('tracks steady synthetic attacks at ' + bpm + ' BPM', () => {
    const rhythm = newRhythm();
    const signal = { beat: 0, kick: 0, hat: 0 };
    const period = 60000 / bpm;
    for (let beat = 0; beat < 10; beat++) {
      const now = 100 + beat * period;
      for (let offset = period - 20; offset > 0; offset -= 20) {
        trackRhythm(rhythm, signal, now - offset, .02, .012, [0, 0, 0, 0]);
      }
      trackRhythm(rhythm, signal, now, .025, .2, [.7, .1, .05, .05]);
    }
    assert.equal(rhythm.bpm, bpm);
    assert.ok(rhythm.confidence >= .8);
  });
}

test('auto profiles include steady 130 BPM in the techno range', () => {
  const profile = { high: .2, bass: .5, pulse: .3 };
  assert.equal(detectMusicProfile(profile, { bpm: 130, confidence: .9 }), 'techno');
  assert.equal(detectMusicProfile(profile, { bpm: 120, confidence: .9 }), 'club');
  assert.equal(detectMusicProfile(profile, { bpm: 130, confidence: .2 }), 'club');
  assert.equal(detectMusicProfile(profile, { bpm: 150, confidence: .9 }), 'rave');
  assert.equal(detectMusicProfile({ ...profile, high: .6 }, { bpm: 145, confidence: .9 }), 'psychedelic');
});

for (const bpm of [112, 130, 150]) {
  test('autocorrelation recognizes ' + bpm + ' BPM audio-clock input', () => {
    const samples = new Float32Array(650);
    for (let beat = 0; beat * 6000 / bpm < samples.length - 5; beat++) {
      const peak = Math.round(beat * 6000 / bpm);
      samples.set([.15, .8, 1, .8, .15], peak);
    }
    const result = estimateTempo(samples);
    assert.ok(Math.abs(result.bpm - bpm) <= 2, JSON.stringify(result));
    assert.ok(result.confidence > .65);
  });
}
test('autocorrelation ignores isolated attacks', () => {
  const samples = new Float32Array(650);
  samples[40] = samples[90] = 1;
  assert.equal(estimateTempo(samples).bpm, 0);
});
