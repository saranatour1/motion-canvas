import type { EffectDef } from './catalog';

/**
 * Joins effects into one fragment shader for Motion Canvas's `shaders` prop.
 *
 * @remarks
 * A node draws only the last of its shaders, each from the node itself, so
 * stacked effects are one program: effect `i` is the function `fx_s<i>`,
 * which samples `fx_s<i - 1>`, and `fx_s0` reads the node. The program only
 * depends on which effects there are, in which order, so it is compiled once
 * and the values change through uniforms.
 */

const PRELUDE = `#version 300 es
precision highp float;

in vec2 screenUV;
in vec2 sourceUV;
in vec2 destinationUV;
out vec4 outColor;

uniform sampler2D sourceTexture;
uniform float fx_time;
uniform float fx_scale;

vec2 fx_px;
float fx_aspect;

float fx_luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 fx_rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}

vec3 fx_hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

float fx_hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float fx_noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(fx_hash(i), fx_hash(i + vec2(1.0, 0.0)), u.x),
    mix(fx_hash(i + vec2(0.0, 1.0)), fx_hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fx_fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * fx_noise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}

vec2 fx_dir(float degrees) {
  float r = radians(degrees);
  return vec2(cos(r), sin(r));
}

// A point of the box in the item's pixels.
vec2 fx_toPx(vec2 uv) { return uv / fx_px; }

// How far across the box a point is in a direction, from 0 to 1.
float fx_along(vec2 uv, float degrees) {
  vec2 d = fx_dir(degrees);
  vec2 p = (uv - 0.5) * vec2(fx_aspect, 1.0);
  float extent = abs(d.x) * fx_aspect + abs(d.y);
  return dot(p, d) / extent + 0.5;
}

// The signed distance to a rounded box, in heights of the item.
float fx_box(vec2 p, vec2 b, float r) {
  p *= vec2(fx_aspect, 1.0);
  b *= vec2(fx_aspect, 1.0);
  r = min(r, min(b.x, b.y));
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// How far out a point is from a center, as a circle or a polygon grows,
// where 1 reaches the farthest corner of the box.
float fx_iris(vec2 uv, vec2 ctr, float sides, float rotation) {
  vec2 p = (uv - ctr) * vec2(fx_aspect, 1.0);
  float r = length(p);
  float n = floor(sides);
  float k = 1.0;
  if (n >= 3.0) {
    float seg = 6.2831853 / n;
    float a = atan(p.y, p.x) - radians(rotation);
    r *= cos(mod(a, seg) - seg * 0.5) / cos(seg * 0.5);
    k = 1.0 / cos(seg * 0.5);
  }
  vec2 far = max(ctr, 1.0 - ctr) * vec2(fx_aspect, 1.0);
  return r / (length(far) * k);
}

// One color over another.
vec4 fx_over(vec4 top, vec4 bottom) {
  float a = top.a + bottom.a * (1.0 - top.a);
  vec3 c = (top.rgb * top.a + bottom.rgb * bottom.a * (1.0 - top.a)) / max(a, 1e-5);
  return vec4(c, a);
}

vec4 fx_s0(vec2 uv) {
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  return textureLod(sourceTexture, uv, 0.0);
}
`;

/** The name of an effect's uniform in the shader. */
export function uniformName(index: number, param: string) {
  return `fx${index}_${param}`;
}

/** The fragment shader that draws these effects, first to last. */
export function effectsFragment(effects: EffectDef[]): string {
  const parts = [PRELUDE];
  effects.forEach((effect, position) => {
    const index = position + 1;
    for (const param of effect.params) {
      const type = param.type === 'color' ? 'vec4' : 'float';
      parts.push(`uniform ${type} ${uniformName(index, param.key)};`);
    }
    const body = (effect.glsl ?? 'return SRC(uv);')
      .replaceAll('SRC(', `fx_s${index - 1}(`)
      .replace(/\$([a-zA-Z]\w*)/g, (_, name: string) =>
        uniformName(index, name),
      );
    parts.push(`// ${effect.id}\nvec4 fx_s${index}(vec2 uv) {\n  ${body}\n}`);
  });
  parts.push(`void main() {
  vec2 size = vec2(textureSize(sourceTexture, 0));
  fx_px = fx_scale / size;
  fx_aspect = size.x / size.y;
  outColor = fx_s${effects.length}(sourceUV);
}`);
  return parts.join('\n\n');
}
