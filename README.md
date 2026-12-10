# Airy

Airy turns live audio into a full-screen VJ set. The visuals are generated in real time from the sound's frequency balance, energy, and rhythmic attacks. Airy is under development and the current visuals are a work in progress.

![Airy’s Julia Bloom VJ cue](docs/airy-preview.jpg)

## Run in a browser

Start a local server with Python 3:

```sh
python3 -m http.server 3000
```

Open [localhost:3000](http://localhost:3000) and choose **Try demo** to see the set change as the built-in beat plays.

| Source | When to use it |
| --- | --- |
| **Enable microphone** | Music is playing through speakers in the room. Microphone access requires localhost or HTTPS. |
| **Share tab audio** | Music is playing in a browser tab. Select the tab that is playing music and enable audio sharing in the browser picker. Availability varies by browser and device. |
| **Open audio file** | Play, pause, or seek a local track with the file controls. This also works through headphones. |
| **Try demo** | Test the visualizer with a generated beat. |

Use **Intensity** to adjust the visual response and **Visual speed** to change the motion from **0.25× to 2×**. The speed slider changes animation speed while track playback and beat-based cue timing keep their original pace. Choose a **Music profile** to steer the cue order or leave it on **Detect from audio**. Airy estimates musical character from audio features. Confident tempos of 128–145 BPM can select techno, so some faster garage tracks may also use that profile. Exact track title and artist recognition are outside the current prototype.

The VJ Set includes monochrome techno cues with 16- and 32-bar holds, rave lasers and tunnels, and psychedelic fractals and radial patterns. The sequencer uses estimated beat timing when available.

Fullscreen keeps the artwork centered and hides the pointer over the canvas. Use **Pause visuals** to stop motion while the audio continues. High-energy motion is off by default. Enabling it requires acknowledging the photosensitivity warning, and Airy respects your system's reduced-motion setting. WebGL draws the full visual set. A simpler Canvas fallback is available without WebGL. The interface fonts are bundled locally.

## Capture audio from desktop apps

The desktop build offers two capture modes:

- **Capture selected app** targets playback from the running app you pick. Sounds produced by that same app can still appear in the stream. The helper uses ScreenCaptureKit on macOS 14.2+ or WASAPI process loopback on Windows build 20348 or later. Windows capture includes child processes of the selected app.
- **Capture desktop audio** follows the system playback mix on Windows and macOS 14.2+. Other apps on the same output may affect the visuals. Some protected streams may be silent.

Airy analyzes audio locally and keeps playback on your existing headphones or speakers. On macOS, use the packaged app for capture testing. If prompted, grant Airy access in **System Settings → Privacy & Security → Screen & System Audio Recording** and reopen it.

### Build on Windows or macOS

Use Node.js 22.12 or later. On macOS, install Xcode Command Line Tools. On Windows, install Visual Studio Build Tools with the C++ workload and a Windows 11 SDK. Run the commands from a Developer Command Prompt targeting the same architecture as Node.js.

```sh
npm ci
```

| Platform | Build command | Output |
| --- | --- | --- |
| macOS | `npm run package:mac` | `Airy.app` in `dist/Airy-darwin-*` |
| Windows | `npm run package:win` | `Airy.exe` in `dist/Airy-win32-*` |

These commands create local development builds. Distribution signing, notarization, and installers are separate release steps. For UI development, use `npm run desktop`. To include selected-app capture in a development run, first use `npm run build:capture`.

## Development checks

Run `npm test` for the synthetic rhythm, tempo, and profile tests. Airy uses an AudioWorklet clock and autocorrelation where available. The frame-based tracker remains available for unsupported browsers and for microphone capture with room-noise filtering enabled.

## Current limitations

- **Room noise filtering** is off by default and uses a heuristic. It looks for sustained tonal content and rejects off-beat attacks when a tempo is established. A sound that overlaps the music can still get through, and quiet or percussion-heavy tracks may work better with the filter off.
- **Selected-app capture** has been tested with simulated input. Its native helpers still need compile and playback checks on real Windows and macOS systems.
- **Fullscreen and tab capture** depend on the host browser's support and permissions.

The [original browser prototype](https://github.com/Itachi0099/Airy-/tree/v0.1.0) is available as a tagged snapshot.
