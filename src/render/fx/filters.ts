/**
 * 커스텀 GLSL 필터 모음 (PixiJS v8 / WebGL2).
 *
 *  - FoilFilter      : 레어도별 카드 포일 (은박 / 무지개 홀로 / 금박 엠보싱 / 움직이는 프리즘), 빛 방향 반응
 *  - DissolveFilter  : 노이즈 기반 디졸브 + 빛나는 가장자리 (파괴 연출)
 *  - HoloScanFilter  : 위에서 아래로 스캔되며 나타나는 홀로그램 (소환 연출)
 *  - PillarFilter    : 소환 빛기둥 (입력 텍스처를 무시하고 절차적으로 생성)
 *  - ShockwaveFilter : 화면 왜곡 충격파 (공격 충돌)
 *  - BloomFilter     : 밝은 부분이 번지는 블룸 (이펙트 레이어)
 *
 * 공통: 필터 프레임 안에서의 정규화 좌표는 `vTextureCoord * uInputSize.xy / uOutputFrame.zw` 로 구한다.
 * 색은 premultiplied alpha 기준으로 다룬다.
 */
import { Filter, GlProgram, UniformGroup } from 'pixi.js';

const VERTEX = `in vec2 aPosition;
out vec2 vTextureCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

vec4 filterVertexPosition(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}

vec2 filterTextureCoord(void) {
  return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void) {
  gl_Position = filterVertexPosition();
  vTextureCoord = filterTextureCoord();
}
`;

/** 프래그먼트 공통 헤더: 노이즈, HSV 변환 */
const COMMON = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uInputClamp;

vec2 localUv() { return vTextureCoord * uInputSize.xy / uOutputFrame.zw; }

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return v;
}
vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
`;

function makeFilter(name: string, fragment: string, uniforms: Record<string, { value: unknown; type: string }>, opts: { padding?: number; clip?: boolean } = {}): Filter {
  return new Filter({
    glProgram: GlProgram.from({ vertex: VERTEX, fragment: COMMON + fragment, name, preferredFragmentPrecision: 'highp' }),
    resources: { fx: new UniformGroup(uniforms as never) },
    resolution: 'inherit',
    padding: opts.padding ?? 0,
    clipToViewport: opts.clip ?? false,
  });
}

type Uniforms = Record<string, unknown>;
function uni(f: Filter): Uniforms {
  return (f.resources as { fx: { uniforms: Uniforms } }).fx.uniforms;
}

// ───────────────────────── 포일 ─────────────────────────

export type FoilMode = 0 | 1 | 2 | 3 | 4; // 0 없음, 1 은박(레어), 2 무지개 홀로(슈퍼), 3 금박 엠보싱(울트라), 4 프리즘(시크릿)

const FOIL_FRAG = `
uniform float uTime;
uniform vec2 uLight;
uniform float uMode;
uniform float uStrength;

void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  if (c.a <= 0.001) { finalColor = c; return; }
  vec2 uv = localUv();
  vec3 rgb = c.rgb / c.a;
  float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
  // 빛 방향에 따라 움직이는 대각선 광택 띠
  float diag = uv.x * 0.8 + uv.y * 0.6;
  float pos = 0.5 + uLight.x * 0.45 + uLight.y * 0.25;
  float band = exp(-pow((diag - pos) * 5.0, 2.0));
  float band2 = exp(-pow((diag - pos - 0.32) * 9.0, 2.0)) * 0.5;
  vec3 add = vec3(0.0);
  int mode = int(uMode + 0.5);
  if (mode == 1) {
    // 은박: 차가운 백색 광택 + 미세한 브러시 결
    float brush = vnoise(vec2(uv.y * 220.0, uv.x * 6.0)) * 0.25;
    add = vec3(0.85, 0.92, 1.0) * (band * 0.55 + band2 * 0.4 + brush * band);
  } else if (mode == 2) {
    // 무지개 홀로: 각도에 따라 색이 돌아가는 회절 패턴
    float hue = fract(diag * 1.6 + uLight.x * 0.6 - uLight.y * 0.3 + uTime * 0.03);
    vec3 rb = hsv2rgb(vec3(hue, 0.65, 1.0));
    float grain = 0.6 + 0.4 * vnoise(uv * vec2(90.0, 120.0));
    add = rb * (0.18 + band * 0.55) * grain;
  } else if (mode == 3) {
    // 금박 엠보싱: 밝기 경사로 노멀을 추정해 빛 방향과 내적
    vec2 px = uInputSize.zw * 1.5;
    float l1 = dot(texture(uTexture, clamp(vTextureCoord + vec2(px.x, 0.0), uInputClamp.xy, uInputClamp.zw)).rgb, vec3(0.333));
    float l2 = dot(texture(uTexture, clamp(vTextureCoord - vec2(px.x, 0.0), uInputClamp.xy, uInputClamp.zw)).rgb, vec3(0.333));
    float l3 = dot(texture(uTexture, clamp(vTextureCoord + vec2(0.0, px.y), uInputClamp.xy, uInputClamp.zw)).rgb, vec3(0.333));
    float l4 = dot(texture(uTexture, clamp(vTextureCoord - vec2(0.0, px.y), uInputClamp.xy, uInputClamp.zw)).rgb, vec3(0.333));
    vec3 n = normalize(vec3((l2 - l1) * 3.0, (l4 - l3) * 3.0, 0.35));
    vec3 L = normalize(vec3(uLight.x, uLight.y, 0.8));
    float emb = clamp(dot(n, L), 0.0, 1.0);
    vec3 gold = vec3(1.0, 0.78, 0.32);
    rgb = mix(rgb, rgb * vec3(1.06, 0.98, 0.8), 0.35);
    add = gold * (pow(emb, 6.0) * 0.6 + band * 0.45 + band2 * 0.3);
  } else if (mode == 4) {
    // 시크릿 프리즘: 시간에 따라 흐르는 프리즘 띠 + 반짝이
    float t = uTime * 0.25;
    float wave = sin(uv.x * 9.0 + uv.y * 5.0 + t * 6.0 + uLight.x * 3.0) * 0.5 + 0.5;
    float hue = fract(uv.y * 0.9 - uv.x * 0.4 + t + wave * 0.25);
    vec3 rb = hsv2rgb(vec3(hue, 0.8, 1.0));
    vec2 cell = floor(uv * vec2(46.0, 64.0));
    float sp = step(0.985, hash(cell + floor(uTime * 4.0)));
    add = rb * (0.28 + band * 0.5 + wave * 0.12) + vec3(sp) * 0.9;
  }
  // 어두운 텍스트 영역은 덜 반짝이게 (가독성)
  float mask = smoothstep(0.08, 0.45, lum) * 0.75 + 0.25;
  rgb += add * uStrength * mask;
  finalColor = vec4(rgb * c.a, c.a);
}
`;

export class FoilFilter {
  readonly filter: Filter;
  constructor(mode: FoilMode) {
    this.filter = makeFilter('foil', FOIL_FRAG, {
      uTime: { value: 0, type: 'f32' },
      uLight: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uMode: { value: mode, type: 'f32' },
      uStrength: { value: 0.75, type: 'f32' },
    });
  }
  set time(v: number) {
    uni(this.filter).uTime = v;
  }
  setLight(x: number, y: number): void {
    const l = uni(this.filter).uLight as Float32Array;
    l[0] = x;
    l[1] = y;
  }
  set strength(v: number) {
    uni(this.filter).uStrength = v;
  }
}

// ───────────────────────── 디졸브 ─────────────────────────

const DISSOLVE_FRAG = `
uniform float uProgress;
uniform vec3 uEdge;
uniform float uSeed;

void main() {
  vec2 uv = localUv();
  // 위쪽부터 데이터 조각이 되어 흩어지는 느낌: 노이즈 + 세로 기울기
  float n = fbm(uv * vec2(7.0, 10.0) + uSeed) * 0.75 + (1.0 - uv.y) * 0.25;
  float blocks = hash(floor(uv * vec2(24.0, 34.0)) + uSeed) * 0.18;
  n = n * 0.85 + blocks;
  float p = uProgress * 1.25 - 0.1;
  vec4 c = texture(uTexture, vTextureCoord);
  if (n < p) { finalColor = vec4(0.0); return; }
  float edge = 1.0 - smoothstep(0.0, 0.07, n - p);
  vec3 rgb = c.rgb + uEdge * edge * 1.6 * c.a;
  finalColor = vec4(rgb, c.a);
}
`;

export class DissolveFilter {
  readonly filter: Filter;
  constructor(edge: number) {
    this.filter = makeFilter('dissolve', DISSOLVE_FRAG, {
      uProgress: { value: 0, type: 'f32' },
      uEdge: { value: hexToVec3(edge), type: 'vec3<f32>' },
      uSeed: { value: Math.random() * 50, type: 'f32' },
    });
  }
  get progress(): number {
    return uni(this.filter).uProgress as number;
  }
  set progress(v: number) {
    uni(this.filter).uProgress = v;
  }
}

// ───────────────────────── 각인 (문양 새김) ─────────────────────────

const ENGRAVE_FRAG = `
uniform float uProgress;
uniform vec3 uColor;
uniform float uTime;
uniform float uSeed;

void main() {
  vec2 uv = localUv();
  vec4 c = texture(uTexture, vTextureCoord);
  // 중심에서 바깥으로, 잉크가 번지듯 불규칙하게 타 들어가며 새겨진다
  float r = length(uv - 0.5) * 1.35;
  float n = fbm(uv * 6.0 + uSeed) * 0.4 + r * 0.6;
  float p = uProgress * 1.35;
  if (n > p) {
    float a = c.a * 0.07;
    finalColor = vec4(uColor * a, a);
    return;
  }
  float edge = 1.0 - smoothstep(0.0, 0.14, p - n);
  float pulse = 0.82 + 0.18 * sin(uTime * 3.0 + uv.y * 9.0 + uSeed);
  vec3 rgb = c.rgb * pulse + uColor * edge * 2.4 * c.a + vec3(1.0) * edge * edge * 0.8 * c.a;
  finalColor = vec4(rgb, c.a);
}
`;

/** 각인 문양이 빛나며 타 들어가는 셰이더. progress 0 → 1 로 새겨진다. */
export class EngraveFilter {
  readonly filter: Filter;
  constructor(color: number) {
    this.filter = makeFilter('engrave', ENGRAVE_FRAG, {
      uProgress: { value: 0, type: 'f32' },
      uColor: { value: hexToVec3(color), type: 'vec3<f32>' },
      uTime: { value: 0, type: 'f32' },
      uSeed: { value: Math.random() * 40, type: 'f32' },
    });
  }
  get progress(): number {
    return uni(this.filter).uProgress as number;
  }
  set progress(v: number) {
    uni(this.filter).uProgress = v;
  }
  set time(v: number) {
    uni(this.filter).uTime = v;
  }
}

// ───────────────────────── 홀로그램 스캔 ─────────────────────────

const HOLOSCAN_FRAG = `
uniform float uProgress;
uniform vec3 uColor;
uniform float uTime;

void main() {
  vec2 uv = localUv();
  vec4 c = texture(uTexture, vTextureCoord);
  float line = uProgress * 1.1 - 0.05;
  float d = uv.y - line;
  if (d > 0.0) {
    // 아직 스캔되지 않은 영역: 희미한 와이어 격자만
    float grid = step(0.94, fract(uv.x * 14.0)) + step(0.94, fract(uv.y * 20.0));
    float a = c.a * min(grid, 1.0) * 0.18 * (1.0 - smoothstep(0.0, 0.35, d));
    finalColor = vec4(uColor * a, a);
    return;
  }
  float scan = 0.85 + 0.15 * sin(uv.y * 380.0 + uTime * 20.0);
  float settle = smoothstep(0.0, 0.5, -d);
  vec3 holo = mix(uColor * dot(c.rgb, vec3(0.5)) * 2.0, c.rgb, settle);
  float glow = exp(-pow(d * 40.0, 2.0));
  vec3 rgb = holo * scan + uColor * glow * 1.4 * c.a;
  float a = c.a * mix(0.75, 1.0, settle);
  finalColor = vec4(rgb * (a / max(c.a, 0.001)), a);
}
`;

export class HoloScanFilter {
  readonly filter: Filter;
  constructor(color: number) {
    this.filter = makeFilter('holoscan', HOLOSCAN_FRAG, {
      uProgress: { value: 0, type: 'f32' },
      uColor: { value: hexToVec3(color), type: 'vec3<f32>' },
      uTime: { value: 0, type: 'f32' },
    });
  }
  get progress(): number {
    return uni(this.filter).uProgress as number;
  }
  set progress(v: number) {
    uni(this.filter).uProgress = v;
  }
  set time(v: number) {
    uni(this.filter).uTime = v;
  }
}

// ───────────────────────── 소환 빛기둥 ─────────────────────────

const PILLAR_FRAG = `
uniform float uTime;
uniform float uIntensity;
uniform vec3 uColor;
uniform float uWidth;

void main() {
  vec2 uv = localUv();
  float x = (uv.x - 0.5) / uWidth;
  float core = exp(-x * x * 18.0);
  float halo = exp(-x * x * 2.2) * 0.45;
  // 위로 흐르는 에너지 줄기
  float flow = fbm(vec2(uv.x * 6.0, uv.y * 3.0 + uTime * 2.6)) ;
  float streak = smoothstep(0.45, 0.9, flow) * exp(-x * x * 5.0);
  // 위/아래 끝 페이드 (바닥이 가장 밝다)
  float vfade = smoothstep(0.0, 0.25, uv.y) * (0.55 + 0.45 * uv.y);
  float a = (core * 0.8 + halo + streak * 0.6) * vfade * uIntensity;
  vec3 col = mix(uColor, vec3(1.0), clamp(core * 0.55, 0.0, 1.0));
  a = clamp(a, 0.0, 1.0);
  finalColor = vec4(col * a, a);
}
`;

export class PillarFilter {
  readonly filter: Filter;
  constructor(color: number) {
    this.filter = makeFilter('pillar', PILLAR_FRAG, {
      uTime: { value: 0, type: 'f32' },
      uIntensity: { value: 0, type: 'f32' },
      uColor: { value: hexToVec3(color), type: 'vec3<f32>' },
      uWidth: { value: 0.35, type: 'f32' },
    });
  }
  get intensity(): number {
    return uni(this.filter).uIntensity as number;
  }
  set intensity(v: number) {
    uni(this.filter).uIntensity = v;
  }
  get width(): number {
    return uni(this.filter).uWidth as number;
  }
  set width(v: number) {
    uni(this.filter).uWidth = v;
  }
  set time(v: number) {
    uni(this.filter).uTime = v;
  }
}

// ───────────────────────── 충격파 ─────────────────────────

const SHOCK_FRAG = `
uniform vec2 uCenter;
uniform float uRadius;
uniform float uAmplitude;
uniform float uWidth;
uniform float uAspect;

void main() {
  vec2 uv = localUv();
  vec2 d = uv - uCenter;
  d.x *= uAspect;
  float dist = length(d);
  float diff = dist - uRadius;
  vec2 coord = vTextureCoord;
  float ring = 0.0;
  if (abs(diff) < uWidth) {
    float k = 1.0 - abs(diff) / uWidth;
    float w = sin(k * 3.14159) * uAmplitude * sign(diff);
    vec2 dir = normalize(d + 1e-5);
    dir.x /= uAspect;
    coord += dir * w * (uOutputFrame.zw * uInputSize.zw);
    ring = k * k;
  }
  coord = clamp(coord, uInputClamp.xy, uInputClamp.zw);
  vec4 c = texture(uTexture, coord);
  c.rgb += vec3(0.6, 0.85, 1.0) * ring * uAmplitude * 2.5 * c.a;
  finalColor = c;
}
`;

export class ShockwaveFilter {
  readonly filter: Filter;
  constructor() {
    this.filter = makeFilter(
      'shockwave',
      SHOCK_FRAG,
      {
        uCenter: { value: new Float32Array([0.5, 0.5]), type: 'vec2<f32>' },
        uRadius: { value: 0, type: 'f32' },
        uAmplitude: { value: 0.03, type: 'f32' },
        uWidth: { value: 0.08, type: 'f32' },
        uAspect: { value: 16 / 9, type: 'f32' },
      },
      { clip: true },
    );
  }
  setCenter(x: number, y: number): void {
    const c = uni(this.filter).uCenter as Float32Array;
    c[0] = x;
    c[1] = y;
  }
  get radius(): number {
    return uni(this.filter).uRadius as number;
  }
  set radius(v: number) {
    uni(this.filter).uRadius = v;
  }
  get amplitude(): number {
    return uni(this.filter).uAmplitude as number;
  }
  set amplitude(v: number) {
    uni(this.filter).uAmplitude = v;
  }
  set aspect(v: number) {
    uni(this.filter).uAspect = v;
  }
}

// ───────────────────────── 블룸 ─────────────────────────

const BLOOM_FRAG = `
uniform float uStrength;
uniform float uThreshold;
uniform float uRadius;

vec3 bright(vec2 coord) {
  vec4 s = texture(uTexture, clamp(coord, uInputClamp.xy, uInputClamp.zw));
  float l = max(max(s.r, s.g), s.b);
  return s.rgb * smoothstep(uThreshold, uThreshold + 0.25, l);
}

void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  vec2 px = uInputSize.zw * uRadius;
  vec3 sum = vec3(0.0);
  float wsum = 0.0;
  // 두 개의 링(8방향 x 2) + 중심: 단일 패스 근사 블러
  for (int ring = 1; ring <= 3; ring++) {
    float r = float(ring);
    float w = 1.0 / (r * 1.3);
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398 + r * 0.39;
      sum += bright(vTextureCoord + vec2(cos(a), sin(a)) * px * r) * w;
      wsum += w;
    }
  }
  vec3 glow = sum / wsum * uStrength;
  float ga = clamp(max(max(glow.r, glow.g), glow.b), 0.0, 1.0);
  finalColor = vec4(c.rgb + glow, max(c.a, ga));
}
`;

export class BloomFilter {
  readonly filter: Filter;
  constructor(strength = 1.4, threshold = 0.45, radius = 4) {
    this.filter = makeFilter(
      'bloom',
      BLOOM_FRAG,
      {
        uStrength: { value: strength, type: 'f32' },
        uThreshold: { value: threshold, type: 'f32' },
        uRadius: { value: radius, type: 'f32' },
      },
      { padding: 24, clip: true },
    );
  }
  set strength(v: number) {
    uni(this.filter).uStrength = v;
  }
}

// ───────────────────────── 유틸 ─────────────────────────

export function hexToVec3(hex: number): Float32Array {
  return new Float32Array([((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]);
}

export function foilModeForRarity(rarity: string): FoilMode {
  switch (rarity) {
    case 'rare':
      return 1;
    case 'super':
      return 2;
    case 'ultra':
      return 3;
    case 'secret':
      return 4;
    default:
      return 0;
  }
}
