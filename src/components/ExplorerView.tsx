import { useMemo, useState } from 'react';
import { Award, Bookmark, Search } from 'lucide-react';
import type { LanguageCode, Place, TripFilters } from '../types/domain';
import { TerrainArt } from './TerrainArt';

interface ExplorerViewProps {
  places: Place[];
  language: LanguageCode;
  filters: TripFilters;
  onFiltersChange: (filters: TripFilters) => void;
  savedIds: Set<string>;
  onToggleSave: (placeId: string) => void;
  onOpenPlace: (place: Place) => void;
}

export function ExplorerView({
  places,
  language,
  filters,
  onFiltersChange,
  savedIds,
  onToggleSave,
  onOpenPlace,
}: ExplorerViewProps) {
  const [search, setSearch] = useState('');
  const [onlySaved, setOnlySaved] = useState(false);
  const [showBenchmarks, setShowBenchmarks] = useState(true);

  const states = useMemo(() => {
    const uniq = Array.from(new Set(places.map((p) => p.state))).sort();
    return uniq;
  }, [places]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return places.filter((p) => {
      if (!showBenchmarks && p.isBenchmarkHub) return false;
      if (onlySaved && !savedIds.has(p.id)) return false;
      if (filters.budget !== 'all' && p.budget !== filters.budget) return false;
      if (filters.type !== 'all' && p.type !== filters.type) return false;
      if (filters.duration !== 'all' && p.duration !== filters.duration) return false;
      if (filters.season !== 'all' && p.season !== filters.season && p.season !== 'year_round') return false;
      if (filters.state && filters.state !== 'all' && p.state !== filters.state) return false;
      if (q) {
        const hay = `${p.name} ${p.nameHi} ${p.district} ${p.state} ${p.summary} ${p.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [places, search, onlySaved, showBenchmarks, filters, savedIds]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
            {language === 'mr'
              ? 'रँक केलेली ऑफबीट ठिकाणे'
              : language === 'hi'
                ? 'रैंक किए गए गंतव्य'
                : 'Ranked Destination Explorer'}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Sorted automatically by authenticity score combining source diversity, offbeat signals, and post-trip feedback.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          <span>{filtered.length} shown</span>
          <span aria-hidden="true">·</span>
          <span>{savedIds.size} saved</span>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search destinations"
            placeholder="Search village, state, craft, stepwell..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <select
          aria-label="Filter state"
          value={filters.state || 'all'}
          onChange={(e) => onFiltersChange({ ...filters, state: e.target.value })}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-teal-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
        >
          <option value="all">All states</option>
          {states.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter duration"
          value={filters.duration}
          onChange={(e) => onFiltersChange({ ...filters, duration: e.target.value as TripFilters['duration'] })}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-teal-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
        >
          <option value="all">Any duration</option>
          <option value="day">Day trip</option>
          <option value="weekend">Weekend</option>
          <option value="extended">4–6 days</option>
        </select>

        <button
          type="button"
          onClick={() => setOnlySaved((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            onlySaved
              ? 'border-teal-500/40 bg-teal-500/15 text-teal-700 dark:text-teal-300'
              : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900'
          }`}
        >
          <Bookmark className="h-3.5 w-3.5" />
          Saved ({savedIds.size})
        </button>

        <button
          type="button"
          onClick={() => setShowBenchmarks((v) => !v)}
          className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            showBenchmarks
              ? 'border-slate-300 bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
              : 'border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-400'
          }`}
        >
          {showBenchmarks ? 'Hide Benchmarks' : 'Show Benchmarks'}
        </button>
      </div>

      {/* Destination Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 py-14 text-center dark:border-slate-800">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No destinations match the current filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setOnlySaved(false);
              onFiltersChange({ budget: 'all', type: 'all', duration: 'all', season: 'all', state: 'all' });
            }}
            className="mt-3 rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white hover:bg-teal-500"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((place) => {
            const saved = savedIds.has(place.id);
            return (
              <article
                key={place.id}
                className="flex flex-col rounded-xl border border-slate-200 bg-white transition-colors hover:border-teal-500/40 dark:border-slate-800 dark:bg-[#0E1420] dark:hover:border-teal-500/40"
              >
                <div className="p-3 pb-0">
                  <TerrainArt
                    motif={place.motif}
                    label={place.state}
                    elevation={place.elevationOrContext}
                    score={place.authenticity.total}
                    isBenchmark={place.isBenchmarkHub}
                    className="h-28"
                  />
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {language === 'mr'
                        ? place.nameMr || place.nameHi || place.name
                        : language === 'hi'
                          ? place.nameHi
                          : place.name}
                    </h2>
                    <button
                      type="button"
                      onClick={() => onToggleSave(place.id)}
                      aria-label={saved ? `Unsave ${place.name}` : `Save ${place.name}`}
                      className="rounded p-1 text-slate-400 hover:text-teal-500"
                    >
                      <Bookmark className={`h-4 w-4 ${saved ? 'fill-teal-500 text-teal-500' : ''}`} />
                    </button>
                  </div>

                  {/* Clean unboxed metadata per Zero-Pill Discipline */}
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {place.district} · {place.type} · {place.bestMonths}
                    {place.origin === 'scraped' ? ' · Auto-scraped' : ''}
                  </p>

                  {place.giTag && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                      <Award className="h-3 w-3 shrink-0" />
                      <span className="truncate">{place.giTag}</span>
                    </p>
                  )}

                  <p className="mt-2.5 line-clamp-3 flex-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {language === 'mr'
                      ? place.summaryMr || place.summaryHi || place.summary
                      : language === 'hi'
                        ? place.summaryHi
                        : place.summary}
                  </p>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      ₹{place.costEstimate.budgetPerDayInr.toLocaleString('en-IN')}/day
                      {place.reviewCount > 0 ? ` · ${place.avgUserRating}★ (${place.reviewCount})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenPlace(place)}
                      className="font-medium text-teal-600 hover:text-teal-500 dark:text-teal-400"
                    >
                      Inspect
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
