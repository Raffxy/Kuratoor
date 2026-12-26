import {
  HSL_CHANNELS,
  type EditRecipe,
  type LiveHistogramData,
  type LutData,
} from "../types/develop";

const HIST_FBO_W = 256;
const HIST_FBO_H = 170;
const HIST_BINS = 128;

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 a_pos;
out vec2 v_uv;

void main() {
  // Top-left (0, 0) to bottom-right (1, 1) matching HTML image & Rust coordinates
  v_uv = vec2((a_pos.x + 1.0) * 0.5, (1.0 - a_pos.y) * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_imageTex;
uniform sampler3D u_lutTex;
uniform float u_lutSize;
uniform float u_lutIntensity;

uniform vec2 u_imageSize;
uniform vec2 u_outputSize;
uniform int u_rotate90;
uniform int u_flipH;
uniform int u_flipV;
uniform float u_straightenRad;
uniform vec4 u_crop;
uniform vec4 u_cropActual;
uniform int u_cropMode;

uniform float u_exposure;
uniform float u_contrast;
uniform float u_highlights;
uniform float u_shadows;
uniform float u_whites;
uniform float u_blacks;
uniform float u_temperature;
uniform float u_tint;
uniform float u_vibrance;
uniform float u_saturation;

uniform int u_hasHsl;
uniform vec3 u_hsl[8];

uniform float u_vignette;
uniform float u_sharpen;
uniform float u_grain;

uniform int u_splitCompare;
uniform float u_splitX;
uniform int u_showOriginal;

const float HSL_CENTERS[8] = float[8](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 280.0, 320.0);

vec3 rgbToHsl(vec3 c) {
  float maxC = max(c.r, max(c.g, c.b));
  float minC = min(c.r, min(c.g, c.b));
  float l = (maxC + minC) * 0.5;
  float d = maxC - minC;
  if (d <= 1e-6) {
    return vec3(0.0, 0.0, l);
  }
  float s = l > 0.5
    ? d / max(2.0 - maxC - minC, 1e-6)
    : d / max(maxC + minC, 1e-6);

  float h;
  if (abs(maxC - c.r) < 1e-6) {
    h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
  } else if (abs(maxC - c.g) < 1e-6) {
    h = (c.b - c.r) / d + 2.0;
  } else {
    h = (c.r - c.g) / d + 4.0;
  }
  h *= 60.0;
  if (h < 0.0) h += 360.0;
  return vec3(h, clamp(s, 0.0, 1.0), clamp(l, 0.0, 1.0));
}

float hueToRgb(float p, float q, float tIn) {
  float t = tIn;
  if (t < 0.0) t += 1.0;
  if (t > 1.0) t -= 1.0;
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hslToRgb(vec3 hsl) {
  float h = hsl.x;
  float s = hsl.y;
  float l = hsl.z;
  if (s <= 1e-6) {
    return vec3(l);
  }
  float q = l < 0.5 ? l * (1.0 + s) : (l + s - l * s);
  float p = 2.0 * l - q;
  float hk = mod(h, 360.0) / 360.0;
  return clamp(
    vec3(
      hueToRgb(p, q, hk + 1.0 / 3.0),
      hueToRgb(p, q, hk),
      hueToRgb(p, q, hk - 1.0 / 3.0)
    ),
    0.0,
    1.0
  );
}

float angularSpanCw(float fromDeg, float toDeg) {
  float d = toDeg - fromDeg;
  if (d <= 0.0) d += 360.0;
  return d;
}

float signedAngleDiff(float centerDeg, float hueDeg) {
  float d = hueDeg - centerDeg;
  if (d > 180.0) d -= 360.0;
  if (d < -180.0) d += 360.0;
  return d;
}

vec2 mapToSourceTexCoord(vec2 viewUv) {
  vec2 sUv = u_cropMode == 1 ? viewUv : (u_crop.xy + viewUv * u_crop.zw);

  bool swapped = (u_rotate90 == 90 || u_rotate90 == 270);
  float bw = swapped ? u_imageSize.y : u_imageSize.x;
  float bh = swapped ? u_imageSize.x : u_imageSize.y;

  float absT = abs(u_straightenRad);
  float aspectMax = max(bw / max(bh, 1.0), bh / max(bw, 1.0));
  float autoZoom = cos(absT) + sin(absT) * aspectMax;

  float px = (sUv.x - 0.5) * bw / autoZoom;
  float py = (sUv.y - 0.5) * bh / autoZoom;

  float cosInv = cos(-u_straightenRad);
  float sinInv = sin(-u_straightenRad);
  float rx = px * cosInv - py * sinInv;
  float ry = px * sinInv + py * cosInv;

  float u = rx / max(bw, 1.0) + 0.5;
  float v = ry / max(bh, 1.0) + 0.5;

  if (u_flipV == 1) v = 1.0 - v;
  if (u_flipH == 1) u = 1.0 - u;

  vec2 origUv;
  if (u_rotate90 == 90) {
    origUv = vec2(v, 1.0 - u);
  } else if (u_rotate90 == 180) {
    origUv = vec2(1.0 - u, 1.0 - v);
  } else if (u_rotate90 == 270) {
    origUv = vec2(1.0 - v, u);
  } else {
    origUv = vec2(u, v);
  }
  return clamp(origUv, 0.0, 1.0);
}

void main() {
  vec2 origUv = mapToSourceTexCoord(v_uv);
  vec3 origRgb = texture(u_imageTex, origUv).rgb;

  bool isBeforeSide = (u_showOriginal == 1) || (u_splitCompare == 1 && v_uv.x < u_splitX);
  if (isBeforeSide) {
    outColor = vec4(origRgb, 1.0);
    return;
  }

  vec3 rgb = origRgb;

  // 1. White Balance
  float temp = clamp(u_temperature / 100.0, -1.0, 1.0);
  float tint = clamp(u_tint / 100.0, -1.0, 1.0);
  rgb.r *= (1.0 + temp * 0.22) * (1.0 + tint * 0.04);
  rgb.g *= (1.0 - tint * 0.16);
  rgb.b *= (1.0 - temp * 0.22) * (1.0 + tint * 0.04);
  rgb = max(rgb, vec3(0.0));

  // 2. Exposure
  rgb *= pow(2.0, clamp(u_exposure, -3.0, 3.0));

  // 3. Tone Regions
  if (
    abs(u_highlights) > 0.01 ||
    abs(u_shadows) > 0.01 ||
    abs(u_whites) > 0.01 ||
    abs(u_blacks) > 0.01
  ) {
    float luma = clamp(dot(rgb, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
    float shadowW = (1.0 - smoothstep(0.0, 0.55, luma)) * smoothstep(0.0, 0.12, luma + 0.04);
    float highlightW = smoothstep(0.40, 0.95, luma);
    float blackW = 1.0 - smoothstep(0.0, 0.28, luma);
    float whiteW = smoothstep(0.72, 1.0, luma);

    float delta =
      (u_shadows / 100.0) * 0.32 * shadowW +
      (u_highlights / 100.0) * 0.32 * highlightW +
      (u_blacks / 100.0) * 0.22 * blackW +
      (u_whites / 100.0) * 0.25 * whiteW;

    float denomL = max(luma, 0.05);
    vec3 ratioScale = vec3(0.45) + 0.55 * (rgb / denomL);
    rgb = clamp(rgb + delta * ratioScale, 0.0, 1.0);
  } else {
    rgb = clamp(rgb, 0.0, 1.0);
  }

  // 4. Contrast around 0.5
  float c = clamp(u_contrast / 100.0, -1.0, 1.0);
  float cFactor = c >= 0.0 ? (1.0 + c * 1.1) : (1.0 + c * 0.55);
  rgb = clamp((rgb - 0.5) * cFactor + 0.5, 0.0, 1.0);

  // 5. Vibrance & Saturation
  float vib = clamp(u_vibrance / 100.0, -1.0, 1.0);
  float sat = clamp(u_saturation / 100.0, -1.0, 1.0);
  if (abs(vib) > 0.001 || abs(sat) > 0.001) {
    float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    float maxC = max(rgb.r, max(rgb.g, rgb.b));
    float minC = min(rgb.r, min(rgb.g, rgb.b));
    float chroma = maxC - minC;
    float vibW = 1.0 - clamp(chroma * 1.25, 0.0, 1.0);
    float satFactor = max(0.0, (1.0 + sat) * (1.0 + vib * vibW));
    rgb = clamp(mix(vec3(lum), rgb, satFactor), 0.0, 1.0);
  }

  // 6. HSL Color Mixer (8 bands)
  if (u_hasHsl == 1) {
    vec3 hsl = rgbToHsl(rgb);
    if (hsl.y > 0.001) {
      float sOrig = hsl.y;
      float hueShift = 0.0;
      float satDelta = 0.0;
      float lumDelta = 0.0;

      for (int i = 0; i < 8; i++) {
        float center = HSL_CENTERS[i];
        float prevC = HSL_CENTERS[(i + 7) % 8];
        float nextC = HSL_CENTERS[(i + 1) % 8];
        float diff = signedAngleDiff(center, hsl.x);
        float t;
        if (diff < 0.0) {
          t = clamp(1.0 + diff / angularSpanCw(prevC, center), 0.0, 1.0);
        } else {
          t = clamp(1.0 - diff / angularSpanCw(center, nextC), 0.0, 1.0);
        }
        if (t > 0.0) {
          float w = t * t * (3.0 - 2.0 * t);
          hueShift += w * (u_hsl[i].x / 100.0) * 30.0;
          satDelta += w * (u_hsl[i].y / 100.0);
          lumDelta += w * (u_hsl[i].z / 100.0);
        }
      }

      hsl.x = mod(hsl.x + hueShift + 360.0, 360.0);
      hsl.y = clamp(hsl.y * (1.0 + satDelta), 0.0, 1.0);
      hsl.z = clamp(hsl.z + lumDelta * 0.35 * sOrig, 0.0, 1.0);
      rgb = hslToRgb(hsl);
    }
  }

  // 7. 3D LUT (.cube)
  if (u_lutIntensity > 0.001 && u_lutSize >= 2.0) {
    vec3 lutCoord = rgb * ((u_lutSize - 1.0) / u_lutSize) + (0.5 / u_lutSize);
    vec3 lutRgb = texture(u_lutTex, lutCoord).rgb;
    rgb = clamp(mix(rgb, lutRgb, clamp(u_lutIntensity, 0.0, 1.0)), 0.0, 1.0);
  }

  // 8. Post-Crop Vignette
  float vigAmount = clamp(u_vignette / 100.0, -1.0, 1.0);
  if (abs(vigAmount) > 0.001) {
    vec2 cropUv = u_cropMode == 1
      ? clamp((v_uv - u_cropActual.xy) / max(u_cropActual.zw, vec2(0.01)), 0.0, 1.0)
      : v_uv;
    vec2 dv = cropUv - vec2(0.5);
    float d2 = dot(dv, dv) * 2.0;
    float vigMask = smoothstep(0.15, 1.05, d2);
    rgb = clamp(rgb * (1.0 + vigAmount * 0.65 * vigMask), 0.0, 1.0);
  }

  // 9. Sharpen (3x3 Unsharp Mask)
  float sharpenAmt = clamp(u_sharpen / 100.0, 0.0, 1.0) * 1.4;
  if (sharpenAmt > 0.001) {
    vec2 texel = 1.0 / max(u_imageSize, vec2(1.0));
    float lC = dot(origRgb, vec3(0.2126, 0.7152, 0.0722));
    float lN = dot(texture(u_imageTex, clamp(origUv - vec2(0.0, texel.y), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722));
    float lS = dot(texture(u_imageTex, clamp(origUv + vec2(0.0, texel.y), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722));
    float lW = dot(texture(u_imageTex, clamp(origUv - vec2(texel.x, 0.0), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722));
    float lE = dot(texture(u_imageTex, clamp(origUv + vec2(texel.x, 0.0), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722));
    float lap = (4.0 * lC - lN - lS - lW - lE) * pow(2.0, clamp(u_exposure, -1.5, 1.5));
    rgb = clamp(rgb + vec3(lap * sharpenAmt * 0.25), 0.0, 1.0);
  }

  // 10. Film Grain
  float grainAmt = clamp(u_grain / 100.0, 0.0, 1.0) * 0.16;
  if (grainAmt > 0.0005) {
    vec2 pxCoord = floor(v_uv * u_outputSize);
    float noise = fract(sin(dot(pxCoord, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    float midW = 1.0 - 0.5 * abs(2.0 * luma - 1.0);
    rgb = clamp(rgb + vec3(noise * grainAmt * midW), 0.0, 1.0);
  }

  outColor = vec4(rgb, 1.0);
}
`;

export interface RenderParams {
  recipe: EditRecipe;
  cropMode: boolean;
  splitCompare: boolean;
  splitPosition: number;
  showOriginal: boolean;
}

export class DevelopWebGLEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private program!: WebGLProgram;
  private vao!: WebGLVertexArrayObject;
  private vbo!: WebGLBuffer;
  private imageTex!: WebGLTexture;
  private lutTex!: WebGLTexture;
  private histFbo!: WebGLFramebuffer;
  private histTex!: WebGLTexture;
  private histReadBuffer: Uint8Array;
  private supportsFloatLinear = false;

  private imageWidth = 1;
  private imageHeight = 1;
  private hasImage = false;
  private activeLutPath: string | null = null;
  private activeLutSize = 2;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private contextLost = false;
  private disposed = false;

  private cachedImage: HTMLImageElement | null = null;
  private cachedLut: { path: string; data: LutData } | null = null;
  private onContextRestoredCallback?: () => void;
  private handleContextLostBound: (event: Event) => void;
  private handleContextRestoredBound: () => void;

  constructor(canvas: HTMLCanvasElement, onContextRestored?: () => void) {
    this.canvas = canvas;
    this.onContextRestoredCallback = onContextRestored;

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      throw new Error("WebGL2 tidak tersedia pada perangkat ini.");
    }
    this.gl = gl;
    this.histReadBuffer = new Uint8Array(HIST_FBO_W * HIST_FBO_H * 4);

    this.initGpuResources();

    this.handleContextLostBound = (event: Event) => {
      event.preventDefault();
      this.contextLost = true;
      this.hasImage = false;
      this.activeLutPath = null;
    };

    this.handleContextRestoredBound = () => {
      if (this.disposed) return;
      this.contextLost = false;
      try {
        this.initGpuResources();
        if (this.cachedImage) {
          this.setImage(this.cachedImage);
        }
        if (this.cachedLut) {
          this.uploadLutTexture(this.cachedLut.path, this.cachedLut.data);
        }
        this.onContextRestoredCallback?.();
      } catch {
        // Keep contextLost fallback safe if driver is mid-reset
      }
    };

    canvas.addEventListener("webglcontextlost", this.handleContextLostBound);
    canvas.addEventListener(
      "webglcontextrestored",
      this.handleContextRestoredBound,
    );
  }

  private initGpuResources(): void {
    const { gl } = this;
    this.supportsFloatLinear = Boolean(
      gl.getExtension("OES_texture_float_linear"),
    );

    const vs = this.compileShader(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    const program = gl.createProgram();
    if (!program) {
      throw new Error("Gagal menginisialisasi WebGLProgram.");
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Gagal me-link shader WebGL2: ${info}`);
    }
    this.program = program;

    // Cache uniform locations
    this.uniforms = {};
    const uniformNames = [
      "u_imageTex",
      "u_lutTex",
      "u_lutSize",
      "u_lutIntensity",
      "u_imageSize",
      "u_outputSize",
      "u_rotate90",
      "u_flipH",
      "u_flipV",
      "u_straightenRad",
      "u_crop",
      "u_cropActual",
      "u_cropMode",
      "u_exposure",
      "u_contrast",
      "u_highlights",
      "u_shadows",
      "u_whites",
      "u_blacks",
      "u_temperature",
      "u_tint",
      "u_vibrance",
      "u_saturation",
      "u_hasHsl",
      "u_hsl[0]",
      "u_vignette",
      "u_sharpen",
      "u_grain",
      "u_splitCompare",
      "u_splitX",
      "u_showOriginal",
    ];
    for (const name of uniformNames) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }

    // Fullscreen triangle-strip quad
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) {
      throw new Error("Gagal membuat buffer geometri WebGL2.");
    }
    this.vao = vao;
    this.vbo = vbo;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const posLoc = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // 2D image texture
    const imageTex = gl.createTexture();
    if (!imageTex) throw new Error("Gagal membuat tekstur gambar WebGL2.");
    this.imageTex = imageTex;
    gl.bindTexture(gl.TEXTURE_2D, imageTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    // 3D LUT texture (initialized with 2x2x2 identity cube)
    const lutTex = gl.createTexture();
    if (!lutTex) throw new Error("Gagal membuat tekstur 3D LUT WebGL2.");
    this.lutTex = lutTex;
    this.uploadIdentityCubeInternal();

    // Offscreen 256x170 FBO for ultra-fast live histogram readout
    const histFbo = gl.createFramebuffer();
    const histTex = gl.createTexture();
    if (!histFbo || !histTex) {
      throw new Error("Gagal membuat offscreen framebuffer histogram.");
    }
    this.histFbo = histFbo;
    this.histTex = histTex;

    gl.bindTexture(gl.TEXTURE_2D, histTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      HIST_FBO_W,
      HIST_FBO_H,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, histFbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      histTex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private compileShader(type: number, source: string): WebGLShader {
    const { gl } = this;
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Gagal mengalokasikan shader.");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compile error: ${log}`);
    }
    return shader;
  }

  public setImage(img: HTMLImageElement): void {
    if (this.disposed) return;
    this.cachedImage = img;
    const w = img.naturalWidth || img.width || 1;
    const h = img.naturalHeight || img.height || 1;
    this.imageWidth = w;
    this.imageHeight = h;

    if (this.contextLost || this.gl.isContextLost()) {
      return;
    }

    const { gl } = this;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    this.hasImage = true;
  }

  public getImageDimensions(): { width: number; height: number } {
    return { width: this.imageWidth, height: this.imageHeight };
  }

  public getCurrentLutPath(): string | null {
    return this.activeLutPath;
  }

  private uploadIdentityCubeInternal(): void {
    const identityValues: number[] = [];
    for (let b = 0; b < 2; b++) {
      for (let g = 0; g < 2; g++) {
        for (let r = 0; r < 2; r++) {
          identityValues.push(r, g, b);
        }
      }
    }
    this.uploadLutGpuInternal(null, { size: 2, values: identityValues });
  }

  public uploadIdentityLut(): void {
    if (this.disposed) return;
    this.cachedLut = null;
    if (this.contextLost || this.gl.isContextLost()) {
      this.activeLutPath = null;
      return;
    }
    this.uploadIdentityCubeInternal();
  }

  public uploadLutTexture(lutPath: string | null, data: LutData): void {
    if (this.disposed) return;
    this.cachedLut = lutPath ? { path: lutPath, data } : null;
    if (this.contextLost || this.gl.isContextLost()) {
      this.activeLutPath = lutPath;
      this.activeLutSize = data.size;
      return;
    }
    this.uploadLutGpuInternal(lutPath, data);
  }

  private uploadLutGpuInternal(lutPath: string | null, data: LutData): void {
    const { gl } = this;
    const n = data.size;
    const totalTexels = n * n * n;

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    if (this.supportsFloatLinear) {
      const rgbaFloat = new Float32Array(totalTexels * 4);
      for (let i = 0; i < totalTexels; i++) {
        rgbaFloat[i * 4] = data.values[i * 3] ?? 0;
        rgbaFloat[i * 4 + 1] = data.values[i * 3 + 1] ?? 0;
        rgbaFloat[i * 4 + 2] = data.values[i * 3 + 2] ?? 0;
        rgbaFloat[i * 4 + 3] = 1.0;
      }
      gl.texImage3D(
        gl.TEXTURE_3D,
        0,
        gl.RGBA32F,
        n,
        n,
        n,
        0,
        gl.RGBA,
        gl.FLOAT,
        rgbaFloat,
      );
    } else {
      const rgbaBytes = new Uint8Array(totalTexels * 4);
      for (let i = 0; i < totalTexels; i++) {
        rgbaBytes[i * 4] = Math.round(
          Math.max(0, Math.min(1, data.values[i * 3] ?? 0)) * 255,
        );
        rgbaBytes[i * 4 + 1] = Math.round(
          Math.max(0, Math.min(1, data.values[i * 3 + 1] ?? 0)) * 255,
        );
        rgbaBytes[i * 4 + 2] = Math.round(
          Math.max(0, Math.min(1, data.values[i * 3 + 2] ?? 0)) * 255,
        );
        rgbaBytes[i * 4 + 3] = 255;
      }
      gl.texImage3D(
        gl.TEXTURE_3D,
        0,
        gl.RGBA8,
        n,
        n,
        n,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        rgbaBytes,
      );
    }

    this.activeLutPath = lutPath;
    this.activeLutSize = n;
  }

  private bindUniforms(
    params: RenderParams,
    outWidth: number,
    outHeight: number,
  ): void {
    const { gl, uniforms } = this;
    const { recipe } = params;

    gl.useProgram(this.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(uniforms["u_imageTex"], 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.uniform1i(uniforms["u_lutTex"], 1);

    const hasActiveLut =
      Boolean(recipe.lutPath) && this.activeLutPath === recipe.lutPath;
    gl.uniform1f(uniforms["u_lutSize"], this.activeLutSize);
    gl.uniform1f(
      uniforms["u_lutIntensity"],
      hasActiveLut ? recipe.lutIntensity : 0.0,
    );

    gl.uniform2f(uniforms["u_imageSize"], this.imageWidth, this.imageHeight);
    gl.uniform2f(uniforms["u_outputSize"], outWidth, outHeight);

    const rot = ((recipe.rotate90 % 360) + 360) % 360;
    gl.uniform1i(uniforms["u_rotate90"], rot);
    gl.uniform1i(uniforms["u_flipH"], recipe.flipH ? 1 : 0);
    gl.uniform1i(uniforms["u_flipV"], recipe.flipV ? 1 : 0);
    gl.uniform1f(
      uniforms["u_straightenRad"],
      (Math.max(-45, Math.min(45, recipe.straighten)) * Math.PI) / 180,
    );

    const cx = Math.max(0, Math.min(0.98, recipe.crop.x));
    const cy = Math.max(0, Math.min(0.98, recipe.crop.y));
    const cw = Math.max(0.02, Math.min(1 - cx, recipe.crop.width));
    const ch = Math.max(0.02, Math.min(1 - cy, recipe.crop.height));

    gl.uniform4f(uniforms["u_cropActual"], cx, cy, cw, ch);
    if (params.cropMode) {
      gl.uniform4f(uniforms["u_crop"], 0, 0, 1, 1);
      gl.uniform1i(uniforms["u_cropMode"], 1);
    } else {
      gl.uniform4f(uniforms["u_crop"], cx, cy, cw, ch);
      gl.uniform1i(uniforms["u_cropMode"], 0);
    }

    gl.uniform1f(uniforms["u_exposure"], recipe.exposure);
    gl.uniform1f(uniforms["u_contrast"], recipe.contrast);
    gl.uniform1f(uniforms["u_highlights"], recipe.highlights);
    gl.uniform1f(uniforms["u_shadows"], recipe.shadows);
    gl.uniform1f(uniforms["u_whites"], recipe.whites);
    gl.uniform1f(uniforms["u_blacks"], recipe.blacks);
    gl.uniform1f(uniforms["u_temperature"], recipe.temperature);
    gl.uniform1f(uniforms["u_tint"], recipe.tint);
    gl.uniform1f(uniforms["u_vibrance"], recipe.vibrance);
    gl.uniform1f(uniforms["u_saturation"], recipe.saturation);

    const hslFlat = new Float32Array(24);
    let hasHsl = false;
    HSL_CHANNELS.forEach((chItem, idx) => {
      const band = recipe.hsl[chItem.key];
      hslFlat[idx * 3] = band.hue;
      hslFlat[idx * 3 + 1] = band.sat;
      hslFlat[idx * 3 + 2] = band.lum;
      if (
        Math.abs(band.hue) > 0.01 ||
        Math.abs(band.sat) > 0.01 ||
        Math.abs(band.lum) > 0.01
      ) {
        hasHsl = true;
      }
    });
    gl.uniform1i(uniforms["u_hasHsl"], hasHsl ? 1 : 0);
    gl.uniform3fv(uniforms["u_hsl[0]"], hslFlat);

    gl.uniform1f(uniforms["u_vignette"], recipe.vignette);
    gl.uniform1f(uniforms["u_sharpen"], recipe.sharpen);
    gl.uniform1f(uniforms["u_grain"], recipe.grain);

    gl.uniform1i(uniforms["u_splitCompare"], params.splitCompare ? 1 : 0);
    gl.uniform1f(uniforms["u_splitX"], params.splitPosition);
    gl.uniform1i(uniforms["u_showOriginal"], params.showOriginal ? 1 : 0);
  }

  public render(params: RenderParams): void {
    if (
      this.disposed ||
      this.contextLost ||
      !this.hasImage ||
      this.gl.isContextLost()
    ) {
      return;
    }
    const { gl } = this;
    const width = gl.canvas.width;
    const height = gl.canvas.height;
    if (width <= 0 || height <= 0) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    this.bindUniforms(params, width, height);

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  public computeLiveHistogram(recipe: EditRecipe): LiveHistogramData | null {
    if (
      this.disposed ||
      this.contextLost ||
      !this.hasImage ||
      this.gl.isContextLost()
    ) {
      return null;
    }
    const { gl } = this;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.histFbo);
    gl.viewport(0, 0, HIST_FBO_W, HIST_FBO_H);
    this.bindUniforms(
      {
        recipe,
        cropMode: false,
        splitCompare: false,
        splitPosition: 0.5,
        showOriginal: false,
      },
      HIST_FBO_W,
      HIST_FBO_H,
    );

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);

    gl.readPixels(
      0,
      0,
      HIST_FBO_W,
      HIST_FBO_H,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.histReadBuffer,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const histR = new Array<number>(HIST_BINS).fill(0);
    const histG = new Array<number>(HIST_BINS).fill(0);
    const histB = new Array<number>(HIST_BINS).fill(0);
    const histLuma = new Array<number>(HIST_BINS).fill(0);

    const buf = this.histReadBuffer;
    const totalPixels = HIST_FBO_W * HIST_FBO_H;
    let clippedShadows = 0;
    let clippedHighlights = 0;

    for (let i = 0; i < buf.length; i += 4) {
      const r = buf[i];
      const g = buf[i + 1];
      const b = buf[i + 2];

      histR[r >> 1] += 1;
      histG[g >> 1] += 1;
      histB[b >> 1] += 1;

      const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      const clampedLuma = luma < 0 ? 0 : luma > 255 ? 255 : luma;
      histLuma[clampedLuma >> 1] += 1;

      if (clampedLuma <= 2) clippedShadows += 1;
      if (clampedLuma >= 253) clippedHighlights += 1;
    }

    return {
      histR,
      histG,
      histB,
      histLuma,
      clippedShadowsPct:
        Math.round((clippedShadows / totalPixels) * 1000) / 10,
      clippedHighlightsPct:
        Math.round((clippedHighlights / totalPixels) * 1000) / 10,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener(
      "webglcontextlost",
      this.handleContextLostBound,
    );
    this.canvas.removeEventListener(
      "webglcontextrestored",
      this.handleContextRestoredBound,
    );
    this.cachedImage = null;
    this.cachedLut = null;

    const { gl } = this;
    if (!gl.isContextLost()) {
      gl.deleteTexture(this.imageTex);
      gl.deleteTexture(this.lutTex);
      gl.deleteTexture(this.histTex);
      gl.deleteFramebuffer(this.histFbo);
      gl.deleteBuffer(this.vbo);
      gl.deleteVertexArray(this.vao);
      gl.deleteProgram(this.program);
    }
  }
}
