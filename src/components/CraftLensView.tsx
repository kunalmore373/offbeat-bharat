import { useEffect, useState } from 'react';
import { Award, Camera, CheckCircle2, Sparkles, Upload } from 'lucide-react';
import type { CraftLensPreset, CraftLensResult, LanguageCode, Place } from '../types/domain';
import { TerrainArt } from './TerrainArt';

interface CraftLensViewProps {
  presets: CraftLensPreset[];
  language: LanguageCode;
  onOpenPlace: (place: Place) => void;
  onBuildCircuit: (placeIds: string[]) => void;
}

export function CraftLensView({
  presets,
  language,
  onOpenPlace,
  onBuildCircuit,
}: CraftLensViewProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(presets[0]?.id || 'paithani');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<CraftLensResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runPresetAnalysis(presetId: string) {
    setSelectedPresetId(presetId);
    setPreviewDataUrl(null);
    setAnalyzing(true);
    setError(null);
    try {
      const res = await fetch('/api/craft-lens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presetId, language }),
      });
      if (!res.ok) throw new Error('Could not analyze heritage craft.');
      const data = (await res.json()) as CraftLensResult;
      setResult(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  }

  useEffect(() => {
    if (presets.length > 0 && !result && !previewDataUrl) {
      void runPresetAnalysis(presets[1]?.id || presets[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presets.length]);

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      const dataUrl = String(reader.result || '');
      setPreviewDataUrl(dataUrl);
      setAnalyzing(true);
      try {
        const res = await fetch('/api/craft-lens', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: dataUrl,
            mimeType: file.type || 'image/jpeg',
            language,
          }),
        });
        if (!res.ok) throw new Error('Multimodal craft analysis failed.');
        const data = (await res.json()) as CraftLensResult;
        setResult(data);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setAnalyzing(false);
      }
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
            {language === 'mr'
              ? 'मल्टीमॉडल हस्तकला आणि जीआय वारसा लेन्स'
              : language === 'hi'
                ? 'मल्टीमॉडल शिल्प एवं जीआई विरासत लेंस'
                : 'Multimodal Craft & GI-Tag Heritage Lens'}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Upload a photo of any traditional Indian textile, painting, or stepwell — or test a verified GI-tag craft card — to trace its authentic artisan village.
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-500">
          <Upload className="h-3.5 w-3.5" />
          <span>Upload Craft / Heritage Photo</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => void handleFileUpload(e.target.files?.[0])}
          />
        </label>
      </div>

      {/* 5 Instant GI-Tag Demo Cards */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Instant Viva Demo Presets (GI-Registered Living Traditions):
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {presets.map((pr) => {
            const active = !previewDataUrl && selectedPresetId === pr.id;
            return (
              <button
                key={pr.id}
                type="button"
                onClick={() => void runPresetAnalysis(pr.id)}
                className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all ${
                  active
                    ? 'border-teal-500 bg-teal-500/10 shadow-sm'
                    : 'border-slate-200 bg-white hover:border-teal-500/40 dark:border-slate-800 dark:bg-[#0E1420]'
                }`}
              >
                <div>
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                    <Award className="h-3 w-3 shrink-0" />
                    {pr.giTag}
                  </span>
                  <h2 className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {pr.title}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {pr.subtitle}
                  </p>
                </div>
                <p className="mt-2.5 font-mono text-[10px] text-teal-600 dark:text-teal-400">
                  {pr.regionLabel}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {error && <p className="text-xs text-rose-500">{error}</p>}

      {/* Result Split: Artisan Craft Passport + Matched FAISS Villages */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0E1420]">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-600 dark:text-teal-400">
                <Camera className="h-3.5 w-3.5" />
                {result?.usedGemini ? 'Gemini Multimodal Vision + FAISS Grounded' : 'Verified GI Craft Knowledge Dossier'}
              </span>
              <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">
                {analyzing ? 'Identifying craft lineage...' : result?.craftName ?? 'Select a craft'}
              </h2>
              {result && (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {result.traditionCategory} · {result.originState}
                </p>
              )}
            </div>

            {result && (
              <div className="text-right">
                <span className="font-mono text-lg font-semibold tabular-nums text-teal-600 dark:text-teal-400">
                  {result.confidencePct}%
                </span>
                <p className="text-[10px] text-slate-500">Match Confidence</p>
              </div>
            )}
          </div>

          {previewDataUrl && (
            <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
              <img
                src={previewDataUrl}
                alt="Uploaded craft specimen"
                className="max-h-56 w-full object-cover"
              />
            </div>
          )}

          {analyzing ? (
            <div className="flex items-center gap-2 py-10 text-xs text-slate-500">
              <Sparkles className="h-4 w-4 text-teal-500 animate-spin" />
              <span>Running multimodal visual perception & matching artisan clusters...</span>
            </div>
          ) : (
            result && (
              <>
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-300">
                    <Award className="h-4 w-4 shrink-0" />
                    <span>GI-Tag & Lineage: {result.giTag}</span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-700 dark:text-slate-300">
                    {result.culturalStory}
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Traditional Materials & Tools
                    </h3>
                    <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                      {result.artisanMaterials.map((mat) => (
                        <li key={mat} className="flex items-center gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-500" />
                          <span>{mat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      How Travellers Verify Authenticity
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {result.howToVerifyAuthentic}
                    </p>
                  </div>
                </div>
              </>
            )
          )}
        </section>

        {/* Matched Offbeat Artisan Villages */}
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0E1420]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Where to Experience This Craft Firsthand
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Zero-middlemen artisan villages retrieved from the Offbeat Bharat FAISS store.
              </p>
            </div>
            {result && result.matchedPlaces.length > 0 && (
              <button
                type="button"
                onClick={() => onBuildCircuit(result.matchedPlaces.map((p) => p.id))}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 whitespace-nowrap"
              >
                Plan Craft Circuit
              </button>
            )}
          </div>

          <div className="space-y-3">
            {(result?.matchedPlaces ?? []).map((place) => (
              <div
                key={place.id}
                className="overflow-hidden rounded-xl border border-slate-200 transition-colors hover:border-teal-500/40 dark:border-slate-800"
              >
                <div className="grid sm:grid-cols-[150px_1fr]">
                  <TerrainArt
                    motif={place.motif}
                    label={place.state}
                    elevation={`${place.localRetentionPct ?? 84}% Local Stay`}
                    score={place.authenticity.total}
                    className="h-28 sm:h-full"
                  />
                  <div className="flex flex-col justify-between p-3.5">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {language === 'mr' ? place.nameMr || place.name : language === 'hi' ? place.nameHi : place.name}
                        </h3>
                        <span className="font-mono text-xs font-semibold text-teal-600 dark:text-teal-400">
                          {place.authenticity.total}/100
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {place.district}, {place.state} · ₹{place.costEstimate.budgetPerDayInr}/day
                      </p>
                      <p className="mt-1.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                        {place.artisanSpecialty || place.summary}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs">
                      <span className="text-[11px] text-amber-600 dark:text-amber-400">
                        {place.localRetentionPct ?? 84}% spend retained locally
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenPlace(place)}
                        className="font-medium text-teal-600 hover:underline dark:text-teal-400"
                      >
                        Open Dossier →
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
