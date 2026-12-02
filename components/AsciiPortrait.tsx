"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AsciiConfig, Crop, alphaBounds, convert, defaultConfig, loadImage } from "@/lib/asciiEngine";
import { ParticleSystem } from "@/lib/particlePhysics";
import { useAnimationLoop } from "@/hooks/useAnimationLoop";

interface Props { src: string; config?: Partial<AsciiConfig>; bottomInset?: number }

const VERT = `
attribute vec2 a_corner;
attribute vec4 a_inst; // x, y (css px), char index, alpha
uniform vec2 u_view;
uniform vec2 u_glyph;
uniform float u_rows;
varying vec2 v_uv;
varying float v_alpha;
void main() {
  vec2 pos = a_inst.xy + (a_corner - 0.5) * u_glyph;
  vec2 clip = (pos / u_view) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = vec2(a_corner.x, (a_inst.z + a_corner.y) / u_rows);
  v_alpha = a_inst.w;
}`;
const FRAG = `
precision mediump float;
uniform sampler2D u_tex;
varying vec2 v_uv;
varying float v_alpha;
void main() {
  gl_FragColor = vec4(1.0, 1.0, 1.0, texture2D(u_tex, v_uv).a * v_alpha);
}`;

interface GLState {
  gl: WebGLRenderingContext;
  ext: ANGLE_instanced_arrays;
  prog: WebGLProgram;
  corner: WebGLBuffer;
  inst: WebGLBuffer;
  tex: WebGLTexture | null;
  loc: { corner: number; inst: number; view: WebGLUniformLocation | null; glyph: WebGLUniformLocation | null; rows: WebGLUniformLocation | null };
}

function initGL(canvas: HTMLCanvasElement): GLState | null {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const ext = gl.getExtension("ANGLE_instanced_arrays");
  if (!ext) return null;
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader error");
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  const corner = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, corner);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  return {
    gl, ext, prog, corner, inst: gl.createBuffer()!, tex: null,
    loc: {
      corner: gl.getAttribLocation(prog, "a_corner"), inst: gl.getAttribLocation(prog, "a_inst"),
      view: gl.getUniformLocation(prog, "u_view"), glyph: gl.getUniformLocation(prog, "u_glyph"),
      rows: gl.getUniformLocation(prog, "u_rows"),
    },
  };
}

export default function AsciiPortrait({ src, config, bottomInset = 0 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<GLState | null>(null);
  const sysRef = useRef<ParticleSystem | null>(null);
  const dataRef = useRef<Float32Array | null>(null);
  const meta = useRef({ t0: 0, vw: 1, vh: 1, gwCss: 1, ghCss: 1, rows: 1 });
  const target = useRef({ x: 0, y: 0, active: false });
  const smooth = useRef({ x: 0, y: 0, vx: 0, vy: 0, was: false });
  const imgRef = useRef<{ img: HTMLImageElement; crop: Crop } | null>(null);
  const [ready, setReady] = useState(false);
  const cfg = { ...defaultConfig, ...config };
  const cfgKey = JSON.stringify(cfg);

  const build = useCallback((animate: boolean) => {
    const canvas = canvasRef.current, loaded = imgRef.current;
    if (!canvas || !loaded) return;
    if (!glRef.current) glRef.current = initGL(canvas);
    const st = glRef.current;
    if (!st) { console.error("WebGL (instanced arrays) is not available"); return; }
    const { gl } = st;

    const vw = window.innerWidth, vh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
    canvas.style.width = vw + "px"; canvas.style.height = vh + "px";

    const mobile = vw < 700;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const aspect = loaded.crop.w / loaded.crop.h;
    const availH = vh - bottomInset;
    const maxH = availH * (mobile ? 0.92 : 0.96), maxW = vw * 0.96;
    let W = maxH * aspect, H = maxH;
    if (W > maxW) { W = maxW; H = W / aspect; }
    const cols = mobile ? cfg.colsMobile : cfg.colsDesktop;
    const cellW = W / cols, cellH0 = cellW * cfg.charAspect;
    const rows = Math.max(1, Math.round(H / cellH0));
    const cellH = H / rows;

    const grid = convert(loaded.img, loaded.crop, cols, rows, cfg);

    // glyph atlas texture: one row per ramp character
    const gw = Math.ceil(cellW * dpr) + 2, gh = Math.ceil(cellH * dpr) + 2;
    const fontPx = cellH * dpr * 0.92;
    const chars = [...cfg.ramp];
    const atlas = document.createElement("canvas");
    atlas.width = gw; atlas.height = gh * chars.length;
    const ax = atlas.getContext("2d")!;
    ax.fillStyle = "#fff";
    ax.font = `${fontPx}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
    ax.textAlign = "center"; ax.textBaseline = "middle";
    chars.forEach((ch, r) => ax.fillText(ch, gw / 2, r * gh + gh / 2 + fontPx * 0.04));
    if (st.tex) gl.deleteTexture(st.tex);
    st.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, st.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const doAnim = animate && !reduced;
    const sys = new ParticleSystem(
      grid.cells, cols, grid.rows, (vw - W) / 2, (availH - H) / 2, cellW, cellH, vw, vh,
      {
        radius: mobile ? 80 : Math.max(110, Math.min(vw, vh) * 0.16),
        push: mobile ? 3000 : 3600, stiffness: 38, damping: 6.5,
        assembly: doAnim, idleMotion: !reduced,
      },
    );
    sysRef.current = sys;
    const data = new Float32Array(sys.n * 4);
    for (let i = 0; i < sys.n; i++) data[i * 4 + 2] = sys.ci[i];
    dataRef.current = data;
    Object.assign(meta.current, { t0: performance.now(), vw, vh, gwCss: gw / dpr, ghCss: gh / dpr, rows: chars.length });
  }, [cfgKey, bottomInset]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    loadImage(src).then((img) => {
      if (cancelled) return;
      imgRef.current = { img, crop: alphaBounds(img) };
      build(true);
      setReady(true);
    }).catch(console.error);
    return () => { cancelled = true; };
  }, [src, build]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    let timer: ReturnType<typeof setTimeout>;
    const onResize = () => { clearTimeout(timer); timer = setTimeout(() => build(false), 150); };
    const onMove = (e: PointerEvent) => { target.current = { x: e.clientX, y: e.clientY, active: true }; };
    const onLeave = () => { target.current.active = false; };
    const onLost = (e: Event) => e.preventDefault();
    const onRestored = () => { glRef.current = initGL(canvas); build(false); };
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    window.addEventListener("pointerup", onLeave);
    window.addEventListener("pointercancel", onLeave);
    document.documentElement.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      window.removeEventListener("pointerup", onLeave);
      window.removeEventListener("pointercancel", onLeave);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
    };
  }, [build]);

  useAnimationLoop((dt) => {
    const canvas = canvasRef.current, st = glRef.current, sys = sysRef.current, data = dataRef.current;
    if (!canvas || !st || !sys || !data || !st.tex) return;
    const { gl, ext, loc } = st;
    const m = meta.current, tg = target.current, sm = smooth.current;

    // smoothed pointer + velocity (so the cloud gets dragged along, not just poked)
    if (tg.active) {
      if (!sm.was) { sm.x = tg.x; sm.y = tg.y; sm.vx = 0; sm.vy = 0; }
      const k = Math.min(1, dt * 22), nx = sm.x + (tg.x - sm.x) * k, ny = sm.y + (tg.y - sm.y) * k;
      sm.vx += ((nx - sm.x) / Math.max(dt, 0.001) - sm.vx) * 0.2;
      sm.vy += ((ny - sm.y) / Math.max(dt, 0.001) - sm.vy) * 0.2;
      sm.x = nx; sm.y = ny;
    } else { sm.vx *= 0.85; sm.vy *= 0.85; }
    sm.was = tg.active;

    const t = (performance.now() - m.t0) / 1000;
    sys.step(dt, t, sm.x, sm.y, tg.active, sm.vx, sm.vy);

    for (let i = 0, n = sys.n; i < n; i++) {
      const o = i * 4;
      data[o] = sys.px[i]; data[o + 1] = sys.py[i];
      data[o + 3] = sys.pa[i] * (0.3 + 0.7 * sys.b[i]);
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(st.prog);
    gl.uniform2f(loc.view, m.vw, m.vh);
    gl.uniform2f(loc.glyph, m.gwCss, m.ghCss);
    gl.uniform1f(loc.rows, m.rows);
    gl.bindTexture(gl.TEXTURE_2D, st.tex);

    gl.bindBuffer(gl.ARRAY_BUFFER, st.corner);
    gl.enableVertexAttribArray(loc.corner);
    gl.vertexAttribPointer(loc.corner, 2, gl.FLOAT, false, 0, 0);
    ext.vertexAttribDivisorANGLE(loc.corner, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, st.inst);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(loc.inst);
    gl.vertexAttribPointer(loc.inst, 4, gl.FLOAT, false, 0, 0);
    ext.vertexAttribDivisorANGLE(loc.inst, 1);

    ext.drawArraysInstancedANGLE(gl.TRIANGLE_STRIP, 0, 4, sys.n);
  }, ready);

  return <canvas ref={canvasRef} className="block h-full w-full touch-none select-none bg-black" aria-label="ASCII portrait" />;
}
