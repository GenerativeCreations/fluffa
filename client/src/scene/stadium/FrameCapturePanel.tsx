"use client";

import { useEffect, useRef, useState } from "react";
import { useGameStore } from "@/state/gameStore";
import { getCam } from "@/state/cameraControls";
import { FRAME_CAPTURE_PRESETS, type FrameCapture } from "./frameCapture";
import { ReactCommitPanel } from "./ReactCommitPanel";

type Report = ReturnType<FrameCapture["read"]>;
type CaptureApi = NonNullable<Window["__fluffaFrameCapture"]>;
const metric = (n: number | null | undefined) => n == null ? "unavailable" : n.toFixed(2);

function sceneContext(suffix: "Start" | "CompletionObserved") {
  const state = useGameStore.getState();
  const camera = getCam();
  return {
    [`subscribedPlayersAt${suffix}`]: state.roster.length,
    [`teamSizeAt${suffix}`]: state.teamSize,
    [`phaseAt${suffix}`]: state.phase,
    [`matchIdAt${suffix}`]: state.selectedMatchId,
    [`cameraYawAt${suffix}`]: camera.yaw,
    [`cameraPitchAt${suffix}`]: camera.pitch,
    [`cameraZoomAt${suffix}`]: camera.zoom,
  };
}

function completedContext(report: Report): Report {
  return { ...report, context: { ...report.context, ...sceneContext("CompletionObserved"), completionObservedAtUtc: new Date().toISOString() } };
}

/** Plain result presentation also works for captures with no valid samples. */
export function FrameCaptureResult({ report }: { report: Report }) {
  const context = report.context;
  const maximum = report.renderer.maxSubmissions;
  const first = report.renderer.first;
  const last = report.renderer.last;
  const rows = [
    ["Capture", `${report.status}; ${report.stopReason ?? "waiting for stop"}; ${report.samples} intervals`],
    ["Requested duration / sample limit", `${report.options.durationMs / 1000} seconds / ${report.options.maxSamples} intervals`],
    ["Interval p50 / p95", `${metric(report.intervalsMs.p50)} / ${metric(report.intervalsMs.p95)} ms`],
    ["Interval mean / max", `${metric(report.intervalsMs.mean)} / ${metric(report.intervalsMs.max)} ms`],
    [`Intervals > ${report.options.longFrameMs} ms`, String(report.longFrames)],
    ["Viewport / browser DPR", `${context.viewportWidth ?? "?"} × ${context.viewportHeight ?? "?"}; DPR ${context.devicePixelRatio ?? "?"}`],
    ["Canvas / renderer DPR", `${context.canvasWidth ?? "?"} × ${context.canvasHeight ?? "?"}; DPR ${context.rendererPixelRatio ?? "?"}`],
    ["Build / device evidence", `${context.buildMode ?? "unknown"}; ${context.deviceEvidence ?? "unspecified"}`],
    ["Subscribed players start / completion observation", `${context.subscribedPlayersAtStart ?? "?"} / ${context.subscribedPlayersAtCompletionObserved ?? "pending"}`],
    ["Format / phase at start", `${context.teamSizeAtStart ?? "?"}v${context.teamSizeAtStart ?? "?"}; phase ${context.phaseAtStart ?? "?"}`],
    ["Main calls first / last / max", `${first?.main.calls ?? "unavailable"} / ${last?.main.calls ?? "unavailable"} / ${maximum?.mainCalls ?? "unavailable"}`],
    ["Main triangles max", String(maximum?.mainTriangles ?? "unavailable")],
    ["Offscreen calls first / last / max", `${first?.offscreen.calls ?? "unavailable"} / ${last?.offscreen.calls ?? "unavailable"} / ${maximum?.offscreenCalls ?? "unavailable"}`],
    ["Offscreen triangles max", String(maximum?.offscreenTriangles ?? "unavailable")],
    ["Hidden frames / visibility gaps", `${report.hiddenFrames} / ${report.visibilityInterruptions}`],
    ["Terminal gap / duration overrun", `${metric(report.terminalGap?.ms)} / ${metric(report.durationOverrunMs)} ms`],
    ["Invalid timestamps / renderer snapshots", `${report.invalidTimestamps} / ${report.renderer.invalidSamples}`],
  ];
  return <>
    <dl className="space-y-2 text-xs">
      {rows.map(([label, value]) => <div key={label}><dt className="text-slate-300">{label}</dt><dd className="font-mono break-words">{value}</dd></div>)}
    </dl>
    <p className="mt-3 text-xs text-amber-200">Instrumented browser render-loop intervals, not GPU timings or uninstrumented release FPS proof. Acceptance: {report.acceptance}. Subscribed players are context, not a drawn-player count.</p>
    {report.terminalGap?.aboveLongFrameThreshold && <p className="mt-2 text-xs text-amber-200">Terminal gap exceeds the long-frame threshold; it is excluded from interval percentiles.</p>}
  </>;
}

export default function FrameCapturePanel() {
  const [duration, setDuration] = useState<keyof typeof FRAME_CAPTURE_PRESETS>("short");
  const [available, setAvailable] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const ownedCapture = useRef<{ api: CaptureApi; complete: boolean } | null>(null);
  useEffect(() => {
    // All panel updates are timer/event driven; the render-loop collector has no setters.
    const timer = setInterval(() => {
      setAvailable(!!window.__fluffaFrameCapture);
      const owned = ownedCapture.current;
      if (!owned || owned.complete) return;
      // Keep the API reference so Scene unmount can still yield its final 'unmounted' result.
      const next = owned.api.read();
      if (!next) return;
      owned.complete = next.status === "complete";
      setReport(owned.complete ? completedContext(next) : next);
    }, 1000);
    return () => {
      clearInterval(timer);
      if (ownedCapture.current && !ownedCapture.current.complete) ownedCapture.current.api.stop();
    };
  }, []);

  const start = () => {
    const api = window.__fluffaFrameCapture;
    if (!api) { setMessage("Load a match scene before starting capture."); return; }
    try {
      const next = api.start({ ...FRAME_CAPTURE_PRESETS[duration], warmupMs: 1_000, context: {
        ...sceneContext("Start"), startedAtUtc: new Date().toISOString(),
        panelPollMs: 1000, captureUi: "visible developer panel", deviceEvidence: "unspecified",
      } });
      ownedCapture.current = { api, complete: false };
      setReport(next);
      setMessage(null);
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
  };
  const stop = () => {
    const owned = ownedCapture.current;
    if (!owned) return;
    const next = owned.api.stop();
    if (next) { owned.complete = true; setReport(completedContext(next)); }
  };
  const complete = report?.status === "complete";
  const json = complete ? JSON.stringify(report, null, 2) : null;
  const copy = async () => {
    if (!json) return;
    try { await navigator.clipboard.writeText(json); setMessage("Capture JSON copied."); }
    catch { setMessage("Clipboard unavailable. Download JSON or select it below."); }
  };
  const download = () => {
    if (!json) return;
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "fluffa-frame-capture.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const button = "min-h-11 rounded border border-slate-400 px-3 py-2 disabled:opacity-40";
  return <details open className="fixed left-3 top-3 z-50 max-h-[85dvh] w-[min(340px,90vw)] overflow-auto rounded-xl border border-slate-500 bg-slate-950/95 p-3 text-white shadow-lg">
    <summary className="cursor-pointer text-sm font-semibold">Developer frame capture · {report?.status ?? "idle"}{report?.stopReason ? ` (${report.stopReason})` : ""}{message ? ` · ${message}` : ""}</summary>
    <p className="my-3 text-xs text-slate-300">Selected duration after 1 second warmup. Opt-in instrumentation and this 1 Hz panel add overhead, including in production mode. Collapse while observing the scene.</p>
    <label className="mb-3 block text-xs">Capture duration
      <select aria-label="Capture duration" className="ml-2 min-h-11 rounded border border-slate-400 bg-slate-950 px-2" value={duration} disabled={report?.status === "collecting"} onChange={event => setDuration(event.target.value === "sustained" ? "sustained" : "short")}>
        <option value="short">30 seconds</option><option value="sustained">6 minutes</option>
      </select>
    </label>
    {duration === "sustained" && <p className="mb-3 text-xs text-amber-200">60,000 intervals maximum; very high refresh rates can stop early at the sample limit. Six minutes does not guarantee a full match, especially with overtime or a slow clock. Stop manually when the intended observation ends.</p>}
    <div className="mb-3 flex flex-wrap gap-2 text-xs">
      <button type="button" className={button} disabled={!available || report?.status === "collecting"} onClick={start}>{duration === "sustained" ? "Start 6min capture" : "Start 30s capture"}</button>
      <button type="button" className={button} disabled={report?.status !== "collecting"} onClick={stop}>Stop capture</button>
    </div>
    {!available && <p className="mb-3 text-xs">Renderer unavailable. Load a match scene; completed results remain here.</p>}
    {message && <p role="status" className="mb-3 text-xs text-amber-200">{message}</p>}
    {report && <FrameCaptureResult report={report} />}
    {json && <>
      <div className="my-3 flex flex-wrap gap-2 text-xs">
        <button type="button" className={button} onClick={() => { void copy(); }}>Copy capture JSON</button>
        <button type="button" className={button} onClick={download}>Download capture JSON</button>
      </div>
      <details><summary className="cursor-pointer text-xs">Completed capture JSON</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all text-[10px]">{json}</pre></details>
    </>}
    <ReactCommitPanel durationMs={FRAME_CAPTURE_PRESETS[duration].durationMs} />
  </details>;
}
