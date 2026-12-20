import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, FlaskConical, Play, ShieldAlert, XCircle } from 'lucide-react';
import type { AblationReport, SecurityEvent, VerificationTestResult } from '../types/domain';

interface VerifyViewProps {
  tourismContext: Array<{ label: string; visitsM: number; share: number }>;
  darkMode: boolean;
}

export function VerifyView({ tourismContext, darkMode }: VerifyViewProps) {
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<VerificationTestResult[]>([]);
  const [ranAt, setRanAt] = useState<string | null>(null);
  const [securityLogs, setSecurityLogs] = useState<SecurityEvent[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Showstopper #5: Research-Grade RAG Ablation Benchmark
  const [runningAblation, setRunningAblation] = useState(false);
  const [ablation, setAblation] = useState<AblationReport | null>(null);

  function loadLogs() {
    fetch('/api/security/logs')
      .then((r) => r.json())
      .then((data) => setSecurityLogs(data.logs ?? []))
      .catch(() => {});
  }

  async function runAblation() {
    setRunningAblation(true);
    try {
      const res = await fetch('/api/verify/ablation', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as AblationReport;
        setAblation(data);
      }
    } finally {
      setRunningAblation(false);
    }
  }

  useEffect(() => {
    loadLogs();
    void runAblation();
  }, []);

  async function runSuite() {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/verify/run', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error('Verification suite failed.');
      setResults(data.results ?? []);
      setRanAt(data.ranAt ?? new Date().toISOString());
      loadLogs();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const passedCount = results.filter((r) => r.passed).length;
  const axisColor = darkMode ? '#94a3b8' : '#475569';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
            Verification Matrix & RAG Ablation Lab
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Executes SPPU Report acceptance tests (R1–R7) and mathematical Information Retrieval ablation benchmarks (Precision@3, MRR, Trap Demotion) live on FastAPI + FAISS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runAblation()}
            disabled={runningAblation}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
          >
            <FlaskConical className="h-3.5 w-3.5 text-amber-500" />
            {runningAblation ? 'Running Ablation...' : 'Re-Run 12-Query Ablation'}
          </button>

          <button
            type="button"
            onClick={() => void runSuite()}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white hover:bg-teal-500 disabled:opacity-60 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running 7 Tests...' : 'Run R1–R7 Acceptance Suite'}
          </button>
        </div>
      </div>

      {/* SHOWSTOPPER #5: RESEARCH-GRADE RAG ABLATION LAB */}
      {ablation && (
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0E1420]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Quantitative IR Ablation Study ({ablation.queryCount} Multilingual EN / HI / MR Queries · {ablation.indexType})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Compares surface keyword matching vs. raw FAISS dense retrieval vs. Offbeat Bharat Hybrid + Authenticity Re-Ranking.
              </p>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ablation.modes} margin={{ left: 0, right: 12, bottom: 8 }}>
                  <XAxis
                    dataKey="mode"
                    tickFormatter={(v) =>
                      v === 'lexical_only' ? 'Lexical Only' : v === 'dense_faiss' ? 'Dense FAISS' : 'Offbeat Hybrid'
                    }
                    tick={{ fill: axisColor, fontSize: 11 }}
                  />
                  <YAxis domain={[0, 100]} unit="%" tick={{ fill: axisColor, fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: darkMode ? '#0f172a' : '#ffffff',
                      borderColor: darkMode ? '#334155' : '#e2e8f0',
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="precisionAt3" name="Precision@3 (%)" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="mrr" name="MRR (%)" fill="#14b8a6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="trapDemotionRate" name="Trap Demotion (%)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Retrieval Architecture</th>
                    <th className="py-2 pr-3 text-right font-medium">P@3</th>
                    <th className="py-2 pr-3 text-right font-medium">MRR</th>
                    <th className="py-2 pr-3 text-right font-medium">Trap Filter</th>
                    <th className="py-2 text-right font-medium">Avg Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {ablation.modes.map((m) => (
                    <tr
                      key={m.mode}
                      className={m.mode === 'hybrid_authenticity' ? 'font-semibold text-teal-600 dark:text-teal-400' : ''}
                    >
                      <td className="py-2.5 pr-3">{m.label}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{m.precisionAt3}%</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{m.mrr}%</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{m.trapDemotionRate}%</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{m.avgLatencyMs}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-3 max-h-36 overflow-y-auto rounded-lg border border-slate-200 p-2.5 text-[11px] dark:border-slate-800">
                <p className="mb-1.5 font-medium text-slate-700 dark:text-slate-300">
                  Sample Query Top-1 Comparison (Lexical Baseline → Offbeat Hybrid):
                </p>
                {ablation.sampleBreakdowns.slice(0, 6).map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-b-0 dark:border-slate-800/70">
                    <span className="truncate max-w-[230px] text-slate-600 dark:text-slate-400">
                      <strong className="font-mono uppercase text-[10px] text-slate-500">[{b.language}]</strong> {b.query}
                    </span>
                    <span className="shrink-0 font-mono text-[10px]">
                      <span className="text-rose-500">{b.lexicalTop1.split(' ')[0]}</span>
                      {' → '}
                      <span className="text-teal-600 dark:text-teal-400 font-semibold">{b.hybridTop1.split(' ')[0]}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 7-Test Acceptance Matrix */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0E1420]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Automated Requirement Acceptance Matrix (R1 – R7 · Report Section 3.4)
          </h2>
          {results.length > 0 && (
            <span className="font-mono text-xs tabular-nums text-teal-600 dark:text-teal-400">
              {passedCount}/{results.length} passed
              {ranAt ? ` · ${new Date(ranAt).toLocaleTimeString()}` : ''}
            </span>
          )}
        </div>

        {error && <p className="mt-2 text-xs text-rose-500">{error}</p>}

        {results.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
            Click “Run R1–R7 Acceptance Suite” to execute live English, Hindi & Marathi retrieval, tourist-trap demotion, 1:1 citation grounding, India-bounded geocoding, prompt-injection defense, and cache consistency checks.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-medium">Test</th>
                  <th className="py-2 pr-3 font-medium">Req.</th>
                  <th className="py-2 pr-3 font-medium">Condition</th>
                  <th className="py-2 pr-3 font-medium">Observed Result</th>
                  <th className="py-2 pr-3 text-right font-medium">Time</th>
                  <th className="py-2 font-medium">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {results.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-3 font-mono font-semibold">{r.id}</td>
                    <td className="py-2.5 pr-3 font-mono text-slate-500 dark:text-slate-400">{r.requirement}</td>
                    <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">{r.condition}</td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">{r.actual}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-500">{r.latencyMs}ms</td>
                    <td className="py-2.5">
                      {r.passed ? (
                        <span className="inline-flex items-center gap-1 font-medium text-teal-600 dark:text-teal-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Pass
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-rose-500">
                          <XCircle className="h-3.5 w-3.5" />
                          Fail
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Tourism Concentration & Security Log */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0E1420]">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              India Domestic Tourism Concentration (2024)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Ministry of Tourism data motivating decentralized offbeat discovery.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Domestic Visits</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">2,948M</div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">UP + TN Share</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-amber-500">~32%</div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Taj Mahal FY25</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">6.26M</div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">GDP Share</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-teal-600 dark:text-teal-400">5.22%</div>
            </div>
          </div>

          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={tourismContext} margin={{ left: 4, right: 16 }}>
                <XAxis dataKey="label" tick={{ fill: axisColor, fontSize: 11 }} />
                <YAxis tick={{ fill: axisColor, fontSize: 11 }} unit="M" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: darkMode ? '#0f172a' : '#ffffff',
                    borderColor: darkMode ? '#334155' : '#e2e8f0',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="visitsM" name="Visits (Millions)" fill="#14b8a6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0E1420]">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Security Gateway Audit Log
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {securityLogs.length} blocked
            </span>
          </div>

          {securityLogs.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No blocked prompt-injection attempts recorded yet. Run the R1–R7 suite or test an unsafe query in Discover.
            </p>
          ) : (
            <div className="max-h-60 space-y-2.5 overflow-y-auto pr-1">
              {securityLogs.map((log) => (
                <div key={log.id} className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-rose-600 dark:text-rose-400">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {log.riskCategory}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-slate-700 dark:text-slate-300">{log.query}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{log.reason}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Scope & Academic Reference Footer Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#0E1420] dark:text-slate-400">
        <div className="flex flex-wrap justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Project Scope & Team (BE-B-37 · Python FastAPI + FAISS + React)
            </h2>
            <p className="leading-relaxed">
              Offbeat Bharat (JSPM’s BSIOTR, Wagholi, Pune · Guide: Prof. Smita Khairnar). Combines continuous regional scraping, 768-d FAISS vector search, multi-turn Gemini RAG citations, GI-tag craft recognition, Bhasha Voice Sahayak (EN/HI/MR), and overtourism decentralization analytics. Booking, ticketing, and payment processing are outside current scope.
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="font-medium text-slate-800 dark:text-slate-200">
              Abhijeet Lipne · Santosh Panke
            </p>
            <p className="font-medium text-slate-800 dark:text-slate-200">
              Kunal More · Sagar Shinde
            </p>
            <p className="mt-1 text-[11px]">Savitribai Phule Pune University · 2026–27</p>
          </div>
        </div>
      </section>
    </div>
  );
}
