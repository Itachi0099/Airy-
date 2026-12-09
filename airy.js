'use strict';

const byId = id => document.getElementById(id);
const canvas = byId('visual');
const stage = canvas.parentElement;
const pen = canvas.getContext('2d');
const micButton = byId('mic');
const demoButton = byId('demo');
const styles = [...document.querySelectorAll('[data-style]')];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const meter = Array.from({ length: 18 }, () => document.createElement('i'));
document.querySelector('.meter').append(...meter);

let context;
let input;
let pendingMic = false;
let sourceVersion = 0;
let scene = 'aurora';
let lastReadout = 0;
let phase = 0;
let lastFrame;
let spectrogramColumn = 0;
let lastSpectrogramSample = -Infinity;
const spectrogram = document.createElement('canvas');
spectrogram.width = 192;
spectrogram.height = 96;
const spectrogramPen = spectrogram.getContext('2d');
const spectrogramSlice = spectrogramPen.createImageData(1, spectrogram.height);
const spectrogramColors = Array.from({ length: 256 }, (_, value) => {
  const strength = (value / 255) ** 1.5;
  return [
    18 + 237 * Math.min(1, strength * 1.9),
    12 + 237 * strength ** 2,
    29 + 121 * Math.sin(strength * Math.PI) + 115 * strength ** 3
  ];
});
const signal = { energy: 0, bass: 0, high: 0, beat: 0 };
const onsetBands = [[40, 175], [175, 900], [900, 2800], [2800, 9000]];
const newRhythm = () => ({
  previousBands: null, flux: 0, lastAttack: -Infinity, lastTempoAttack: -Infinity,
  intervals: [], bpm: 0, confidence: 0
});
let rhythm = newRhythm();

function setMessage(message = 'Audio analysis runs on this device.') {
  byId('message').textContent = message;
}

function showSource() {
  const mode = input?.mode;
  byId('status').textContent = { mic: 'Listening', demo: 'Demo playing', file: 'File playing' }[mode] ?? 'Standby';
  document.querySelector('.status').dataset.live = stage.dataset.live = String(Boolean(mode));
  byId('source-label').textContent = { mic: 'LIVE MICROPHONE', demo: 'DEMO AUDIO', file: 'AUDIO FILE' }[mode] ?? 'WAITING FOR AUDIO';
  micButton.textContent = mode === 'mic' ? 'Stop microphone' : 'Enable microphone';
  demoButton.textContent = mode === 'demo' ? 'Stop demo' : 'Try demo';
}

function releaseInput() {
  const previous = input;
  input = null;
  if (previous) {
    previous.node.disconnect();
    previous.analyser.disconnect();
    previous.stream?.getTracks().forEach(track => track.stop());
    if (!previous.stream && previous.started) {
      previous.node.onended = null;
      previous.node.stop();
    }
  }
  Object.assign(signal, { energy: 0, bass: 0, high: 0, beat: 0 });
  rhythm = newRhythm();
  spectrogramPen.clearRect(0, 0, spectrogram.width, spectrogram.height);
  spectrogramColumn = 0;
  lastSpectrogramSample = -Infinity;
  showSource();
  readout();
}

async function audioContext() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) throw new Error('This browser does not support Web Audio.');
  context ??= new Audio();
  await context.resume();
  return context;
}

function connect(mode, node, audio, stream) {
  const analyser = audio.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = .45;
  node.connect(analyser);
  if (mode !== 'mic') analyser.connect(audio.destination);
  input = { mode, node, analyser, stream, frequencies: new Uint8Array(analyser.frequencyBinCount), waveform: new Float32Array(analyser.fftSize) };
  showSource();
  return input;
}

micButton.onclick = async () => {
  if (input?.mode === 'mic') {
    ++sourceVersion;
    releaseInput();
    setMessage();
    return;
  }
  if (pendingMic) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    setMessage('Microphone access requires HTTPS or localhost. You can still try the demo or open an audio file.');
    return;
  }
  const version = ++sourceVersion;
  releaseInput();
  pendingMic = micButton.disabled = true;
  let stream;
  try {
    const audio = await audioContext();
    if (version !== sourceVersion) return;
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    if (version !== sourceVersion) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    const active = connect('mic', audio.createMediaStreamSource(stream), audio, stream);
    for (const track of stream.getAudioTracks()) {
      track.onended = () => {
        if (input === active) {
          releaseInput();
          setMessage('Microphone disconnected.');
        }
      };
    }
    setMessage('Play music near your microphone.');
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    if (version === sourceVersion) {
      setMessage(error.name === 'NotAllowedError' ? 'Microphone access was denied. Allow it in your browser or choose another source.' : 'Microphone unavailable. Try the demo or open an audio file.');
    }
  } finally {
    pendingMic = micButton.disabled = false;
  }
};

function demoTrack(audio) {
  const beatLength = 60 / 112;
  const buffer = audio.createBuffer(1, Math.round(audio.sampleRate * beatLength * 16), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  const notes = [55, 65.41, 49, 73.42];
  for (let i = 0; i < samples.length; i++) {
    const position = i / audio.sampleRate / beatLength;
    const beat = Math.floor(position);
    const t = (position % 1) * beatLength;
    const kick = .46 * Math.sin(2 * Math.PI * (51 * t + 1.8 * (1 - Math.exp(-t * 45)))) * Math.exp(-t * 13) * Math.min(1, t * 240);
    const bass = .15 * Math.sin(2 * Math.PI * notes[Math.floor(beat / 4)] * t) * Math.exp(-t * 5) * Math.min(1, t * 80, (beatLength - t) * 90);
    const hatTime = (position % .5) * beatLength;
    const hat = .08 * (Math.random() * 2 - 1) * Math.exp(-hatTime * 62) * Math.min(1, hatTime * 350);
    samples[i] = (kick + bass + hat) * Math.min(1, (samples.length - i) / 160);
  }
  return buffer;
}

async function play(mode, file) {
  const version = ++sourceVersion;
  const wasDemo = input?.mode === 'demo';
  releaseInput();
  setMessage();
  if (mode === 'demo' && wasDemo) return;
  try {
    const audio = await audioContext();
    const buffer = mode === 'demo' ? demoTrack(audio) : await audio.decodeAudioData(await file.arrayBuffer());
    if (version !== sourceVersion) return;
    const node = audio.createBufferSource();
    node.buffer = buffer;
    node.loop = mode === 'demo';
    const active = connect(mode, node, audio);
    node.onended = () => {
      if (input === active) {
        releaseInput();
        setMessage('Playback finished.');
      }
    };
    node.start();
    active.started = true;
    setMessage(mode === 'demo' ? 'Playing a generated beat.' : file.name);
  } catch {
    if (version === sourceVersion) {
      releaseInput();
      setMessage(mode === 'file' ? 'This audio file could not be played.' : 'The demo could not start in this browser.');
    }
  }
}

demoButton.onclick = () => play('demo');
byId('upload').onclick = () => byId('file').click();
byId('file').onchange = event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (file) play('file', file);
};
byId('intensity').oninput = event => { byId('intensity-value').value = event.target.value + '%'; };
for (const button of styles) {
  button.onclick = () => {
    scene = button.dataset.style;
    byId('scene-name').textContent = button.textContent.trim().toUpperCase();
    for (const option of styles) option.setAttribute('aria-pressed', String(button === option));
  };
}
const fullscreen = byId('fullscreen');
if (!stage.requestFullscreen) fullscreen.hidden = true;
fullscreen.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen();
  } catch {
    setMessage('Fullscreen is unavailable in this browser view.');
  }
};
addEventListener('pagehide', () => {
  ++sourceVersion;
  releaseInput();
});

function band(frequencies, low, high) {
  const bin = context.sampleRate / (frequencies.length * 2);
  const start = Math.max(1, Math.floor(low / bin));
  const end = Math.min(frequencies.length, Math.ceil(high / bin));
  let total = 0;
  for (let i = start; i < end; i++) total += frequencies[i];
  return end > start ? total / ((end - start) * 255) : 0;
}

function analyze(now, elapsed) {
  if (!input) return;
  const { analyser, frequencies, waveform } = input;
  analyser.getByteFrequencyData(frequencies);
  analyser.getFloatTimeDomainData(waveform);
  const rms = Math.sqrt(waveform.reduce((sum, sample) => sum + sample * sample, 0) / waveform.length);
  const bass = band(frequencies, 40, 175);
  const high = band(frequencies, 1900, 7000);
  const smooth = 1 - Math.exp(-elapsed * 11);
  signal.energy += (Math.min(1, rms * 4) - signal.energy) * smooth;
  signal.bass += (bass - signal.bass) * smooth;
  signal.high += (high - signal.high) * smooth;
  signal.beat *= Math.exp(-elapsed * 6);
  const bands = onsetBands.map(([low, high]) => band(frequencies, low, high));
  trackRhythm(now, elapsed, rms, bands);
}

function trackRhythm(now, elapsed, rms, bands) {
  const previous = rhythm.previousBands ?? bands;
  const flux = Math.max(0, ...bands.map((level, index) => level - previous[index]));
  rhythm.previousBands = bands;
  const threshold = Math.max(.018, rhythm.flux * 2.8);
  rhythm.flux += (flux - rhythm.flux) * (1 - Math.exp(-elapsed * 5));

  const interval = now - rhythm.lastTempoAttack;
  if (interval > 1800) {
    rhythm.bpm = rhythm.confidence = 0;
    rhythm.intervals.length = 0;
  }
  if (rms < .009 || flux <= threshold || now - rhythm.lastAttack < 115) return;

  rhythm.lastAttack = now;
  signal.beat = Math.min(1, .32 + flux * 5);
  // Short subdivisions can animate the scene without setting its tempo.
  if (interval < 285 || flux < Math.max(.029, threshold)) return;
  rhythm.lastTempoAttack = now;
  if (interval > 1250) {
    rhythm.intervals.length = 0;
    rhythm.bpm = rhythm.confidence = 0;
    return;
  }

  rhythm.intervals.push(interval);
  if (rhythm.intervals.length > 8) rhythm.intervals.shift();
  const ordered = [...rhythm.intervals].sort((a, b) => a - b);
  const median = ordered[Math.floor(ordered.length / 2)];
  const matching = ordered.filter(value => Math.abs(value - median) < median * .14);
  const mean = matching.reduce((sum, value) => sum + value, 0) / matching.length;
  const jitter = matching.reduce((sum, value) => sum + Math.abs(value - mean), 0) / (matching.length * mean);
  rhythm.confidence = Math.min(1, matching.length / 4) * (matching.length / ordered.length) * (1 - jitter * 3);
  rhythm.bpm = matching.length >= 3 && rhythm.confidence >= .48 ? Math.round(60000 / mean) : 0;
}

function readout() {
  byId('tempo').textContent = rhythm.bpm ? rhythm.bpm + ' BPM' : '—';
  byId('tempo-confidence').textContent = rhythm.bpm ? (rhythm.confidence >= .76 ? 'High' : 'Moderate') : '—';
  byId('energy').textContent = input ? Math.round(signal.energy * 100) + '%' : '—';
  let vibe = '—';
  if (input && signal.energy >= .035) {
    vibe = signal.energy > .54 ? 'Energetic' : signal.high > .48 ? 'Bright' :
      signal.bass > .45 && signal.high < .34 ? 'Bass-heavy' : 'Mellow';
  }
  byId('vibe').textContent = vibe;
  meter.forEach((bar, index) => {
    const frequencies = input?.frequencies;
    const magnitude = frequencies?.[Math.round(1.35 ** index)] ?? 0;
    bar.style.transform = 'scaleY(' + (.18 + .82 * magnitude / 255) + ')';
  });
}

function halo(x, y, radius, stops) {
  const glow = pen.createRadialGradient(x, y, 0, x, y, radius);
  stops.forEach(([position, color]) => glow.addColorStop(position, color));
  pen.fillStyle = glow;
  pen.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

const specks = Array.from({ length: 105 }, (_, index) => ({
  x: (Math.sin(index * 274.2) * 10000) % 1,
  y: (Math.cos(index * 117.3) * 10000) % 1,
  size: .45 + (index % 7) / 7
}));

function drawAurora(x, y, scale, activity) {
  halo(x - scale * .10, y + scale * .05, scale * .49,
    [[0, '#110b25'], [.36, '#25134d'], [.65, '#432674'], [1, '#32156e00']]);
  pen.globalCompositeOperation = 'screen';
  for (let thread = 0; thread < 53; thread++) {
    const layer = thread / 52;
    const hue = 246 + 72 * layer + signal.high * 30;
    pen.strokeStyle = 'hsla(' + hue + ', 92%, ' + (52 + 21 * layer) + '%, ' + (.055 + .22 * Math.sin(layer * Math.PI)) + ')';
    pen.lineWidth = 1;
    pen.beginPath();
    for (let point = 0; point <= 160; point++) {
      const a = point / 160 * Math.PI * 2;
      const radius = scale * (.23 + layer * .07 + activity * .054 +
        .048 * Math.sin(a * 2 + layer * 4 + phase) +
        .033 * Math.sin(a * 3 - phase * .75 + layer * 2) +
        .018 * Math.cos(a * 5 + layer * 5));
      const px = x + Math.cos(a) * radius * 1.19;
      const py = y + Math.sin(a) * radius * .83 + Math.cos(a * 2 + layer * 3 + phase) * scale * .046;
      if (point === 0) pen.moveTo(px, py);
      else pen.lineTo(px, py);
    }
    pen.closePath();
    pen.stroke();
  }
  pen.globalCompositeOperation = 'source-over';
}

function drawPulse(x, y, scale, activity) {
  halo(x, y, scale * .57, [[0, '#5a1e3a'], [.45, '#391530'], [1, '#39153000']]);
  for (let ring = 0; ring < 17; ring++) {
    const spread = (ring / 17 + phase * .13) % 1;
    pen.strokeStyle = 'hsla(' + (322 + spread * 50) + ', 90%, 70%, ' + ((1 - spread) * .72) + ')';
    pen.lineWidth = 1 + activity * 1.6;
    pen.beginPath();
    const radius = scale * (.045 + spread * .43 + activity * .035);
    pen.ellipse(x, y, radius * 1.14, radius * .76, -.19, 0, Math.PI * 2);
    pen.stroke();
  }
}

function drawSpectrum(x, y, scale, activity) {
  halo(x, y, scale * .6, [[0, '#164146'], [.4, '#0b2c36'], [1, '#0b2c3600']]);
  const span = scale * .88;
  const barWidth = span / 65;
  for (let i = -32; i <= 32; i++) {
    const index = Math.abs(i);
    const magnitude = input ? input.frequencies[Math.round(1.18 ** index)] / 255 :
      .18 + .19 * Math.sin(i * .42 + phase) ** 2;
    const height = 3 + magnitude * (1 - index / 57) * scale * (.27 + activity * .17);
    const gradient = pen.createLinearGradient(0, y - height, 0, y + height);
    gradient.addColorStop(0, '#b8ffd9');
    gradient.addColorStop(.5, '#34d5c9');
    gradient.addColorStop(1, '#096f9a70');
    pen.fillStyle = gradient;
    pen.fillRect(x + i * barWidth - barWidth * .28, y - height, barWidth * .56, height * 2);
  }
}

function drawLissajous(x, y, scale, activity, intensity) {
  halo(x, y, scale * .53, [[0, '#3c2430'], [.58, '#261a26'], [1, '#261a2600']]);
  const amplitude = scale * (.25 + .11 * activity);
  const motion = reducedMotion.matches ? 0 : intensity;
  const waveform = input?.waveform;
  pen.globalCompositeOperation = 'screen';
  for (let layer = 0; layer < 14; layer++) {
    const offset = layer / 13;
    pen.strokeStyle = 'hsla(' + (20 + offset * 34 + signal.high * 20) + ', 95%, 69%, ' + (.12 + offset * .36) + ')';
    pen.lineWidth = 1;
    pen.beginPath();
    for (let point = 0; point <= 360; point++) {
      const t = point / 360 * 2 * Math.PI;
      const sampleIndex = Math.floor((point % 360) * ((waveform?.length ?? 1) / 360));
      const sample = waveform?.[sampleIndex] ?? 0;
      const bend = Math.tanh(sample * 3) * motion * .37;
      const px = x + amplitude * 1.25 * Math.sin(3 * t + phase + offset * .55 + bend);
      const py = y + amplitude * Math.sin(2 * t + phase * .47 + offset * .45) + amplitude * bend * .6;
      if (point === 0) pen.moveTo(px, py);
      else pen.lineTo(px, py);
    }
    pen.stroke();
  }
  pen.globalCompositeOperation = 'source-over';
}

function sampleSpectrogram(now) {
  if (!input || now - lastSpectrogramSample < 50) return;
  lastSpectrogramSample = now;
  const binHz = context.sampleRate / input.analyser.fftSize;
  const data = spectrogramSlice.data;
  for (let row = 0; row < spectrogram.height; row++) {
    const top = 10000 * (40 / 10000) ** (row / spectrogram.height);
    const bottom = 10000 * (40 / 10000) ** ((row + 1) / spectrogram.height);
    const start = Math.max(1, Math.floor(bottom / binHz));
    const end = Math.min(input.frequencies.length, Math.ceil(top / binHz));
    let magnitude = 0;
    for (let bin = start; bin < end; bin++) magnitude = Math.max(magnitude, input.frequencies[bin]);
    const [red, green, blue] = spectrogramColors[magnitude];
    const pixel = row * 4;
    data[pixel] = red;
    data[pixel + 1] = green;
    data[pixel + 2] = blue;
    data[pixel + 3] = 255;
  }
  spectrogramPen.putImageData(spectrogramSlice, spectrogramColumn, 0);
  spectrogramColumn = (spectrogramColumn + 1) % spectrogram.width;
}

function drawSpectrogram(x, y, scale, activity, intensity) {
  const width = scale * .83;
  const height = scale * .50;
  const left = x - width / 2;
  const top = y - height / 2;
  const remaining = spectrogram.width - spectrogramColumn;
  const remainingWidth = width * remaining / spectrogram.width;
  halo(x, y, scale * .65, [[0, '#361b42'], [1, '#361b4200']]);
  pen.fillStyle = '#120c1d';
  pen.fillRect(left, top, width, height);
  pen.globalAlpha = .55 + intensity * .45;
  pen.drawImage(spectrogram, spectrogramColumn, 0, remaining, spectrogram.height, left, top, remainingWidth, height);
  if (spectrogramColumn > 0) {
    pen.drawImage(spectrogram, 0, 0, spectrogramColumn, spectrogram.height, left + remainingWidth, top, width - remainingWidth, height);
  }
  pen.globalAlpha = 1;
  pen.strokeStyle = '#e8cafa40';
  pen.strokeRect(left, top, width, height);
  pen.font = '10px monospace';
  pen.fillStyle = '#e1cde7';
  for (const [hz, label] of [[10000, '10 kHz'], [1000, '1 kHz'], [100, '100 Hz']]) {
    const lineY = top + height * Math.log(10000 / hz) / Math.log(10000 / 40);
    pen.fillText(label, left + 6, lineY + 12);
    pen.beginPath();
    pen.moveTo(left, lineY);
    pen.lineTo(left + width, lineY);
    pen.stroke();
  }
  pen.fillText('TIME →', left, top + height + 18);
  if (!input) {
    pen.textAlign = 'center';
    pen.fillText('Start an audio source to plot frequencies', x, y);
    pen.textAlign = 'start';
  }
}

const particles = Array.from({ length: 340 }, (_, index) => ({
  angle: index * Math.PI * (3 - Math.sqrt(5)),
  orbit: Math.sqrt((index + .5) / 340),
  drift: .2 + (index % 13) / 26,
  size: .65 + (index % 9) / 8
}));

function drawParticles(x, y, scale, activity, intensity) {
  halo(x, y, scale * .58, [[0, '#233957'], [.5, '#171d36'], [1, '#171d3600']]);
  const motion = reducedMotion.matches ? 0 : intensity;
  const spread = .27 + motion * signal.bass * .09;
  const flash = motion * signal.beat;
  for (const particle of particles) {
    const angle = particle.angle + phase * particle.drift;
    const ripple = Math.sin(particle.orbit * 12 - phase * 2 + particle.angle) * .028;
    const radius = scale * particle.orbit * (spread + ripple + flash * .07);
    const px = x + Math.cos(angle) * radius * 1.15;
    const py = y + Math.sin(angle) * radius * .78;
    const hue = 187 + particle.orbit * 75 + signal.high * 24;
    pen.fillStyle = 'hsla(' + hue + ', 82%, 72%, ' + (.28 + particle.orbit * .44 + activity * .16) + ')';
    pen.beginPath();
    pen.arc(px, py, particle.size + flash * .64, 0, 2 * Math.PI);
    pen.fill();
  }
}

const renderers = {
  aurora: drawAurora, pulse: drawPulse, spectrum: drawSpectrum,
  lissajous: drawLissajous, spectrogram: drawSpectrogram, particles: drawParticles
};

function frame(now) {
  const elapsed = lastFrame === undefined ? 1 / 60 : Math.min(.1, (now - lastFrame) / 1000);
  lastFrame = now;
  analyze(now, elapsed);
  sampleSpectrogram(now);
  if (now - lastReadout > 140) {
    readout();
    lastReadout = now;
  }
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const ratio = Math.min(2, devicePixelRatio || 1);
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  pen.fillStyle = '#100e1a';
  pen.fillRect(0, 0, width, height);
  const scale = Math.min(width, height * 1.24);
  const intensity = Number(byId('intensity').value) / 100;
  const activity = reducedMotion.matches ? 0 : intensity * (signal.energy * .65 + signal.beat * .35);
  const tempoRate = rhythm.bpm ? rhythm.bpm / 120 : 1;
  if (!reducedMotion.matches) phase += elapsed * (.18 + activity * 1.35 * tempoRate);
  const x = width * .5;
  const y = height * .51;
  halo(x, y, Math.max(width, height) * .57, [[0, '#242036'], [1, '#100e1a00']]);
  for (const speck of specks) {
    pen.fillStyle = '#d9cefd55';
    pen.fillRect(x + speck.x * width * .49, y + speck.y * height * .47, speck.size, speck.size);
  }
  if (scale > 0) renderers[scene](x, y, scale, activity, intensity);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
