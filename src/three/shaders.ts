// ============================================================
// 自定义光照 GLSL:不使用 three.js 内置光源
// 与 src/core/photometry.ts 使用同一数学结构(分段灯带 / 束角射灯 / 舷窗天光)
// 颜色全程 linear-sRGB,渲染器输出阶段做 sRGB 转换
// ============================================================

export const MAX_LIGHTS = 256;
export const MAX_WINDOWS = 64;

export const LIGHT_GLSL = /* glsl */ `
#define MAX_LIGHTS ${MAX_LIGHTS}
#define MAX_WINDOWS ${MAX_WINDOWS}
#define PI 3.14159265359

uniform int uLightCount;
uniform vec3 uLightStart[MAX_LIGHTS];
uniform vec3 uLightDelta[MAX_LIGHTS];
uniform int  uLightSegments[MAX_LIGHTS];
uniform int  uLightKind[MAX_LIGHTS];   // 0 漫射灯带 1 定向射灯
uniform float uLightLevel[MAX_LIGHTS];
uniform vec3 uLightColor[MAX_LIGHTS];   // linear
uniform float uLightFlux[MAX_LIGHTS];
uniform vec3 uLightAim[MAX_LIGHTS];
uniform float uLightSharp[MAX_LIGHTS];
uniform float uLightCosHalf[MAX_LIGHTS];
uniform vec3 uSkyHorizonLinear;

uniform int uWindowCount;
uniform float uWindowZ[MAX_WINDOWS];
uniform float uWindowX;
uniform float uWindowY;
uniform float uSkyIntensity;

// 漫射分段灯带:每段按 Lambertian 点光源求和
vec3 stripContribution(int idx, vec3 P, vec3 N) {
  float level = uLightLevel[idx];
  if (level <= 0.0001) return vec3(0.0);
  int n = max(uLightSegments[idx], 1);
  float phiSeg = uLightFlux[idx] * level / float(n);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 32; i++) {
    if (i >= n) break;
    float tt = (float(i) + 0.5) / float(n);
    vec3 c = uLightStart[idx] + uLightDelta[idx] * tt;
    vec3 toLight = c - P;
    float d = max(length(toLight), 0.08);
    vec3 dir = toLight / d;
    float cosTheta = max(dot(N, dir), 0.0);
    if (cosTheta <= 0.0) continue;
    acc += (phiSeg / PI) * (cosTheta / (d * d)) * uLightColor[idx];
  }
  return acc;
}

// 阅读灯/射灯:束角内 cos^n 衰减(与 photometry.ts spotIlluminance 同构)
vec3 spotContribution(int idx, vec3 P, vec3 N) {
  float level = uLightLevel[idx];
  if (level <= 0.0001) return vec3(0.0);
  vec3 c = uLightStart[idx];
  vec3 toSurface = P - c;            // 灯 -> 被测点(光传播方向)
  float d = max(length(toSurface), 0.08);
  vec3 beamDir = toSurface / d;
  float cosAngle = clamp(dot(beamDir, normalize(uLightAim[idx])), 0.0, 1.0);
  if (cosAngle < uLightCosHalf[idx] * 0.5) return vec3(0.0);
  float beam = pow(cosAngle, uLightSharp[idx]);
  vec3 incoming = -beamDir;          // 入射方向(点 -> 灯)
  float cosTheta = max(dot(N, incoming), 0.0);
  float omega = 2.0 * PI * (1.0 - uLightCosHalf[idx]);
  float i0 = uLightFlux[idx] * level / max(omega, 0.0001);
  return (i0 * beam * cosTheta / (d * d)) * uLightColor[idx];
}

// 舷窗天光:窗位高斯权重(与 photometry.ts 同结构)
vec3 skyContribution(vec3 P, vec3 N, vec3 skyHorizon) {
  if (uSkyIntensity <= 0.001 || uWindowCount == 0) return vec3(0.0);
  float sigma = 1.3;
  float w = 0.0;
  for (int i = 0; i < MAX_WINDOWS; i++) {
    if (i >= uWindowCount) break;
    for (int side = 0; side < 2; side++) {
      float sx = (side == 0 ? -uWindowX : uWindowX);
      float dx = P.x - sx;
      float dy = P.y - uWindowY;
      float dz = P.z - uWindowZ[i];
      float d2 = dx * dx + dy * dy + dz * dz;
      w += exp(-d2 / (2.0 * sigma * sigma));
    }
  }
  float lux = 250.0 * uSkyIntensity * min(1.0, w * 0.5);
  // 天光从侧方进入,朝上和朝侧表面接收更强
  float facing = 0.55 + 0.45 * clamp(1.0 - abs(N.y), 0.0, 1.0);
  return lux * facing * skyHorizon;
}

vec3 evaluateLighting(vec3 P, vec3 N, vec3 albedo) {
  // 各 contribution 返回值即照度 E(lux,带颜色);Lambert 漫反射出射度 = albedo * E / PI
  vec3 irradiance = vec3(0.0);
  for (int i = 0; i < MAX_LIGHTS; i++) {
    if (i >= uLightCount) break;
    if (uLightKind[i] == 1) {
      irradiance += spotContribution(i, P, N);
    } else {
      irradiance += stripContribution(i, P, N);
    }
  }
  irradiance += skyContribution(P, N, uSkyHorizonLinear);
  // 微弱环境底光,避免纯黑;同样随天空色相变化
  vec3 ambient = (1.5 + 3.0 * uSkyIntensity) * uSkyHorizonLinear;
  vec3 linear = albedo * (irradiance + ambient) / PI;
  // 曝光归一 + Reinhard 压高光,保持渐变连续(无硬拐点)
  linear *= 0.012;
  return linear / (1.0 + linear);
}
`;

export const VERT_GLSL = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormalW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const FRAG_GLSL = /* glsl */ `
precision highp float;
varying vec3 vWorldPos;
varying vec3 vNormalW;
uniform vec3 uAlbedo;
${LIGHT_GLSL}
void main() {
  vec3 N = normalize(vNormalW);
  vec3 color = evaluateLighting(vWorldPos, N, uAlbedo);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

export const SKY_VERT = /* glsl */ `
varying vec3 vLocal;
void main() {
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** 舷窗发光面:天顶/地平线/地面三段渐变 + 太阳暖斑 */
export const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec3 vLocal;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uSunElev;
void main() {
  float h = clamp(vLocal.y * 1.6 + 0.15, 0.0, 1.0);
  vec3 col = mix(uHorizon, uTop, smoothstep(0.25, 0.95, h));
  col = mix(uGround, col, smoothstep(0.0, 0.35, h));
  float sun = pow(max(0.0, sin((h - 0.1) * 3.14159)), 3.0) * uSunIntensity;
  col += uSunColor * sun * 0.6 * smoothstep(0.05, 0.4, h) * (1.0 - smoothstep(0.7, 1.0, h));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

/** 灯带自身发光材质 */
export const EMITTER_VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const EMITTER_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uEmissive;
uniform float uIntensity;
void main() {
  vec3 col = uEmissive * (0.25 + uIntensity * 1.6);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;
