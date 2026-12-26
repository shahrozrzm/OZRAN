/**
 * Draws the town with WebGL 2: one pass for the sun's shadows, one for the picture. No library: the whole scene is a
 * few thousand triangles and two small shaders, which is far less to download than a 3D engine.
 */
import { flightProgress, clamp, mix, mix3, skyAt, smoothstep, LAST_STOP, STOPS, type Vec3 } from "./story";
import { buildWorld, STRIDE, type Pose } from "./world";

export type Frame = {
  time: number;
  /** Eased story position (see storyPosition). */
  story: number;
  /** Pointer or finger, −1 to 1 on both axes. */
  pointer: [number, number];
  width: number;
  height: number;
  /** 1 when the text is on the left (left-to-right languages), −1 when it is on the right. */
  textSide: 1 | -1;
  /** On a narrow screen: how much of the height the text covers, from the bottom (0 to 1). */
  textReach: number;
};
export type City = { draw: (f: Frame) => void; dispose: () => void };

const HEAD = "#version 300 es\nprecision highp float;precision highp sampler2DShadow;\n";
const VERTEX = `${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNormal; layout(location=2) in vec4 aColor;
uniform mat4 uView, uSun; uniform vec3 uMove, uSize; uniform vec2 uTurn;
out vec3 vNormal, vWorld; out vec4 vColor, vShadow;
vec3 turn(vec3 p){
  float s = sin(uTurn.y), c = cos(uTurn.y); p.yz = mat2(c, s, -s, c) * p.yz;
  s = sin(uTurn.x); c = cos(uTurn.x); p.xz = mat2(c, -s, s, c) * p.xz; return p;
}
void main(){
  vWorld = turn(aPos * uSize) + uMove; vNormal = turn(aNormal); vColor = aColor;
  vShadow = uSun * vec4(vWorld + vNormal * 0.04, 1.0); vShadow = vShadow * 0.5 + 0.5 * vShadow.w;
  gl_Position = uView * vec4(vWorld, 1.0);
}`;
const FRAGMENT = `${HEAD}
in vec3 vNormal, vWorld; in vec4 vColor, vShadow;
uniform sampler2DShadow uShadow; uniform vec3 uSunDir, uLight, uSky, uEye; uniform vec2 uParams; uniform float uGround, uReach;
uniform vec4 uText; // canvas size, strength, 0 = narrow screen, 1 / -1 = side of the text
out vec4 color;
// The part of the picture under the text fades into the sky colour, so the text always has a calm background.
float veil(){
  vec2 p = gl_FragCoord.xy / uText.xy;
  if (uText.w == 0.0) return uText.z * smoothstep(uReach + 0.1, uReach - 0.05, p.y) * 0.94;
  float x = uText.w > 0.0 ? 1.0 - p.x : p.x;
  return uText.z * smoothstep(0.42, 0.64, x) * smoothstep(0.86, 0.6, p.y) * 0.9;
}
void main(){
  vec3 n = normalize(vNormal), q = vShadow.xyz / vShadow.w; float lit = 0.0;
  for (int i = 0; i < 4; i++) lit += texture(uShadow, vec3(q.xy + (vec2(i & 1, i >> 1) - 0.5) * uParams.x, q.z - 0.0012));
  lit *= 0.25; if (any(greaterThan(abs(q - 0.5), vec3(0.499)))) lit = 1.0;
  float night = uParams.y;
  if (uGround > 0.5) { color = vec4(mix(uSky * mix(vec3(1.0), mix(uSky, vec3(0.16, 0.12, 0.42), 0.45), 0.42), uSky, max(lit, veil())), 1.0); return; }
  vec3 ambient = mix(mix(vec3(0.62, 0.58, 0.72), uSky, 0.45), vec3(0.3, 0.34, 0.62), night) * (0.78 + 0.22 * n.y);
  float bounce = max(-n.y, 0.0) * 0.25 + max(0.0, 1.0 - vWorld.y * 0.8) * 0.1;
  vec3 c = vColor.rgb * (ambient + uLight * max(dot(n, uSunDir), 0.0) * lit + uSky * bounce);
  float glow = vColor.a;
  if (glow > 1.9) c = vColor.rgb * 1.15; else if (glow > 1.05) c = mix(c, vColor.rgb * 1.12, night * 0.85);
  else if (glow > 0.9) c = mix(c, vec3(1.0, 0.82, 0.42), night); else if (glow > 0.0) c = mix(c, vColor.rgb, glow);
  vec3 eye = normalize(uEye - vWorld);
  c += uLight * pow(max(dot(reflect(-uSunDir, n), eye), 0.0), 24.0) * 0.14 * lit;
  color = vec4(mix(c, uSky, max(smoothstep(17.0, 46.0, distance(uEye, vWorld)), veil())), 1.0);
}`;
const SHADOW_FRAGMENT = `${HEAD}in vec3 vNormal; void main(){}`;

type M4 = Float32Array | number[];
const multiply = (a: M4, b: M4) => {
  const o = new Float32Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[i * 4 + j] += a[k * 4 + j] * b[i * 4 + k];
  return o;
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function lookAt(eye: Vec3, at: Vec3): number[] {
  const z = unit([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]), x = unit(cross([0, 1, 0], z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
}

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    if (process.env.NODE_ENV !== "production") console.warn("[city] shader failed", gl.getProgramInfoLog(p));
    return null;
  }
  const at = new Map<string, WebGLUniformLocation | null>();
  return { p, u: (name: string) => { if (!at.has(name)) at.set(name, gl.getUniformLocation(p, name)); return at.get(name)!; } };
}
type Program = NonNullable<ReturnType<typeof program>>;

const STILL: Pose = { p: [0, 0, 0], turn: 0 };
const ONE: Vec3 = [1, 1, 1];

/** Null when the device cannot draw it. */
export function createCity(gl: WebGL2RenderingContext, shadowSize: number): City | null {
  const picture = program(gl, VERTEX, FRAGMENT), shadow = program(gl, VERTEX, SHADOW_FRAGMENT);
  if (!picture || !shadow) return null;
  const world = buildWorld();

  const mesh = (data: Float32Array) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (const [slot, size, offset] of [[0, 3, 0], [1, 3, 3], [2, 4, 6]]) { gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot, size, gl.FLOAT, false, STRIDE * 4, offset * 4); }
    return vao;
  };
  const town = mesh(world.data);
  const far = 300;
  const ground = mesh(new Float32Array([[-far, far], [far, far], [far, -far], [-far, far], [far, -far], [-far, -far]].flatMap(([x, z]) => [x, 0, z, 0, 1, 0, 1, 1, 1, 0])));

  const map = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, shadowSize, shadowSize);
  for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
  gl.drawBuffers([gl.NONE]);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;

  const place = (s: Program, o: Pose) => {
    gl.uniform3fv(s.u("uMove"), o.p);
    gl.uniform3fv(s.u("uSize"), o.size ?? ONE);
    gl.uniform2f(s.u("uTurn"), o.turn, o.tip ?? 0);
  };

  function draw(f: Frame) {
    const i = clamp(Math.floor(f.story), 0, LAST_STOP - 1), k = f.story - i, from = STOPS[i], to = STOPS[i + 1];
    const e = flightProgress(i, k), arc = Math.sin(k * Math.PI), aspect = f.width / f.height, narrow = aspect < 1;
    const [px, py] = f.pointer;
    // Camera
    const at = mix3(from.target, to.target, e);
    if (i === 2) at[1] += Math.sin(clamp(k / 0.72, 0, 1) * Math.PI) * 4.6; // looks up after the rocket
    const yaw = mix(from.yaw, to.yaw, e) + px * 0.45 + Math.sin(f.time * 0.17) * 0.07;
    const pitch = mix(from.pitch, to.pitch, e) + arc * 0.16 - py * 0.12;
    const distance = mix(from.distance, to.distance, e) * (narrow ? 1.28 : 0.92) + arc * 4;
    const eye: Vec3 = [at[0] + Math.sin(yaw) * Math.cos(pitch) * distance, Math.max(0.6, at[1] + Math.sin(pitch) * distance), at[2] + Math.cos(yaw) * Math.cos(pitch) * distance];
    const zoom = (1 / Math.tan((narrow ? 0.72 : 0.62) / 2)) * (narrow ? 0.92 * clamp((0.92 - f.textReach) / 0.5, 0.55, 1) : 1), near = 0.5, farZ = 90;
    // The place sits in the free space above the text on a phone, and beside the text on a wide screen.
    const projection = [zoom / aspect, 0, 0, 0, 0, zoom, 0, 0, narrow ? 0 : -0.36 * f.textSide, narrow ? 0.07 - f.textReach - 0.4 * Math.max(0, f.textReach - 0.42) : 0.06, (farZ + near) / (near - farZ), -1, 0, 0, (2 * farZ * near) / (near - farZ), 0];
    const view = multiply(projection, lookAt(eye, at));
    // Light
    const sky = skyAt(f.story), night = mix(from.night, to.night, e), sunDir = unit(mix3(from.sun, to.sun, e)), reach = narrow ? 13 : 16;
    const sun = multiply([1 / reach, 0, 0, 0, 0, 1 / reach, 0, 0, 0, 0, -1 / 40, 0, 0, 0, 0, 1], lookAt([at[0] + sunDir[0] * 22, at[1] + sunDir[1] * 22, at[2] + sunDir[2] * 22], at));

    const poses = world.parts.map((p) => p.move(f.time, f.story));
    const all = (s: Program, reachX: number) => {
      gl.bindVertexArray(town);
      place(s, STILL);
      for (const [start, count] of world.still) gl.drawArrays(gl.TRIANGLES, start, count);
      world.parts.forEach((p, j) => { if (Math.abs(poses[j].p[0] - at[0]) < reachX) { place(s, poses[j]); gl.drawArrays(gl.TRIANGLES, p.start, p.count); } });
    };

    gl.enable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, shadowSize, shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    gl.useProgram(shadow!.p);
    gl.uniformMatrix4fv(shadow!.u("uView"), false, sun);
    gl.uniformMatrix4fv(shadow!.u("uSun"), false, sun);
    all(shadow!, 17);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, f.width, f.height);
    gl.clearColor(sky[0], sky[1], sky[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, map);
    const s = picture!;
    gl.useProgram(s.p);
    gl.uniformMatrix4fv(s.u("uView"), false, view);
    gl.uniformMatrix4fv(s.u("uSun"), false, sun);
    gl.uniform3fv(s.u("uSunDir"), sunDir);
    gl.uniform3fv(s.u("uLight"), mix3(from.light, to.light, e));
    gl.uniform3fv(s.u("uSky"), sky);
    gl.uniform3fv(s.u("uEye"), eye);
    gl.uniform2f(s.u("uParams"), 1 / shadowSize, night);
    gl.uniform1f(s.u("uGround"), 0);
    gl.uniform4f(s.u("uText"), f.width, f.height, 1 - smoothstep(0.05, 0.3, Math.min(k, 1 - k)), narrow ? 0 : f.textSide);
    gl.uniform1f(s.u("uReach"), f.textReach);
    all(s, 28);
    gl.uniform1f(s.u("uGround"), 1);
    place(s, STILL);
    gl.bindVertexArray(ground);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  return { draw, dispose: () => gl.getExtension("WEBGL_lose_context")?.loseContext() };
}
