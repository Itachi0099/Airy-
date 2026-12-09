'use strict';

const byId = id => document.getElementById(id);
const canvas = byId('visual');
const stage = canvas.parentElement;
const pen = canvas.getContext('2d');
const visualCanvas = byId('visual-engine');
const visualEngine = createVisualEngine(visualCanvas);
const visualModes = { interference: 0, prism: 1, tessellation: 2, rave: 3, club: 4, psychedelic: 5, vj: 6 };
const micButton = byId('mic');
const demoButton = byId('demo');
const tabButton = byId('tab-audio');
const desktopApp = window.airyDesktop;
const playbackMode = desktopApp?.capturePlayback ? 'desktop' : 'tab';
const playbackButtonText = playbackMode === 'desktop' ? 'Capture desktop audio' : 'Share tab audio';
tabButton.hidden = Boolean(desktopApp && !desktopApp.capturePlayback);
tabButton.textContent = playbackButtonText;
const outputDevice = byId('output-device');
const musicFocus = byId('music-focus');
const media = navigator.mediaDevices;
const styles = [...document.querySelectorAll('[data-style]')];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const meter = Array.from({ length: 18 }, () => document.createElement('i'));
document.querySelector('.meter').append(...meter);

let context;
let input;
let pendingMic = false;
let sourceVersion = 0;
let scene = 'vj';
const musicProfile = byId('music-profile');
let highEnergyMotion = false;
let visualsPaused = false;
let automaticScene = 'interference';
let candidateScene = '';
let candidateSince = 0;
let autoChanged = -Infinity;
let previousScene;
let transitionAt = 0;
let profile = { energy: 0, bass: 0, high: 0, pulse: 0 };
let pointer = { x: 0, y: 0 };
let tilt = { x: 0, y: 0 };
const motifs = ['Ink', 'Prism Field', 'Signal', 'Lattice'];
const newPerformance = () => ({ index: 0, age: 0, beats: 0, lastBeat: -Infinity });
let performanceSet = newPerformance();
const sceneNames = { vj: 'VJ Set', auto: 'Auto', interference: 'Chrome', prism: 'Vault', tessellation: 'Relief', rave: 'Rave', club: 'Club', psychedelic: 'Psychedelic' };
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
  byId('status').textContent = { mic: 'Listening', demo: 'Demo playing', file: 'File playing', tab: 'Tab audio live', desktop: 'Desktop audio live', app: 'App audio live' }[mode] ?? 'Standby';
  document.querySelector('.status').dataset.live = stage.dataset.live = String(Boolean(mode));
  byId('source-label').textContent = { mic: 'LIVE MICROPHONE', demo: 'DEMO AUDIO', file: 'AUDIO FILE', tab: 'TAB AUDIO', desktop: 'DESKTOP AUDIO', app: 'SELECTED APP AUDIO' }[mode] ?? 'WAITING FOR AUDIO';
  micButton.textContent = mode === 'mic' ? 'Stop microphone' : 'Enable microphone';
  demoButton.textContent = mode === 'demo' ? 'Stop demo' : 'Try demo';
  tabButton.textContent = mode === playbackMode
    ? (mode === 'desktop' ? 'Stop desktop capture' : 'Stop sharing') : playbackButtonText;
  byId('capture-app').textContent = mode === 'app' ? 'Stop app capture' : 'Capture selected app';
  byId('upload').textContent = mode === 'file' ? 'Stop audio file' : 'Open audio file';
}

function releaseInput() {
  const previous = input;
  input = null;
  if (previous) {
    previous.cleanup?.();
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
  profile = { energy: 0, bass: 0, high: 0, pulse: 0 };
  performanceSet = newPerformance();
  automaticScene = 'interference';
  candidateScene = '';
  autoChanged = -Infinity;
  previousScene = undefined;
  showScene();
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
  analyser.smoothingTimeConstant = mode === 'mic' ? .25 : .45;
  node.connect(analyser);
  let silentOutput;
  if (mode === 'app') {
    silentOutput = audio.createGain();
    silentOutput.gain.value = 0;
    analyser.connect(silentOutput).connect(audio.destination);
  } else if (!stream) {
    analyser.connect(audio.destination);
  }
  input = { mode, node, analyser, stream, frequencies: new Uint8Array(analyser.frequencyBinCount), waveform: new Float32Array(analyser.fftSize) };
  if (silentOutput) input.cleanup = () => silentOutput.disconnect();
  if (mode === 'mic') {
    input.room = { spectrum: new Float32Array(analyser.frequencyBinCount), evidence: 0, open: false };
  }
  showSource();
  showScene();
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
    setMessage('Play music near your microphone. Turn off the noise filter for quiet or percussion-only tracks.');
    refreshOutput();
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
byId('upload').onclick = () => {
  if (input?.mode === 'file') {
    ++sourceVersion;
    releaseInput();
    setMessage();
  } else {
    byId('file').click();
  }
};
byId('file').onchange = event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (file) play('file', file);
};
byId('intensity').oninput = event => { byId('intensity-value').value = event.target.value + '%'; };
function showScene() {
  const active = scene === 'auto' ? (musicProfile.value === 'auto' ? automaticScene : musicProfile.value) : scene;
  byId('scene-name').textContent = active === 'vj' && input
    ? 'VJ SET · ' + motifs[performanceSet.index % motifs.length].toUpperCase()
    : (sceneNames[active] ?? active).toUpperCase();
  if (active === 'vj') {
    byId('director-note').textContent = input
      ? 'The set moves between full-screen compositions as the music plays.'
      : 'Start audio to begin the set. The visuals change with the music.';
    return;
  }
  byId('director-note').textContent = scene === 'auto'
    ? (musicProfile.value !== 'auto' ? 'Following your music profile.' : input ? 'Auto estimates a style from rhythm and texture.' : 'Play audio to shape the visuals in real time.')
    : (sceneNames[scene] ? 'Move across the stage or use arrow keys to bend the geometry.' : '');
}

for (const button of styles) {
  button.onclick = () => {
    scene = button.dataset.style;
    previousScene = undefined;
    showScene();
    for (const option of styles) option.setAttribute('aria-pressed', String(button === option));
  };
}

musicProfile.onchange = () => styles.find(button => button.dataset.style === 'auto').click();

const motionButton = byId('live-motion');
const warning = byId('motion-warning');
const pauseButton = byId('pause-visuals');
function setHighEnergy(enabled) {
  highEnergyMotion = enabled && !reducedMotion.matches;
  motionButton.setAttribute('aria-pressed', String(highEnergyMotion));
  motionButton.textContent = highEnergyMotion ? 'Use gentle motion' : 'Enable high-energy motion';
}
motionButton.onclick = () => {
  if (highEnergyMotion) setHighEnergy(false);
  else if (!reducedMotion.matches) {
    warning.returnValue = '';
    warning.showModal();
  }
};
warning.addEventListener('close', () => setHighEnergy(warning.returnValue === 'enable'));
function respectMotionPreference() {
  motionButton.disabled = reducedMotion.matches;
  if (reducedMotion.matches) setHighEnergy(false);
  motionButton.title = reducedMotion.matches ? 'Your system requests reduced motion.' : '';
}
reducedMotion.addEventListener('change', respectMotionPreference);
respectMotionPreference();

pauseButton.onclick = () => {
  visualsPaused = !visualsPaused;
  const label = visualsPaused ? 'Resume visuals' : 'Pause visuals';
  pauseButton.setAttribute('aria-label', label);
  pauseButton.title = label;
  pauseButton.textContent = visualsPaused ? '▶' : 'Ⅱ';
};

stage.addEventListener('pointermove', event => {
  const bounds = stage.getBoundingClientRect();
  pointer = { x: (event.clientX - bounds.left) / bounds.width * 2 - 1,
    y: (event.clientY - bounds.top) / bounds.height * 2 - 1 };
});
const resetPointer = () => { pointer = { x: 0, y: 0 }; };
stage.addEventListener('pointerleave', resetPointer);
stage.addEventListener('pointerup', event => { if (event.pointerType === 'touch') resetPointer(); });
stage.addEventListener('pointercancel', resetPointer);
stage.addEventListener('blur', resetPointer);
stage.addEventListener('keydown', event => {
  if (event.target !== stage) return;
  const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!move) return;
  event.preventDefault();
  pointer = {
    x: Math.max(-1, Math.min(1, pointer.x + move[0] * .2)),
    y: Math.max(-1, Math.min(1, pointer.y + move[1] * .2))
  };
});

tabButton.onclick = async () => {
  if (input?.mode === playbackMode) {
    ++sourceVersion;
    releaseInput();
    setMessage();
    return;
  }
  if (!media?.getDisplayMedia) {
    setMessage('This browser cannot share audio here. Open a local audio file or try desktop Chrome or Edge.');
    return;
  }
  const version = ++sourceVersion;
  tabButton.disabled = true;
  const desktop = playbackMode === 'desktop';
  let stream;
  let captured;
  try {
    const audioOptions = { suppressLocalAudioPlayback: false };
    captured = await media.getDisplayMedia(desktop
      ? { video: true, audio: audioOptions, systemAudio: 'include' }
      : { video: { displaySurface: 'browser' }, audio: audioOptions, systemAudio: 'include', selfBrowserSurface: 'exclude' });
    if (version !== sourceVersion) return;
    const audioTracks = captured.getAudioTracks();
    if (!audioTracks.length) {
      setMessage(desktop ? 'No playback audio available. Check system capture permissions and try again.'
        : 'No audio shared. In the picker, choose the music tab and enable Share audio. If audio sharing is unavailable, open a local audio file.');
      return;
    }
    // Electron requires a screen source to start loopback. The visualizer only needs audio.
    stream = desktop ? new MediaStream(audioTracks) : captured;
    if (desktop) captured.getVideoTracks().forEach(track => track.stop());
    const audio = await audioContext();
    if (version !== sourceVersion) return;
    if (audioTracks.every(track => track.readyState === 'ended')) {
      setMessage('Audio sharing ended before audio started.');
      return;
    }
    releaseInput();
    const active = connect(playbackMode, audio.createMediaStreamSource(stream), audio, stream);
    for (const track of stream.getTracks()) {
      track.addEventListener('ended', () => {
        if (input !== active) return;
        releaseInput();
        setMessage(desktop ? 'Desktop capture ended.' : 'Tab sharing ended.');
      });
    }
    setMessage(desktop ? 'Listening to system playback. Other apps on this output may also drive the visuals.'
      : 'Analyzing shared audio. Airy does not use the video.');
  } catch (error) {
    if (version === sourceVersion) setMessage(desktop
      ? 'Desktop capture could not start. On macOS, check Privacy & Security for screen and system audio recording permission.'
      : error.name === 'NotAllowedError'
        ? 'Tab sharing canceled or blocked. Open Airy in its own browser tab and try again, or open a local audio file.'
        : 'Tab audio could not start. Open a local audio file or try desktop Chrome or Edge.');
  } finally {
    if (!stream || input?.stream !== stream) captured?.getTracks().forEach(track => track.stop());
    tabButton.disabled = false;
  }
};

const appAudio = desktopApp?.appCapture;
if (appAudio) {
  const picker = byId('music-app');
  const captureButton = byId('capture-app');
  const refreshButton = byId('refresh-apps');
  byId('app-audio').hidden = false;
  captureButton.disabled = true;

  const refresh = async () => {
    refreshButton.disabled = true;
    try {
      const selected = picker.value;
      const apps = await appAudio.list();
      picker.replaceChildren(new Option(apps.length ? 'Choose a running app' : 'No running apps found', ''),
        ...apps.map(({ pid, name }) => new Option(name + ' (' + pid + ')', String(pid))));
      picker.value = apps.some(app => String(app.pid) === selected) ? selected : '';
    } catch {
      setMessage('Could not list apps. Open your music app and try refreshing.');
    } finally {
      captureButton.disabled = !picker.value && input?.mode !== 'app';
      refreshButton.disabled = false;
    }
  };
  picker.onchange = () => { captureButton.disabled = !picker.value && input?.mode !== 'app'; };
  refreshButton.onclick = refresh;

  captureButton.onclick = async () => {
    if (input?.mode === 'app') {
      ++sourceVersion;
      releaseInput();
      setMessage();
      captureButton.disabled = !picker.value;
      return;
    }
    const pid = Number(picker.value);
    if (!pid) return;
    const name = picker.selectedOptions[0].textContent.replace(/ \(\d+\)$/, '');
    const version = ++sourceVersion;
    releaseInput();
    captureButton.disabled = picker.disabled = refreshButton.disabled = true;
    setMessage('Connecting to ' + name + '…');

    let unsubscribeData;
    let unsubscribeEnd;
    let active;
    const stop = () => {
      unsubscribeData?.();
      unsubscribeEnd?.();
      appAudio.stop(version).catch(() => {});
    };
    try {
      const audio = await audioContext();
      if (version !== sourceVersion) return;
      let rate = 0;
      let nextTime = 0;
      let ended = false;
      unsubscribeData = appAudio.onData((token, bytes) => {
        if (token !== version || !active || input !== active || !rate || bytes.byteLength % 4) return;
        const samples = new Float32Array(bytes);
        if (!samples.length || nextTime - audio.currentTime > .2) return;
        const buffer = audio.createBuffer(1, samples.length, rate);
        buffer.copyToChannel(samples, 0);
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(active.node);
        if (nextTime < audio.currentTime) nextTime = audio.currentTime + .025;
        source.start(nextTime);
        nextTime += buffer.duration;
      });
      unsubscribeEnd = appAudio.onEnd(token => {
        if (token !== version) return;
        ended = true;
        if (!active || input !== active) return;
        releaseInput();
        setMessage('App capture ended. Refresh the list to reconnect.');
        captureButton.disabled = !picker.value;
      });
      rate = await appAudio.start(pid, version);
      if (!rate || ended) throw new Error('Unable to start capture');
      if (version !== sourceVersion) return;

      active = connect('app', audio.createGain(), audio);
      const disconnect = active.cleanup;
      active.cleanup = () => {
        disconnect();
        stop();
      };
      setMessage('Listening only to ' + name + '. Your output stays connected.');
    } catch {
      if (version === sourceVersion) {
        setMessage('App capture could not start. Check that the app is running and that Airy has system audio capture permission.');
      }
    } finally {
      if (!active || active !== input) stop();
      picker.disabled = refreshButton.disabled = false;
      captureButton.disabled = !picker.value && input?.mode !== 'app';
    }
  };
  refresh();
}

function outputType(label = '') {
  if (/earbuds?|earphones?|airpods|buds\b/i.test(label)) return 'earphones';
  if (/headphones?|headsets?/i.test(label)) return 'headphones';
  if (/speakers?/i.test(label)) return 'speakers';
  return '';
}

let detectedOutput = '';
let outputRefresh = 0;
function describeOutput() {
  const automatic = outputDevice.value === 'auto';
  const output = automatic ? detectedOutput : outputDevice.value;
  const device = { speakers: 'Speakers', headphones: 'Headphones', earphones: 'Earphones or earbuds' }[output];
  const headphones = output === 'headphones' || output === 'earphones';
  const canShare = !tabButton.hidden && Boolean(media?.getDisplayMedia);
  let tip = 'Use the microphone for sound in the room.';
  if (headphones) {
    if (appAudio) tip = 'Choose a music app above to capture only its playback.';
    else if (!canShare) tip = 'Playback capture is unavailable here. Open a local audio file.';
    else if (playbackMode === 'desktop') tip = 'Choose Capture desktop audio to use the sound from your apps.';
    else tip = 'Choose Share tab audio and select the playing tab, or open a local file.';
  }
  byId('device-note').textContent = device
    ? device + (automatic ? ' reported by the browser. ' : ' selected. ') + tip
    : (playbackMode === 'desktop' ? 'Desktop capture works with speakers or headphones.'
      : 'The browser did not report what you’re listening on. Select your device above.');
  micButton.classList.toggle('primary', !headphones);
  tabButton.classList.toggle('primary', headphones && canShare && !appAudio);
  byId('upload').classList.toggle('primary', headphones && !canShare && !appAudio);
  byId('capture-app').classList.toggle('primary', headphones && Boolean(appAudio));

}

async function refreshOutput() {
  const request = ++outputRefresh;
  let detected = '';
  try {
    const devices = await media?.enumerateDevices();
    const output = devices?.find(device => device.kind === 'audiooutput' && device.deviceId === 'default');
    detected = outputType(output?.label);
  } catch {
    // Device labels can be unavailable before media permission.
  }
  if (request !== outputRefresh) return;
  detectedOutput = detected;
  describeOutput();
}

outputDevice.onchange = () => {
  describeOutput();
  if (outputDevice.value === 'auto') refreshOutput();
};
media?.addEventListener('devicechange', refreshOutput);
addEventListener('focus', refreshOutput);
refreshOutput();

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

function acceptRoomAudio(room, analyser, rms, elapsed) {
  analyser.getFloatFrequencyData(room.spectrum);
  const binHz = context.sampleRate / analyser.fftSize;
  const first = Math.ceil(80 / binHz);
  const last = Math.min(room.spectrum.length, Math.floor(4600 / binHz));
  let peak = first;
  for (let bin = first + 1; bin < last; bin++) {
    if (room.spectrum[bin] > room.spectrum[peak]) peak = bin;
  }
  const peakDb = room.spectrum[peak];
  let peakPower = 0;
  let totalPower = 0;
  if (rms >= .004 && Number.isFinite(peakDb)) {
    for (let bin = first; bin < last; bin++) {
      const power = 10 ** ((room.spectrum[bin] - peakDb) / 10);
      totalPower += power;
      if (Math.abs(bin - peak) <= 2) peakPower += power;
    }
  }
  // Sustained narrow peaks are evidence of musical tones. Room transients usually spread out.
  const tonal = totalPower > 0 && peakPower / totalPower > .20;
  room.evidence = Math.max(0, Math.min(.7, room.evidence + elapsed * (tonal ? 1 : -.8)));
  if (room.evidence >= .32) room.open = true;
  if (room.evidence === 0) room.open = false;
  return room.open && tonal;
}

musicFocus.onchange = () => {
  if (!input?.room) return;
  input.room.evidence = 0;
  input.room.open = false;
  rhythm = newRhythm();
};

function analyze(now, elapsed) {
  if (!input) return;
  const { analyser, frequencies, waveform } = input;
  analyser.getByteFrequencyData(frequencies);
  analyser.getFloatTimeDomainData(waveform);
  let rms = Math.sqrt(waveform.reduce((sum, sample) => sum + sample * sample, 0) / waveform.length);
  const room = musicFocus.checked ? input.room : null;
  const accepted = !room || acceptRoomAudio(room, analyser, rms, elapsed);
  if (!accepted) {
    rms = 0;
    frequencies.fill(0);
    waveform.fill(0);
  }
  const bass = band(frequencies, 40, 175);
  const high = band(frequencies, 1900, 7000);
  const smooth = 1 - Math.exp(-elapsed * 11);
  signal.energy += (Math.min(1, rms * 4) - signal.energy) * smooth;
  signal.bass += (bass - signal.bass) * smooth;
  signal.high += (high - signal.high) * smooth;
  signal.beat *= Math.exp(-elapsed * 6);
  const bands = accepted ? onsetBands.map(([low, high]) => band(frequencies, low, high)) : null;
  trackRhythm(now, elapsed, rms, bands);
}

function trackRhythm(now, elapsed, rms, bands) {
  const interval = now - rhythm.lastTempoAttack;
  if (interval > 1800) {
    rhythm.bpm = rhythm.confidence = 0;
    rhythm.intervals.length = 0;
  }
  if (!bands) return;
  const previous = rhythm.previousBands ?? bands;
  const flux = Math.max(0, ...bands.map((level, index) => level - previous[index]));
  rhythm.previousBands = bands;
  const threshold = Math.max(.018, rhythm.flux * 2.8);
  rhythm.flux += (flux - rhythm.flux) * (1 - Math.exp(-elapsed * 5));

  if (rms < .009 || flux <= threshold || now - rhythm.lastAttack < 115) return;

  // An established microphone tempo can ride through off-beat room sounds.
  let tempoInterval = interval;
  if (input?.room && musicFocus.checked && rhythm.bpm && rhythm.confidence >= .72) {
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

function readout() {
  if (input?.room) {
    const label = !musicFocus.checked ? 'LIVE MICROPHONE' : input.room.open ? 'MUSIC DETECTED' : 'LISTENING FOR MUSIC';
    byId('source-label').textContent = label;
  }
  byId('tempo').textContent = rhythm.bpm ? rhythm.bpm + ' BPM' : '—';
  byId('tempo-confidence').textContent = rhythm.bpm ? (rhythm.confidence >= .76 ? 'High' : 'Moderate') : '—';
  byId('energy').textContent = input ? Math.round(signal.energy * 100) + '%' : '—';
  let vibe = '—';
  if (input && signal.energy >= .035) {
    vibe = profile.pulse > .20 ? 'Rhythmic' : profile.high > .31 ? 'Bright' :
      profile.bass > .46 ? 'Bass-led' : 'Soft';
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

function pickMusicScene(profile, rhythm) {
  if (rhythm.confidence >= .52 && profile.pulse > .15) {
    if (rhythm.bpm >= 138) return profile.high > .32 && profile.bass > .31 ? 'psychedelic' : 'rave';
    if (rhythm.bpm >= 102) return 'club';
    return 'prism';
  }
  if (profile.pulse > .24 && profile.bass > .30) return 'club';
  return profile.high > .23 || profile.energy > .44 ? 'tessellation' : 'interference';
}

function updateDirector(now, elapsed) {
  if (!input) return;
  const blend = 1 - Math.exp(-elapsed / 1.4);
  profile.energy += (signal.energy - profile.energy) * blend;
  profile.bass += (signal.bass - profile.bass) * blend;
  profile.high += (signal.high - profile.high) * blend;
  profile.pulse += (signal.beat - profile.pulse) * blend;
  if (scene !== 'auto' || musicProfile.value !== 'auto' || reducedMotion.matches || visualsPaused || profile.energy < .025) {
    candidateScene = '';
    return;
  }

  const target = pickMusicScene(profile, rhythm);
  if (target !== candidateScene) {
    candidateScene = target;
    candidateSince = now;
  }
  if (target === automaticScene || now - candidateSince < 1500 || now - autoChanged < 4800) return;
  previousScene = automaticScene;
  automaticScene = target;
  transitionAt = autoChanged = now;
  showScene();
}

function ink(hue, light, opacity) {
  return 'hsla(' + hue + ', 90%, ' + light + '%, ' + opacity + ')';
}

function drawInterference(x, y, scale, activity) {
  const hue = 184 + profile.high * 105 + profile.bass * 27;
  for (let line = 0; line < 48; line++) {
    const layer = line / 47 * 2 - 1;
    pen.beginPath();
    for (let point = 0; point <= 120; point++) {
      const u = point / 120 * 2 - 1;
      const envelope = (1 - u * u) ** 2;
      const a = u * (4.1 + profile.bass * 2) + phase + tilt.x * 1.4;
      const b = u * (9 + profile.high * 7) - phase * .7 + layer * 3.4;
      const height = Math.sin(a + layer * 2) * .12 + Math.sin(b) * (.045 + activity * .06);
      const twist = Math.sin(u * 5 + phase + tilt.y) * layer * .066;
      const px = x + u * scale * .47;
      const py = y + scale * (layer * .19 + envelope * (height + twist));
      if (point) pen.lineTo(px, py);
      else pen.moveTo(px, py);
    }
    pen.lineWidth = line % 6 ? .85 : 1.5;
    pen.strokeStyle = ink(hue + layer * 58, 62 + (1 - Math.abs(layer)) * 16, .42 + (1 - Math.abs(layer)) * .36);
    pen.stroke();
  }
}

function drawPrism(x, y, scale, activity) {
  const hue = 245 + profile.bass * 94 + tilt.x * 20;
  const facets = 12;
  for (let ring = 0; ring < 19; ring++) {
    const depth = (ring + 1) / 19;
    const spin = phase * (.35 + depth * .13) + depth * 2.1 + tilt.x * .5;
    const radius = scale * (.04 + depth * .35 + activity * .06);
    pen.beginPath();
    for (let facet = 0; facet <= facets; facet++) {
      const angle = spin + facet * Math.PI * 2 / facets;
      const fold = radius * (facet % 2 ? .70 + profile.high * .15 : 1);
      const px = x + Math.cos(angle) * fold * 1.13;
      const py = y + Math.sin(angle) * fold * (.83 + tilt.y * .12);
      if (facet) pen.lineTo(px, py);
      else pen.moveTo(px, py);
    }
    pen.closePath();
    pen.fillStyle = ink(hue + depth * 95, 42, .055);
    pen.strokeStyle = ink(hue + depth * 95, 60 + depth * 19, .37 + depth * .48);
    pen.lineWidth = ring % 4 ? 1 : 2;
    pen.fill();
    pen.stroke();
  }
}

function drawTessellation(x, y, scale, activity) {
  const hue = 25 + profile.high * 70;
  const tile = scale * .058;
  for (let row = -5; row <= 5; row++) {
    for (let col = -6; col <= 6; col++) {
      const distance = Math.hypot(col, row);
      const wave = Math.sin(distance * (.8 + profile.high) - phase * 2.4 + tilt.x * col * .24);
      const px = x + (col - row * .42) * tile;
      const py = y + row * tile * .59 + wave * tile * (1.1 + activity * 1.9);
      const width = tile * (.46 + wave * .13);
      const height = width * (.56 + tilt.y * .13);
      pen.beginPath();
      pen.moveTo(px, py - height);
      pen.lineTo(px + width, py);
      pen.lineTo(px, py + height);
      pen.lineTo(px - width, py);
      pen.closePath();
      pen.fillStyle = ink(hue + row * 9 + wave * 24, 53, .13 + (wave + 1) * .13);
      pen.strokeStyle = ink(hue + row * 9 + wave * 24, 70, .40 + (wave + 1) * .23);
      pen.lineWidth = 1;
      pen.fill();
      pen.stroke();
    }
  }
}

const renderers = {
  interference: drawInterference, prism: drawPrism, tessellation: drawTessellation,
  rave: drawPrism, club: drawInterference, psychedelic: drawTessellation,
  aurora: drawAurora, pulse: drawPulse, spectrum: drawSpectrum,
  lissajous: drawLissajous, spectrogram: drawSpectrogram, particles: drawParticles
};

function advancePerformance(elapsed) {
  if (!input || profile.energy < .025 || reducedMotion.matches) return;
  performanceSet.age += elapsed;
  if (rhythm.confidence >= .52 && rhythm.lastTempoAttack > performanceSet.lastBeat) {
    performanceSet.lastBeat = rhythm.lastTempoAttack;
    performanceSet.beats++;
  }
  if (performanceSet.age >= 11 || (performanceSet.age >= 4 && performanceSet.beats >= 8)) {
    performanceSet.index++;
    performanceSet.age = 0;
    performanceSet.beats = 0;
    showScene();
  }
}

function frame(now) {
  const elapsed = lastFrame === undefined ? 1 / 60 : Math.min(.1, (now - lastFrame) / 1000);
  lastFrame = now;
  analyze(now, elapsed);
  updateDirector(now, elapsed);
  sampleSpectrogram(now);
  if (now - lastReadout > 140) {
    readout();
    lastReadout = now;
  }
  if (visualsPaused) {
    requestAnimationFrame(frame);
    return;
  }
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const scale = Math.min(width, height * 1.24);
  const intensity = Number(byId('intensity').value) / 100;
  const motionBoost = highEnergyMotion ? 1.55 : 1;
  const activity = reducedMotion.matches ? 0 : intensity * (signal.energy * .65 + signal.beat * .35);
  const tempoRate = rhythm.bpm ? rhythm.bpm / 120 : 1;
  if (!reducedMotion.matches) phase += elapsed * (.18 + activity * 1.35 * tempoRate) * motionBoost;
  const ease = 1 - Math.exp(-elapsed * 5);
  tilt.x += ((reducedMotion.matches ? 0 : pointer.x) - tilt.x) * ease;
  tilt.y += ((reducedMotion.matches ? 0 : pointer.y) - tilt.y) * ease;
  const x = width * .5;
  const y = height * .50;
  const active = scene === 'auto' ? (musicProfile.value === 'auto' ? automaticScene : musicProfile.value) : scene;
  if (active === 'vj') advancePerformance(elapsed);
  const rendered = visualModes[active] !== undefined && Boolean(visualEngine?.draw(width, height,
    visualModes[active], phase, tilt, signal, input?.frequencies, intensity, !reducedMotion.matches, highEnergyMotion, elapsed, performanceSet));
  visualCanvas.hidden = !rendered;
  canvas.hidden = rendered;
  if (rendered) {
    const progress = Math.min(1, (now - transitionAt) / 450);
    visualCanvas.style.opacity = previousScene && !reducedMotion.matches ? .48 + progress * .52 : 1;
    if (progress >= 1) previousScene = undefined;
    requestAnimationFrame(frame);
    return;
  }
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
  if (scale > 0) {
    halo(x, y, Math.max(width, height) * .61, [[0, '#221c36'], [.57, '#141224'], [1, '#100e1a00']]);
    const fade = reducedMotion.matches ? 1 : Math.min(1, (now - transitionAt) / 900);
    if (previousScene && fade < 1) {
      pen.globalAlpha = 1 - fade;
      renderers[previousScene](x, y, scale, activity, intensity);
      pen.globalAlpha = fade;
    } else {
      previousScene = undefined;
    }
    const fallback = active === 'vj'
      ? [drawInterference, drawPrism, drawTessellation, drawLissajous][performanceSet.index % motifs.length]
      : renderers[active];
    fallback(x, y, scale, activity, intensity);
    pen.globalAlpha = 1;
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
