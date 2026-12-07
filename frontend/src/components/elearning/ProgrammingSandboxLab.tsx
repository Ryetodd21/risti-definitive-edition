"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Code2, Play, RotateCcw, Terminal } from "lucide-react";
import type { ProgrammingTemplateConfig } from "@/lib/elearning-types";

type TrackKey = "html" | "css" | "js";

function buildSrcDoc(
  files: Record<TrackKey, string>,
  useBootstrap: boolean,
  channelId: string,
): string {
  const bootstrapTag = useBootstrap
    ? `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" />`
    : "";
  // Safe postMessage console bridge scoped by channelId inside sandbox="allow-scripts".
  const bridgeScript = `
<script>
(function(){
  const cid = ${JSON.stringify(channelId)};
  const send = (level, args) => {
    try {
      parent.postMessage({ __ristiTryit: cid, level, text: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') }, '*');
    } catch (_) {}
  };
  const origLog = console.log;
  const origErr = console.error;
  console.log = function(...a){ send('log', a); origLog.apply(console, a); };
  console.error = function(...a){ send('error', a); origErr.apply(console, a); };
  window.addEventListener('error', (e) => send('error', [e.message]));
})();
</script>`;
  const safeHtml = files.html || "";
  const safeCss = files.css || "";
  const safeJs = (files.js || "").replace(/<\/script>/gi, "<\\/script>");
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${bootstrapTag}
  <style>${safeCss}</style>
</head>
<body>
  ${safeHtml}
  ${bridgeScript}
  <script>${safeJs}</script>
</body>
</html>`;
}

export default function ProgrammingSandboxLab({
  template,
  initialPayload,
  onChange,
}: {
  template: ProgrammingTemplateConfig;
  initialPayload?: Record<string, unknown>;
  onChange: (payload: Record<string, unknown>) => void;
}) {
  const tracks: TrackKey[] = (template.enabled_tracks || ["html", "css", "js"]).filter(
    (t): t is TrackKey => t === "html" || t === "css" || t === "js",
  );
  const starter: Record<TrackKey, string> = useMemo(
    () => ({
      html: template.starter_files?.html ?? "<h1>Halo RisTI</h1>",
      css: template.starter_files?.css ?? "",
      js: template.starter_files?.js ?? "",
    }),
    [template.starter_files],
  );

  const [files, setFiles] = useState<Record<TrackKey, string>>(() => {
    const saved = initialPayload?.files as Partial<Record<TrackKey, string>> | undefined;
    return {
      html: saved?.html ?? starter.html,
      css: saved?.css ?? starter.css,
      js: saved?.js ?? starter.js,
    };
  });
  const [useBootstrap, setUseBootstrap] = useState<boolean>(() =>
    typeof initialPayload?.use_bootstrap === "boolean"
      ? initialPayload.use_bootstrap
      : (template.include_bootstrap_css ?? true),
  );
  const [activeTab, setActiveTab] = useState<TrackKey>(tracks[0] || "html");
  const [channelId] = useState(() => `tryit_${Math.random().toString(36).slice(2, 10)}`);
  const [renderedDoc, setRenderedDoc] = useState<string>(() =>
    buildSrcDoc(
      {
        html: (initialPayload?.files as Partial<Record<TrackKey, string>> | undefined)?.html ?? starter.html,
        css: (initialPayload?.files as Partial<Record<TrackKey, string>> | undefined)?.css ?? starter.css,
        js: (initialPayload?.files as Partial<Record<TrackKey, string>> | undefined)?.js ?? starter.js,
      },
      typeof initialPayload?.use_bootstrap === "boolean"
        ? initialPayload.use_bootstrap
        : (template.include_bootstrap_css ?? true),
      channelId,
    ),
  );
  const [logs, setLogs] = useState<{ level: string; text: string }[]>([]);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    function onMsg(event: MessageEvent) {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const d = event.data as { __ristiTryit?: string; level?: string; text?: string } | null;
      if (!d || d.__ristiTryit !== channelId) return;
      setLogs((prev) => [...prev.slice(-30), { level: d.level || "log", text: d.text || "" }]);
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [channelId]);

  function sync(nextFiles: Record<TrackKey, string>, nextBs: boolean) {
    setFiles(nextFiles);
    setUseBootstrap(nextBs);
    onChange({ files: nextFiles, use_bootstrap: nextBs });
  }

  function runPreview(nextFiles = files, nextBs = useBootstrap) {
    setLogs([]);
    setRenderedDoc(buildSrcDoc(nextFiles, nextBs, channelId));
  }

  const lineCount = Math.max(8, (files[activeTab] || "").split("\n").length);

  return (
    <div className="overflow-hidden rounded-md border border-[#CBD5E1] bg-[#E7E9EB] text-[#111827] shadow-lg">
      {/* W3Schools Tryit Top Utility Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-[#E7E9EB] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Code2 className="h-5 w-5 text-[#04AA6D]" />
          <div>
            <p className="text-xs font-extrabold uppercase">Programming · Tryit Sandbox (HTML / CSS / JS / Bootstrap 5)</p>
            <p className="text-[11px] text-slate-600">Edit kode di kiri lalu klik Run ❯ untuk melihat hasil langsung di kanan.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold">
            <input
              type="checkbox"
              checked={useBootstrap}
              onChange={(e) => {
                const nextBs = e.target.checked;
                sync(files, nextBs);
                runPreview(files, nextBs);
              }}
            />
            Bootstrap 5
          </label>
          <button
            type="button"
            onClick={() => {
              const nextBs = template.include_bootstrap_css ?? true;
              sync(starter, nextBs);
              runPreview(starter, nextBs);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-400 bg-white px-3 py-1.5 text-xs font-bold hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset Template
          </button>
          <button
            type="button"
            onClick={() => runPreview()}
            className="inline-flex items-center gap-1.5 rounded bg-[#04AA6D] px-4 py-1.5 text-xs font-extrabold text-white shadow hover:bg-[#059862]"
          >
            <Play className="h-3.5 w-3.5" /> Run ❯
          </button>
        </div>
      </div>

      {template.challenge && (
        <div className="border-b border-slate-300 bg-[#ECFDF5] px-4 py-2 text-xs text-emerald-950">
          <strong>Target Tugas Admin:</strong> {template.challenge}
        </div>
      )}

      {/* Split-Pane 50/50 Workspace */}
      <div className="grid lg:grid-cols-2">
        {/* Left: Code Editor */}
        <div className="flex flex-col bg-[#1D2026] text-slate-100">
          <div className="flex items-center gap-1 border-b border-slate-700 bg-[#15171C] px-3 pt-2">
            {tracks.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setActiveTab(t)}
                className={`rounded-t px-3 py-1.5 font-mono text-xs font-bold ${
                  activeTab === t ? "bg-[#1D2026] text-[#4ADE80]" : "text-slate-400 hover:text-white"
                }`}
              >
                {t === "html" ? "index.html" : t === "css" ? "styles.css" : "app.js"}
              </button>
            ))}
          </div>
          <div className="flex h-[390px] overflow-hidden font-mono text-xs">
            <div className="select-none border-r border-slate-800 bg-[#181A20] px-2.5 py-3 text-right leading-6 text-slate-500">
              {Array.from({ length: lineCount }).map((_, idx) => (
                <div key={idx}>{idx + 1}</div>
              ))}
            </div>
            <textarea
              value={files[activeTab]}
              onChange={(e) => sync({ ...files, [activeTab]: e.target.value }, useBootstrap)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  runPreview();
                }
              }}
              spellCheck={false}
              className="h-full w-full resize-none bg-[#1D2026] p-3 leading-6 text-slate-100 focus:outline-none"
            />
          </div>
        </div>

        {/* Right: Sandboxed Live Preview + Console */}
        <div className="flex flex-col border-t border-slate-300 bg-white lg:border-t-0 lg:border-l">
          <div className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-bold uppercase text-slate-500">
            Result Preview
          </div>
          <iframe
            ref={iframeRef}
            title="Programming Sandbox Preview"
            sandbox="allow-scripts"
            srcDoc={renderedDoc}
            className="h-[300px] w-full bg-white"
          />
          <div className="border-t border-slate-300 bg-[#111827] p-2.5 text-slate-200">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 uppercase">
              <span className="inline-flex items-center gap-1"><Terminal className="h-3 w-3" /> Console Output</span>
              <button type="button" onClick={() => setLogs([])} className="text-[10px] underline">
                Clear
              </button>
            </div>
            <div className="mt-1 h-16 overflow-auto font-mono text-[11px]">
              {logs.length === 0 ? (
                <span className="text-slate-500">(belum ada output console)</span>
              ) : (
                logs.map((entry, idx) => (
                  <div key={idx} className={entry.level === "error" ? "text-rose-400" : "text-emerald-300"}>
                    &gt; {entry.text}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
