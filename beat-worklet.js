class AiryBeatProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.hop = Math.round(sampleRate / 100);
    this.bassWeight = 1 - Math.exp(-2 * Math.PI * 145 / sampleRate);
    this.subWeight = 1 - Math.exp(-2 * Math.PI * 32 / sampleRate);
    this.enabled = false;
    this.reset();
    this.port.onmessage = ({ data }) => {
      this.enabled = data === true;
      this.reset();
    };
  }

  reset() {
    this.low = this.sub = this.power = this.widePower = this.count = this.envelope = this.noise = 0;
    this.lastBeat = -Infinity;
    this.batch = [];
  }

  process([channels]) {
    if (!this.enabled || !channels?.length) return true;
    for (let index = 0; index < channels[0].length; index++) {
      let sample = 0;
      for (const channel of channels) sample += channel[index];
      sample /= channels.length;
      this.low += (sample - this.low) * this.bassWeight;
      this.sub += (sample - this.sub) * this.subWeight;
      this.power += (this.low - this.sub) ** 2;
      this.widePower += sample ** 2;
      if (++this.count < this.hop) continue;

      const level = (Math.sqrt(this.power) + .12 * Math.sqrt(this.widePower)) / Math.sqrt(this.count);
      const strength = Math.max(0, level - this.envelope);
      this.envelope += (level - this.envelope) * (level > this.envelope ? .48 : .16);
      const threshold = Math.max(.0035, this.noise * 3.1);
      this.noise += (strength - this.noise) * .035;
      const at = (currentFrame + index) / sampleRate;
      const hit = strength > threshold && at - this.lastBeat >= .285;
      if (hit) this.lastBeat = at;
      this.batch.push({ strength: Math.max(0, strength - threshold), hit, at });
      if (this.batch.length === 5) {
        this.port.postMessage(this.batch);
        this.batch = [];
      }
      this.power = this.widePower = this.count = 0;
    }
    return true; // The output is intentionally silent.
  }
}

registerProcessor('airy-beat', AiryBeatProcessor);
