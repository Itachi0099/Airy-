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

    void main() {
      vec2 uv = (2.0 * gl_FragCoord.xy - resolution) / min(resolution.x, resolution.y);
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

    uniforms = Object.fromEntries(['resolution', 'pointer', 'levels', 'time', 'scene', 'spectrum']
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

  return {
    draw(width, height, scene, time, pointer, levels, frequencies, intensity, motion) {
      if (!program || gl.isContextLost() || !width || !height) return false;
      const ratio = Math.min(1.2, devicePixelRatio, 780 / Math.min(width, height), 1400 / Math.max(width, height));
      const w = Math.max(1, Math.round(width * ratio));
      const h = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
      for (let i = 0; i < audioBands.length; i++) {
        const bin = Math.floor(1.1 ** i);
        const target = (frequencies?.[bin] ?? 0) * intensity;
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
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    }
  };
}
