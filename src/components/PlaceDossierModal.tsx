import { useEffect, useState } from 'react';
import {
  Award,
  Bookmark,
  Calendar,
  Compass,
  ExternalLink,
  MapPin,
  Star,
  X,
} from 'lucide-react';
import type { FeedbackReview, LanguageCode, LocalEvent, Place, SourceDocument } from '../types/domain';
import { TerrainArt } from './TerrainArt';

interface PlaceDossierModalProps {
  placeId: string | null;
  language: LanguageCode;
  isSaved: boolean;
  defaultAuthor: string;
  onToggleSave: (placeId: string) => void;
  onClose: () => void;
  onPlaceUpdated: (place: Place) => void;
}

const SOURCE_NAMES: Record<SourceDocument['sourceType'], string> = {
  regional_blog: 'Regional Blog',
  reddit: 'Reddit Community',
  youtube_transcript: 'Local YouTube',
  state_archive: 'State Archive',
  wikipedia: 'Wikipedia / Wikivoyage',
  web_grounded: 'Web Search Grounded',
};

const BAND_LABELS: Record<Place['authenticity']['band'], string> = {
  offbeat_gem: 'Verified Offbeat Gem',
  authentic_local: 'Authentic Local',
  popular_hub: 'Popular Hub',
  tourist_trap: 'High-Density Tourist Trap',
};

export function PlaceDossierModal({
  placeId,
  language,
  isSaved,
  defaultAuthor,
  onToggleSave,
  onClose,
  onPlaceUpdated,
}: PlaceDossierModalProps) {
  const [loading, setLoading] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const [sources, setSources] = useState<SourceDocument[]>([]);
  const [events, setEvents] = useState<LocalEvent[]>([]);
  const [reviews, setReviews] = useState<FeedbackReview[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Feedback form state
  const [author, setAuthor] = useState(defaultAuthor || '');
  const [rating, setRating] = useState(5);
  const [perception, setPerception] = useState<FeedbackReview['authenticityPerception']>('hidden_gem');
  const [comment, setComment] = useState('');
  const [visitedMonth, setVisitedMonth] = useState('Dec 2026');
  const [submitting, setSubmitting] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  useEffect(() => {
    setAuthor(defaultAuthor || '');
  }, [defaultAuthor]);

  useEffect(() => {
    if (!placeId) {
      setPlace(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setFeedbackNotice(null);

    fetch(`/api/places/${encodeURIComponent(placeId)}`)
      .then((res) => {
        if (!res.ok) throw new Error('Could not load destination details.');
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setPlace(data.place);
        setSources(data.sources ?? []);
        setEvents(data.events ?? []);
        setReviews(data.reviews ?? []);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [placeId]);

  if (!placeId) return null;

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (!place || !author.trim() || comment.trim().length < 5) {
      setFeedbackNotice('Please enter your name and at least a brief sentence describing your visit.');
      return;
    }
    setSubmitting(true);
    setFeedbackNotice(null);
    try {
      const res = await fetch(`/api/places/${encodeURIComponent(place.id)}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          author: author.trim(),
          rating,
          authenticityPerception: perception,
          comment: comment.trim(),
          visitedMonth: visitedMonth.trim() || 'Dec 2026',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save review.');
      setReviews((prev) => [data.review, ...prev]);
      if (data.place) {
        setPlace(data.place);
        onPlaceUpdated(data.place);
      }
      setComment('');
      setFeedbackNotice(
        `Review recorded. Authenticity score updated to ${data.place?.authenticity.total}/100.`,
      );
    } catch (err) {
      setFeedbackNotice((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1000] flex justify-end bg-slate-950/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={place ? place.name : 'Destination details'}
      onClick={onClose}
    >
      <div
        className="relative flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B0F17]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/95 px-6 py-4 backdrop-blur-md dark:border-slate-800 dark:bg-[#0B0F17]/95">
          <div className="min-w-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {place ? `${place.district} · ${place.state}` : 'Destination Dossier'}
            </p>
            <h2 className="truncate text-lg font-semibold text-slate-900 dark:text-slate-100">
              {place
                ? language === 'mr'
                  ? place.nameMr || place.nameHi || place.name
                  : language === 'hi'
                    ? place.nameHi
                    : place.name
                : 'Loading...'}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {place && (
              <button
                type="button"
                onClick={() => onToggleSave(place.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  isSaved
                    ? 'border-teal-500/40 bg-teal-500/15 text-teal-700 dark:text-teal-300'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5" />
                {isSaved ? 'Saved' : 'Save'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close destination details"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-6 p-6">
          {loading && <p className="text-sm text-slate-500">Loading destination dossier...</p>}
          {error && <p className="text-sm text-rose-500">{error}</p>}

          {place && (
            <>
              <TerrainArt
                motif={place.motif}
                label={place.name}
                elevation={place.elevationOrContext}
                score={place.authenticity.total}
                isBenchmark={place.isBenchmarkHub}
                className="h-40"
              />

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className={place.isBenchmarkHub ? 'text-rose-500 font-medium' : 'text-teal-600 dark:text-teal-400 font-medium'}>
                    {BAND_LABELS[place.authenticity.band]}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{place.bestMonths}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {place.lat.toFixed(3)}°N, {place.lng.toFixed(3)}°E
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Origin: {place.origin === 'scraped' ? 'Auto-scraped' : 'Seeded'}</span>
                </div>
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {language === 'mr'
                    ? place.summaryMr || place.summaryHi || place.summary
                    : language === 'hi'
                      ? place.summaryHi
                      : place.summary}
                </p>
                {place.giTag && (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                    <Award className="h-3.5 w-3.5 shrink-0" />
                    <span>{place.giTag}</span>
                    {place.localRetentionPct ? ` · ${place.localRetentionPct}% spend retained by village artisans` : ''}
                  </p>
                )}
              </div>

              {/* Authenticity Score Breakdown */}
              <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
                <div className="flex items-baseline justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Authenticity Score Breakdown
                  </h3>
                  <span className="font-mono text-lg font-semibold tabular-nums text-teal-600 dark:text-teal-400">
                    {place.authenticity.total} / 100
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Base</div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {place.authenticity.breakdown.baseScore}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Sources</div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-teal-600 dark:text-teal-400">
                      +{place.authenticity.breakdown.sourceDiversityBonus}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Offbeat Signals</div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-teal-600 dark:text-teal-400">
                      +{place.authenticity.breakdown.offbeatSignalBonus}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Feedback</div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                      {place.authenticity.breakdown.communityFeedbackDelta >= 0 ? '+' : ''}
                      {place.authenticity.breakdown.communityFeedbackDelta}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Trap Penalty</div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                      -{place.authenticity.breakdown.touristTrapPenalty}
                    </div>
                  </div>
                </div>
                {place.authenticity.signals.length > 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Signals: {place.authenticity.signals.join(' · ')}
                  </p>
                )}
              </section>

              {/* Costs, Stays & Activities */}
              <section className="grid gap-5 border-t border-slate-200 pt-5 sm:grid-cols-2 dark:border-slate-800">
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Estimated Costs (Discovery Guide)
                  </h3>
                  <dl className="space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">Budget / day</dt>
                      <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        ₹{place.costEstimate.budgetPerDayInr.toLocaleString('en-IN')}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">Mid-range / day</dt>
                      <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        ₹{place.costEstimate.midPerDayInr.toLocaleString('en-IN')}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">Local stays</dt>
                      <dd className="text-right text-slate-800 dark:text-slate-200">
                        {place.costEstimate.stayRangeInr}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">Transport</dt>
                      <dd className="text-right text-slate-800 dark:text-slate-200">
                        {place.costEstimate.localTransportInr}
                      </dd>
                    </div>
                  </dl>
                  <p className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Discovery prototype only — booking, ticketing, and payments are outside current scope.
                  </p>
                </div>

                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Local Stays & Activities
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                    {place.stays.map((s) => (
                      <li key={s} className="flex items-start gap-2">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-500" />
                        <span>{s}</span>
                      </li>
                    ))}
                    {place.activities.map((a) => (
                      <li key={a} className="flex items-start gap-2">
                        <Compass className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <span>{a}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>

              {/* Suggested Itinerary */}
              <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Suggested Itinerary
                </h3>
                <div className="space-y-3">
                  {place.itinerary.map((step) => (
                    <div key={step.day} className="grid grid-cols-[64px_1fr] gap-3 text-xs">
                      <span className="font-mono font-semibold text-teal-600 dark:text-teal-400">
                        {step.day}
                      </span>
                      <div>
                        <p className="font-medium text-slate-900 dark:text-slate-100">{step.title}</p>
                        <p className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-400">
                          {step.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Linked Local Events */}
              {events.length > 0 && (
                <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Local Festivals & Weekly Markets
                  </h3>
                  <div className="space-y-2.5">
                    {events.map((evt) => (
                      <div key={evt.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {language === 'mr'
                              ? evt.titleMr || evt.titleHi || evt.title
                              : language === 'hi'
                                ? evt.titleHi
                                : evt.title}
                          </span>
                          <span className="flex items-center gap-1 shrink-0 font-mono text-[11px] text-amber-600 dark:text-amber-400">
                            <Calendar className="h-3 w-3" />
                            {evt.monthOrCadence}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-600 dark:text-slate-400">{evt.description}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Verified Source Citations */}
              <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Verified Sources ({sources.length})
                </h3>
                <div className="space-y-2.5">
                  {sources.map((src) => (
                    <div key={src.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{src.title}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {SOURCE_NAMES[src.sourceType]} · {src.author}
                          </p>
                        </div>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-teal-600 hover:underline dark:text-teal-400"
                        >
                          Source
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                      <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-400">
                        {src.excerpt}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Post-Trip Feedback Loop */}
              <section className="space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Post-Trip Feedback Loop
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Ratings and crowd reports feed directly back into the live authenticity scoring engine.
                  </p>
                </div>

                <form onSubmit={handleSubmitFeedback} className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="fb-author" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Your Name
                      </label>
                      <input
                        id="fb-author"
                        type="text"
                        value={author}
                        onChange={(e) => setAuthor(e.target.value)}
                        placeholder="e.g. Ananya S."
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-transparent px-3 py-2 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:text-slate-100"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="fb-month" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Visited Month
                      </label>
                      <input
                        id="fb-month"
                        type="text"
                        value={visitedMonth}
                        onChange={(e) => setVisitedMonth(e.target.value)}
                        placeholder="Dec 2026"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-transparent px-3 py-2 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Rating
                      </span>
                      <div className="mt-1 flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setRating(star)}
                            aria-label={`Rate ${star} stars`}
                            className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Star
                              className={`h-4 w-4 ${
                                star <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-400'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label htmlFor="fb-perception" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Crowd Perception
                      </label>
                      <select
                        id="fb-perception"
                        value={perception}
                        onChange={(e) => setPerception(e.target.value as FeedbackReview['authenticityPerception'])}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
                      >
                        <option value="hidden_gem">Hidden gem (quiet & authentic)</option>
                        <option value="balanced">Balanced local crowd</option>
                        <option value="crowded">Overcrowded / commercialized</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="fb-comment" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Experience Note
                    </label>
                    <textarea
                      id="fb-comment"
                      rows={2}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Share quiet hours, artisan tips, or local transport insights..."
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-transparent px-3 py-2 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:text-slate-100"
                      required
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-500 disabled:opacity-60"
                    >
                      {submitting ? 'Updating Score...' : 'Submit Feedback'}
                    </button>
                    {feedbackNotice && (
                      <span className="text-xs text-teal-600 dark:text-teal-400">{feedbackNotice}</span>
                    )}
                  </div>
                </form>

                <div className="space-y-3">
                  {reviews.length === 0 ? (
                    <p className="text-xs text-slate-500">No traveller feedback logged yet for this destination.</p>
                  ) : (
                    reviews.map((rev) => (
                      <div key={rev.id} className="border-b border-slate-200 pb-3 text-xs last:border-b-0 dark:border-slate-800">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {rev.author} · <span className="font-mono">{rev.rating}/5</span>
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {rev.authenticityPerception === 'hidden_gem'
                              ? 'Hidden gem'
                              : rev.authenticityPerception === 'crowded'
                                ? 'Crowded'
                                : 'Balanced'}{' '}
                            · {rev.visitedMonth}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-600 dark:text-slate-400">{rev.comment}</p>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
