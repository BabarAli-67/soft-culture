/**
 * Liquid pour transition — a single full-screen fragment shader.
 *
 * A marbled latte body (domain-warped fBm, the same cream-into-coffee fold
 * as the opening of the film) rises from below with a living meniscus, fed
 * by a thin pour stream from the top centre. As it fills it settles into a
 * flat crema colour identical to the next section's background, so the hand
 * off is seamless. Everything above the surface is transparent (premultiplied).
 */

export const liquidVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const liquidFragment = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uProgress;
  uniform vec2  uRes;
  uniform vec3  uDeep;
  uniform vec3  uCoffee;
  uniform vec3  uCaramel;
  uniform vec3  uCream;
  uniform vec3  uFinal;
  varying vec2  vUv;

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
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = m * p;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = vUv;
    float aspect = uRes.x / uRes.y;
    vec2 p = vec2((uv.x - 0.5) * aspect, uv.y);
    float t = uTime;
    float prog = clamp(uProgress, 0.0, 1.0);
    float ease = prog * prog * (3.0 - 2.0 * prog);

    // surface: rises from just below the screen to just above it
    float level = mix(-0.14, 1.14, ease);
    float calm = 1.0 - smoothstep(0.65, 1.0, prog);
    float wave = sin(p.x * 4.5 + t * 1.25) * 0.020
               + sin(p.x * 10.0 - t * 1.85) * 0.009
               + (noise(vec2(p.x * 2.2, t * 0.35)) - 0.5) * 0.045;
    // the stream piles liquid up where it lands
    float mound = exp(-pow(p.x / 0.16, 2.0)) * 0.035 * calm;
    float surface = level + (wave * (0.35 + 0.65 * calm)) + mound;
    float d = uv.y - surface;              // > 0 above the liquid
    float aa = 2.0 / uRes.y;
    float inside = 1.0 - smoothstep(-aa, aa, d);

    // pour stream from the top centre (continues the film's own pour)
    float streamW = 0.022 * smoothstep(0.0, 0.06, prog) * (1.0 - smoothstep(0.55, 0.82, prog));
    float wobble = sin(uv.y * 9.0 + t * 3.2) * 0.004 + sin(uv.y * 23.0 - t * 5.0) * 0.0015;
    float sx = abs(p.x - wobble);
    float stream = (1.0 - smoothstep(streamW * 0.7, streamW, sx)) * step(surface, uv.y);

    if (inside <= 0.0 && stream <= 0.0) {
      gl_FragColor = vec4(0.0);
      return;
    }

    // marbled body
    vec2 q = vec2(fbm(p * 1.5 + vec2(0.0, t * 0.05)),
                  fbm(p * 1.5 + vec2(5.2, 1.3) - t * 0.04));
    vec2 r = vec2(fbm(p * 1.7 + 3.2 * q + vec2(1.7, 9.2) + t * 0.07),
                  fbm(p * 1.7 + 3.2 * q + vec2(8.3, 2.8) - t * 0.05));
    float m = fbm(p * 1.25 + 3.6 * r);

    // lighter as it fills: more milk folds in over time (like the film's opening)
    m += ease * 0.12;
    vec3 col = mix(uDeep, uCoffee, smoothstep(0.12, 0.4, m));
    col = mix(col, uCaramel, smoothstep(0.36, 0.56, m));
    col = mix(col, uCream, smoothstep(0.5, 0.74, m + 0.22 * q.x));

    // depth shading below the surface
    float depth = clamp(-d * 1.7, 0.0, 1.0);
    col *= mix(1.05, 0.84, depth * (1.0 - ease * 0.5));

    // milk-foam band riding just under the surface
    float foam = smoothstep(-0.075, -0.012, d) * (0.55 + 0.45 * noise(vec2(p.x * 14.0, t * 0.6)));
    col = mix(col, uCream * 1.03, foam * 0.8 * calm);
    float rim = exp(-abs(d) * 110.0);
    col = mix(col, uCream * 1.06, rim * 0.45 * calm);
    float spec = pow(clamp(fbm(p * 3.2 + r * 2.0 + t * 0.12) * 1.5 - 0.45, 0.0, 1.0), 5.0);
    col += spec * 0.22 * calm;

    // finale: settle into flat crema (matches --color-crema exactly)
    col = mix(col, uFinal, smoothstep(0.72, 0.98, prog));

    vec3 streamCol = mix(uCoffee, uCaramel, 0.55 + 0.45 * sin(uv.y * 26.0 - t * 9.0));
    streamCol += 0.18 * exp(-pow(sx / max(streamW * 0.35, 1e-4), 2.0));
    float alpha = max(inside, stream);
    vec3 outc = mix(streamCol, col, inside);
    gl_FragColor = vec4(outc * alpha, alpha);
  }
`;

/** sRGB hex → raw 0..1 triplet (fed straight to the shader, no linearisation) */
export function hexToVec(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
