import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import type {
  CraftLensPreset,
  LanguageCode,
  LocalEvent,
  PipelineStatus,
  Place,
  TripFilters,
} from './types/domain';
import { DiscoverView } from './components/DiscoverView';
import { CraftLensView } from './components/CraftLensView';
import { SimulatorCircuitView } from './components/SimulatorCircuitView';
import { ExplorerView } from './components/ExplorerView';
import { MapAtlasView } from './components/MapAtlasView';
import { PipelineView } from './components/PipelineView';
import { VerifyView } from './components/VerifyView';
import { PlaceDossierModal } from './components/PlaceDossierModal';

type TabKey = 'discover' | 'craft' | 'simulator' | 'explorer' | 'map' | 'pipeline' | 'verify';

const NAV_ITEMS: Array<{ key: TabKey; label: string }> = [
  { key: 'discover', label: 'Discover' },
  { key: 'craft', label: 'Craft Lens' },
  { key: 'simulator', label: 'Simulator' },
  { key: 'explorer', label: 'Explorer' },
  { key: 'map', label: 'Map' },
  { key: 'pipeline', label: 'Pipeline' },
  { key: 'verify', label: 'Verify' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('discover');
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('offbeat_theme');
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  const [places, setPlaces] = useState<Place[]>([]);
  const [events, setEvents] = useState<LocalEvent[]>([]);
  const [pipeline, setPipeline] = useState<PipelineStatus | null>(null);
  const [tourismContext, setTourismContext] = useState<Array<{ label: string; visitsM: number; share: number }>>([]);
  const [craftPresets, setCraftPresets] = useState<CraftLensPreset[]>([]);
  const [seedCircuitIds, setSeedCircuitIds] = useState<string[]>([]);
  const [loadingBoot, setLoadingBoot] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  const [filters, setFilters] = useState<TripFilters>({
    budget: 'all',
    type: 'all',
    duration: 'all',
    season: 'all',
    state: 'all',
  });

  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);

  const [savedIds, setSavedIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('offbeat_saved_ids');
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });

  const [travellerName, setTravellerName] = useState<string>(() => {
    try {
      return localStorage.getItem('offbeat_profile_name') || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('offbeat_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem('offbeat_saved_ids', JSON.stringify(Array.from(savedIds)));
    } catch {
      // ignore storage errors
    }
  }, [savedIds]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/bootstrap')
      .then((res) => {
        if (!res.ok) throw new Error('Unable to connect to Offbeat Bharat FastAPI server.');
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setPlaces(data.places ?? []);
        setEvents(data.events ?? []);
        setPipeline(data.pipeline ?? null);
        setTourismContext(data.tourismContext ?? []);
        setCraftPresets(data.craftPresets ?? []);
      })
      .catch((err) => {
        if (!cancelled) setBootError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoadingBoot(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function toggleSave(placeId: string) {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(placeId)) next.delete(placeId);
      else next.add(placeId);
      return next;
    });
  }

  function handlePlaceUpdated(updated: Place) {
    setPlaces((prev) => {
      const mapped = prev.map((p) => (p.id === updated.id ? updated : p));
      return mapped.sort((a, b) => b.authenticity.total - a.authenticity.total);
    });
  }

  function handleBuildCircuit(placeIds: string[]) {
    setSeedCircuitIds(placeIds);
    setActiveTab('simulator');
  }

  return (
    <div className="min-h-screen bg-[#F6F8FB] text-slate-900 transition-colors dark:bg-[#090D14] dark:text-slate-100">
      {/* Clean 3-Zone Sticky Header */}
      <header className="sticky top-0 z-50 border-b border-slate-200/85 bg-[#F6F8FB]/92 backdrop-blur-md dark:border-slate-800/90 dark:bg-[#090D14]/92">
        <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-6 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('discover')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-white"
          >
            Offbeat Bharat
          </button>

          <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-5">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-teal-600 dark:text-teal-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-teal-500" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'simulator' ? 'discover' : 'simulator')}
            className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-teal-500 whitespace-nowrap shrink-0"
          >
            {activeTab === 'simulator' ? 'Ask Guide' : 'Impact & Circuit'}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1380px] px-4 py-6 pb-24 sm:px-6 lg:pb-10">
        {loadingBoot ? (
          <div className="space-y-4 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            <p>Connecting to Python FastAPI + FAISS vector store...</p>
          </div>
        ) : bootError ? (
          <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-600 dark:text-rose-300">
            {bootError}
          </div>
        ) : (
          <>
            {activeTab === 'discover' && (
              <DiscoverView
                places={places}
                events={events}
                language={language}
                onLanguageChange={setLanguage}
                filters={filters}
                onFiltersChange={setFilters}
                savedIds={savedIds}
                onToggleSave={toggleSave}
                onOpenPlace={(p) => setSelectedPlaceId(p.id)}
                onBuildCircuitFromPlaces={handleBuildCircuit}
                darkMode={darkMode}
              />
            )}

            {activeTab === 'craft' && (
              <CraftLensView
                presets={craftPresets}
                language={language}
                onOpenPlace={(p) => setSelectedPlaceId(p.id)}
                onBuildCircuit={handleBuildCircuit}
              />
            )}

            {activeTab === 'simulator' && (
              <SimulatorCircuitView
                places={places}
                events={events}
                language={language}
                darkMode={darkMode}
                seedCircuitPlaceIds={seedCircuitIds}
                onOpenPlace={(p) => setSelectedPlaceId(p.id)}
              />
            )}

            {activeTab === 'explorer' && (
              <ExplorerView
                places={places}
                language={language}
                filters={filters}
                onFiltersChange={setFilters}
                savedIds={savedIds}
                onToggleSave={toggleSave}
                onOpenPlace={(p) => setSelectedPlaceId(p.id)}
              />
            )}

            {activeTab === 'map' && (
              <MapAtlasView
                places={places}
                events={events}
                language={language}
                darkMode={darkMode}
                onOpenPlace={(p) => setSelectedPlaceId(p.id)}
              />
            )}

            {activeTab === 'pipeline' && pipeline && (
              <PipelineView
                status={pipeline}
                onStatusUpdated={setPipeline}
                onPlacesUpdated={setPlaces}
                darkMode={darkMode}
              />
            )}

            {activeTab === 'verify' && (
              <VerifyView tourismContext={tourismContext} darkMode={darkMode} />
            )}
          </>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200/80 py-5 pb-24 text-xs text-slate-500 dark:border-slate-800/80 dark:text-slate-400 lg:pb-6">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <span>Offbeat Bharat · FastAPI + FAISS + React</span>
            <span aria-hidden="true">·</span>
            <span>SPPU Final Year Project BE-B-37 (Discovery prototype)</span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              <span className="sr-only">Traveller display name</span>
              <input
                type="text"
                value={travellerName}
                onChange={(e) => {
                  const val = e.target.value;
                  setTravellerName(val);
                  try {
                    localStorage.setItem('offbeat_profile_name', val);
                  } catch {
                    // ignore
                  }
                }}
                placeholder="Traveller name"
                className="w-32 rounded-md border border-slate-200 bg-transparent px-2 py-1 text-xs text-slate-700 outline-none focus:border-teal-500 dark:border-slate-800 dark:text-slate-300"
              />
            </label>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{darkMode ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile / Tablet Horizontally Scrollable Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-50 flex h-14 items-center gap-1 overflow-x-auto border-t border-slate-200 bg-[#F6F8FB]/95 px-2 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-[#090D14]/95"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveTab(item.key)}
              className={`flex h-full shrink-0 items-center justify-center px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'text-teal-600 dark:text-teal-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <PlaceDossierModal
        placeId={selectedPlaceId}
        language={language}
        isSaved={selectedPlaceId ? savedIds.has(selectedPlaceId) : false}
        defaultAuthor={travellerName}
        onToggleSave={toggleSave}
        onClose={() => setSelectedPlaceId(null)}
        onPlaceUpdated={handlePlaceUpdated}
      />
    </div>
  );
}
