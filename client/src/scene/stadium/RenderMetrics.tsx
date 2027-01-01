"use client";
import { useEffect, useRef } from "react";
import { configuredRendererInstrumentationEnabled } from "@/state/developerView";
import { useFrame, useThree } from "@react-three/fiber";
import { createFrameCapture, type FrameCapture, type FrameCaptureOptions, type RendererMetrics, type RenderPass } from './frameCapture';

type Pass = RenderPass;
declare global {
  interface Window {
    __fluffaRendererMetrics?: RendererMetrics;
    __fluffaFrameCapture?: {
      start(options?: FrameCaptureOptions): ReturnType<FrameCapture['read']>;
      read(): ReturnType<FrameCapture['read']> | null;
      stop(): ReturnType<FrameCapture['read']> | null;
    };
  }
}

/** Opt-in actual renderer.info deltas. Offscreen contact depth/blur passes are separate. */
export function RenderMetrics() {
  const gl = useThree(s => s.gl);
  const passes = useRef<Pass[]>([]);
  const capture = useRef<FrameCapture | null>(null);
  const enabled = useRef(false);
  // R3F renderer instrumentation is an imperative opt-in escape hatch, restored on unmount.
  /* eslint-disable react-hooks/immutability */
  useEffect(() => {
    if (!configuredRendererInstrumentationEnabled(window.location.href)) return;
    enabled.current = true;
    const original = gl.render, autoReset = gl.info.autoReset;
    let timer: ReturnType<typeof setTimeout> | undefined;
    window.__fluffaFrameCapture = {
      start(options = {}) {
        if (capture.current?.read().status === 'collecting') throw new Error('Frame capture already running; stop it before starting another');
        const now = performance.now();
        capture.current = createFrameCapture(now, { ...options, context: {
          deviceEvidence: 'unspecified', ...options.context,
          userAgent: navigator.userAgent, devicePixelRatio: window.devicePixelRatio,
          viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
          rendererPixelRatio: gl.getPixelRatio(), canvasWidth: gl.domElement.width, canvasHeight: gl.domElement.height,
          buildMode: process.env.NODE_ENV ?? 'unknown', instrumentationEnabled: true,
          localProductionCapture: process.env.NODE_ENV === 'production',
        } });
        clearTimeout(timer);
        timer = setTimeout(() => capture.current?.stop(performance.now(), 'duration'), capture.current.deadline - now);
        return capture.current.read();
      },
      read: () => capture.current?.read() ?? null,
      stop() { clearTimeout(timer); capture.current?.stop(performance.now()); return capture.current?.read() ?? null; },
    };
    const visibilityChanged = () => { if (document.visibilityState !== 'visible') capture.current?.pause(); };
    document.addEventListener('visibilitychange', visibilityChanged);
    gl.info.autoReset = false;
    gl.render = function(scene, camera) {
      const target = gl.getRenderTarget() ? "offscreen" : "main";
      const calls = gl.info.render.calls, triangles = gl.info.render.triangles;
      original.call(gl, scene, camera);
      passes.current.push({ target, calls: gl.info.render.calls - calls, triangles: gl.info.render.triangles - triangles });
    };
    return () => {
      enabled.current = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibilityChanged);
      capture.current?.stop(performance.now(), 'unmounted');
      gl.render = original; gl.info.autoReset = autoReset;
      delete window.__fluffaRendererMetrics;
      delete window.__fluffaFrameCapture;
    };
  }, [gl]);
  /* eslint-enable react-hooks/immutability */
  useFrame(() => {
    if (!enabled.current) return;
    if (passes.current.length) {
      const sum = (target: Pass["target"]): Pass => passes.current.filter(p => p.target === target).reduce((sum,p) => ({ target, calls: sum.calls + p.calls, triangles: sum.triangles + p.triangles }), { target, calls: 0, triangles: 0 });
      window.__fluffaRendererMetrics = {
        scope: "full scene actual render submissions; offscreen includes contact shadow depth and blur",
        main: sum("main"),
        offscreen: sum("offscreen"),
        passes: [...passes.current],
        memory: {
          geometries: gl.info.memory.geometries,
          textures: gl.info.memory.textures,
          programs: gl.info.programs?.length ?? 0,
        },
      };
    }
    passes.current.length = 0;
    gl.info.reset();
    capture.current?.add(performance.now(), document.visibilityState === 'visible', window.__fluffaRendererMetrics);
  }, -1000);
  return null;
}
