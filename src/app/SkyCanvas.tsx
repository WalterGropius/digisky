import { useEffect, useRef, useState } from 'react';
import type { SkyPalette } from '../engine/index';
import { FRAGMENT, VERTEX } from './shader';

interface Props {
  palette: SkyPalette;
  /** Drift clouds and warp. Off for reduced motion. */
  motion: boolean;
  /** Skip easing between states (scrubbing, time-lapse). */
  immediate: boolean;
}

type Vec = number[];
type Uniforms = Record<string, Vec>;

function toUniforms(p: SkyPalette): Uniforms {
  return {
    uZenith: [...p.zenith],
    uUpper: [...p.upper],
    uHorizon: [...p.horizon],
    uHorizonSun: [...p.horizonSun],
    uGlow: [...p.glow],
    uSun: [p.sunX, p.sunY, p.glowRadius, p.glowStrength],
    uFacing: [p.sunFacing],
    uBelt: [...p.belt],
    uBeltStrength: [p.beltStrength],
    uCloudLit: [...p.cloudLit],
    uCloudShade: [...p.cloudShade],
    uCloud: [p.cover, p.cloudOpacity, p.wind],
    uHazeColor: [...p.hazeColor],
    uHaze: [p.haze, p.fog],
    uMoonColor: [...p.moonColor],
    uMoon: [p.moonX, p.moonY, p.moonStrength],
  };
}

const FPS = 24;
const TAU = 0.9; // seconds for state changes to settle

export function SkyCanvas({ palette, motion, immediate }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const target = useRef<Uniforms>(toUniforms(palette));
  const settings = useRef({ motion, immediate });
  const dirty = useRef(true);
  const [failed, setFailed] = useState(false);

  target.current = toUniforms(palette);
  settings.current = { motion, immediate };
  dirty.current = true;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl) {
      setFailed(true);
      return;
    }

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      return s;
    };
    let program: WebGLProgram;
    try {
      program = gl.createProgram()!;
      gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'link');
    } catch (err) {
      console.warn('[digisky] WebGL unavailable, using CSS gradient', err);
      setFailed(true);
      return;
    }
    gl.useProgram(program);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const loc = (name: string) => gl.getUniformLocation(program, name);
    const uRes = loc('uRes');
    const uTime = loc('uTime');
    const names = Object.keys(target.current);
    const locs = Object.fromEntries(names.map((n) => [n, loc(n)]));
    const current: Uniforms = JSON.parse(JSON.stringify(target.current));

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const scale = Math.min(1, Math.max(0.5, dpr * 0.55));
      const w = Math.max(1, Math.round(canvas.clientWidth * scale));
      const h = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
        dirty.current = true;
      }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    let raf = 0;
    let last = performance.now();
    let lastDraw = 0;
    let clock = 120; // seconds of drift; advances only while motion is on
    let lost = false;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (lost || document.hidden) return;
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const { motion: moving, immediate: snap } = settings.current;
      if (moving) clock += dt;

      // Ease every uniform towards its target.
      let settling = false;
      const k = snap ? 1 : 1 - Math.exp(-dt / TAU);
      for (const n of names) {
        const cur = current[n];
        const tgt = target.current[n];
        for (let i = 0; i < cur.length; i++) {
          const delta = tgt[i] - cur[i];
          if (Math.abs(delta) > 1e-4) {
            cur[i] += delta * k;
            settling = true;
          } else cur[i] = tgt[i];
        }
      }

      const due = now - lastDraw >= 1000 / FPS;
      if (!due || (!moving && !settling && !dirty.current)) return;
      lastDraw = now;
      dirty.current = false;

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, clock);
      for (const n of names) {
        const v = current[n];
        const l = locs[n];
        if (v.length === 1) gl.uniform1f(l, v[0]);
        else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
        else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
        else gl.uniform4f(l, v[0], v[1], v[2], v[3]);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    raf = requestAnimationFrame(frame);

    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      setFailed(true);
    };
    canvas.addEventListener('webglcontextlost', onLost);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
    };
  }, []);

  return <canvas ref={canvasRef} className="sky-canvas" aria-hidden="true" data-failed={failed || undefined} />;
}
