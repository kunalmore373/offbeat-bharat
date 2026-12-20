import fs from 'fs';
import path from 'path';
import type {
  FeedbackReview,
  LocalEvent,
  PipelineConfig,
  PipelineStatus,
  Place,
  QueryResponse,
  ScrapeRun,
  SecurityEvent,
  SourceDocument,
  SourceType,
  VectorChunk,
} from '../src/types/domain';
import {
  chunkDocumentText,
  computeAuthenticityScore,
  tokenize,
} from '../src/lib/core';
import {
  DEFAULT_REGION_QUEUE,
  SEED_DOCUMENTS,
  SEED_EVENTS,
  SEED_REVIEWS,
  buildInitialPlaces,
} from './seedData';

export interface GeocodeCacheEntry {
  lat: number;
  lng: number;
  displayName: string;
  cachedAt: string;
}

export interface PersistedStore {
  places: Place[];
  documents: SourceDocument[];
  chunks: VectorChunk[];
  events: LocalEvent[];
  reviews: FeedbackReview[];
  scrapeHistory: ScrapeRun[];
  securityLog: SecurityEvent[];
  queryCache: Record<string, QueryResponse>;
  geocodeCache: Record<string, GeocodeCacheEntry>;
  pipelineConfig: PipelineConfig;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'offbeat_store.json');

const SOURCE_LABELS: Record<SourceType, string> = {
  regional_blog: 'Regional Blogs',
  reddit: 'Reddit Communities',
  youtube_transcript: 'Local YouTube',
  state_archive: 'State Archives',
  wikipedia: 'Wikipedia / Wikivoyage',
  web_grounded: 'Web Search Grounded',
};

function buildChunksForDocuments(docs: SourceDocument[]): VectorChunk[] {
  const chunks: VectorChunk[] = [];
  for (const doc of docs) {
    const pieces = chunkDocumentText(`${doc.title}. ${doc.excerpt} ${doc.content}`, 80, 14);
    pieces.forEach((text, idx) => {
      chunks.push({
        id: `${doc.id}-c${idx + 1}`,
        documentId: doc.id,
        placeId: doc.placeId,
        text,
        tokens: tokenize(`${doc.title} ${doc.state} ${doc.region} ${doc.hashtags.join(' ')} ${text}`),
        state: doc.state,
        region: doc.region,
        sourceType: doc.sourceType,
        url: doc.url,
        title: doc.title,
        createdAt: doc.fetchedAt,
      });
    });
  }
  return chunks;
}

function createInitialStore(): PersistedStore {
  const documents = [...SEED_DOCUMENTS];
  const reviews = [...SEED_REVIEWS];
  const places = buildInitialPlaces(documents, reviews);
  const events = [...SEED_EVENTS];
  const chunks = buildChunksForDocuments(documents);
  const geocodeCache: Record<string, GeocodeCacheEntry> = {};

  for (const p of places) {
    geocodeCache[p.name.toLowerCase()] = {
      lat: p.lat,
      lng: p.lng,
      displayName: `${p.name}, ${p.district}, ${p.state}, India`,
      cachedAt: p.discoveredAt,
    };
  }

  return {
    places,
    documents,
    chunks,
    events,
    reviews,
    scrapeHistory: [
      {
        id: 'run-seed-001',
        trigger: 'manual',
        regionQuery: 'Initial Pan-India Offbeat Knowledge Base',
        startedAt: '2026-12-15T09:50:00Z',
        completedAt: '2026-12-15T10:00:00Z',
        status: 'completed',
        sourcesChecked: ['Regional Blogs', 'Reddit Communities', 'Local YouTube', 'Wikipedia', 'State Archives'],
        docsIngested: documents.length,
        chunksCreated: chunks.length,
        placesAdded: places.length,
        placesEnriched: 0,
        newPlaceNames: places.slice(0, 5).map((p) => p.name),
        notes: 'Seeded verified knowledge base with 18 offbeat hidden gems and 3 tourist-trap benchmarks for authenticity ranking tests.',
      },
    ],
    securityLog: [],
    queryCache: {},
    geocodeCache,
    pipelineConfig: {
      autoScrapeEnabled: true,
      intervalMinutes: 60,
      regionQueue: [...DEFAULT_REGION_QUEUE],
      nextRegionIndex: 0,
      lastRunAt: '2026-12-15T10:00:00Z',
      nextRunAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    },
  };
}

class StoreManager {
  private state: PersistedStore;

  constructor() {
    this.state = this.load();
  }

  private load(): PersistedStore {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf-8');
        const parsed = JSON.parse(raw) as PersistedStore;
        if (parsed && Array.isArray(parsed.places) && Array.isArray(parsed.chunks)) {
          return parsed;
        }
      }
    } catch (err) {
      console.warn('[store] Could not read persisted store, re-initializing:', (err as Error).message);
    }
    const fresh = createInitialStore();
    this.save(fresh);
    return fresh;
  }

  public save(nextState?: PersistedStore): void {
    const target = nextState ?? this.state;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STORE_PATH, JSON.stringify(target, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[store] Failed to persist store:', (err as Error).message);
    }
  }

  public get data(): PersistedStore {
    return this.state;
  }

  public recomputePlaceScore(placeId: string): Place | undefined {
    const idx = this.state.places.findIndex((p) => p.id === placeId);
    if (idx === -1) return undefined;
    const place = this.state.places[idx];
    const placeDocs = this.state.documents.filter((d) => place.sourceIds.includes(d.id) || d.placeId === place.id);
    const placeReviews = this.state.reviews.filter((r) => r.placeId === place.id);
    const textCorpus = [
      place.summary,
      place.tags.join(' '),
      ...placeDocs.map((d) => `${d.title} ${d.excerpt} ${d.content}`),
    ].join(' ');

    const authenticity = computeAuthenticityScore({
      name: place.name,
      textCorpus,
      sourceTypes: placeDocs.map((d) => d.sourceType),
      crowdLevel: place.crowdLevel,
      isBenchmarkHub: place.isBenchmarkHub,
      userRatings: placeReviews.map((r) => r.rating),
      hiddenReports: placeReviews.filter((r) => r.authenticityPerception === 'hidden_gem').length,
      crowdedReports: placeReviews.filter((r) => r.authenticityPerception === 'crowded').length,
    });

    const avgUserRating = placeReviews.length
      ? Number((placeReviews.reduce((acc, r) => acc + r.rating, 0) / placeReviews.length).toFixed(1))
      : 0;

    const updated: Place = {
      ...place,
      authenticity,
      avgUserRating,
      reviewCount: placeReviews.length,
    };

    this.state.places[idx] = updated;
    this.state.places.sort((a, b) => b.authenticity.total - a.authenticity.total);
    this.state.queryCache = {}; // Invalidate cached rankings after feedback changes scores
    this.save();
    return updated;
  }

  public appendDocumentAndChunks(doc: SourceDocument, embeddings?: number[][]): VectorChunk[] {
    this.state.documents.unshift(doc);
    const pieces = chunkDocumentText(`${doc.title}. ${doc.excerpt} ${doc.content}`, 80, 14);
    const created: VectorChunk[] = pieces.map((text, idx) => ({
      id: `${doc.id}-c${idx + 1}`,
      documentId: doc.id,
      placeId: doc.placeId,
      text,
      tokens: tokenize(`${doc.title} ${doc.state} ${doc.region} ${doc.hashtags.join(' ')} ${text}`),
      state: doc.state,
      region: doc.region,
      sourceType: doc.sourceType,
      url: doc.url,
      title: doc.title,
      embedding: embeddings?.[idx],
      createdAt: doc.fetchedAt,
    }));
    this.state.chunks.unshift(...created);
    return created;
  }

  public getPipelineStatus(isRunning: boolean): PipelineStatus {
    const counts = new Map<SourceType, number>();
    for (const doc of this.state.documents) {
      counts.set(doc.sourceType, (counts.get(doc.sourceType) ?? 0) + 1);
    }

    const stateCounts = new Map<string, number>();
    for (const p of this.state.places) {
      if (!p.isBenchmarkHub) {
        stateCounts.set(p.state, (stateCounts.get(p.state) ?? 0) + 1);
      }
    }

    return {
      config: this.state.pipelineConfig,
      isRunning,
      totals: {
        places: this.state.places.length,
        offbeatGems: this.state.places.filter((p) => !p.isBenchmarkHub).length,
        benchmarkHubs: this.state.places.filter((p) => p.isBenchmarkHub).length,
        documents: this.state.documents.length,
        chunks: this.state.chunks.length,
        embeddedChunks: this.state.chunks.filter((c) => c.embedding && c.embedding.length > 0).length,
        events: this.state.events.length,
        reviews: this.state.reviews.length,
        cacheEntries: Object.keys(this.state.queryCache).length,
        blockedPrompts: this.state.securityLog.length,
      },
      sourceBreakdown: Array.from(counts.entries())
        .map(([sourceType, count]) => ({
          sourceType,
          label: SOURCE_LABELS[sourceType] ?? sourceType,
          count,
        }))
        .sort((a, b) => b.count - a.count),
      recentRuns: this.state.scrapeHistory.slice(0, 12),
      regionCoverage: Array.from(stateCounts.entries())
        .map(([state, count]) => ({ state, count }))
        .sort((a, b) => b.count - a.count),
    };
  }
}

export const store = new StoreManager();
