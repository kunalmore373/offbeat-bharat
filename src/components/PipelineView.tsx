import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ExternalLink, Pause, Play, RefreshCw, Search } from 'lucide-react';
import type { PipelineStatus, Place } from '../types/domain';

interface ChunkRow {
  id: string;
  title: string;
  state: string;
  sourceType: string;
  url: string;
  text: string;
  hasEmbedding: boolean;
}

interface PipelineViewProps {
  status: PipelineStatus;
  onStatusUpdated: (status: PipelineStatus) => void;
  onPlacesUpdated: (places: Place[]) => void;
  darkMode: boolean;
}

const INTERVAL_OPTIONS = [
  { value: 1, label: 'Every 1 min (demo)' },
  { value: 15, label: 'Every 15 min' },
  { value: 30, label: 'Every 30 min' },
  { value: 60, label: 'Every 1 hour' },
  { value: 360, label: 'Every 6 hours' },
  { value: 1440, label: 'Every 24 hours' },
];

export function PipelineView({
  status,
  onStatusUpdated,
  onPlacesUpdated,
  darkMode,
}: PipelineViewProps) {
  const [regionInput, setRegionInput] = useState('');
  const [running, setRunning] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [chunkQuery, setChunkQuery] = useState('');
  const [chunks, setChunks] = useState<ChunkRow[]>([]);
  const [chunkTotal, setChunkTotal] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetch(`/api/chunks?q=${encodeURIComponent(chunkQuery)}`)
        .then((r) => r.json())
        .then((data) => {
          setChunks(data.chunks ?? []);
          setChunkTotal(data.total ?? 0);
        })
        .catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [chunkQuery, status.totals.chunks]);

  async function updateConfig(patch: { autoScrapeEnabled?: boolean; intervalMinutes?: number }) {
    setSavingCfg(true);
    setNotice(null);
    try {
      const res = await fetch('/api/pipeline/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const updated = (await res.json()) as PipelineStatus;
      onStatusUpdated(updated);
      setNotice('Scheduler configuration updated.');
    } catch {
      setNotice('Failed to update scheduler.');
    } finally {
      setSavingCfg(false);
    }
  }

  async function triggerRun(targetQuery?: string) {
    if (running) return;
    setRunning(true);
    setNotice(null);
    try {
      const res = await fetch('/api/pipeline/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regionQuery: targetQuery?.trim() || undefined }),
      });
      const data = await res.json();
      if (data.pipeline) onStatusUpdated(data.pipeline);
      if (Array.isArray(data.places)) onPlacesUpdated(data.places);
      setRegionInput('');
      setNotice(
        `Scrape finished: +${data.run?.docsIngested ?? 0} docs, +${data.run?.chunksCreated ?? 0} chunks, +${data.run?.placesAdded ?? 0} new places.`,
      );
    } catch {
      setNotice('Scrape cycle failed. Check server logs.');
    } finally {
      setRunning(false);
    }
  }

  const nextRunText = status.config.nextRunAt
    ? new Date(status.config.nextRunAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'Paused';

  const axisColor = darkMode ? '#94a3b8' : '#475569';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-teal-600 dark:text-teal-400 font-mono">
            <span>{status.engine ?? 'Python FastAPI'}</span>
            <span aria-hidden="true">·</span>
            <span>{status.vectorBackend ?? 'FAISS IndexFlatIP (768d)'}</span>
            <span aria-hidden="true">·</span>
            <a
              href="/docs"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline hover:text-teal-500"
            >
              FastAPI Swagger /docs
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
            Continuous Scraping & FAISS RAG Pipeline
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Automated scheduler continuously discovers hidden gems from Wikipedia, Reddit, and grounded web sources, chunks text, geocodes coordinates, and indexes 768-d vectors in FAISS.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void triggerRun()}
          disabled={running || status.isRunning}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-500 disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${running ? 'animate-spin' : ''}`} />
          {running ? 'Scraping Sources...' : 'Run Scrape Cycle'}
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Offbeat Gems', value: status.totals.offbeatGems },
          { label: 'Source Docs', value: status.totals.documents },
          { label: 'Vector Chunks', value: status.totals.chunks },
          { label: 'FAISS Vectors', value: status.totals.embeddedChunks },
          { label: 'Linked Events', value: status.totals.events },
          { label: 'Cached Queries', value: status.totals.cacheEntries },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800 dark:bg-[#0E1420]">
            <p className="text-xs text-slate-500 dark:text-slate-400">{item.label}</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Scheduler + Targeted Region Discovery */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-4 rounded-xl border border-slate-200 p-5 dark:border-slate-800 dark:bg-[#0E1420]">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Continuous Auto-Scrape Scheduler
            </h2>
            <button
              type="button"
              disabled={savingCfg}
              onClick={() => void updateConfig({ autoScrapeEnabled: !status.config.autoScrapeEnabled })}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                status.config.autoScrapeEnabled
                  ? 'border-teal-500/40 bg-teal-500/15 text-teal-700 dark:text-teal-300'
                  : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              {status.config.autoScrapeEnabled ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  Active (Pause)
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Paused (Resume)
                </>
              )}
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="scrape-interval" className="block text-xs text-slate-500 dark:text-slate-400">
                Refresh Interval
              </label>
              <select
                id="scrape-interval"
                value={status.config.intervalMinutes}
                disabled={savingCfg}
                onChange={(e) => void updateConfig({ intervalMinutes: Number(e.target.value) })}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {INTERVAL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Next Scheduled Cycle</p>
              <p className="mt-2 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {nextRunText}
              </p>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Next up in rotation queue:{' '}
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {status.config.regionQueue[status.config.nextRegionIndex % status.config.regionQueue.length]}
              </span>
            </p>
          </div>
        </section>

        <section className="space-y-4 rounded-xl border border-slate-200 p-5 dark:border-slate-800 dark:bg-[#0E1420]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Target Region Scrape
          </h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Discover and ingest a specific region, state, craft cluster, or festival directly into the vector database and map.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (regionInput.trim()) void triggerRun(regionInput);
            }}
            className="flex flex-col gap-2.5 sm:flex-row"
          >
            <input
              type="text"
              value={regionInput}
              onChange={(e) => setRegionInput(e.target.value)}
              placeholder="e.g. Gurez Valley Kashmir or Orchha stepwells"
              className="flex-1 rounded-lg border border-slate-200 bg-transparent px-3 py-2 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={running || !regionInput.trim()}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap"
            >
              Scrape Region
            </button>
          </form>
          {notice && <p className="text-xs text-teal-600 dark:text-teal-400">{notice}</p>}
        </section>
      </div>

      {/* Analytics Charts */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 p-5 dark:border-slate-800 dark:bg-[#0E1420]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ingested Source Distribution
          </h2>
          <div className="mt-4 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={status.sourceBreakdown} layout="vertical" margin={{ left: 16, right: 16 }}>
                <XAxis type="number" tick={{ fill: axisColor, fontSize: 11 }} allowDecimals={false} />
                <YAxis type="category" dataKey="label" width={135} tick={{ fill: axisColor, fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: darkMode ? '#0f172a' : '#ffffff',
                    borderColor: darkMode ? '#334155' : '#e2e8f0',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" fill="#14b8a6" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 p-5 dark:border-slate-800 dark:bg-[#0E1420]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Hidden-Gem Coverage by State
          </h2>
          <div className="mt-4 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={status.regionCoverage.slice(0, 8)} margin={{ bottom: 18 }}>
                <XAxis dataKey="state" tick={{ fill: axisColor, fontSize: 10 }} angle={-22} textAnchor="end" interval={0} />
                <YAxis tick={{ fill: axisColor, fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: darkMode ? '#0f172a' : '#ffffff',
                    borderColor: darkMode ? '#334155' : '#e2e8f0',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Scrape Run History Table */}
      <section className="rounded-xl border border-slate-200 p-5 dark:border-slate-800 dark:bg-[#0E1420]">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Recent Scrape Cycles
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="py-2 pr-4 font-medium">Region Query</th>
                <th className="py-2 pr-4 font-medium">Trigger</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 pr-4 text-right font-medium">Docs</th>
                <th className="py-2 pr-4 text-right font-medium">Chunks</th>
                <th className="py-2 pr-4 text-right font-medium">New Gems</th>
                <th className="py-2 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {status.recentRuns.map((run) => (
                <tr key={run.id} className="align-top">
                  <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {run.regionQuery}
                  </td>
                  <td className="py-2.5 pr-4 text-slate-500 dark:text-slate-400 capitalize">
                    {run.trigger.replace('_', ' ')}
                  </td>
                  <td
                    className={`py-2.5 pr-4 font-medium capitalize ${
                      run.status === 'completed'
                        ? 'text-teal-600 dark:text-teal-400'
                        : run.status === 'failed'
                          ? 'text-rose-500'
                          : 'text-amber-500'
                    }`}
                  >
                    {run.status}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{run.docsIngested}</td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{run.chunksCreated}</td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{run.placesAdded}</td>
                  <td className="py-2.5 text-slate-600 dark:text-slate-400 max-w-xs">{run.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Searchable Vector Store Chunk Inspector */}
      <section className="rounded-xl border border-slate-200 p-5 dark:border-slate-800 dark:bg-[#0E1420]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Vector Store Chunk Inspector ({chunkTotal})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cleaned, overlapping chunks indexed for hybrid semantic + cross-lingual retrieval.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={chunkQuery}
              onChange={(e) => setChunkQuery(e.target.value)}
              aria-label="Filter vector chunks"
              placeholder="Filter chunks..."
              className="w-full rounded-lg border border-slate-200 bg-transparent py-1.5 pl-8 pr-3 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {chunks.slice(0, 8).map((c) => (
            <div key={c.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-slate-900 dark:text-slate-100">{c.title}</span>
                <span className="shrink-0 font-mono text-[10px] text-teal-600 dark:text-teal-400">
                  {c.hasEmbedding ? 'FAISS 768d + Lexical' : 'Hybrid Lexical'}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {c.state} · {c.sourceType.replace('_', ' ')}
              </p>
              <p className="mt-1.5 line-clamp-3 leading-relaxed text-slate-600 dark:text-slate-300">
                {c.text}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
