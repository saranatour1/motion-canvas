/**
 * The effects an item can have, such as a glow, a vignette or a wipe.
 *
 * @remarks
 * Most effects are a few lines of GLSL that `shader.ts` joins into one
 * fragment shader per item, in the order the item lists them. Each snippet is
 * the body of `vec4 effect(vec2 uv)`, which returns the color at `uv`, a point
 * in the item's box from 0 to 1, with y going down. In a snippet:
 *
 * - `SRC(p)` is the color at `p` before this effect, from the item and the
 *   effects listed before it. Colors aren't premultiplied.
 * - `$name` is the effect's parameter `name`: a `float`, or a `vec4` for a
 *   color, or the index of the option for a choice.
 * - `fx_px` is the size of one pixel of the item in `uv`, `fx_aspect` the
 *   box's width over its height, and `fx_time` how long the item has been
 *   showing, in seconds. The helpers are in `shader.ts`.
 *
 * Sizes are in pixels of the item, before its scale, so an effect looks the
 * same at any zoom or render size. A blur and a drop shadow use the canvas's
 * own filters instead, and are drawn after the shader effects.
 */

export type EffectGroup =
  | 'Color'
  | 'Blur & shadow'
  | 'Reveal'
  | 'Transform'
  | 'Distort'
  | 'Stylize'
  | 'Generate';

export const effectGroups: EffectGroup[] = [
  'Color',
  'Blur & shadow',
  'Reveal',
  'Transform',
  'Distort',
  'Stylize',
  'Generate',
];

export type EffectParam = { key: string; label: string } & (
  | {
      type: 'number';
      default: number;
      min?: number;
      max?: number;
      step?: number;
    }
  | { type: 'color'; default: string }
  | {
      type: 'select';
      default: string;
      options: { value: string; label: string }[];
    }
);

export interface EffectDef {
  id: string;
  label: string;
  group: EffectGroup;
  /** What it does, for people and agents. */
  description: string;
  params: EffectParam[];
  /** The body of the effect's GLSL function. */
  glsl?: string;
  /** Effects drawn by the canvas instead of a shader. */
  canvas?: 'blur' | 'shadow';
  /**
   * How far the effect draws outside the item, in its pixels, so that room
   * is kept for it.
   */
  padding?: (values: Record<string, number>) => number;
}

const num = (
  key: string,
  label: string,
  value: number,
  min?: number,
  max?: number,
  step?: number,
): EffectParam => ({
  key,
  label,
  type: 'number',
  default: value,
  min,
  max,
  step,
});

const color = (key: string, label: string, value: string): EffectParam => ({
  key,
  label,
  type: 'color',
  default: value,
});

const choice = (
  key: string,
  label: string,
  options: [string, string][],
): EffectParam => ({
  key,
  label,
  type: 'select',
  default: options[0][0],
  options: options.map(([value, text]) => ({ value, label: text })),
});

const amount = (value = 1, max = 1) =>
  num('amount', 'Amount', value, 0, max, 0.05);
const progress = (value = 0.5) =>
  num('progress', 'Progress', value, 0, 1, 0.01);
const angle = (value = 0) => num('angle', 'Angle', value, -360, 360, 1);
const feather = (value = 0.1) => num('feather', 'Feather', value, 0, 1, 0.01);
const centerX = num('centerX', 'Center X', 0.5, 0, 1, 0.01);
const centerY = num('centerY', 'Center Y', 0.5, 0, 1, 0.01);
const opacity = num('opacity', 'Opacity', 1, 0, 1, 0.05);
const speed = (value = 1) => num('speed', 'Speed', value, -10, 10, 0.1);
const size = (value: number, label = 'Size') =>
  num('size', label, value, 1, 500, 1);

/** Paints a generated color `g` with alpha `ga` over the item. */
const paint = (body: string) =>
  `vec4 c = SRC(uv); ${body} return vec4(mix(c.rgb, g.rgb, clamp(g.a * $opacity, 0.0, 1.0)), c.a);`;

/** Hides the item where `t` is past the progress, with a soft edge. */
const reveal = (t: string) =>
  `vec4 c = SRC(uv); float t = ${t}; float f = max($feather, 0.0001); float e = $progress * (1.0 + f); c.a *= 1.0 - smoothstep(e - f, e, t); return c;`;

/** Averages the colors on a disc of radius `R` pixels around `uv`. */
const discBlur = (radius: string) => `
  float R = ${radius};
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 32; i++) {
    float f = (float(i) + 0.5) / 32.0;
    float a = float(i) * 2.39996;
    vec4 s = SRC(uv + vec2(cos(a), sin(a)) * sqrt(f) * R * fx_px);
    acc += vec4(s.rgb * s.a, s.a);
  }
  return vec4(acc.rgb / max(acc.a, 1e-5), acc.a / 32.0);`;

/** Samples the item in cells of `S` pixels, for pixelation. */
const pixelated = (cell: string) =>
  `vec2 cell = max(${cell}, 1.0) * fx_px; return SRC((floor(uv / cell) + 0.5) * cell);`;

const radial = 'length((uv - vec2($centerX, $centerY)) * vec2(fx_aspect, 1.0))';

export const EFFECTS: EffectDef[] = [
  // Color
  {
    id: 'brightness',
    label: 'Brightness',
    group: 'Color',
    description: 'Makes the item brighter or darker. 1 leaves it as it is.',
    params: [amount(1.2, 3)],
    glsl: 'vec4 c = SRC(uv); c.rgb = clamp(c.rgb * $amount, 0.0, 1.0); return c;',
  },
  {
    id: 'contrast',
    label: 'Contrast',
    group: 'Color',
    description: 'More or less contrast. 1 leaves it as it is.',
    params: [amount(1.3, 3)],
    glsl: 'vec4 c = SRC(uv); c.rgb = clamp((c.rgb - 0.5) * $amount + 0.5, 0.0, 1.0); return c;',
  },
  {
    id: 'saturation',
    label: 'Saturation',
    group: 'Color',
    description: 'More or less color. 0 is gray, 1 leaves it as it is.',
    params: [amount(1.5, 3)],
    glsl: 'vec4 c = SRC(uv); c.rgb = clamp(mix(vec3(fx_luma(c.rgb)), c.rgb, $amount), 0.0, 1.0); return c;',
  },
  {
    id: 'hue',
    label: 'Hue',
    group: 'Color',
    description: 'Turns every color around the color wheel, in degrees.',
    params: [num('degrees', 'Degrees', 90, -180, 180, 1)],
    glsl: 'vec4 c = SRC(uv); vec3 h = fx_rgb2hsv(c.rgb); h.x = fract(h.x + $degrees / 360.0); c.rgb = fx_hsv2rgb(h); return c;',
  },
  {
    id: 'grayscale',
    label: 'Grayscale',
    group: 'Color',
    description: 'Black and white.',
    params: [amount()],
    glsl: 'vec4 c = SRC(uv); c.rgb = mix(c.rgb, vec3(fx_luma(c.rgb)), $amount); return c;',
  },
  {
    id: 'sepia',
    label: 'Sepia',
    group: 'Color',
    description: 'Old-photo brown tones.',
    params: [amount()],
    glsl: 'vec4 c = SRC(uv); vec3 s = vec3(dot(c.rgb, vec3(0.393, 0.769, 0.189)), dot(c.rgb, vec3(0.349, 0.686, 0.168)), dot(c.rgb, vec3(0.272, 0.534, 0.131))); c.rgb = mix(c.rgb, min(s, 1.0), $amount); return c;',
  },
  {
    id: 'invert',
    label: 'Invert',
    group: 'Color',
    description: 'A negative of the colors.',
    params: [amount()],
    glsl: 'vec4 c = SRC(uv); c.rgb = mix(c.rgb, 1.0 - c.rgb, $amount); return c;',
  },
  {
    id: 'exposure',
    label: 'Exposure',
    group: 'Color',
    description: 'Brightens or darkens in camera stops: +1 doubles the light.',
    params: [num('stops', 'Stops', 0.5, -5, 5, 0.1)],
    glsl: 'vec4 c = SRC(uv); c.rgb = clamp(c.rgb * exp2($stops), 0.0, 1.0); return c;',
  },
  {
    id: 'levels',
    label: 'Levels',
    group: 'Color',
    description:
      'Sets the black point, the white point and the gamma of the midtones.',
    params: [
      num('black', 'Black', 0.05, 0, 1, 0.01),
      num('white', 'White', 0.95, 0, 1, 0.01),
      num('gamma', 'Gamma', 1, 0.1, 5, 0.05),
    ],
    glsl: 'vec4 c = SRC(uv); c.rgb = pow(clamp((c.rgb - $black) / max($white - $black, 0.001), 0.0, 1.0), vec3(1.0 / max($gamma, 0.01))); return c;',
  },
  {
    id: 'colorCorrection',
    label: 'Color correction',
    group: 'Color',
    description:
      'Exposure, contrast, saturation, hue and gamma together, in that order.',
    params: [
      num('exposure', 'Exposure', 0, -5, 5, 0.1),
      num('contrast', 'Contrast', 1, 0, 3, 0.05),
      num('saturation', 'Saturation', 1, 0, 3, 0.05),
      num('hue', 'Hue', 0, -180, 180, 1),
      num('gamma', 'Gamma', 1, 0.1, 5, 0.05),
    ],
    glsl: `vec4 c = SRC(uv);
  c.rgb *= exp2($exposure);
  c.rgb = (c.rgb - 0.5) * $contrast + 0.5;
  c.rgb = mix(vec3(fx_luma(c.rgb)), c.rgb, $saturation);
  vec3 h = fx_rgb2hsv(clamp(c.rgb, 0.0, 1.0));
  h.x = fract(h.x + $hue / 360.0);
  c.rgb = pow(fx_hsv2rgb(h), vec3(1.0 / max($gamma, 0.01)));
  return c;`,
  },
  {
    id: 'tint',
    label: 'Tint',
    group: 'Color',
    description: 'Colors the item with one color, keeping its light and dark.',
    params: [color('color', 'Color', '#ff8a3d'), amount(0.6)],
    glsl: 'vec4 c = SRC(uv); vec3 t = $color.rgb * fx_luma(c.rgb) / max(fx_luma($color.rgb), 0.05); c.rgb = mix(c.rgb, clamp(t, 0.0, 1.0), $amount); return c;',
  },
  {
    id: 'duotone',
    label: 'Duotone',
    group: 'Color',
    description:
      'Two colors: one for the dark parts and one for the light parts.',
    params: [
      color('dark', 'Dark', '#1d1a4f'),
      color('light', 'Light', '#ffcf6b'),
      num('threshold', 'Threshold', 0.5, 0, 1, 0.01),
      num('softness', 'Softness', 0.5, 0, 1, 0.01),
      amount(),
    ],
    glsl: 'vec4 c = SRC(uv); float l = smoothstep($threshold - $softness * 0.5 - 0.001, $threshold + $softness * 0.5 + 0.001, fx_luma(c.rgb)); c.rgb = mix(c.rgb, mix($dark.rgb, $light.rgb, l), $amount); return c;',
  },
  {
    id: 'whiteBalance',
    label: 'White balance',
    group: 'Color',
    description:
      'Warmer or cooler (temperature), and greener or more magenta (tint).',
    params: [
      num('temperature', 'Temperature', 0.3, -1, 1, 0.01),
      num('tint', 'Tint', 0, -1, 1, 0.01),
    ],
    glsl: 'vec4 c = SRC(uv); c.rgb = clamp(c.rgb * vec3(1.0 + 0.3 * $temperature, 1.0 - 0.3 * $tint, 1.0 - 0.3 * $temperature), 0.0, 1.0); return c;',
  },
  {
    id: 'vibrance',
    label: 'Vibrance',
    group: 'Color',
    description:
      'Adds color mostly to dull colors, leaving strong colors and skin as they are.',
    params: [num('amount', 'Amount', 0.5, -1, 1, 0.05)],
    glsl: 'vec4 c = SRC(uv); float s = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); c.rgb = clamp(mix(vec3(fx_luma(c.rgb)), c.rgb, 1.0 + $amount * (1.0 - s)), 0.0, 1.0); return c;',
  },
  {
    id: 'shadowsHighlights',
    label: 'Shadows & highlights',
    group: 'Color',
    description: 'Lifts the dark parts and brings down the bright parts.',
    params: [
      num('shadows', 'Shadows', 0.4, -1, 1, 0.01),
      num('highlights', 'Highlights', 0.3, -1, 1, 0.01),
    ],
    glsl: 'vec4 c = SRC(uv); float l = fx_luma(c.rgb); c.rgb = clamp(c.rgb + $shadows * 0.5 * pow(1.0 - l, 2.0) - $highlights * 0.5 * pow(l, 2.0), 0.0, 1.0); return c;',
  },
  {
    id: 'colorKey',
    label: 'Color key',
    group: 'Color',
    description:
      'Makes one color transparent, such as a green screen behind a person.',
    params: [
      color('color', 'Key color', '#00ff00'),
      num('tolerance', 'Tolerance', 0.3, 0, 1.8, 0.01),
      num('softness', 'Softness', 0.1, 0, 1, 0.01),
    ],
    glsl: 'vec4 c = SRC(uv); c.a *= smoothstep($tolerance, $tolerance + max($softness, 0.001), distance(c.rgb, $color.rgb)); return c;',
  },
  {
    id: 'thermalVision',
    label: 'Thermal vision',
    group: 'Color',
    description: 'Heat-map colors, from dark blue through red to white.',
    params: [amount()],
    glsl: `vec4 c = SRC(uv); float l = fx_luma(c.rgb);
  vec3 t = l < 0.25 ? mix(vec3(0.0, 0.0, 0.2), vec3(0.3, 0.0, 0.8), l / 0.25)
    : l < 0.5 ? mix(vec3(0.3, 0.0, 0.8), vec3(0.9, 0.0, 0.3), (l - 0.25) / 0.25)
    : l < 0.75 ? mix(vec3(0.9, 0.0, 0.3), vec3(1.0, 0.6, 0.0), (l - 0.5) / 0.25)
    : mix(vec3(1.0, 0.6, 0.0), vec3(1.0, 1.0, 0.85), (l - 0.75) / 0.25);
  c.rgb = mix(c.rgb, t, $amount); return c;`,
  },
  {
    id: 'linearGradient',
    label: 'Linear gradient',
    group: 'Color',
    description: 'Fills the item with a gradient between two colors.',
    params: [
      color('from', 'From', '#6a5cff'),
      color('to', 'To', '#ff5c8a'),
      angle(0),
      amount(),
    ],
    glsl: 'vec4 c = SRC(uv); vec4 g = mix($from, $to, clamp(fx_along(uv, $angle), 0.0, 1.0)); c.rgb = mix(c.rgb, g.rgb, $amount * g.a); return c;',
  },
  {
    id: 'linearGradientTint',
    label: 'Gradient tint',
    group: 'Color',
    description:
      'Tints the item with a gradient, keeping its light and dark parts.',
    params: [
      color('from', 'From', '#3d7bff'),
      color('to', 'To', '#ff7a3d'),
      angle(0),
      amount(0.7),
    ],
    glsl: 'vec4 c = SRC(uv); vec4 g = mix($from, $to, clamp(fx_along(uv, $angle), 0.0, 1.0)); vec3 t = g.rgb * fx_luma(c.rgb) / max(fx_luma(g.rgb), 0.05); c.rgb = mix(c.rgb, clamp(t, 0.0, 1.0), $amount * g.a); return c;',
  },
  {
    id: 'repeatingLinearGradient',
    label: 'Repeating gradient',
    group: 'Color',
    description:
      'Fills the item with bands that go back and forth between two colors.',
    params: [
      color('from', 'From', '#ffffff'),
      color('to', 'To', '#2b2bff'),
      angle(45),
      size(40, 'Band'),
      amount(),
    ],
    glsl: 'vec4 c = SRC(uv); float t = abs(fract(dot(fx_toPx(uv), fx_dir($angle)) / max($size, 1.0)) * 2.0 - 1.0); vec4 g = mix($from, $to, t); c.rgb = mix(c.rgb, g.rgb, $amount * g.a); return c;',
  },

  // Blur & shadow
  {
    id: 'blur',
    label: 'Blur',
    group: 'Blur & shadow',
    description: 'A soft, even blur, in pixels.',
    params: [num('radius', 'Radius', 8, 0, 200, 1)],
    canvas: 'blur',
  },
  {
    id: 'zoomBlur',
    label: 'Zoom blur',
    group: 'Blur & shadow',
    description: 'Streaks toward a center, as if the camera zoomed in fast.',
    params: [amount(0.15), centerX, centerY],
    glsl: `vec2 ctr = vec2($centerX, $centerY); vec4 acc = vec4(0.0);
  for (int i = 0; i < 32; i++) {
    vec4 s = SRC(mix(uv, ctr, float(i) / 31.0 * $amount));
    acc += vec4(s.rgb * s.a, s.a);
  }
  return vec4(acc.rgb / max(acc.a, 1e-5), acc.a / 32.0);`,
  },
  {
    id: 'linearProgressiveBlur',
    label: 'Progressive blur',
    group: 'Blur & shadow',
    description:
      'Sharp on one side and blurrier toward the other, along the angle.',
    params: [
      num('radius', 'Radius', 16, 0, 100, 1),
      angle(90),
      num('start', 'Start', 0.3, 0, 1, 0.01),
      num('end', 'End', 1, 0, 1, 0.01),
    ],
    glsl: discBlur('$radius * smoothstep($start, $end, fx_along(uv, $angle))'),
  },
  {
    id: 'radialProgressiveBlur',
    label: 'Radial blur',
    group: 'Blur & shadow',
    description: 'Sharp around a center and blurrier toward the edges.',
    params: [
      num('radius', 'Radius', 16, 0, 100, 1),
      centerX,
      centerY,
      num('inner', 'Inner', 0.2, 0, 2, 0.01),
      num('outer', 'Outer', 0.7, 0, 2, 0.01),
    ],
    glsl: discBlur(`$radius * smoothstep($inner, $outer, ${radial})`),
  },
  {
    id: 'regionBlur',
    label: 'Region blur',
    group: 'Blur & shadow',
    description:
      'Blurs a box of the item, such as to hide a face or a license plate.',
    params: [
      num('radius', 'Radius', 16, 0, 100, 1),
      num('x', 'X', 0.5, 0, 1, 0.01),
      num('y', 'Y', 0.5, 0, 1, 0.01),
      num('width', 'Width', 0.4, 0, 1, 0.01),
      num('height', 'Height', 0.3, 0, 1, 0.01),
      num('roundness', 'Roundness', 0.1, 0, 0.5, 0.01),
      feather(0.02),
    ],
    glsl: discBlur(
      '$radius * (1.0 - smoothstep(0.0, max($feather, 0.0001), fx_box(uv - vec2($x, $y), vec2($width, $height) * 0.5, $roundness)))',
    ),
  },
  {
    id: 'dropShadow',
    label: 'Drop shadow',
    group: 'Blur & shadow',
    description: 'A soft shadow under the item, offset by x and y pixels.',
    params: [
      color('color', 'Color', '#00000099'),
      num('blur', 'Blur', 20, 0, 200, 1),
      num('x', 'X', 0, -500, 500, 1),
      num('y', 'Y', 12, -500, 500, 1),
    ],
    canvas: 'shadow',
  },
  {
    id: 'glow',
    label: 'Glow',
    group: 'Blur & shadow',
    description: 'A soft halo of light around the item.',
    params: [
      color('color', 'Color', '#ffffff'),
      num('radius', 'Radius', 24, 0, 200, 1),
      num('strength', 'Strength', 1.5, 0, 5, 0.05),
    ],
    glsl: `vec4 c = SRC(uv); float a = 0.0;
  for (int i = 0; i < 32; i++) {
    float f = (float(i) + 0.5) / 32.0;
    float r = float(i) * 2.39996;
    a += SRC(uv + vec2(cos(r), sin(r)) * sqrt(f) * $radius * fx_px).a;
  }
  return fx_over(c, vec4($color.rgb, clamp(a / 32.0 * $strength, 0.0, 1.0) * $color.a));`,
    padding: values => values.radius,
  },
  {
    id: 'outline',
    label: 'Outline',
    group: 'Blur & shadow',
    description: 'A solid line around the edge of the item.',
    params: [
      color('color', 'Color', '#ffffff'),
      num('width', 'Width', 6, 0, 100, 1),
    ],
    glsl: `vec4 c = SRC(uv); float a = 0.0;
  for (int i = 0; i < 16; i++) {
    vec2 d = fx_dir(float(i) * 22.5) * $width * fx_px;
    a = max(a, max(SRC(uv + d).a, SRC(uv + d * 0.5).a));
  }
  return fx_over(c, vec4($color.rgb, a * $color.a));`,
    padding: values => values.width,
  },
  {
    id: 'longShadows',
    label: 'Long shadow',
    group: 'Blur & shadow',
    description:
      'A solid shadow that stretches far in one direction, like a 3D extrusion.',
    params: [
      color('color', 'Color', '#00000066'),
      num('length', 'Length', 60, 0, 500, 1),
      angle(45),
    ],
    glsl: `vec4 c = SRC(uv); float a = 0.0; vec2 d = -fx_dir($angle) * fx_px * $length;
  for (int i = 1; i <= 48; i++) a = max(a, SRC(uv + d * float(i) / 48.0).a);
  return fx_over(c, vec4($color.rgb, a * $color.a));`,
    padding: values => values.length,
  },
  {
    id: 'lightTrail',
    label: 'Light trail',
    group: 'Blur & shadow',
    description: 'A fading trail behind the item, as if it moved fast.',
    params: [
      num('length', 'Length', 80, 0, 500, 1),
      angle(0),
      num('intensity', 'Intensity', 1, 0, 3, 0.05),
    ],
    glsl: `vec4 c = SRC(uv); vec4 acc = vec4(0.0); vec2 d = -fx_dir($angle) * fx_px * $length;
  for (int i = 1; i <= 32; i++) {
    float t = float(i) / 32.0;
    vec4 s = SRC(uv + d * t);
    acc += vec4(s.rgb * s.a, s.a) * (1.0 - t);
  }
  acc /= 16.0;
  return fx_over(c, vec4(acc.rgb / max(acc.a, 1e-5), clamp(acc.a * $intensity, 0.0, 1.0)));`,
    padding: values => values.length,
  },

  // Reveal
  {
    id: 'evolve',
    label: 'Wipe',
    group: 'Reveal',
    description:
      'Reveals the item in a direction as progress goes from 0 to 1. Keyframe progress to animate it.',
    params: [progress(), angle(0), feather()],
    glsl: reveal('fx_along(uv, $angle)'),
  },
  {
    id: 'radialWipe',
    label: 'Radial wipe',
    group: 'Reveal',
    description:
      'Reveals the item like a clock hand going around, as progress goes from 0 to 1.',
    params: [progress(), angle(-90), feather(0.02), centerX, centerY],
    glsl: reveal(
      'fract((atan((uv.y - $centerY), (uv.x - $centerX) * fx_aspect) - radians($angle)) / 6.2831853 + 1.0)',
    ),
  },
  {
    id: 'irisWipe',
    label: 'Iris wipe',
    group: 'Reveal',
    description:
      'Reveals the item from a growing circle, or a polygon with 3 or more sides.',
    params: [
      progress(),
      num('sides', 'Sides (0 is a circle)', 0, 0, 12, 1),
      num('rotation', 'Rotation', 0, -360, 360, 1),
      feather(0.05),
      centerX,
      centerY,
    ],
    glsl: reveal('fx_iris(uv, vec2($centerX, $centerY), $sides, $rotation)'),
  },
  {
    id: 'venetianBlinds',
    label: 'Blinds',
    group: 'Reveal',
    description: 'Reveals the item in slats, like opening blinds.',
    params: [
      progress(),
      num('count', 'Slats', 10, 1, 100, 1),
      angle(90),
      feather(0.05),
    ],
    glsl: reveal('fract(fx_along(uv, $angle) * max(floor($count), 1.0))'),
  },

  // Transform
  {
    id: 'mirror',
    label: 'Mirror',
    group: 'Transform',
    description: 'Flips the item, or mirrors one half onto the other.',
    params: [
      choice('mode', 'Mode', [
        ['flipX', 'Flip left to right'],
        ['flipY', 'Flip upside down'],
        ['mirrorX', 'Mirror the left half'],
        ['mirrorY', 'Mirror the top half'],
      ]),
    ],
    glsl: `vec2 p = uv; float m = $mode;
  if (m < 0.5) p.x = 1.0 - p.x;
  else if (m < 1.5) p.y = 1.0 - p.y;
  else if (m < 2.5) p.x = 0.5 - abs(p.x - 0.5);
  else p.y = 0.5 - abs(p.y - 0.5);
  return SRC(p);`,
  },
  {
    id: 'scale',
    label: 'Zoom',
    group: 'Transform',
    description:
      "Zooms the content in or out inside the item's box, around a center.",
    params: [amount(1.5, 10), centerX, centerY],
    glsl: 'vec2 ctr = vec2($centerX, $centerY); return SRC((uv - ctr) / max($amount, 0.001) + ctr);',
  },
  {
    id: 'tile',
    label: 'Tile',
    group: 'Transform',
    description: 'Repeats the item in a grid inside its box.',
    params: [
      num('columns', 'Columns', 3, 1, 50, 1),
      num('rows', 'Rows', 3, 1, 50, 1),
    ],
    glsl: 'return SRC(fract(uv * vec2(max($columns, 1.0), max($rows, 1.0))));',
  },
  {
    id: 'translate',
    label: 'Offset',
    group: 'Transform',
    description:
      "Moves the content inside the item's box by pixels, wrapping around if asked.",
    params: [
      num('x', 'X', 40, -2000, 2000, 1),
      num('y', 'Y', 0, -2000, 2000, 1),
      choice('wrap', 'Edges', [
        ['cut', 'Cut off'],
        ['wrap', 'Wrap around'],
      ]),
    ],
    glsl: 'vec2 p = uv - vec2($x, $y) * fx_px; if ($wrap > 0.5) p = fract(p); return SRC(p);',
  },
  {
    id: 'skew',
    label: 'Skew',
    group: 'Transform',
    description: 'Slants the content on the x and y axes, in degrees.',
    params: [num('x', 'X', 15, -80, 80, 1), num('y', 'Y', 0, -80, 80, 1)],
    glsl: 'vec2 p = (uv - 0.5) * vec2(fx_aspect, 1.0); p = vec2(p.x - tan(radians($x)) * p.y, p.y - tan(radians($y)) * p.x); return SRC(p / vec2(fx_aspect, 1.0) + 0.5);',
  },

  // Distort
  {
    id: 'barrelDistortion',
    label: 'Barrel distortion',
    group: 'Distort',
    description:
      'Bulges the middle out (above 0) or pinches it in (below 0), like a lens.',
    params: [num('amount', 'Amount', 0.3, -1, 1, 0.01)],
    glsl: 'vec2 p = uv * 2.0 - 1.0; p *= 1.0 + $amount * dot(p, p) * 0.5; return SRC(p * 0.5 + 0.5);',
  },
  {
    id: 'fisheye',
    label: 'Fisheye',
    group: 'Distort',
    description: 'An ultra-wide lens that magnifies the middle.',
    params: [num('amount', 'Amount', 0.5, -0.9, 2, 0.01)],
    glsl: 'vec2 p = uv * 2.0 - 1.0; float r = length(p); if (r > 0.0) p = p / r * pow(r, 1.0 + $amount); return SRC(p * 0.5 + 0.5);',
  },
  {
    id: 'chromaticAberration',
    label: 'Chromatic aberration',
    group: 'Distort',
    description: 'Splits the red, green and blue apart, like a cheap lens.',
    params: [num('amount', 'Amount', 6, 0, 100, 0.5), angle(0)],
    glsl: `vec2 o = fx_dir($angle) * $amount * fx_px;
  vec4 r = SRC(uv + o); vec4 g = SRC(uv); vec4 b = SRC(uv - o);
  float a = max(g.a, max(r.a, b.a));
  return vec4(vec3(r.r * r.a, g.g * g.a, b.b * b.a) / max(a, 1e-5), a);`,
    padding: values => values.amount,
  },
  {
    id: 'magnify',
    label: 'Magnify',
    group: 'Distort',
    description: 'A magnifying glass over one spot of the item.',
    params: [
      num('x', 'X', 0.5, 0, 1, 0.01),
      num('y', 'Y', 0.5, 0, 1, 0.01),
      num('radius', 'Radius', 0.25, 0, 1, 0.01),
      num('zoom', 'Zoom', 2, 0.1, 10, 0.05),
      choice('shape', 'Shape', [
        ['circle', 'Circle'],
        ['square', 'Square'],
      ]),
    ],
    glsl: `vec2 ctr = vec2($x, $y); vec2 d = (uv - ctr) * vec2(fx_aspect, 1.0);
  float r = $shape < 0.5 ? length(d) : max(abs(d.x), abs(d.y));
  return r < $radius ? SRC(ctr + (uv - ctr) / max($zoom, 0.01)) : SRC(uv);`,
  },
  {
    id: 'wave',
    label: 'Wave',
    group: 'Distort',
    description: 'Ripples the item in a sine wave that moves with time.',
    params: [
      num('amplitude', 'Amplitude', 12, 0, 200, 1),
      num('wavelength', 'Wavelength', 120, 1, 2000, 1),
      speed(1),
      angle(0),
    ],
    glsl: 'vec2 d = fx_dir($angle); float s = (dot(fx_toPx(uv), d) / max($wavelength, 1.0) - fx_time * $speed) * 6.2831853; return SRC(uv + vec2(-d.y, d.x) * sin(s) * $amplitude * fx_px);',
    padding: values => values.amplitude,
  },
  {
    id: 'turbulentDisplace',
    label: 'Turbulence',
    group: 'Distort',
    description: 'Warps the item with swirling noise, like heat haze or water.',
    params: [num('amount', 'Amount', 20, 0, 300, 1), size(120), speed(0.5)],
    glsl: 'vec2 q = fx_toPx(uv) / max($size, 1.0); float t = fx_time * $speed; vec2 o = vec2(fx_fbm(q + vec2(t, 0.0)), fx_fbm(q + vec2(5.2, 1.3) - vec2(0.0, t))) - 0.5; return SRC(uv + o * 2.0 * $amount * fx_px);',
    padding: values => values.amount,
  },

  // Stylize
  {
    id: 'pixelate',
    label: 'Pixelate',
    group: 'Stylize',
    description: 'Big square pixels.',
    params: [size(16, 'Pixel size')],
    glsl: pixelated('$size'),
  },
  {
    id: 'linearProgressivePixelate',
    label: 'Progressive pixelate',
    group: 'Stylize',
    description: 'Sharp on one side and more pixelated toward the other.',
    params: [
      size(24, 'Pixel size'),
      angle(90),
      num('start', 'Start', 0.3, 0, 1, 0.01),
      num('end', 'End', 1, 0, 1, 0.01),
    ],
    glsl: pixelated(
      'floor(mix(1.0, $size, smoothstep($start, $end, fx_along(uv, $angle))))',
    ),
  },
  {
    id: 'radialProgressivePixelate',
    label: 'Radial pixelate',
    group: 'Stylize',
    description: 'Sharp around a center and more pixelated toward the edges.',
    params: [
      size(24, 'Pixel size'),
      centerX,
      centerY,
      num('inner', 'Inner', 0.2, 0, 2, 0.01),
      num('outer', 'Outer', 0.7, 0, 2, 0.01),
    ],
    glsl: pixelated(
      `floor(mix(1.0, $size, smoothstep($inner, $outer, ${radial})))`,
    ),
  },
  {
    id: 'halftone',
    label: 'Halftone',
    group: 'Stylize',
    description: 'Printed-comic dots: bigger where the item is darker.',
    params: [
      size(10, 'Dot spacing'),
      angle(45),
      color('color', 'Ink', '#111111'),
      color('paper', 'Paper', '#ffffff'),
    ],
    glsl: `float s = max($size, 2.0); vec2 d = fx_dir($angle); mat2 R = mat2(d.x, -d.y, d.y, d.x);
  vec2 q = R * fx_toPx(uv); vec2 cc = (floor(q / s) + 0.5) * s;
  vec4 cell = SRC(transpose(R) * cc * fx_px);
  float r = sqrt(1.0 - fx_luma(cell.rgb)) * s * 0.62;
  float ink = 1.0 - smoothstep(r - 0.75, r + 0.75, length(q - cc));
  return vec4(mix($paper.rgb, $color.rgb, ink), SRC(uv).a);`,
  },
  {
    id: 'dotGrid',
    label: 'Dot grid',
    group: 'Stylize',
    description:
      "Turns the item into a grid of round dots in the item's colors.",
    params: [size(12, 'Spacing'), num('dot', 'Dot size', 0.7, 0, 1.4, 0.01)],
    glsl: `float s = max($size, 2.0); vec2 p = fx_toPx(uv); vec2 cc = (floor(p / s) + 0.5) * s;
  vec4 cell = SRC(cc * fx_px); float r = s * 0.5 * $dot;
  return vec4(cell.rgb, cell.a * (1.0 - smoothstep(r - 0.75, r + 0.75, length(p - cc))));`,
  },
  {
    id: 'noise',
    label: 'Film grain',
    group: 'Stylize',
    description: 'Fine grain that changes every frame. Speed 0 keeps it still.',
    params: [amount(0.15), speed(1)],
    glsl: 'vec4 c = SRC(uv); float n = fx_hash(floor(fx_toPx(uv)) + floor(fx_time * $speed * 24.0) * 17.13) - 0.5; c.rgb = clamp(c.rgb + n * $amount, 0.0, 1.0); return c;',
  },
  {
    id: 'scanlines',
    label: 'Scanlines',
    group: 'Stylize',
    description: 'Horizontal lines like an old TV screen.',
    params: [
      num('spacing', 'Spacing', 4, 1, 100, 0.5),
      num('intensity', 'Intensity', 0.25, 0, 1, 0.01),
      speed(0),
    ],
    glsl: 'vec4 c = SRC(uv); float y = fx_toPx(uv).y / max($spacing, 1.0) + fx_time * $speed; c.rgb = clamp(c.rgb + (0.5 * sin(y * 6.2831853)) * $intensity, 0.0, 1.0); return c;',
  },
  {
    id: 'vignette',
    label: 'Vignette',
    group: 'Stylize',
    description: 'Darkens the edges, or fades them out.',
    params: [
      amount(0.6),
      num('size', 'Size', 0.45, 0, 1, 0.01),
      num('softness', 'Softness', 0.5, 0, 1, 0.01),
      choice('mode', 'Edges', [
        ['darken', 'Darker'],
        ['fade', 'Transparent'],
      ]),
    ],
    glsl: `vec4 c = SRC(uv); float d = length(uv * 2.0 - 1.0) / 1.4142;
  float v = smoothstep($size, $size + max($softness, 0.001), d) * $amount;
  if ($mode < 0.5) c.rgb *= 1.0 - v; else c.a *= 1.0 - v;
  return c;`,
  },
  {
    id: 'shine',
    label: 'Shine',
    group: 'Stylize',
    description:
      'A glossy band of light that sweeps across as progress goes from 0 to 1.',
    params: [
      progress(),
      angle(20),
      num('width', 'Width', 0.15, 0.01, 1, 0.01),
      color('color', 'Color', '#ffffff'),
      num('intensity', 'Intensity', 0.8, 0, 2, 0.05),
    ],
    glsl: 'vec4 c = SRC(uv); float ctr = mix(-$width, 1.0 + $width, $progress); float b = 1.0 - smoothstep(0.0, $width, abs(fx_along(uv, $angle) - ctr)); c.rgb = clamp(c.rgb + $color.rgb * b * $intensity, 0.0, 1.0); return c;',
  },
  {
    id: 'emboss',
    label: 'Emboss',
    group: 'Stylize',
    description: 'A raised, stamped-metal look.',
    params: [
      num('strength', 'Strength', 2, 0, 10, 0.1),
      num('distance', 'Distance', 2, 0, 20, 0.5),
      angle(135),
      amount(),
    ],
    glsl: `vec2 d = fx_dir($angle) * $distance * fx_px; vec4 c = SRC(uv);
  vec4 a = SRC(uv - d); vec4 b = SRC(uv + d);
  float e = 0.5 + (fx_luma(b.rgb) * b.a - fx_luma(a.rgb) * a.a) * $strength;
  c.rgb = mix(c.rgb, vec3(clamp(e, 0.0, 1.0)), $amount); return c;`,
  },
  {
    id: 'bevelAlpha',
    label: 'Bevel',
    group: 'Stylize',
    description:
      'Lights one side of the edges and shades the other, for text and shapes.',
    params: [
      num('depth', 'Depth', 4, 0, 50, 0.5),
      angle(-135),
      num('intensity', 'Intensity', 0.8, 0, 3, 0.05),
    ],
    glsl: 'vec2 d = fx_dir($angle) * $depth * fx_px; vec4 c = SRC(uv); float g = SRC(uv - d).a - SRC(uv + d).a; c.rgb = clamp(c.rgb - g * $intensity * 0.5, 0.0, 1.0); return c;',
  },
  {
    id: 'roughenEdges',
    label: 'Rough edges',
    group: 'Stylize',
    description: 'Makes the edges ragged, like torn paper or a stamp.',
    params: [num('amount', 'Amount', 4, 0, 50, 0.5), size(6, 'Detail')],
    glsl: 'vec2 q = fx_toPx(uv) / max($size, 1.0); vec2 o = (vec2(fx_noise(q), fx_noise(q + 7.7)) - 0.5) * 2.0 * $amount * fx_px; vec4 c = SRC(uv); c.a = SRC(uv + o).a; return c;',
  },
  {
    id: 'pixelDissolve',
    label: 'Pixel dissolve',
    group: 'Stylize',
    description:
      'Square pixels disappear at random as progress goes from 0 to 1.',
    params: [progress(), size(10, 'Pixel size')],
    glsl: 'vec4 c = SRC(uv); c.a *= step($progress, fx_hash(floor(fx_toPx(uv) / max($size, 1.0))) * 0.999 + 0.0005); return c;',
  },
  {
    id: 'speckle',
    label: 'Speckle',
    group: 'Stylize',
    description: 'Random holes through the item.',
    params: [amount(0.2), size(3, 'Speck size'), speed(0)],
    glsl: 'vec4 c = SRC(uv); c.a *= step($amount, fx_hash(floor(fx_toPx(uv) / max($size, 1.0)) + floor(fx_time * $speed * 12.0) * 31.7)); return c;',
  },

  // Generate
  {
    id: 'checkerboard',
    label: 'Checkerboard',
    group: 'Generate',
    description: 'A checkerboard over the item.',
    params: [
      size(40, 'Square'),
      color('color1', 'Color 1', '#ffffff'),
      color('color2', 'Color 2', '#000000'),
      opacity,
    ],
    glsl: paint(
      'vec2 q = floor(fx_toPx(uv) / max($size, 1.0)); vec4 g = mix($color1, $color2, mod(q.x + q.y, 2.0));',
    ),
  },
  {
    id: 'gridlines',
    label: 'Grid lines',
    group: 'Generate',
    description: 'Lines in a square grid over the item.',
    params: [
      size(40, 'Spacing'),
      num('width', 'Line width', 2, 0, 50, 0.5),
      color('color', 'Color', '#ffffff80'),
      opacity,
    ],
    glsl: paint(
      'vec2 q = mod(fx_toPx(uv), max($size, 1.0)); vec4 g = vec4($color.rgb, $color.a * min(step(q.x, $width) + step(q.y, $width), 1.0));',
    ),
  },
  {
    id: 'lines',
    label: 'Stripes',
    group: 'Generate',
    description: 'Parallel stripes at an angle.',
    params: [
      size(24, 'Spacing'),
      angle(45),
      num('ratio', 'Stripe width', 0.5, 0, 1, 0.01),
      color('color', 'Color', '#000000'),
      opacity,
    ],
    glsl: paint(
      'vec4 g = vec4($color.rgb, $color.a * step(fract(dot(fx_toPx(uv), fx_dir($angle)) / max($size, 1.0)), $ratio));',
    ),
  },
  {
    id: 'rings',
    label: 'Rings',
    group: 'Generate',
    description: 'Rings around a center.',
    params: [
      size(30, 'Spacing'),
      num('ratio', 'Ring width', 0.5, 0, 1, 0.01),
      color('color', 'Color', '#000000'),
      centerX,
      centerY,
      speed(0),
      opacity,
    ],
    glsl: paint(
      'float d = length((uv - vec2($centerX, $centerY)) / fx_px); vec4 g = vec4($color.rgb, $color.a * step(fract(d / max($size, 1.0) - fx_time * $speed), $ratio));',
    ),
  },
  {
    id: 'waves',
    label: 'Wavy bands',
    group: 'Generate',
    description: 'Wavy horizontal bands that can flow with time.',
    params: [
      size(30, 'Spacing'),
      num('amplitude', 'Amplitude', 10, 0, 200, 1),
      num('wavelength', 'Wavelength', 120, 1, 2000, 1),
      num('ratio', 'Band width', 0.5, 0, 1, 0.01),
      color('color', 'Color', '#000000'),
      speed(0.5),
      opacity,
    ],
    glsl: paint(
      'vec2 p = fx_toPx(uv); float y = p.y + sin((p.x / max($wavelength, 1.0) + fx_time * $speed) * 6.2831853) * $amplitude; vec4 g = vec4($color.rgb, $color.a * step(fract(y / max($size, 1.0)), $ratio));',
    ),
  },
  {
    id: 'zigzag',
    label: 'Zigzag',
    group: 'Generate',
    description: 'Zigzag bands.',
    params: [
      size(30, 'Spacing'),
      num('amplitude', 'Amplitude', 10, 0, 200, 1),
      num('wavelength', 'Wavelength', 40, 1, 2000, 1),
      num('ratio', 'Band width', 0.5, 0, 1, 0.01),
      color('color', 'Color', '#000000'),
      opacity,
    ],
    glsl: paint(
      'vec2 p = fx_toPx(uv); float y = p.y + abs(fract(p.x / max($wavelength, 1.0)) * 2.0 - 1.0) * $amplitude; vec4 g = vec4($color.rgb, $color.a * step(fract(y / max($size, 1.0)), $ratio));',
    ),
  },
  {
    id: 'halftoneLinearGradient',
    label: 'Halftone gradient',
    group: 'Generate',
    description: 'Dots that grow along a direction.',
    params: [
      size(14, 'Dot spacing'),
      angle(0),
      color('color', 'Color', '#000000'),
      opacity,
    ],
    glsl: paint(
      'float s = max($size, 2.0); vec2 p = fx_toPx(uv); vec2 cc = (floor(p / s) + 0.5) * s; float r = clamp(fx_along(cc * fx_px, $angle), 0.0, 1.0) * s * 0.7; vec4 g = vec4($color.rgb, $color.a * (1.0 - smoothstep(r - 0.75, r + 0.75, length(p - cc))));',
    ),
  },
  {
    id: 'fractalNoise',
    label: 'Fractal noise',
    group: 'Generate',
    description: 'Cloudy, smoky noise that drifts with time.',
    params: [
      size(200, 'Scale'),
      num('contrast', 'Contrast', 1.5, 0, 5, 0.05),
      color('color1', 'Dark', '#000000'),
      color('color2', 'Light', '#ffffff'),
      speed(0.2),
      opacity,
    ],
    glsl: paint(
      'float n = fx_fbm(fx_toPx(uv) / max($size, 1.0) + vec2(1.0, 0.6) * fx_time * $speed); n = clamp((n - 0.5) * $contrast + 0.5, 0.0, 1.0); vec4 g = mix($color1, $color2, n);',
    ),
  },
  {
    id: 'contourLines',
    label: 'Contour lines',
    group: 'Generate',
    description: 'Topographic map lines that slowly shift.',
    params: [
      size(250, 'Scale'),
      num('count', 'Lines', 8, 1, 50, 1),
      num('width', 'Line width', 1.5, 0.2, 10, 0.1),
      color('color', 'Color', '#ffffff'),
      speed(0.1),
      opacity,
    ],
    glsl: paint(
      'float n = fx_fbm(fx_toPx(uv) / max($size, 1.0) + fx_time * $speed) * $count; float w = fwidth(n) * $width; vec4 g = vec4($color.rgb, $color.a * (1.0 - smoothstep(0.0, max(w, 1e-4), abs(fract(n + 0.5) - 0.5))));',
    ),
  },
  {
    id: 'whiteNoise',
    label: 'Static',
    group: 'Generate',
    description: 'TV static that changes every frame.',
    params: [size(2, 'Grain'), speed(1), opacity],
    glsl: paint(
      'float n = fx_hash(floor(fx_toPx(uv) / max($size, 1.0)) + floor(fx_time * $speed * 24.0) * 13.1); vec4 g = vec4(vec3(n), 1.0);',
    ),
  },
  {
    id: 'tvSignalOff',
    label: 'Color bars',
    group: 'Generate',
    description: 'TV test-pattern color bars.',
    params: [opacity],
    glsl: paint(`int i = int(clamp(floor(uv.x * 7.0), 0.0, 6.0));
  vec3 top[7] = vec3[](vec3(0.75), vec3(0.75, 0.75, 0.0), vec3(0.0, 0.75, 0.75), vec3(0.0, 0.75, 0.0), vec3(0.75, 0.0, 0.75), vec3(0.75, 0.0, 0.0), vec3(0.0, 0.0, 0.75));
  vec3 mid[7] = vec3[](vec3(0.0, 0.0, 0.75), vec3(0.07), vec3(0.75, 0.0, 0.75), vec3(0.07), vec3(0.0, 0.75, 0.75), vec3(0.07), vec3(0.75));
  vec3 col = top[i];
  if (uv.y > 0.67 && uv.y < 0.75) col = mid[i];
  else if (uv.y >= 0.75) col = uv.x < 0.18 ? vec3(0.0, 0.13, 0.3) : uv.x < 0.36 ? vec3(1.0) : uv.x < 0.54 ? vec3(0.2, 0.0, 0.42) : vec3(0.07);
  vec4 g = vec4(col, 1.0);`),
  },
  {
    id: 'lightLeak',
    label: 'Light leak',
    group: 'Generate',
    description:
      'Warm light drifting over the item, like film exposed to light.',
    params: [
      color('color', 'Color', '#ff7a1a'),
      num('intensity', 'Intensity', 0.8, 0, 2, 0.05),
      speed(0.3),
    ],
    glsl: `vec4 c = SRC(uv); float t = fx_time * $speed; vec2 p = (uv - 0.5) * vec2(fx_aspect, 1.0); float l = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 ctr = vec2(sin(t * 0.7 + fi * 2.1) * 0.5 * fx_aspect, cos(t * 0.5 + fi * 1.3) * 0.4);
    l += exp(-dot(p - ctr, p - ctr) * (4.0 + fi * 2.0));
  }
  c.rgb = 1.0 - (1.0 - c.rgb) * (1.0 - $color.rgb * clamp(l * $intensity, 0.0, 1.0));
  return c;`,
  },
  {
    id: 'starburst',
    label: 'Starburst',
    group: 'Generate',
    description: 'Rays from a center that can turn with time.',
    params: [
      num('rays', 'Rays', 16, 2, 100, 1),
      color('color1', 'Color 1', '#ffd23d'),
      color('color2', 'Color 2', '#ff8a1f'),
      centerX,
      centerY,
      speed(0.05),
      opacity,
    ],
    glsl: paint(
      'vec2 p = (uv - vec2($centerX, $centerY)) * vec2(fx_aspect, 1.0); float a = atan(p.y, p.x) / 6.2831853 + fx_time * $speed; vec4 g = mix($color1, $color2, step(0.5, fract(a * max(floor($rays), 2.0))));',
    ),
  },
  {
    id: 'rainFall',
    label: 'Rain',
    group: 'Generate',
    description: 'Falling rain with depth. Angle tilts it in the wind.',
    params: [
      amount(0.5),
      speed(1),
      num('angle', 'Wind', 10, -60, 60, 1),
      color('color', 'Color', '#cfe3ff'),
      opacity,
    ],
    glsl: paint(`vec2 p = fx_toPx(uv); vec2 d = fx_dir(90.0 - $angle); vec2 n = vec2(-d.y, d.x); float acc = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i); float sc = 1.0 + fi * 0.6; float w = 6.0 * sc;
    float u = dot(p, n) / w; float rnd = fx_hash(vec2(floor(u), fi * 7.3));
    if (rnd < $amount) {
      float f = fract(dot(p, d) / (140.0 * sc) - fx_time * $speed * (3.0 + rnd * 2.0) / sc - rnd * 10.0);
      float line = 1.0 - smoothstep(0.3 / w, 1.2 / w, abs(fract(u) - 0.5));
      acc += line * (1.0 - smoothstep(0.0, 0.3, f)) / sc;
    }
  }
  vec4 g = vec4($color.rgb, $color.a * clamp(acc, 0.0, 1.0));`),
  },
  {
    id: 'snowFall',
    label: 'Snow',
    group: 'Generate',
    description: 'Drifting snowflakes with depth.',
    params: [
      amount(0.6),
      speed(0.5),
      size(4, 'Flake size'),
      num('wind', 'Wind', 0.2, -3, 3, 0.05),
      color('color', 'Color', '#ffffff'),
      opacity,
    ],
    glsl: paint(`vec2 p = fx_toPx(uv); float acc = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i); float sc = 40.0 + fi * 25.0;
    vec2 q = p / sc;
    q.y -= fx_time * $speed * (1.5 - fi * 0.3);
    q.x += sin(fx_time * 0.7 + fi) * 0.3 - $wind * fx_time * 0.5;
    vec2 cell = floor(q); vec2 f = fract(q);
    if (fx_hash(cell + fi * 11.0) < $amount) {
      vec2 pos = vec2(fx_hash(cell + 3.1), fx_hash(cell + 5.7)) * 0.8 + 0.1;
      float r = $size * (1.0 - fi * 0.25);
      acc += 1.0 - smoothstep(r * 0.5, r, length((f - pos) * sc));
    }
  }
  vec4 g = vec4($color.rgb, $color.a * clamp(acc, 0.0, 1.0));`),
  },
];

export const effectsById = new Map(EFFECTS.map(effect => [effect.id, effect]));
