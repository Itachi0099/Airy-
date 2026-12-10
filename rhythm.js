'use strict';

const AiryRhythm = (() => {
  const newRhythm = () => ({
    previousBands: null, flux: 0, lastAttack: -Infinity, lastTempoAttack: -Infinity,
    intervals: [], bpm: 0, confidence: 0
  });

  function trackRhythm(rhythm, signal, now, elapsed, rms, bands, protectTempo = false) {
    const interval = now - rhythm.lastTempoAttack;
    if (interval > 1800) {
      rhythm.bpm = rhythm.confidence = 0;
      rhythm.intervals.length = 0;
    }
    if (!bands) return;
    const previous = rhythm.previousBands ?? bands;
    const changes = bands.map((level, index) => Math.max(0, level - previous[index]));
    const flux = Math.max(...changes);
    if (rms >= .009) {
      if (changes[0] > .032 && changes[0] > changes[3] * .85) {
        signal.kick = Math.max(signal.kick, Math.min(1, changes[0] * 4.8));
      }
      if (changes[3] > .025 && changes[3] > changes[0] * 1.3) {
        signal.hat = Math.max(signal.hat, Math.min(1, changes[3] * 5.6));
      }
    }
    rhythm.previousBands = bands;
    const threshold = Math.max(.018, rhythm.flux * 2.8);
    rhythm.flux += (flux - rhythm.flux) * (1 - Math.exp(-elapsed * 5));

    if (rms < .009 || flux <= threshold || now - rhythm.lastAttack < 115) return;

    // An established microphone tempo can ride through off-beat room sounds.
    let tempoInterval = interval;
    if (protectTempo && rhythm.bpm && rhythm.confidence >= .72) {
      const period = 60000 / rhythm.bpm;
      const beats = Math.round(interval / period);
      if (beats < 1 || Math.abs(interval - beats * period) > period * .16) return;
      tempoInterval = interval / beats;
    }

    rhythm.lastAttack = now;
    signal.beat = Math.min(1, .32 + flux * 5);
    // Short subdivisions can animate the scene without setting its tempo.
    if (interval < 285 || flux < Math.max(.029, threshold)) return;
    rhythm.lastTempoAttack = now;
    if (tempoInterval > 1250) {
      rhythm.intervals.length = 0;
      rhythm.bpm = rhythm.confidence = 0;
      return;
    }

    rhythm.intervals.push(tempoInterval);
    if (rhythm.intervals.length > 8) rhythm.intervals.shift();
    const ordered = [...rhythm.intervals].sort((a, b) => a - b);
    const median = ordered[Math.floor(ordered.length / 2)];
    const matching = ordered.filter(value => Math.abs(value - median) < median * .14);
    const mean = matching.reduce((sum, value) => sum + value, 0) / matching.length;
    const jitter = matching.reduce((sum, value) => sum + Math.abs(value - mean), 0) / (matching.length * mean);
    rhythm.confidence = Math.min(1, matching.length / 4) * (matching.length / ordered.length) * (1 - jitter * 3);
    rhythm.bpm = matching.length >= 3 && rhythm.confidence >= .48 ? Math.round(60000 / mean) : 0;
  }

  function detectMusicProfile(profile, rhythm) {
    if (rhythm.confidence >= .52 && rhythm.bpm >= 128) {
      if (profile.high > .32 && profile.bass > .31 && rhythm.bpm >= 140) return 'psychedelic';
      return rhythm.bpm >= 146 ? 'rave' : 'techno';
    }
    if (profile.pulse > .24 && profile.bass > .30) return 'club';
    return 'balanced';
  }

  function estimateTempo(samples, hopsPerSecond = 100) {
    if (samples.length < 3.2 * hopsPerSecond) return { bpm: 0, confidence: 0 };
    const first = Math.floor(60 * hopsPerSecond / 205);
    const last = Math.ceil(60 * hopsPerSecond / 62);
    const scores = new Float32Array(last + 2);
    const floor = Math.max(...samples) * .12;
    let peak = first;
    for (let lag = first - 1; lag <= last + 1; lag++) {
      let similarity = 0;
      let currentPower = 0;
      let delayedPower = 0;
      let pairs = 0;
      let previousPair = -Infinity;
      for (let i = lag; i < samples.length; i++) {
        const current = samples[i];
        const delayed = samples[i - lag];
        similarity += current * delayed;
        currentPower += current * current;
        delayedPower += delayed * delayed;
        if (current > floor && delayed > floor && i - previousPair >= hopsPerSecond * .16) {
          pairs++;
          previousPair = i;
        }
      }
      scores[lag] = pairs >= 3 ? similarity / Math.max(1e-9, Math.sqrt(currentPower * delayedPower)) : 0;
      if (lag >= first && lag <= last &&
          scores[lag] - .0011 * lag > scores[peak] - .0011 * peak) peak = lag;
    }
    const confidence = scores[peak];
    if (confidence < .44) return { bpm: 0, confidence: 0 };
    const left = scores[peak - 1], right = scores[peak + 1];
    const curvature = left - 2 * confidence + right;
    const correction = curvature < -.0001 ? Math.max(-.5, Math.min(.5, .5 * (left - right) / curvature)) : 0;
    return { bpm: Math.round(60 * hopsPerSecond / (peak + correction)), confidence };
  }

  return { newRhythm, trackRhythm, detectMusicProfile, estimateTempo };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AiryRhythm;
