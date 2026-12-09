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
    uniform vec2 pointer;
    uniform vec4 levels;
    uniform float time;
    uniform float scene;
    uniform float liveMotion;
    uniform vec2 performanceCue;
    uniform sampler2D spectrum;
    const float PI = 3.14159265;

    mat2 rotate(float a) {
      float c = cos(a), s = sin(a);
      return mat2(c, -s, s, c);
    }

    float torus(vec3 p, float radius, float thickness) {
      return length(vec2(length(p.xy) - radius, p.z)) - thickness;
    }

    float boxDistance(vec3 q) {
      return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
    }

    float frameBox(vec3 p, float scale, float depth, float edge) {
      vec3 q = abs(p) - vec3(scale, scale, depth);
      vec3 r = abs(q + edge) - edge;
      return min(boxDistance(vec3(q.x, r.y, r.z)),
             min(boxDistance(vec3(r.x, q.y, r.z)),
                 boxDistance(vec3(r.x, r.y, q.z)))) - 0.012;
    }

    float shape(vec3 p) {
      if (scene < .5) {
        p.yz = rotate(.47 + pointer.y * .33 + sin(time * .63) * .17) * p.yz;
        p.xz = rotate(pointer.x * .42 + sin(time * .36) * .25) * p.xz;
        float a = atan(p.y, p.x + .00001);
        float r = .77 + .17 * levels.x;
        p.z += cos(a * 3.0 + time * 1.2) * (.09 + levels.y * .22);
        float twist = (sin(a * 5.0 - time) + cos(a * 8.0 + time * .6) * .55) * (.028 + levels.z * .055);
        float body = torus(p, r + twist, .155 + levels.w * .045);
        vec3 ring = p;
        ring.yz = rotate(-.46) * ring.yz;
        float inset = torus(ring, r * .67, .040 + levels.y * .025);
        return min(body, inset) * .76;
      }
      if (scene < 1.5) {
        p.xy = rotate(.26 + pointer.x * .28 + time * .33) * p.xy;
        p.yz = rotate(pointer.y * .33 + .12) * p.yz;
        float distance = 4.0;
        for (int i = 0; i < 7; i++) {
          float k = float(i);
          vec3 q = p;
          q.z -= (k - 3.0) * .17;
          q.xy = rotate(k * (.12 + levels.y * .12) + sin(time + k * .31) * .2) * q.xy;
          float size = .92 - k * .105 + levels.x * .13 + sin(k * 1.4 + time * 2.0) * levels.w * .065;
          distance = min(distance, frameBox(q, size, .055, .027 + levels.z * .022));
        }
        return distance * .93;
      }
      p.yz = rotate(-.57 + pointer.y * .34) * p.yz;
      p.xz = rotate(.26 + pointer.x * .38) * p.xz;
      p.xy = rotate(time * .34) * p.xy;
      float a = atan(p.y, p.x + .00001);
      float r = length(p.xy);
      float folds = cos(a * 9.0 + r * (10.0 + levels.z * 8.0) - time * 2.0);
      p.z -= folds * (.10 + levels.y * .17) * smoothstep(.09, .53, r);
      p.z += cos(r * 7.0 + time * .75) * .13;
      float outline = r - (.95 + levels.x * .15 + .085 * cos(a * 6.0 + time));
      return (length(max(vec2(outline, abs(p.z) - .05), 0.0))
        + min(max(outline, abs(p.z) - .05), 0.0) - .025) * .57;
    }

    vec3 normal(vec3 p) {
      vec2 e = vec2(.0028, 0.0);
      return normalize(vec3(shape(p + e.xyy) - shape(p - e.xyy),
                            shape(p + e.yxy) - shape(p - e.yxy),
                            shape(p + e.yyx) - shape(p - e.yyx)));
    }

    vec3 palette(float f) {
      if (scene < .5) return mix(vec3(.06,.34,.64), vec3(.94,.25,.53), f);
      if (scene < 1.5) return mix(vec3(.16,.21,.74), vec3(.59,1.0,.58), f);
      return mix(vec3(.82,.13,.045), vec3(1.0,.73,.34), f);
    }

    float beam(float distance, float width) {
      float x = distance / width;
      return exp(-x * x);
    }

    vec3 liveSet(vec2 uv) {
      vec2 p = uv + pointer * vec2(.18, -.16);
      float radius = length(p);
      float angle = atan(p.y, p.x + .00001);
      float band = texture2D(spectrum, vec2(fract(angle / (2.0 * PI) + .5), .5)).r;
      float accent = levels.w * (.25 + liveMotion * .4);
      if (scene < 3.5) {
        // A moving angular tunnel with rails that bend toward bass transients.
        vec2 q = rotate(.13 * sin(time * .6)) * p;
        float turn = abs(q.x) + abs(q.y) * (.84 + levels.y * .28);
        float depth = log(1.0 + turn * 5.5) * (4.0 + levels.x * .7);
        float stripes = beam(sin(depth - time * 1.25 - accent * .35), .13 + band * .10);
        float spokes = beam(sin(angle * 8.0 + radius * (1.2 + levels.y)), .27);
        float rim = beam(turn - .83 - levels.x * .16, .028);
        vec3 cyan = vec3(.08, .55, .78);
        vec3 violet = vec3(.42, .15, .86);
        vec3 glow = mix(cyan, violet, .5 + .5 * sin(depth * .74 + angle * 2.0));
        vec3 color = vec3(.017,.024,.042) + glow * (.11 + .37 * stripes + .23 * spokes + .3 * rim);
        return color * (.72 + .22 * exp(-radius * radius));
      }
      if (scene < 4.5) {
        // Side-lit club beams and speaker rings, with a low-lit background.
        float beams = 0.0;
        for (int i = 0; i < 9; i++) {
          float k = float(i) - 4.0;
          float sweep = sin(time * .66 + k * .52) * (.13 + levels.y * .18);
          float d = (p.x - (k * .19 + sweep) * (p.y + .57)) + k * .044;
          beams += beam(d, .018 + band * .016);
        }
        float ring = beam(sin(radius * 16.0 - time * 1.1 - levels.x * 1.25), .15);
        float floorGlow = exp(-abs(p.y + .22) * 3.5);
        vec3 amber = vec3(.83,.46,.14);
        vec3 purple = vec3(.27,.19,.54);
        return vec3(.023,.017,.035) + amber * min(.42, beams * (.09 + accent * .08)) * floorGlow
          + purple * ring * .24 * exp(-radius * radius * .54) + amber * floorGlow * .10;
      }
      // Folded polar coordinates form a living kaleidoscope from the frequency spectrum.
      float symmetry = abs(sin(angle * (6.0 + levels.z * 1.1) + time * .63));
      float weave = sin(radius * (17.0 + levels.y * 8.0) + symmetry * (5.0 + levels.x * 2.2) - time * 1.5);
      float contour = beam(weave, .20 + accent * .08);
      float petals = beam(sin(angle * 6.0 - radius * 5.5 + time * .54), .31);
      float lattice = .5 + .5 * cos(weave * 2.4 + symmetry * 6.0 - radius * 2.0 + band * 2.6);
      vec3 ink = mix(vec3(.28,.17,.67), vec3(.10,.68,.57), lattice);
      return vec3(.020,.016,.038) + ink * (.16 + .32 * contour + .23 * petals)
        * (.62 + .35 * exp(-radius * radius * .56));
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

    vec3 cueImage(vec2 p, float index) {
      float motif = mod(index, 4.0);
      float spin = index * 2.39996;
      float bass = levels.x;
      float mid = levels.y;
      float treble = levels.z;
      float accent = levels.w * (.3 + .36 * liveMotion);
      vec2 q = rotate(.38 * sin(spin) + .11 * sin(spin - time * .17)) * (p + pointer * vec2(.18,-.15));
      float radius = length(q);
      float angle = atan(q.y, q.x + .00001);
      float spectrumBand = texture2D(spectrum, vec2(fract(angle / (2.0 * PI) + spin), .5)).r;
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
      if (scene >= 5.5) {
        float index = performanceCue.x;
        float fade = smoothstep(0.0, 1.55, performanceCue.y);
        vec3 color = cueImage(uv, index);
        if (index > .5 && fade < .999) color = mix(cueImage(uv, index - 1.0), color, fade);
        gl_FragColor = vec4(color, 1.0);
        return;
      }
      if (scene >= 2.5) {
        gl_FragColor = vec4(pow(liveSet(uv), vec3(.84)), 1.0);
        return;
      }
      vec3 ray = normalize(vec3(uv * .67, -1.8));
      vec3 origin = vec3(0.0, 0.0, 3.45);
      vec3 color = vec3(.014,.014,.027);
      float aura = exp(-dot(uv, uv) * 1.45);
      color += palette(.63) * aura * .064;
      float grid = smoothstep(.96, 1.0, cos(uv.x * 83.0)) * smoothstep(.88, 1.0, cos(uv.y * 83.0));
      color += vec3(grid * .033 * aura);
      float travel = 1.65;
      float near = 2.0;
      bool hit = false;
      vec3 p = origin;
      for (int i = 0; i < 64; i++) {
        p = origin + ray * travel;
        float d = shape(p);
        near = min(near, abs(d));
        if (d < .0026) { hit = true; break; }
        travel += d;
        if (travel > 5.0) break;
      }
      color += palette(.29) * exp(-near * 32.0) * (.11 + levels.w * .14);
      if (hit) {
        vec3 n = normal(p);
        vec3 light = normalize(vec3(-.7, 1.0, 1.3));
        vec3 view = -ray;
        vec3 reflection = reflect(ray, n);
        float diffuse = max(.0, dot(n, light));
        float rim = pow(1.0 - max(.0, dot(view, n)), 2.2);
        float gloss = pow(max(.0, dot(reflect(-light, n), view)), 29.0);
        float strip = exp(-abs(reflection.y - .46 + reflection.x * .42) * 15.0);
        float strip2 = exp(-abs(reflection.x + .76 - reflection.z * .2) * 12.0);
        float a = atan(p.y, p.x + .00001) / (2.0 * PI) + .5;
        float energy = texture2D(spectrum, vec2(a, .5)).r;
        float bands = .5 + .5 * cos(11.0 * length(p.xy) - p.z * 21.0 + time + energy * 6.0);
        vec3 metal = palette(smoothstep(.02,.98,bands * .65 + energy * .35));
        color = metal * (.17 + diffuse * .51 + rim * .49);
        color += vec3(.79,.9,1.0) * (gloss * 1.2 + strip * .38);
        color += palette(.87) * strip2 * .57;
        color += metal * energy * (rim * .38 + bands * .25);
      }
      float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233))) * 43758.5453);
      color = 1.0 - exp(-color * 1.38);
      color = pow(color, vec3(.83)) + (grain - .5) * .018;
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

    uniforms = Object.fromEntries(['resolution', 'pointer', 'levels', 'time', 'scene', 'spectrum', 'liveMotion', 'performanceCue']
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
    draw(width, height, scene, time, pointer, levels, frequencies, intensity, motion, highEnergy = false, elapsed = 1 / 60, cue = null) {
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
      gl.uniform2f(uniforms.pointer, pointer.x, pointer.y);
      const geometry = motion ? intensity : 0;
      gl.uniform4f(uniforms.levels, levels.bass * geometry, levels.energy * geometry,
        levels.high * geometry, levels.beat * geometry);
      gl.uniform1f(uniforms.time, time);
      gl.uniform1f(uniforms.scene, scene);
      gl.uniform1f(uniforms.liveMotion, highEnergy && motion ? 1 : 0);
      gl.uniform2f(uniforms.performanceCue, cue?.index ?? 0, cue?.age ?? 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    }
  };
}
