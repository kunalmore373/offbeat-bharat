import { useState } from 'react';
import { Calendar, Search } from 'lucide-react';
import type { LanguageCode, LocalEvent, Place } from '../types/domain';
import { IndiaMap } from './IndiaMap';

interface MapAtlasViewProps {
  places: Place[];
  events: LocalEvent[];
  language: LanguageCode;
  darkMode: boolean;
  onOpenPlace: (place: Place) => void;
}

export function MapAtlasView({
  places,
  events,
  language,
  darkMode,
  onOpenPlace,
}: MapAtlasViewProps) {
  const [showEvents, setShowEvents] = useState(true);
  const [showBenchmarks, setShowBenchmarks] = useState(true);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [geoInput, setGeoInput] = useState('');
  const [geoResult, setGeoResult] = useState<string | null>(null);
  const [geocoding, setGeocoding] = useState(false);

  async function handleGeocode(e: React.FormEvent) {
    e.preventDefault();
    const q = geoInput.trim();
    if (!q) return;
    setGeocoding(true);
    setGeoResult(null);
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Place not found.');
      setGeoResult(`${data.displayName} (${data.lat}, ${data.lng})${data.cached ? ' · cached' : ' · live OSM'}`);
      const match = places.find((p) => p.name.toLowerCase().includes(q.toLowerCase()) || q.toLowerCase().includes(p.district.toLowerCase()));
      if (match) setSelectedPlaceId(match.id);
    } catch (err) {
      setGeoResult((err as Error).message);
    } finally {
      setGeocoding(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
            {language === 'mr'
              ? 'इंटरॅक्टिव्ह भारत मानचित्र आणि स्थानिक उत्सव'
              : language === 'hi'
                ? 'इंटरैक्टिव भारत मानचित्र एवं उत्सव'
                : 'Interactive India Atlas'}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Explore geocoded hidden gems, local festivals, weekly markets, and tourist-hub comparisons across India.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowEvents((v) => !v)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showEvents
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-400'
            }`}
          >
            Events ({events.length})
          </button>
          <button
            type="button"
            onClick={() => setShowBenchmarks((v) => !v)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showBenchmarks
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                : 'border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-400'
            }`}
          >
            Benchmark Hubs
          </button>
        </div>
      </div>

      {/* Geocode Search Bar */}
      <form onSubmit={handleGeocode} className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={geoInput}
            onChange={(e) => setGeoInput(e.target.value)}
            aria-label="Geocode Indian location"
            placeholder="Geocode any Indian town (e.g. Chanderi, Hampi, Orchha)..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        <button
          type="submit"
          disabled={geocoding || !geoInput.trim()}
          className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 whitespace-nowrap"
        >
          {geocoding ? 'Geocoding...' : 'Locate'}
        </button>
        {geoResult && <span className="text-xs text-teal-600 dark:text-teal-400">{geoResult}</span>}
      </form>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <IndiaMap
          places={places}
          events={events}
          selectedPlaceId={selectedPlaceId}
          showEvents={showEvents}
          showBenchmarks={showBenchmarks}
          darkMode={darkMode}
          onSelectPlace={(p) => {
            setSelectedPlaceId(p.id);
            onOpenPlace(p);
          }}
          className="h-[520px] lg:h-[600px]"
        />

        <aside className="flex max-h-[600px] flex-col rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0E1420]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Local Events & Weekly Markets
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Select an event to focus the map and open its destination dossier.
          </p>

          <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
            {events.map((evt) => {
              const target = places.find((p) => p.id === evt.placeId);
              return (
                <button
                  key={evt.id}
                  type="button"
                  onClick={() => {
                    if (target) {
                      setSelectedPlaceId(target.id);
                      onOpenPlace(target);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 p-3 text-left text-xs transition-colors hover:border-amber-500/40 dark:border-slate-800"
                >
                  <p className="font-medium text-slate-900 dark:text-slate-100">
                    {language === 'mr'
                      ? evt.titleMr || evt.titleHi || evt.title
                      : language === 'hi'
                        ? evt.titleHi
                        : evt.title}
                  </p>
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                    <Calendar className="h-3 w-3 shrink-0" />
                    <span className="truncate">{evt.monthOrCadence}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {evt.placeName}, {evt.state}
                  </p>
                </button>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
}
