'use strict';

function createVisualEngine(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false });
  if (!gl) return null;

  const vertex = `
    attribute vec2 position;
    void main() { gl_Position = vec4(position, 0.0, 1.0); }
  `;

  const fragment = `
    precision highp float;
    uniform vec2 resolution;
    uniform vec4 levels;
    uniform float time;
    uniform float liveMotion;
    uniform vec4 performanceCue;
    uniform sampler2D spectrum;
    const float PI = 3.14159265;

    mat2 rotate(float a) {
      float c = cos(a), s = sin(a);
      return mat2(c, -s, s, c);
    }

    float beam(float distance, float width) {
      float x = distance / width;
      return exp(-x * x);
    }

    vec3 printPalette(float index, float level) {
      vec3 ink = vec3(.027,.018,.065);
      vec3 coral = vec3(.87,.28,.23);
      vec3 lilac = vec3(.46,.43,.84);
      vec3 acid = vec3(.69,.86,.36);
      vec3 gold = vec3(.95,.69,.33);
      float variation = fract(index * .381966 + .13);
      vec3 dark = mix(ink, vec3(.04,.097,.13), variation);
      vec3 middle = mix(coral, lilac, variation);
      vec3 light = mix(acid, gold, variation);
      return mix(mix(dark, middle, smoothstep(.1,.67,level)), light, smoothstep(.55,1.0,level));
    }

    vec3 laserArray(vec2 p, float bass, float mid, float beat, float spin) {
      vec3 pigment = vec3(.024,.018,.056);
      float arch = 1.0 - smoothstep(.05, 1.55, abs(p.y + .37));
      float fan = 0.0;
      float opposing = 0.0;
      for (int i = 0; i < 11; i++) {
        float k = float(i) - 5.0;
        float sweep = sin(time * 1.8 + spin) * (.12 + liveMotion * .24) + mid * .09;
        float d = p.x + .84 - (k * .17 + sweep) * (p.y + 1.7);
        float e = p.x - .84 + (k * .16 + sweep) * (p.y + 1.7);
        fan += beam(d, .016 + bass * .013);
        opposing += beam(e, .021);
      }
      float horizon = beam(p.y + .47 + bass * .18, .085);
      float haze = exp(-length(p * vec2(.8, 2.7) + vec2(0.0,.42)));
      float fixtures = beam(abs(p.x) - .84, .12) * beam(p.y + .77, .10);
      pigment += vec3(.22,.83,.68) * fan * arch * (.31 + beat * .13);
      pigment += vec3(.52,.32,.94) * opposing * arch * .29;
      pigment += vec3(.28,.13,.46) * (horizon * .24 + haze * .18);
      pigment += vec3(.24,.69,.65) * fixtures * .56;
      return min(pigment, vec3(.73));
    }

    vec3 warehouse(vec2 p, float bass, float mid, float accent, float spin) {
      vec2 axes = rotate(.66 + sin(time * .42 + spin) * .15) * p;
      float run = axes.x - time * (1.12 + liveMotion * 1.2);
      float rail = beam(sin(axes.y * (13.0 + bass * 8.0) + mid * .7 * sin(run * 2.0)), .24);
      float fixture = beam(sin(run * 5.2 + sin(axes.y * 3.0)), .47);
      float shutter = smoothstep(-.6,.54,cos(run * 2.0 - abs(axes.y) * 4.9));
      vec3 cold = vec3(.13,.37,.73);
      vec3 hot = vec3(.91,.46,.085);
      float depth = log(1.0 + 2.2 * length(p * vec2(.73,1.0)));
      float truss = beam(sin(depth * 13.0 - time * 1.3), .20);
      float braces = beam(sin(atan(p.y, p.x + .00001) * 4.0 + depth * 2.2 + spin), .29);
      float spill = exp(-length(p) * .8);
      return vec3(.028,.024,.043) + cold * rail * (.24 + fixture * .35 + accent * .14)
        + hot * shutter * rail * fixture * .58 + cold * shutter * .073
        + mix(cold, hot, fixture) * truss * braces * (.25 + spill * .38);
    }

    vec3 cueImage(vec2 p, float index, float motif) {
      float spin = index * 2.39996;
      float bass = levels.x;
      float mid = levels.y;
      float treble = levels.z;
      float accent = levels.w * (.3 + .36 * liveMotion);
      vec2 q = rotate(.38 * sin(spin) + .11 * sin(spin - time * .17)) * p;
      float radius = length(q);
      float angle = atan(q.y, q.x + .00001);
      float spectrumBand = texture2D(spectrum, vec2(fract(angle / (2.0 * PI) + spin), .5)).r;
      if (motif >= 4.5) return warehouse(q, bass, mid, accent, spin);
      if (motif >= 3.5) return laserArray(q, bass, mid, accent, spin);
      float pattern;
      float detail;
      if (motif < .5) {
        vec2 bend = q;
        bend.x += .32 * sin(q.y * 3.0 + time * .77);
        bend.y += (.25 + .19 * bass) * cos(q.x * 2.4 - time * .63);
        float field = sin(bend.x * 3.7 + bend.y * 3.3 + spin * .25) + .7 * cos(bend.y * 5.1 - bend.x * 3.9 + spin * .37)
          + .33 * sin(length(bend) * 8.0 + time);
        pattern = .5 + .5 * sin(field * (4.8 + mid * 3.6) + time * .73);
        detail = beam(sin(field * (8.5 + treble * 3.0)), .22);
      } else if (motif < 1.5) {
        float fold = abs(sin(angle * 5.0 - time * .33 + spin));
        float layer = radius * (8.3 + bass * 2.4) + fold * (2.0 + mid * 2.7);
        pattern = .5 + .5 * cos(layer * 1.45 - time + sin(radius * 5.0 - time));
        detail = beam(sin(layer * 2.1 - time * .57 + .38 * sin(angle * 10.0)), .24);
      } else if (motif < 2.5) {
        vec2 strips = rotate(.32 + sin(time * .6) * .19) * q;
        float banding = sin(strips.y * (15.0 + treble * 5.0) + sin(strips.x * 5.0 + time) * 2.2);
        float signal = cos(strips.x * (7.0 + mid * 4.0) - strips.y * 3.0 - time * .9);
        pattern = smoothstep(-.64,.64, banding * .6 + signal * .7);
        detail = beam(sin(strips.x * 17.0 + strips.y * 3.5 + signal * (1.25 + bass)), .18);
      } else {
        vec2 lattice = rotate(.6 + sin(time * .4) * .2) * q;
        lattice += vec2(sin(q.y * 4.2 + time), cos(q.x * 4.2 - time * .84)) * (.12 + mid * .34);
        vec2 cells = sin(lattice * (6.0 + treble * 3.9));
        float crossings = cells.x * cells.y;
        pattern = .5 + .5 * sin(crossings * (3.7 + bass * 4.6) + radius * 2.7 - time * .52);
        detail = beam(abs(cells.x) - abs(cells.y), .11 + spectrumBand * .08);
      }
      float ink = clamp(.13 + pattern * .63 + detail * (.15 + accent * .13) + spectrumBand * .10, .0, .97);
      vec3 color = printPalette(index, ink);
      float paper = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233))) * 43758.5453);
      return max(vec3(.0), color * (.69 + .27 * exp(-radius * radius * .23)) + (paper - .5) * .022);
    }

    void main() {
      vec2 uv = (2.0 * gl_FragCoord.xy - resolution) / min(resolution.x, resolution.y);
      float index = performanceCue.x;
      float fade = smoothstep(0.0, 1.55, performanceCue.y);
      vec3 color = cueImage(uv, index, performanceCue.z);
      if (index > .5 && fade < .999) {
        color = mix(cueImage(uv, index - 1.0, performanceCue.w), color, fade);
      }
      gl_FragColor = vec4(color, 1.0);
    }
  `;

  function shader(type, source) {
    const result = gl.createShader(type);
    gl.shaderSource(result, source);
    gl.compileShader(result);
    if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(result));
    return result;
  }

  let program;
  let uniforms;
  let texture;
  let audioBands;
  function initialize() {
    program = gl.createProgram();
    const vert = shader(gl.VERTEX_SHADER, vertex);
    const frag = shader(gl.FRAGMENT_SHADER, fragment);
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position');
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(position);

    uniforms = Object.fromEntries(['resolution', 'levels', 'time', 'spectrum', 'liveMotion', 'performanceCue']
      .map(name => [name, gl.getUniformLocation(program, name)]));
    audioBands = new Uint8Array(64);
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, audioBands.length, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, audioBands);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(uniforms.spectrum, 0);
  }
  try {
    initialize();
  } catch (error) {
    console.warn('Airy WebGL visuals unavailable', error);
    return null;
  }

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    program = null;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    try { initialize(); } catch { program = null; }
  });

  let resolutionScale = 1;
  let averageFrameTime = 1 / 60;
  let frames = 0;
  return {
    draw(width, height, time, levels, frequencies, intensity, motion, highEnergy = false, elapsed = 1 / 60, cue = null) {
      if (!program || gl.isContextLost() || !width || !height) return false;
      averageFrameTime += (elapsed - averageFrameTime) * .12;
      if (++frames % 15 === 0) {
        if (averageFrameTime > .036) resolutionScale = Math.max(.40, resolutionScale - .15);
        else if (averageFrameTime < .021) resolutionScale = Math.min(1, resolutionScale + .075);
      }
      const ratio = resolutionScale * Math.min(1.2, devicePixelRatio, 780 / Math.min(width, height), 1400 / Math.max(width, height));
      const w = Math.max(1, Math.round(width * ratio));
      const h = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
      for (let i = 0; i < audioBands.length; i++) {
        const bin = Math.floor(1.1 ** i);
        const target = (motion ? (frequencies?.[bin] ?? 0) : 0) * intensity;
        audioBands[i] = Math.round(audioBands[i] * .74 + target * .26);
      }
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, audioBands.length, 1, gl.LUMINANCE, gl.UNSIGNED_BYTE, audioBands);
      gl.uniform2f(uniforms.resolution, w, h);
      const geometry = motion ? intensity : 0;
      gl.uniform4f(uniforms.levels, levels.bass * geometry, levels.energy * geometry,
        levels.high * geometry, levels.beat * geometry);
      gl.uniform1f(uniforms.time, time);
      gl.uniform1f(uniforms.liveMotion, highEnergy && motion ? 1 : 0);
      gl.uniform4f(uniforms.performanceCue, cue.index, motion ? cue.age : 2, cue.motif, cue.previousMotif);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    }
  };
}
