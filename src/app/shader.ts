// The sky shader. All blending happens in OKLab so gradients stay even and
// never pass through muddy greys; low-frequency, domain-warped noise keeps the
// field organic rather than linear; clouds are soft density, not pictures.

export const VERTEX = /* glsl */ `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const FRAGMENT = /* glsl */ `
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform vec3 uZenith;
uniform vec3 uUpper;
uniform vec3 uHorizon;
uniform vec3 uHorizonSun;
uniform vec3 uGlow;
uniform vec4 uSun;        // x, y, radius, strength
uniform float uFacing;
uniform vec3 uBelt;
uniform float uBeltStrength;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec3 uCloud;      // cover, opacity, wind
uniform vec3 uHazeColor;
uniform vec2 uHaze;       // haze, fog
uniform vec3 uMoonColor;
uniform vec3 uMoon;       // x, y, strength

vec3 oklabToLinear(vec3 c) {
  float l_ = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m_ = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s_ = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  float l = l_ * l_ * l_;
  float m = m_ * m_ * m_;
  float s = s_ * s_ * s_;
  return vec3(
     4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
}

vec3 linearToSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = r * p * 2.03 + 11.7;
    a *= 0.5;
  }
  return v / 0.9375;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float aspect = uRes.x / uRes.y;
  float x = uv.x;
  // The horizon sits at 80 % of the height, so the most colourful part of
  // the sky stays visible above whatever UI lives at the bottom.
  const float HZ = 0.8;
  float y = (1.0 - uv.y) / HZ;     // 0 = high sky, 1 = horizon, >1 below it
  float t = uTime;

  // Slow domain warp: the gradient breathes instead of sitting in bands.
  vec2 q = vec2(x * aspect, y) * 0.85;
  vec2 warp = vec2(
    fbm(q + vec2(t * 0.006, 0.0)),
    fbm(q + vec2(5.2, 1.3) - vec2(0.0, t * 0.004))
  ) - 0.5;
  float xw = x + warp.x * 0.11;
  float yw = y + warp.y * 0.13;

  float sunSide = exp(-pow((xw - uSun.x) / 0.55, 2.0)) * (0.5 + 0.5 * max(uFacing, 0.0));

  vec3 top = mix(uZenith, uUpper, smoothstep(-0.05, 0.6, yw));
  vec3 horizon = mix(uHorizon, uHorizonSun, sunSide);
  vec3 col = mix(top, horizon, pow(smoothstep(0.22, 1.02, yw), 1.15));

  // Belt of Venus: the pink arch opposite the sun at twilight.
  float belt = exp(-pow((yw - 0.79) / 0.12, 2.0)) * (1.0 - sunSide) * uBeltStrength;
  col = mix(col, uBelt, clamp(belt, 0.0, 1.0));

  // Sun glow: a tight core and a wide, soft halo.
  vec2 pp = vec2(xw * aspect, yw * HZ);
  vec2 sp = vec2(uSun.x * aspect, uSun.y * HZ);
  float d = length(pp - sp);
  float r = max(uSun.z, 0.05);
  float glow = exp(-(d * d) / (r * r * 0.5)) * 0.75 + exp(-d / (r * 1.6)) * 0.45;
  col = mix(col, uGlow, clamp(glow * uSun.w, 0.0, 0.92));

  // Clouds: soft density fields, stretched and compressed towards the
  // horizon, drifting with the wind.
  float cover = uCloud.x;
  if (cover > 0.002) {
    float persp = 1.0 / (1.45 - 0.85 * min(yw, 1.05));
    vec2 cp = vec2(xw * aspect * 0.9 + t * (0.004 + 0.028 * uCloud.z), yw * 2.1 * persp);
    float n = fbm(cp * 1.25 + warp * 0.9);
    float thr = mix(0.8, 0.2, cover);
    float dens = smoothstep(thr - 0.13, thr + 0.13, n);
    float light = fbm(cp * 2.2 + vec2(3.1, 7.7) + t * 0.003);
    float lit = clamp(smoothstep(0.3, 0.8, light) * 0.65 + glow * uSun.w * 0.9 + sunSide * 0.2, 0.0, 1.0);
    vec3 cc = mix(uCloudShade, uCloudLit, lit);
    col = mix(col, cc, dens * uCloud.y);
  }

  // Haze gathers at the horizon; fog fills everything.
  float hz = smoothstep(0.4, 1.05, yw) * uHaze.x * 0.75 + uHaze.y * 0.5 * (0.7 + 0.3 * min(yw, 1.0));
  col = mix(col, uHazeColor, clamp(hz, 0.0, 0.9));

  // Moonlight.
  vec2 mp = vec2(uMoon.x * aspect, uMoon.y * HZ);
  float md = length(pp - mp);
  float moon = exp(-(md * md) / 0.004) * 0.55 + exp(-md / 0.11) * 0.45;
  col = mix(col, uMoonColor, clamp(moon * uMoon.z, 0.0, 0.7));

  vec3 rgb = linearToSrgb(oklabToLinear(col));
  // Triangular dither: no banding in the long, dark gradients of night.
  float dither = hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 17.17) - 1.0;
  rgb += dither / 255.0;
  gl_FragColor = vec4(rgb, 1.0);
}
`;
