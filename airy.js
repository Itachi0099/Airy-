'use strict';

const byId = id => document.getElementById(id);
const canvas = byId('visual');
const stage = canvas.parentElement;
const pen = canvas.getContext('2d');
const visualCanvas = byId('visual-engine');
const visualEngine = createVisualEngine(visualCanvas);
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
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const meter = Array.from({ length: 18 }, () => document.createElement('i'));
document.querySelector('.meter').append(...meter);

let context;
let input;
let pendingMic = false;
let sourceVersion = 0;
const musicProfile = byId('music-profile');
const speedControl = byId('visual-speed');
const smoothingControl = byId('visual-smoothing');
const spectrumSize = 64;
let highEnergyMotion = false;
let visualsPaused = false;
let profile = { energy: 0, bass: 0, mid: 0, high: 0, pulse: 0 };
const motifs = ['Ink', 'Prism Field', 'Signal', 'Lattice', 'Laser Array', 'Warehouse',
  'Moiré Grid', 'Concrete Corridor', 'Scanlines', 'Julia Bloom', 'Radial Loom', 'Rave Tunnel'];
const cueOrders = {
  balanced: [0, 1, 4, 2, 5, 3],
  techno: [6, 7, 8],
  rave: [4, 11, 5, 1, 3],
  club: [5, 0, 4, 3, 2, 1],
  psychedelic: [9, 10, 0, 1, 3]
};
function newPerformance() {
  const family = musicProfile.value === 'auto' ? 'balanced' : musicProfile.value;
  const first = cueOrders[family][0];
  return { index: 0, family, motif: first, previousMotif: first, age: 0, beats: 0, lastBeat: -Infinity };
}
let performanceSet = newPerformance();
let lastReadout = 0;
let phase = 0;
let lastFrame;
let frameRequest = null;
let stillRequested = false;
let stageVisible = true;
const signal = { energy: 0, bass: 0, mid: 0, high: 0, beat: 0, kick: 0, hat: 0 };
const onsetBands = [[40, 175], [175, 900], [900, 2800], [2800, 9000]];
const { newRhythm, trackRhythm: trackSpectrumRhythm, detectMusicProfile: classifyMusic } = AiryRhythm;
let rhythm = newRhythm();

function setMessage(message = 'Audio analysis runs on this device.') {
  byId('message').textContent = message;
}

function showSource() {
  const mode = input?.mode;
  byId('status').textContent = { mic: 'Listening', demo: 'Demo playing', file: input?.player?.paused ? 'File paused' : 'File playing', tab: 'Tab audio live', desktop: 'Desktop audio live', app: 'App audio live' }[mode] ?? 'Standby';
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
    previous.beatClock?.close();
    previous.node.disconnect();
    previous.analyser.disconnect();
    previous.stream?.getTracks().forEach(track => track.stop());
    if (!previous.stream && previous.started) {
      previous.node.onended = null;
      previous.node.stop();
    }
  }
  Object.assign(signal, { energy: 0, bass: 0, mid: 0, high: 0, beat: 0, kick: 0, hat: 0 });
  rhythm = newRhythm();
  profile = { energy: 0, bass: 0, mid: 0, high: 0, pulse: 0 };
  performanceSet = newPerformance();
  showScene();
  updateMotionControl();
  showSource();
  readout();
  scheduleFrame();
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
  input = {
    mode, node, analyser, stream,
    frequencies: new Uint8Array(analyser.frequencyBinCount),
    waveform: new Float32Array(analyser.fftSize),
    spectrum: new Float32Array(spectrumSize),
    spectrumRanges: buildSpectrumRanges(analyser.frequencyBinCount, audio.sampleRate / analyser.fftSize)
  };
  if (silentOutput) input.cleanup = () => silentOutput.disconnect();
  if (mode === 'mic') {
    input.room = { spectrum: new Float32Array(analyser.frequencyBinCount), evidence: 0, open: false };
  }
  const active = input;
  attachBeatClock(audio, node, () => input === active, estimate => {
    active.clockTempo = estimate;
  }).then(clock => {
    if (!clock) return;
    if (input !== active) {
      clock.close();
      return;
    }
    active.beatClock = clock;
    syncBeatClock();
  });
  showSource();
  showScene();
  lastFrame = undefined;
  scheduleFrame();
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

async function playDemo() {
  const version = ++sourceVersion;
  const wasDemo = input?.mode === 'demo';
  releaseInput();
  setMessage();
  if (wasDemo) return;
  try {
    const audio = await audioContext();
    if (version !== sourceVersion) return;
    const node = audio.createBufferSource();
    node.buffer = demoTrack(audio);
    node.loop = true;
    const active = connect('demo', node, audio);
    node.start();
    active.started = true;
    setMessage('Playing a generated beat.');
  } catch {
    if (version !== sourceVersion) return;
    releaseInput();
    setMessage('The demo could not start in this browser.');
  }
}

async function playLocalFile(file) {
  const version = ++sourceVersion;
  releaseInput();
  setMessage();
  try {
    const audio = await audioContext();
    if (version !== sourceVersion) return;
    const path = URL.createObjectURL(file);
    const player = document.createElement('audio');
    player.controls = true;
    player.setAttribute('aria-label', 'Local audio playback');
    player.src = path;
    const active = connect('file', audio.createMediaElementSource(player), audio);
    active.player = player;
    active.cleanup = () => {
      player.pause();
      player.removeAttribute('src');
      player.load();
      player.remove();
      URL.revokeObjectURL(path);
    };
    const playbackChanged = () => {
      if (input !== active) return;
      showSource();
      syncVisualLoop();
    };
    player.addEventListener('play', playbackChanged);
    player.addEventListener('pause', playbackChanged);
    player.addEventListener('seeked', () => {
      if (input !== active) return;
      rhythm = newRhythm();
      scheduleFrame(true);
    });
    player.addEventListener('ended', () => {
      if (input !== active) return;
      releaseInput();
      setMessage('Playback finished.');
    });
    byId('file-player').append(player);
    setMessage(file.name);
    try {
      await player.play();
    } catch (error) {
      if (input !== active) return;
      if (error.name !== 'NotAllowedError') throw error;
      playbackChanged();
      setMessage('Press Play in the file controls to start.');
    }
  } catch {
    if (version !== sourceVersion) return;
    releaseInput();
    setMessage('This audio file could not be played.');
  }
}

demoButton.onclick = playDemo;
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
  if (file) playLocalFile(file);
};
byId('intensity').oninput = event => {
  byId('intensity-value').value = event.target.value + '%';
  scheduleFrame();
};
smoothingControl.oninput = () => {
  byId('smoothing-value').value = smoothingControl.value + '%';
  smoothingControl.setAttribute('aria-valuetext', smoothingControl.value + ' percent');
};
speedControl.oninput = () => {
  const speed = Number(speedControl.value) / 100;
  byId('speed-value').value = speed + '×';
  speedControl.setAttribute('aria-valuetext', speed + ' times');
};
function showScene() {
  byId('scene-name').textContent = input
    ? 'VJ SET · ' + motifs[performanceSet.motif].toUpperCase() : 'VJ SET';
  byId('director-note').textContent = input
    ? 'The set moves between full-screen compositions as the music plays.'
    : 'Start audio to begin the set. The visuals change with the music.';
}

musicProfile.onchange = () => {
  if (!input) performanceSet = newPerformance();
  else {
    const family = musicProfile.value === 'auto' ? detectMusicProfile() : musicProfile.value;
    nextCue(cueOrders[family][0], family);
  }
  showScene();
  updateMotionControl();
  scheduleFrame(true);
};

const motionButton = byId('live-motion');
const warning = byId('motion-warning');
const pauseButton = byId('pause-visuals');
function highEnergyAvailable() {
  return !reducedMotion.matches && !['techno', 'psychedelic'].includes(performanceSet.family);
}

function setHighEnergy(enabled) {
  highEnergyMotion = enabled && highEnergyAvailable();
  motionButton.setAttribute('aria-pressed', String(highEnergyMotion));
  motionButton.textContent = highEnergyMotion ? 'Use gentle motion' : 'Enable high-energy motion';
}
motionButton.onclick = () => {
  if (highEnergyMotion) setHighEnergy(false);
  else if (highEnergyAvailable()) {
    warning.returnValue = '';
    warning.showModal();
  }
};
warning.addEventListener('close', () => setHighEnergy(warning.returnValue === 'enable'));
function updateMotionControl() {
  motionButton.disabled = !highEnergyAvailable();
  setHighEnergy(highEnergyMotion);
  if (reducedMotion.matches) motionButton.textContent = 'High-energy motion off · reduced motion';
  else if (motionButton.disabled) motionButton.textContent = 'High-energy motion unavailable for this profile';
}
reducedMotion.addEventListener('change', () => {
  updateMotionControl();
  scheduleFrame(true);
});
updateMotionControl();

pauseButton.onclick = () => {
  visualsPaused = !visualsPaused;
  const label = visualsPaused ? 'Resume visuals' : 'Pause visuals';
  pauseButton.setAttribute('aria-label', label);
  pauseButton.title = label;
  pauseButton.textContent = visualsPaused ? '▶' : 'Ⅱ';
  syncVisualLoop();
};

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
  syncBeatClock();
};

function buildSpectrumRanges(binCount, binHz) {
  const lowerHz = 35;
  const upperHz = Math.min(16000, binCount * binHz);
  const ratio = (upperHz / lowerHz) ** (1 / spectrumSize);
  const end = Math.min(binCount, Math.ceil(upperHz / binHz));
  let low = Math.max(1, Math.round(lowerHz / binHz));
  return Array.from({ length: spectrumSize }, (_, index) => {
    const boundary = Math.round(lowerHz * ratio ** (index + 1) / binHz);
    const high = Math.min(end - (spectrumSize - index - 1), Math.max(low + 1, boundary));
    const range = [low, high];
    low = high;
    return range;
  });
}

function updateSpectrum(source, elapsed) {
  const { frequencies, spectrum, spectrumRanges } = source;
  const smoothing = Number(smoothingControl.value) / 100;
  const attack = 1 - Math.exp(-elapsed / (.018 + smoothing * .052));
  const release = 1 - Math.exp(-elapsed / (.045 + smoothing * .48));
  for (let i = 0; i < spectrum.length; i++) {
    const [low, high] = spectrumRanges[i];
    let squared = 0;
    for (let bin = low; bin < high; bin++) squared += frequencies[bin] ** 2;
    const target = Math.sqrt(squared / (high - low)) / 255;
    spectrum[i] += (target - spectrum[i]) * (target > spectrum[i] ? attack : release);
  }
}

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
  const mid = band(frequencies, 175, 1900);
  const high = band(frequencies, 1900, 7000);
  const smooth = 1 - Math.exp(-elapsed * 11);
  signal.energy += (Math.min(1, rms * 4) - signal.energy) * smooth;
  signal.bass += (bass - signal.bass) * smooth;
  signal.mid += (mid - signal.mid) * smooth;
  signal.high += (high - signal.high) * smooth;
  signal.beat *= Math.exp(-elapsed * 6);
  signal.kick *= Math.exp(-elapsed * 15);
  signal.hat *= Math.exp(-elapsed * 25);
  const bands = accepted ? onsetBands.map(([low, high]) => band(frequencies, low, high)) : null;
  trackRhythm(now, elapsed, rms, bands);
  updateSpectrum(input, elapsed);
}

function trackRhythm(now, elapsed, rms, bands) {
  trackSpectrumRhythm(rhythm, signal, now, elapsed, rms, bands, Boolean(input?.room && musicFocus.checked));
}

function readout() {
  if (input?.room) {
    const label = !musicFocus.checked ? 'LIVE MICROPHONE' : input.room.open ? 'MUSIC DETECTED' : 'LISTENING FOR MUSIC';
    byId('source-label').textContent = label;
  }
  const tempo = currentTempo();
  byId('tempo').textContent = tempo.bpm ? tempo.bpm + ' BPM' : '—';
  byId('tempo-confidence').textContent = tempo.bpm ? (tempo.confidence >= .76 ? 'High' : 'Moderate') : '—';
  byId('energy').textContent = input ? Math.round(signal.energy * 100) + '%' : '—';
  let vibe = '—';
  if (input && signal.energy >= .035) {
    vibe = profile.pulse > .20 ? 'Rhythmic' : profile.high > .31 ? 'Bright' :
      profile.bass > .46 ? 'Bass-led' : 'Soft';
  }
  byId('vibe').textContent = vibe;
  meter.forEach((bar, index) => {
    const bandIndex = Math.round(index * (spectrumSize - 1) / (meter.length - 1));
    const magnitude = input?.spectrum[bandIndex] ?? 0;
    bar.style.transform = 'scaleY(' + (.18 + .82 * magnitude) + ')';
  });
}

function halo(x, y, radius, stops) {
  const glow = pen.createRadialGradient(x, y, 0, x, y, radius);
  stops.forEach(([position, color]) => glow.addColorStop(position, color));
  pen.fillStyle = glow;
  pen.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function currentTempo() {
  const clock = input?.clockTempo;
  if (clock?.confidence >= .52 && performance.now() - clock.lastTempoAttack < 1600) return clock;
  return rhythm;
}

function detectMusicProfile() {
  return classifyMusic(profile, currentTempo());
}

function updateProfile(elapsed) {
  if (!input) return;
  const blend = 1 - Math.exp(-elapsed / 1.4);
  profile.energy += (signal.energy - profile.energy) * blend;
  profile.bass += (signal.bass - profile.bass) * blend;
  profile.mid += (signal.mid - profile.mid) * blend;
  profile.high += (signal.high - profile.high) * blend;
  profile.pulse += (signal.beat - profile.pulse) * blend;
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
      const a = u * (4.1 + profile.bass * 2) + phase;
      const b = u * (9 + profile.high * 7) - phase * .7 + layer * 3.4;
      const height = Math.sin(a + layer * 2) * .12 + Math.sin(b) * (.045 + activity * .06);
      const twist = Math.sin(u * 5 + phase) * layer * .066;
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
  const hue = 245 + profile.bass * 94;
  const facets = 12;
  for (let ring = 0; ring < 19; ring++) {
    const depth = (ring + 1) / 19;
    const spin = phase * (.35 + depth * .13) + depth * 2.1;
    const radius = scale * (.04 + depth * .35 + activity * .06);
    pen.beginPath();
    for (let facet = 0; facet <= facets; facet++) {
      const angle = spin + facet * Math.PI * 2 / facets;
      const fold = radius * (facet % 2 ? .70 + profile.high * .15 : 1);
      const px = x + Math.cos(angle) * fold * 1.13;
      const py = y + Math.sin(angle) * fold * .83;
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
      const wave = Math.sin(distance * (.8 + profile.high) - phase * 2.4);
      const px = x + (col - row * .42) * tile;
      const py = y + row * tile * .59 + wave * tile * (1.1 + activity * 1.9);
      const width = tile * (.46 + wave * .13);
      const height = width * .56;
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

const fallbackMotifs = [drawInterference, drawPrism, drawTessellation,
  drawInterference, drawPrism, drawTessellation, drawInterference, drawPrism, drawTessellation,
  drawPrism, drawInterference, drawPrism];

function nextCue(motif, family) {
  if (motif === performanceSet.motif && family === performanceSet.family) return;
  performanceSet.family = family;
  performanceSet.previousMotif = performanceSet.motif;
  performanceSet.motif = motif;
  performanceSet.index++;
  performanceSet.age = 0;
  performanceSet.beats = 0;
  performanceSet.lastBeat = currentTempo().lastTempoAttack;
  showScene();
  updateMotionControl();
}

function advancePerformance(elapsed) {
  if (!input || profile.energy < .025 || reducedMotion.matches) return;
  if (musicProfile.value === 'auto' && performanceSet.index === 0 && performanceSet.age >= 2.5) {
    const family = detectMusicProfile();
    if (family !== 'balanced' && currentTempo().confidence >= .52) {
      nextCue(cueOrders[family][0], family);
      return;
    }
  }
  performanceSet.age += elapsed;
  const measured = currentTempo();
  if (measured.confidence >= .52 && measured.lastTempoAttack > performanceSet.lastBeat) {
    performanceSet.lastBeat = measured.lastTempoAttack;
    performanceSet.beats++;
  }
  const current = performanceSet.family;
  const tempo = measured.confidence >= .52 && measured.bpm ? measured.bpm : 120;
  const bars = current === 'techno' ? (performanceSet.index % 2 ? 32 : 16)
    : current === 'psychedelic' ? 16 : (current === 'rave' ? 4 : 8);
  const beats = bars * 4;
  // Prefer measured beats; elapsed musical time covers quiet sections or missed onsets.
  if (performanceSet.beats >= beats || performanceSet.age >= beats * 60 / tempo) {
    const family = musicProfile.value === 'auto' ? detectMusicProfile() : musicProfile.value;
    const order = cueOrders[family];
    const currentIndex = order.indexOf(performanceSet.motif);
    nextCue(order[(currentIndex + 1) % order.length], family);
  }
}

function scheduleFrame(still = false) {
  if (still === true) stillRequested = true;
  if (frameRequest === null && stageVisible && ((!visualsPaused && !input?.player?.paused) || stillRequested) && !document.hidden) {
    frameRequest = requestAnimationFrame(frame);
  }
}

function syncBeatClock() {
  input?.beatClock?.setEnabled(!document.hidden && stageVisible && !visualsPaused &&
    !input?.player?.paused && !(input?.room && musicFocus.checked));
}

function syncVisualLoop() {
  syncBeatClock();
  if (document.hidden || visualsPaused || input?.player?.paused || !stageVisible) {
    if (frameRequest !== null) cancelAnimationFrame(frameRequest);
    frameRequest = null;
    lastFrame = undefined;
    rhythm = newRhythm();
    signal.beat = signal.kick = signal.hat = 0;
  }
  scheduleFrame();
}

function frame(now) {
  frameRequest = null;
  const frozen = visualsPaused || Boolean(input?.player?.paused);
  if (document.hidden || !stageVisible || (frozen && !stillRequested)) return;
  stillRequested = false;
  const elapsed = lastFrame === undefined ? 1 / 60 : Math.min(.1, (now - lastFrame) / 1000);
  if (!frozen) {
    lastFrame = now;
    analyze(now, elapsed);
    updateProfile(elapsed);
  }
  if (now - lastReadout > 140) {
    readout();
    lastReadout = now;
  }
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const scale = Math.min(width, height * 1.24);
  const intensity = Number(byId('intensity').value) / 100;
  const restrained = performanceSet.family === 'techno' || performanceSet.family === 'psychedelic';
  const motionBoost = highEnergyMotion && !restrained ? 2.25 : 1;
  const activity = reducedMotion.matches ? 0 : intensity * (signal.energy * .65 + signal.beat * .35);
  const tempoRate = (currentTempo().bpm || 120) / 120;
  if (!frozen && !reducedMotion.matches) {
    const speed = Number(speedControl.value) / 100;
    const drift = restrained ? .13 + profile.energy * .46 : .18 + activity * 1.35 * tempoRate;
    phase += elapsed * drift * motionBoost * speed;
  }
  const x = width * .5;
  const y = height * .50;
  if (!frozen) advancePerformance(elapsed);
  const animateCue = !frozen && !reducedMotion.matches;
  const rendered = Boolean(visualEngine?.draw(width, height, phase, signal, profile, input?.spectrum,
    intensity, animateCue, highEnergyMotion && !restrained, elapsed, performanceSet));
  visualCanvas.hidden = !rendered;
  canvas.hidden = rendered;
  if (rendered) {
    if (input) scheduleFrame();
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
    const fade = !animateCue || !performanceSet.index ? 1 : Math.min(1, performanceSet.age / 1.55);
    if (fade < 1) {
      pen.globalAlpha = 1 - fade;
      fallbackMotifs[performanceSet.previousMotif](x, y, scale, activity);
    }
    pen.globalAlpha = fade;
    fallbackMotifs[performanceSet.motif](x, y, scale, activity);
    pen.globalAlpha = 1;
  }
  if (input) scheduleFrame();
}

document.addEventListener('visibilitychange', syncVisualLoop);
new ResizeObserver(scheduleFrame).observe(stage);
new IntersectionObserver(([entry]) => {
  stageVisible = entry.isIntersecting;
  syncVisualLoop();
}).observe(stage);
scheduleFrame();
