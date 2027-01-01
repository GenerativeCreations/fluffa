"use client";

import { useEffect, useRef, useState } from 'react';
import { startReactCommitCapture } from '@/state/useCommitProbe';

type Api = ReturnType<typeof startReactCommitCapture>;
type Report = ReturnType<Api['read']>;
export function ReactCommitPanel({ durationMs }: { durationMs: number }) {
  const owned = useRef<Api | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!owned.current) return;
      const next = owned.current.read(); setReport(next);
      if (next.status === 'complete') owned.current = null;
    }, 1000);
    return () => { clearInterval(timer); owned.current?.stop('panel_unmounted'); };
  }, []);
  const start = () => {
    try {
      owned.current = startReactCommitCapture(durationMs); setReport(owned.current.read()); setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Commit capture failed'); }
  };
  const stop = () => {
    if (!owned.current) return;
    owned.current.stop(); setReport(owned.current.read()); owned.current = null;
  };
  return <section className="mt-4 border-t border-slate-500 pt-3 text-xs">
    <h2 className="font-semibold">React committed component renders · {report?.status ?? 'idle'}</h2>
    <p className="my-2 text-slate-300">Selected duration, 1s warmup. Counts Home/Clock (DOM), Players/Arena/Animal (R3F). This panel is excluded. No render attempts, CPU durations or FPS claim.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="min-h-11 rounded border px-3 disabled:opacity-40" disabled={report?.status === 'collecting'} onClick={start}>Start React commit capture</button>
      <button type="button" className="min-h-11 rounded border px-3 disabled:opacity-40" disabled={report?.status !== 'collecting'} onClick={stop}>Stop React commit capture</button>
    </div>
    {error && <p role="status" className="mt-2 text-amber-200">{error}</p>}
    {report && <>
      <p className="my-2">{report.stopReason ?? 'observing'}; {report.total} component commits; discrete metadata {report.metadataStable ? 'unchanged' : 'changed'}; hidden transitions {report.hiddenTransitions}; dropped annotations {report.annotationsDropped}.</p>
      {report.coverageIntegrity === 'lost' && <p role="status" className="text-amber-200">Invalid capture: required probe coverage was lost. Zero counts cannot be interpreted as quiet renders; start a new capture after the scene is complete.</p>}
      {(report.observationGap || report.invalidTimes > 0) && <p className="text-amber-200">Observation gap or invalid timing: inspect the result before interpreting counts.</p>}
      <dl className="my-2">{Object.entries(report.counts).map(([id, row]) => <div key={id}><dt>{id}</dt><dd className="font-mono">{row.visible} visible / {row.hidden} hidden</dd></div>)}</dl>
      {report.status === 'complete' && <details><summary className="min-h-11 cursor-pointer">Completed React commit JSON</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-[10px]">{JSON.stringify(report, null, 2)}</pre></details>}
    </>}
  </section>;
}
