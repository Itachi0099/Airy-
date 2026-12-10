'use strict';

const beatModules = new WeakMap();

async function attachBeatClock(context, source, isCurrent, onChange) {
  if (!context.audioWorklet || typeof AudioWorkletNode !== 'function') return null;
  try {
    if (!beatModules.has(context)) {
      beatModules.set(context, context.audioWorklet.addModule('beat-worklet.js'));
    }
    await beatModules.get(context);
    if (!isCurrent()) return null;
    const node = new AudioWorkletNode(context, 'airy-beat');
    const samples = [];
    let enabled = false;
    let estimateAt = 0;
    let estimate = { bpm: 0, confidence: 0 };
    let lastTempoAttack = -Infinity;
    node.port.onmessage = ({ data }) => {
      if (!enabled || !isCurrent()) return;
      for (const sample of data) {
        samples.push(sample.strength);
        if (sample.hit) lastTempoAttack = performance.now() - Math.max(0, context.currentTime - sample.at) * 1000;
      }
      if (samples.length > 650) samples.splice(0, samples.length - 650);
      const latest = data[data.length - 1].at;
      if (latest - estimateAt >= .55) {
        estimate = AiryRhythm.estimateTempo(samples);
        estimateAt = latest;
      }
      onChange({ ...estimate, lastTempoAttack });
    };
    source.connect(node);
    node.connect(context.destination);
    return {
      setEnabled(active) {
        if (active === enabled) return;
        enabled = active;
        samples.length = 0;
        estimateAt = 0;
        estimate = { bpm: 0, confidence: 0 };
        lastTempoAttack = -Infinity;
        onChange(null);
        node.port.postMessage(active);
      },
      close() {
        node.port.close();
        node.disconnect();
      }
    };
  } catch {
    return null;
  }
}
