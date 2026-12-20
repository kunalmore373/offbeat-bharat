import { useEffect, useState } from 'react';
import {
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { Award, Calendar, Compass, FileDown, Navigation, Sparkles, TrendingUp } from 'lucide-react';
import type {
  LanguageCode,
  LocalEvent,
  Place,
  SimulatorComparison,
  SlowCircuitPlan,
} from '../types/domain';
import { IndiaMap } from './IndiaMap';

interface SimulatorCircuitViewProps {
  places: Place[];
  events: LocalEvent[];
  language: LanguageCode;
  darkMode: boolean;
  seedCircuitPlaceIds: string[];
  onOpenPlace: (place: Place) => void;
}

const ORIGIN_OPTIONS = ['Pune', 'Mumbai', 'Delhi', 'Jaipur', 'Ahmedabad', 'Bengaluru', 'Kolkata', 'Guwahati'];

export function SimulatorCircuitView({
  places,
  events,
  language,
  darkMode,
  seedCircuitPlaceIds,
  onOpenPlace,
}: SimulatorCircuitViewProps) {
  const benchmarkHubs = places.filter((p) => p.isBenchmarkHub);
  const offbeatGems = places.filter((p) => !p.isBenchmarkHub);

  // Simulator state
  const [hubId, setHubId] = useState<string>(benchmarkHubs[0]?.id || 'place-mahabaleshwar-hub');
  const [travellers, setTravellers] = useState<number>(2);
  const [simDays, setSimDays] = useState<number>(3);
  const [comparison, setComparison] = useState<SimulatorComparison | null>(null);
  const [loadingSim, setLoadingSim] = useState(false);

  // Circuit Builder state
  const [originCity, setOriginCity] = useState<string>('Pune');
  const [circuitDays, setCircuitDays] = useState<number>(4);
  const [stateFilter, setStateFilter] = useState<string>('Maharashtra');
  const [selectedStopIds, setSelectedStopIds] = useState<string[]>(seedCircuitPlaceIds);
  const [circuit, setCircuit] = useState<SlowCircuitPlan | null>(null);
  const [loadingCircuit, setLoadingCircuit] = useState(false);

  const states = Array.from(new Set(offbeatGems.map((p) => p.state))).sort();

  useEffect(() => {
    if (seedCircuitPlaceIds.length > 0) {
      setSelectedStopIds(seedCircuitPlaceIds);
      void buildCircuit(seedCircuitPlaceIds, originCity, circuitDays, 'all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedCircuitPlaceIds]);

  async function runSimulator(nextHubId = hubId, nextTrav = travellers, nextDays = simDays) {
    setLoadingSim(true);
    try {
      const res = await fetch('/api/simulator/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hubId: nextHubId, travellers: nextTrav, days: nextDays }),
      });
      if (res.ok) {
        const data = (await res.json()) as SimulatorComparison;
        setComparison(data);
      }
    } finally {
      setLoadingSim(false);
    }
  }

  async function buildCircuit(
    placeIds = selectedStopIds,
    origin = originCity,
    days = circuitDays,
    stFilter = stateFilter,
  ) {
    setLoadingCircuit(true);
    try {
      const res = await fetch('/api/circuit/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          placeIds: placeIds.length >= 2 ? placeIds : undefined,
          originCity: origin,
          days,
          stateFilter: placeIds.length >= 2 ? undefined : stFilter,
          language,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as SlowCircuitPlan;
        setCircuit(data);
      }
    } finally {
      setLoadingCircuit(false);
    }
  }

  useEffect(() => {
    void runSimulator();
    if (seedCircuitPlaceIds.length === 0) {
      void buildCircuit([], 'Pune', 4, 'Maharashtra');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function exportPrintablePdfDossier() {
    if (!circuit) return;
    const win = window.open('', '_blank', 'width=920,height=780');
    if (!win) return;

    const stopsHtml = circuit.stops
      .map(
        (st) => `
        <div style="border:1px solid #cbd5e1;border-radius:10px;padding:14px;margin-bottom:14px;page-break-inside:avoid;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;">
            <h3 style="margin:0;font-size:16px;color:#0f172a;">Stop ${st.order}: ${st.place.name} (${st.place.district}, ${st.place.state})</h3>
            <span style="font-family:monospace;font-size:12px;color:#0d9488;font-weight:700;">Authenticity ${st.place.authenticity.total}/100</span>
          </div>
          <p style="margin:4px 0 8px;font-size:12px;color:#475569;">
            Leg: ${st.legDistanceKm} km (~${st.legDriveHours} hrs) · Budget: ₹${st.place.costEstimate.budgetPerDayInr}–₹${st.place.costEstimate.midPerDayInr}/day
            ${st.place.giTag ? ` · <strong>${st.place.giTag}</strong>` : ''}
          </p>
          ${st.dayPlan
            .map(
              (dp) => `
              <div style="margin-top:6px;padding-left:10px;border-left:3px solid #14b8a6;">
                <div style="font-size:12px;font-weight:600;color:#0f172a;">${dp.dayLabel}: ${dp.headline}</div>
                <div style="font-size:12px;color:#334155;">${dp.activities}</div>
                <div style="font-size:11px;color:#64748b;">Stay: ${dp.staySuggestion}</div>
              </div>`,
            )
            .join('')}
        </div>`,
      )
      .join('');

    win.document.write(`<!doctype html>
      <html>
        <head>
          <title>${circuit.title} — Offbeat Bharat Dossier</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; padding: 28px; color: #0f172a; max-width: 820px; margin: 0 auto; }
            @media print { button { display: none; } body { padding: 12px; } }
          </style>
        </head>
        <body>
          <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0d9488;padding-bottom:12px;margin-bottom:16px;">
            <div>
              <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#0d9488;font-weight:700;">Offbeat Bharat · Grounded Slow-Travel Dossier</div>
              <h1 style="margin:4px 0;font-size:22px;">${circuit.title}</h1>
              <div style="font-size:12px;color:#475569;">Origin: ${circuit.originCity} · Total Distance: ${circuit.totalDistanceKm} km (~${circuit.totalDriveHours} hrs drive) · Est. Spend: ₹${circuit.estimatedBudgetPerPersonInr.toLocaleString('en-IN')}/person (₹${circuit.estimatedLocalArtisanRetentionInr.toLocaleString('en-IN')} retained locally)</div>
            </div>
            <button onclick="window.print()" style="background:#0d9488;color:white;border:none;border-radius:6px;padding:8px 14px;font-weight:600;cursor:pointer;">Print / Save PDF</button>
          </div>
          <p style="font-size:13px;line-height:1.5;color:#334155;">${circuit.narrativeSummary}</p>
          ${stopsHtml}
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;font-size:12px;">
            <strong>Responsible Community Travel Guidelines:</strong>
            <ul style="margin:6px 0 0;padding-left:18px;color:#334155;">
              ${circuit.responsibleTravelTips.map((t) => `<li>${t}</li>`).join('')}
            </ul>
          </div>
          <p style="margin-top:16px;font-size:10px;color:#64748b;">Generated by Offbeat Bharat (FastAPI + FAISS + Gemini Grounded RAG · Project BE-B-37, SPPU). Discovery guide only — no booking or payment processing.</p>
        </body>
      </html>`);
    win.document.close();
  }

  const axisColor = darkMode ? '#94a3b8' : '#475569';

  return (
    <div className="space-y-8">
      {/* SECTION 1: SHOWSTOPPER #2 — OVERTOURISM VS OFFBEAT IMPACT SIMULATOR */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
              Overtourism vs. Offbeat Impact Simulator
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Quantifies how shifting footfall away from congested Top-10 hubs boosts local village & GI-artisan income while cutting crowd stress.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select crowded benchmark hub"
              value={hubId}
              onChange={(e) => {
                setHubId(e.target.value);
                void runSimulator(e.target.value, travellers, simDays);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-teal-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              {benchmarkHubs.map((h) => (
                <option key={h.id} value={h.id}>
                  Compare: {h.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Number of travellers"
              value={travellers}
              onChange={(e) => {
                const n = Number(e.target.value);
                setTravellers(n);
                void runSimulator(hubId, n, simDays);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              {[1, 2, 4, 6].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'Traveller' : 'Travellers'}
                </option>
              ))}
            </select>

            <select
              aria-label="Trip days"
              value={simDays}
              onChange={(e) => {
                const d = Number(e.target.value);
                setSimDays(d);
                void runSimulator(hubId, travellers, d);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              {[2, 3, 5, 7].map((d) => (
                <option key={d} value={d}>
                  {d} Days
                </option>
              ))}
            </select>
          </div>
        </div>

        {loadingSim && !comparison ? (
          <p className="text-xs text-slate-500">Computing economic & crowd decentralization metrics...</p>
        ) : (
          comparison && (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
              {/* 5-Axis Radar Chart */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0E1420]">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    5-Axis Authenticity & Sustainability Radar
                  </h2>
                  <span className="font-mono text-xs text-teal-600 dark:text-teal-400">
                    +{comparison.impact.crowdReliefPct} pts Peace Gain
                  </span>
                </div>

                <div className="mt-2 h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={comparison.radar} outerRadius="74%">
                      <PolarGrid stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                      <PolarAngleAxis dataKey="axis" tick={{ fill: axisColor, fontSize: 11 }} />
                      <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fill: axisColor, fontSize: 9 }} />
                      <Radar
                        name={comparison.hub.name.replace(' (Benchmark)', '').replace(' (Benchmark Hub)', '')}
                        dataKey="hubScore"
                        stroke="#f43f5e"
                        fill="#f43f5e"
                        fillOpacity={0.22}
                      />
                      <Radar
                        name={comparison.topAlternative.name}
                        dataKey="offbeatScore"
                        stroke="#14b8a6"
                        fill="#14b8a6"
                        fillOpacity={0.34}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: darkMode ? '#0f172a' : '#ffffff',
                          borderColor: darkMode ? '#334155' : '#e2e8f0',
                          fontSize: 12,
                        }}
                      />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Impact KPIs + Recommended Alternatives */}
              <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0E1420]">
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                      <p className="text-[11px] text-slate-500">Trip Savings</p>
                      <p className="mt-1 font-mono text-base font-semibold tabular-nums text-teal-600 dark:text-teal-400">
                        ₹{comparison.impact.tripSavingsInr.toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                      <p className="text-[11px] text-slate-500">Local Village Spend</p>
                      <p className="mt-1 font-mono text-base font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                        ₹{comparison.impact.offbeatLocalRetentionInr.toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                      <p className="text-[11px] text-slate-500">Artisan Income Lift</p>
                      <p className="mt-1 font-mono text-base font-semibold tabular-nums text-teal-600 dark:text-teal-400">
                        +{comparison.impact.artisanIncomeBoostPct}%
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                      <p className="text-[11px] text-slate-500">Hub vs Gem Score</p>
                      <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {comparison.hub.authenticity.total} → {comparison.topAlternative.authenticity.total}
                      </p>
                    </div>
                  </div>

                  <p className="rounded-lg border border-teal-500/25 bg-teal-500/5 p-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    <TrendingUp className="mr-1.5 inline h-3.5 w-3.5 text-teal-500" />
                    {comparison.summary}
                  </p>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Top 3 Decentralization Alternatives:
                    </p>
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      {comparison.alternatives.map((alt) => (
                        <button
                          key={alt.id}
                          type="button"
                          onClick={() => onOpenPlace(alt)}
                          className="rounded-lg border border-slate-200 p-3 text-left text-xs transition-colors hover:border-teal-500/40 dark:border-slate-800"
                        >
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{alt.name}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{alt.state}</p>
                          <p className="mt-1.5 font-mono text-[11px] text-teal-600 dark:text-teal-400">
                            Score {alt.authenticity.total}/100 · {alt.localRetentionPct ?? 82}% local
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )
        )}
      </section>

      {/* SECTION 2: SHOWSTOPPER #3 — MULTI-STOP SLOW-TRAVEL ROAD CIRCUIT BUILDER & PDF DOSSIER */}
      <section className="space-y-5 border-t border-slate-200 pt-8 dark:border-slate-800">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Slow-Travel Road Circuit Architect & PDF Dossier
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Computes nearest-neighbor road routing via OSRM, aligns local weekly haats & festivals, and exports a printable trip dossier.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Origin city"
              value={originCity}
              onChange={(e) => {
                setOriginCity(e.target.value);
                void buildCircuit(selectedStopIds, e.target.value, circuitDays, stateFilter);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              {ORIGIN_OPTIONS.map((city) => (
                <option key={city} value={city}>
                  Start: {city}
                </option>
              ))}
            </select>

            <select
              aria-label="Target state cluster"
              value={stateFilter}
              onChange={(e) => {
                setSelectedStopIds([]);
                setStateFilter(e.target.value);
                void buildCircuit([], originCity, circuitDays, e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">Pan-India Closest Gems</option>
              {states.map((st) => (
                <option key={st} value={st}>
                  {st} Cluster
                </option>
              ))}
            </select>

            <select
              aria-label="Circuit duration"
              value={circuitDays}
              onChange={(e) => {
                const d = Number(e.target.value);
                setCircuitDays(d);
                void buildCircuit(selectedStopIds, originCity, d, stateFilter);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              {[2, 3, 4, 5, 6].map((d) => (
                <option key={d} value={d}>
                  {d}-Day Circuit
                </option>
              ))}
            </select>

            {circuit && (
              <button
                type="button"
                onClick={exportPrintablePdfDossier}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-500"
              >
                <FileDown className="h-3.5 w-3.5" />
                Export Printable PDF Dossier
              </button>
            )}
          </div>
        </div>

        {loadingCircuit && !circuit ? (
          <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
            <Sparkles className="h-4 w-4 text-teal-500 animate-spin" />
            <span>Computing optimal road route & community itinerary...</span>
          </div>
        ) : (
          circuit && (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="space-y-3">
                <IndiaMap
                  places={places}
                  events={events}
                  selectedPlaceId={null}
                  routeGeometry={circuit.routeGeometry}
                  originPoint={{ label: circuit.originCity, coords: circuit.originCoords }}
                  orderedStopIds={circuit.stops.map((s) => s.place.id)}
                  showEvents={true}
                  showBenchmarks={false}
                  darkMode={darkMode}
                  onSelectPlace={onOpenPlace}
                  className="h-[460px]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Navigation className="h-3.5 w-3.5 text-teal-500" />
                    {circuit.routingSource === 'osrm_live'
                      ? 'Live OSRM Highway Geometry'
                      : 'Geodesic Road Route'}
                    {' · '}
                    {circuit.totalDistanceKm} km (~{circuit.totalDriveHours} hrs total drive)
                  </span>
                  <span className="font-mono">
                    Est. ₹{circuit.estimatedBudgetPerPersonInr.toLocaleString('en-IN')}/person
                  </span>
                </div>
              </div>

              <div className="flex max-h-[500px] flex-col space-y-4 overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0E1420]">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {circuit.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {circuit.narrativeSummary}
                  </p>
                </div>

                <div className="space-y-3">
                  {circuit.stops.map((st) => (
                    <div
                      key={st.place.id}
                      className="rounded-lg border border-slate-200 p-3.5 text-xs dark:border-slate-800"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenPlace(st.place)}
                          className="text-left font-semibold text-slate-900 hover:text-teal-600 dark:text-slate-100 dark:hover:text-teal-400"
                        >
                          Stop {st.order}: {st.place.name} ({st.place.state})
                        </button>
                        <span className="font-mono text-[11px] text-slate-500">
                          {st.legDistanceKm} km · {st.legDriveHours}h
                        </span>
                      </div>

                      {st.place.giTag && (
                        <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                          <Award className="h-3 w-3 shrink-0" />
                          {st.place.giTag}
                        </p>
                      )}

                      <div className="mt-2 space-y-2 border-l-2 border-teal-500/40 pl-3">
                        {st.dayPlan.map((dp) => (
                          <div key={dp.dayLabel}>
                            <p className="font-medium text-slate-800 dark:text-slate-200">
                              <span className="font-mono text-teal-600 dark:text-teal-400">{dp.dayLabel}:</span>{' '}
                              {dp.headline}
                            </p>
                            <p className="mt-0.5 text-slate-600 dark:text-slate-400">{dp.activities}</p>
                            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                              <Compass className="h-3 w-3 text-teal-500" />
                              Stay: {dp.staySuggestion}
                            </p>
                          </div>
                        ))}
                      </div>

                      {st.linkedEvents.length > 0 && (
                        <p className="mt-2 flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                          <Calendar className="h-3 w-3 shrink-0" />
                          Linked Event: {st.linkedEvents[0].title} ({st.linkedEvents[0].monthOrCadence})
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )
        )}
      </section>
    </div>
  );
}
