import crypto from 'crypto';
import type { Place, ScrapeRun, SourceDocument, TerrainMotif } from '../src/types/domain';
import { cleanScrapedText, computeAuthenticityScore } from '../src/lib/core';
import { discoverGemsViaSearchGrounding, embedTexts, hasGeminiKey } from './gemini';
import { store } from './store';

const ALLOWED_FETCH_HOSTS = new Set([
  'en.wikipedia.org',
  'nominatim.openstreetmap.org',
  'www.reddit.com',
]);

async function safePublicFetchJson<T>(rawUrl: string, timeoutMs = 8000): Promise<T | null> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || !ALLOWED_FETCH_HOSTS.has(parsed.hostname)) {
      return null;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent': 'OffbeatBharatAcademicPrototype/1.0 (student-discovery-project)',
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);

    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function geocodePlaceName(query: string): Promise<{
  lat: number;
  lng: number;
  displayName: string;
  cached: boolean;
} | null> {
  const clean = query.trim();
  if (!clean) return null;
  const cacheKey = clean.toLowerCase();
  const cached = store.data.geocodeCache[cacheKey];
  if (cached) {
    return { lat: cached.lat, lng: cached.lng, displayName: cached.displayName, cached: true };
  }

  // Check existing places before external call
  const existing = store.data.places.find(
    (p) =>
      p.name.toLowerCase().includes(cacheKey) ||
      cacheKey.includes(p.name.toLowerCase()) ||
      p.district.toLowerCase() === cacheKey,
  );
  if (existing) {
    const entry = {
      lat: existing.lat,
      lng: existing.lng,
      displayName: `${existing.name}, ${existing.district}, ${existing.state}, India`,
      cachedAt: new Date().toISOString(),
    };
    store.data.geocodeCache[cacheKey] = entry;
    store.save();
    return { ...entry, cached: true };
  }

  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(
    `${clean}, India`,
  )}`;
  const results = await safePublicFetchJson<Array<{ lat: string; lon: string; display_name: string }>>(url, 6500);

  if (results && results[0]) {
    const lat = Number(results[0].lat);
    const lng = Number(results[0].lon);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const entry = {
        lat: Number(lat.toFixed(4)),
        lng: Number(lng.toFixed(4)),
        displayName: results[0].display_name,
        cachedAt: new Date().toISOString(),
      };
      store.data.geocodeCache[cacheKey] = entry;
      store.save();
      return { ...entry, cached: false };
    }
  }

  return null;
}

function inferMotif(text: string): TerrainMotif {
  const lower = text.toLowerCase();
  if (/stepwell|baori|vav|kund/.test(lower)) return 'stepwell';
  if (/himalaya|spiti|ladakh|valley|mountain|peak|pass|sikkim|gurez|kalimpong/.test(lower)) return 'himalaya';
  if (/beach|coast|konkan|island|sea|shore/.test(lower)) return 'coast';
  if (/desert|rann|kutch|sand|arid/.test(lower)) return 'desert';
  if (/river|ferry|ghat|majuli|delta/.test(lower)) return 'river';
  if (/forest|jungle|rainforest|root bridge|sanctuary|tea/.test(lower)) return 'forest';
  return 'deccan';
}

function slugifyId(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36);
}

interface WikiSummary {
  title?: string;
  extract?: string;
  description?: string;
  content_urls?: { desktop?: { page?: string } };
  coordinates?: { lat?: number; lon?: number };
}

async function fetchWikipediaSummary(searchQuery: string): Promise<WikiSummary | null> {
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    searchQuery,
  )}&format=json&srlimit=1`;
  const searchRes = await safePublicFetchJson<{
    query?: { search?: Array<{ title: string }> };
  }>(searchUrl, 6000);
  const title = searchRes?.query?.search?.[0]?.title;
  if (!title) return null;

  const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    title.replace(/\s+/g, '_'),
  )}`;
  return safePublicFetchJson<WikiSummary>(summaryUrl, 6000);
}

async function fetchRedditTravelPosts(searchQuery: string): Promise<Array<{ title: string; selftext: string; url: string; author: string }>> {
  const url = `https://www.reddit.com/r/IndiaTravel/search.json?q=${encodeURIComponent(
    searchQuery,
  )}&restrict_sr=1&sort=relevance&limit=3`;
  const res = await safePublicFetchJson<{
    data?: {
      children?: Array<{
        data?: { title?: string; selftext?: string; permalink?: string; author?: string };
      }>;
    };
  }>(url, 6000);

  return (res?.data?.children ?? [])
    .map((c) => c.data)
    .filter((d): d is { title: string; selftext: string; permalink: string; author?: string } =>
      Boolean(d?.title && d?.permalink),
    )
    .map((d) => ({
      title: d.title,
      selftext: cleanScrapedText(d.selftext || d.title).slice(0, 600),
      url: `https://www.reddit.com${d.permalink}`,
      author: d.author ? `u/${d.author}` : 'r/IndiaTravel contributor',
    }));
}

let isPipelineRunning = false;
let schedulerTimer: NodeJS.Timeout | null = null;

export function getIsPipelineRunning(): boolean {
  return isPipelineRunning;
}

export async function runScrapeCycle(options?: {
  trigger?: 'scheduled' | 'manual' | 'region_target';
  regionQuery?: string;
}): Promise<ScrapeRun> {
  if (isPipelineRunning) {
    return store.data.scrapeHistory[0];
  }

  isPipelineRunning = true;
  const startedAt = new Date().toISOString();
  const cfg = store.data.pipelineConfig;
  const trigger = options?.trigger ?? 'manual';

  let regionQuery = options?.regionQuery?.trim() || '';
  if (!regionQuery) {
    const queue = cfg.regionQueue.length ? cfg.regionQueue : ['Spiti Valley hidden villages Himachal Pradesh'];
    regionQuery = queue[cfg.nextRegionIndex % queue.length];
    cfg.nextRegionIndex = (cfg.nextRegionIndex + 1) % queue.length;
  }

  const sourcesChecked: string[] = [];
  const newPlaceNames: string[] = [];
  let docsIngested = 0;
  let chunksCreated = 0;
  let placesAdded = 0;
  let placesEnriched = 0;
  const notesParts: string[] = [];

  try {
    // 1. Live Wikipedia REST fetch
    sourcesChecked.push('Wikipedia REST');
    const wiki = await fetchWikipediaSummary(regionQuery);
    if (wiki?.extract && wiki.title) {
      const cleanExtract = cleanScrapedText(wiki.extract);
      const docUrl = wiki.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(wiki.title)}`;
      const dup = store.data.documents.some((d) => d.url === docUrl || d.title.toLowerCase() === wiki.title!.toLowerCase());
      if (!dup) {
        const matchedPlace = store.data.places.find((p) =>
          wiki.title!.toLowerCase().includes(p.name.split(' ')[0].toLowerCase()),
        );
        const doc: SourceDocument = {
          id: `doc-wiki-${crypto.randomBytes(4).toString('hex')}`,
          title: wiki.title,
          sourceType: 'wikipedia',
          url: docUrl,
          author: 'Wikipedia Contributors',
          region: matchedPlace?.region ?? regionQuery.split(' ').slice(0, 2).join(' '),
          state: matchedPlace?.state ?? 'India',
          language: 'en',
          excerpt: cleanExtract.slice(0, 220),
          content: cleanExtract,
          hashtags: ['#wikipedia', '#scraped', ...regionQuery.toLowerCase().split(/\s+/).slice(0, 3).map((t) => `#${t}`)],
          fetchedAt: new Date().toISOString(),
          placeId: matchedPlace?.id,
        };
        const created = store.appendDocumentAndChunks(doc);
        docsIngested += 1;
        chunksCreated += created.length;
        if (matchedPlace) {
          matchedPlace.sourceIds.push(doc.id);
          store.recomputePlaceScore(matchedPlace.id);
          placesEnriched += 1;
        }
        notesParts.push(`Fetched Wikipedia summary for "${wiki.title}".`);
      }
    }

    // 2. Reddit public JSON fetch (respects failures gracefully)
    sourcesChecked.push('Reddit r/IndiaTravel');
    const redditPosts = await fetchRedditTravelPosts(regionQuery);
    for (const post of redditPosts.slice(0, 2)) {
      if (store.data.documents.some((d) => d.url === post.url)) continue;
      const doc: SourceDocument = {
        id: `doc-reddit-${crypto.randomBytes(4).toString('hex')}`,
        title: post.title,
        sourceType: 'reddit',
        url: post.url,
        author: post.author,
        region: regionQuery.split(' ').slice(0, 2).join(' '),
        state: 'India',
        language: 'en',
        excerpt: post.selftext.slice(0, 210),
        content: post.selftext,
        hashtags: ['#reddit', '#indiatravel', '#scraped', '#offbeat'],
        fetchedAt: new Date().toISOString(),
      };
      const created = store.appendDocumentAndChunks(doc);
      docsIngested += 1;
      chunksCreated += created.length;
    }
    if (redditPosts.length > 0) {
      notesParts.push(`Ingested ${redditPosts.slice(0, 2).length} community threads from r/IndiaTravel.`);
    }

    // 3. Gemini Google Search Grounded Discovery (regional blogs, local guides, YouTube/forums)
    if (hasGeminiKey()) {
      sourcesChecked.push('Google Search Grounded Discovery');
      const { candidates } = await discoverGemsViaSearchGrounding(regionQuery);
      for (const cand of candidates) {
        const docId = `doc-web-${crypto.randomBytes(4).toString('hex')}`;
        const existingPlace = store.data.places.find(
          (p) =>
            p.name.toLowerCase() === cand.name.toLowerCase() ||
            p.name.toLowerCase().includes(cand.name.toLowerCase()) ||
            cand.name.toLowerCase().includes(p.name.toLowerCase()),
        );

        const doc: SourceDocument = {
          id: docId,
          title: cand.sourceTitle,
          sourceType: cand.sourceType,
          url: cand.sourceUrl,
          author: 'Continuous Discovery Pipeline',
          region: cand.region,
          state: cand.state,
          language: 'en',
          excerpt: cand.excerpt,
          content: `${cand.summary} ${cand.excerpt} Best months: ${cand.bestMonths}. Activities: ${cand.activityHint}. Stay: ${cand.stayHint}.`,
          hashtags: cand.tags.map((t) => (t.startsWith('#') ? t : `#${t}`)),
          fetchedAt: new Date().toISOString(),
          placeId: existingPlace?.id,
        };

        if (existingPlace) {
          if (!store.data.documents.some((d) => d.url === doc.url && d.title === doc.title)) {
            const chunks = store.appendDocumentAndChunks(doc);
            existingPlace.sourceIds.push(doc.id);
            store.recomputePlaceScore(existingPlace.id);
            docsIngested += 1;
            chunksCreated += chunks.length;
            placesEnriched += 1;
          }
          continue;
        }

        // Geocode newly discovered place via Nominatim
        const geo = await geocodePlaceName(`${cand.name}, ${cand.state}`);
        const lat = geo?.lat ?? wiki?.coordinates?.lat ?? 22.9734 + (Math.random() - 0.5) * 6;
        const lng = geo?.lng ?? wiki?.coordinates?.lon ?? 78.6569 + (Math.random() - 0.5) * 6;

        const newId = `place-${slugifyId(cand.name)}-${crypto.randomBytes(2).toString('hex')}`;
        doc.placeId = newId;

        const chunkTexts = [`${doc.title}. ${doc.excerpt} ${doc.content}`];
        const embeddings = await embedTexts(chunkTexts);
        const createdChunks = store.appendDocumentAndChunks(doc, embeddings ?? undefined);
        docsIngested += 1;
        chunksCreated += createdChunks.length;

        const authenticity = computeAuthenticityScore({
          name: cand.name,
          textCorpus: `${cand.summary} ${cand.tags.join(' ')} ${doc.content}`,
          sourceTypes: [doc.sourceType],
          crowdLevel: 'low',
        });

        const newPlace: Place = {
          id: newId,
          name: cand.name,
          nameHi: cand.nameHi,
          district: cand.district,
          state: cand.state,
          region: cand.region,
          lat,
          lng,
          summary: cand.summary,
          summaryHi: cand.summaryHi,
          type: cand.type,
          budget: cand.budget,
          duration: cand.duration,
          season: cand.season,
          bestMonths: cand.bestMonths,
          crowdLevel: 'low',
          elevationOrContext: `${cand.region} · Auto-discovered`,
          motif: inferMotif(`${cand.name} ${cand.summary} ${cand.state}`),
          tags: Array.from(new Set([...cand.tags, 'scraped', 'offbeat'])),
          costEstimate: {
            budgetPerDayInr: cand.budgetPerDayInr,
            midPerDayInr: cand.midPerDayInr,
            stayRangeInr: `₹${Math.round(cand.budgetPerDayInr * 0.65)} – ₹${Math.round(cand.midPerDayInr * 0.85)} / night`,
            localTransportInr: 'Local shared transport / walking',
          },
          itinerary: [
            { day: 'Day 1', title: 'Local Exploration & Cultural Walk', detail: cand.activityHint },
            { day: 'Day 2', title: 'Regional Craft & Slow Stay', detail: `Enjoy ${cand.stayHint} and surrounding rural viewpoints.` },
          ],
          stays: [cand.stayHint],
          activities: [cand.activityHint],
          sourceIds: [docId],
          authenticity,
          avgUserRating: 0,
          reviewCount: 0,
          origin: 'scraped',
          discoveredAt: new Date().toISOString(),
        };

        store.data.places.push(newPlace);
        store.data.places.sort((a, b) => b.authenticity.total - a.authenticity.total);
        newPlaceNames.push(newPlace.name);
        placesAdded += 1;
      }

      if (placesAdded > 0) {
        notesParts.push(`Discovered and geocoded ${placesAdded} new hidden gem(s): ${newPlaceNames.join(', ')}.`);
      }
    } else {
      notesParts.push('Gemini search grounding skipped because GEMINI_API_KEY is not configured.');
    }

    // Also add Wiki-discovered place if not yet added and coordinates exist
    if (placesAdded === 0 && wiki?.title && wiki.extract && wiki.coordinates?.lat && wiki.coordinates?.lon) {
      const exists = store.data.places.some((p) => p.name.toLowerCase().includes(wiki.title!.toLowerCase().split(',')[0]));
      if (!exists) {
        const cleanExtract = cleanScrapedText(wiki.extract);
        const newId = `place-${slugifyId(wiki.title)}-${crypto.randomBytes(2).toString('hex')}`;
        const docId = `doc-wiki-p-${crypto.randomBytes(3).toString('hex')}`;
        const docUrl = wiki.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(wiki.title)}`;
        const doc: SourceDocument = {
          id: docId,
          title: wiki.title,
          sourceType: 'wikipedia',
          url: docUrl,
          author: 'Wikipedia Contributors',
          region: regionQuery.split(' ').slice(0, 2).join(' '),
          state: 'India',
          language: 'en',
          excerpt: cleanExtract.slice(0, 210),
          content: cleanExtract,
          hashtags: ['#wikipedia', '#offbeat', '#scraped'],
          fetchedAt: new Date().toISOString(),
          placeId: newId,
        };
        const created = store.appendDocumentAndChunks(doc);
        docsIngested += 1;
        chunksCreated += created.length;

        const authenticity = computeAuthenticityScore({
          name: wiki.title,
          textCorpus: `${cleanExtract} lesser-known offbeat village`,
          sourceTypes: ['wikipedia'],
          crowdLevel: 'low',
        });

        store.data.places.push({
          id: newId,
          name: wiki.title,
          nameHi: wiki.title,
          district: regionQuery.split(' ')[0],
          state: regionQuery.split(' ').slice(-2).join(' '),
          region: regionQuery.split(' ').slice(0, 2).join(' '),
          lat: Number(wiki.coordinates.lat.toFixed(4)),
          lng: Number(wiki.coordinates.lon.toFixed(4)),
          summary: cleanExtract.slice(0, 260),
          summaryHi: cleanExtract.slice(0, 260),
          type: 'heritage',
          budget: 'budget',
          duration: 'weekend',
          season: 'year_round',
          bestMonths: 'Oct – Mar',
          crowdLevel: 'low',
          elevationOrContext: 'Wikipedia Geo-Verified',
          motif: inferMotif(cleanExtract),
          tags: ['scraped', 'offbeat', 'wikipedia'],
          costEstimate: {
            budgetPerDayInr: 1500,
            midPerDayInr: 3000,
            stayRangeInr: '₹1,000 – ₹2,800 / night',
            localTransportInr: 'Regional bus / shared cab',
          },
          itinerary: [
            { day: 'Day 1', title: 'Explore Local Heritage & Trails', detail: cleanExtract.slice(0, 140) },
          ],
          stays: ['Local family-run guesthouses and homestays'],
          activities: ['Heritage walk and regional cuisine'],
          sourceIds: [docId],
          authenticity,
          avgUserRating: 0,
          reviewCount: 0,
          origin: 'scraped',
          discoveredAt: new Date().toISOString(),
        });
        store.data.places.sort((a, b) => b.authenticity.total - a.authenticity.total);
        newPlaceNames.push(wiki.title);
        placesAdded += 1;
      }
    }

    const now = new Date();
    cfg.lastRunAt = now.toISOString();
    cfg.nextRunAt = cfg.autoScrapeEnabled
      ? new Date(now.getTime() + cfg.intervalMinutes * 60 * 1000).toISOString()
      : null;

    if (docsIngested > 0 || placesAdded > 0) {
      store.data.queryCache = {}; // Fresh knowledge updates retrieval cache
    }

    const run: ScrapeRun = {
      id: `run-${crypto.randomBytes(4).toString('hex')}`,
      trigger,
      regionQuery,
      startedAt,
      completedAt: now.toISOString(),
      status: docsIngested > 0 || placesAdded > 0 ? 'completed' : 'partial',
      sourcesChecked,
      docsIngested,
      chunksCreated,
      placesAdded,
      placesEnriched,
      newPlaceNames,
      notes:
        notesParts.join(' ') ||
        'Cycle completed cleanly; all discovered documents for this region were already indexed.',
    };

    store.data.scrapeHistory.unshift(run);
    store.data.scrapeHistory = store.data.scrapeHistory.slice(0, 30);
    store.save();
    return run;
  } catch (err) {
    const failedRun: ScrapeRun = {
      id: `run-${crypto.randomBytes(4).toString('hex')}`,
      trigger,
      regionQuery,
      startedAt,
      completedAt: new Date().toISOString(),
      status: 'failed',
      sourcesChecked,
      docsIngested,
      chunksCreated,
      placesAdded,
      placesEnriched,
      newPlaceNames,
      notes: `Scrape error: ${(err as Error).message}`,
    };
    store.data.scrapeHistory.unshift(failedRun);
    store.save();
    return failedRun;
  } finally {
    isPipelineRunning = false;
  }
}

export function restartContinuousScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }

  const cfg = store.data.pipelineConfig;
  if (!cfg.autoScrapeEnabled) {
    cfg.nextRunAt = null;
    store.save();
    return;
  }

  const clampedMinutes = Math.max(1, Math.min(1440, cfg.intervalMinutes || 60));
  cfg.intervalMinutes = clampedMinutes;
  const intervalMs = clampedMinutes * 60 * 1000;
  cfg.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
  store.save();

  schedulerTimer = setInterval(() => {
    void runScrapeCycle({ trigger: 'scheduled' });
  }, intervalMs);
}
