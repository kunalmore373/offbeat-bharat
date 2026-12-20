export type LanguageCode = 'en' | 'hi' | 'mr';

export type SourceType =
  | 'regional_blog'
  | 'reddit'
  | 'youtube_transcript'
  | 'state_archive'
  | 'wikipedia'
  | 'web_grounded';

export type TripType =
  | 'all'
  | 'heritage'
  | 'nature'
  | 'artisan'
  | 'market'
  | 'spiritual'
  | 'culinary';

export type BudgetBand = 'all' | 'budget' | 'mid' | 'flexible';
export type DurationBand = 'all' | 'day' | 'weekend' | 'extended';
export type SeasonBand = 'all' | 'winter' | 'summer' | 'monsoon' | 'year_round';

export type AuthenticityBand = 'offbeat_gem' | 'authentic_local' | 'popular_hub' | 'tourist_trap';

export type TerrainMotif = 'himalaya' | 'stepwell' | 'coast' | 'deccan' | 'forest' | 'desert' | 'river';

export interface SourceDocument {
  id: string;
  title: string;
  sourceType: SourceType;
  url: string;
  author: string;
  region: string;
  state: string;
  language: LanguageCode;
  excerpt: string;
  content: string;
  hashtags: string[];
  fetchedAt: string;
  placeId?: string;
}

export interface VectorChunk {
  id: string;
  documentId: string;
  placeId?: string;
  text: string;
  tokens: string[];
  state: string;
  region: string;
  sourceType: SourceType;
  url: string;
  title: string;
  embedding?: number[];
  embeddingModel?: string;
  createdAt: string;
}

export interface AuthenticityBreakdown {
  baseScore: number;
  sourceDiversityBonus: number;
  offbeatSignalBonus: number;
  communityFeedbackDelta: number;
  touristTrapPenalty: number;
}

export interface AuthenticityScore {
  total: number;
  band: AuthenticityBand;
  breakdown: AuthenticityBreakdown;
  signals: string[];
}

export interface LocalEvent {
  id: string;
  placeId: string;
  placeName: string;
  state: string;
  title: string;
  titleHi: string;
  titleMr?: string;
  category: 'festival' | 'weekly_market' | 'artisan_fair' | 'cultural';
  monthOrCadence: string;
  description: string;
  lat: number;
  lng: number;
}

export interface FeedbackReview {
  id: string;
  placeId: string;
  author: string;
  rating: number; // 1 to 5
  authenticityPerception: 'hidden_gem' | 'balanced' | 'crowded';
  comment: string;
  visitedMonth: string;
  createdAt: string;
}

export interface TripCostEstimate {
  budgetPerDayInr: number;
  midPerDayInr: number;
  stayRangeInr: string;
  localTransportInr: string;
}

export interface ItineraryStep {
  day: string;
  title: string;
  detail: string;
}

export interface Place {
  id: string;
  name: string;
  nameHi: string;
  nameMr?: string;
  district: string;
  state: string;
  region: string;
  lat: number;
  lng: number;
  summary: string;
  summaryHi: string;
  summaryMr?: string;
  type: Exclude<TripType, 'all'>;
  budget: Exclude<BudgetBand, 'all'>;
  duration: Exclude<DurationBand, 'all'>;
  season: Exclude<SeasonBand, 'all'>;
  bestMonths: string;
  crowdLevel: 'very_low' | 'low' | 'moderate' | 'high';
  elevationOrContext: string;
  motif: TerrainMotif;
  isBenchmarkHub?: boolean;
  giTag?: string;
  artisanSpecialty?: string;
  localRetentionPct?: number;
  nearestHub?: string;
  tags: string[];
  costEstimate: TripCostEstimate;
  itinerary: ItineraryStep[];
  stays: string[];
  activities: string[];
  sourceIds: string[];
  authenticity: AuthenticityScore;
  avgUserRating: number;
  reviewCount: number;
  origin: 'seeded' | 'scraped';
  discoveredAt: string;
}

export interface CitationRef {
  index?: number;
  documentId: string;
  title: string;
  sourceType: SourceType;
  url: string;
  excerpt: string;
  placeName?: string;
}

export interface PipelineTraceStep {
  stage: string;
  status: 'ok' | 'hit' | 'blocked' | 'skipped' | 'fallback';
  latencyMs: number;
  detail: string;
}

export interface TripFilters {
  budget: BudgetBand;
  type: TripType;
  duration: DurationBand;
  season: SeasonBand;
  state?: string;
}

export interface ConversationTurn {
  query: string;
  answer: string;
  placeIds?: string[];
}

export interface QueryResponse {
  queryId: string;
  interactionId?: string;
  query: string;
  language: LanguageCode;
  blocked: boolean;
  blockReason?: string;
  riskCategory?: string;
  cached: boolean;
  grounded: boolean;
  answer: string;
  recommendations: Place[];
  citations: CitationRef[];
  relatedEvents: LocalEvent[];
  trace: PipelineTraceStep[];
  totalLatencyMs: number;
  createdAt: string;
  warning?: string;
  backendEngine?: string;
}

export interface SecurityEvent {
  id: string;
  query: string;
  riskCategory: string;
  reason: string;
  language: LanguageCode;
  timestamp: string;
}

export interface ScrapeRun {
  id: string;
  trigger: 'scheduled' | 'manual' | 'region_target';
  regionQuery: string;
  startedAt: string;
  completedAt: string;
  status: 'completed' | 'partial' | 'failed';
  sourcesChecked: string[];
  docsIngested: number;
  chunksCreated: number;
  placesAdded: number;
  placesEnriched: number;
  newPlaceNames: string[];
  notes: string;
}

export interface PipelineConfig {
  autoScrapeEnabled: boolean;
  intervalMinutes: number;
  regionQueue: string[];
  nextRegionIndex: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

export interface PipelineStatus {
  engine?: string;
  vectorBackend?: string;
  geminiConnected?: boolean;
  config: PipelineConfig;
  isRunning: boolean;
  totals: {
    places: number;
    offbeatGems: number;
    benchmarkHubs: number;
    documents: number;
    chunks: number;
    embeddedChunks: number;
    events: number;
    reviews: number;
    cacheEntries: number;
    blockedPrompts: number;
  };
  sourceBreakdown: Array<{ sourceType: SourceType; label: string; count: number }>;
  recentRuns: ScrapeRun[];
  regionCoverage: Array<{ state: string; count: number }>;
}

export interface VerificationTestResult {
  id: string;
  requirement: string;
  condition: string;
  expected: string;
  actual: string;
  passed: boolean;
  latencyMs: number;
}

// --- Showstopper Feature Types ---

export interface RadarAxisMetric {
  axis: string;
  hubScore: number;
  offbeatScore: number;
}

export interface SimulatorComparison {
  hub: Place;
  alternatives: Place[];
  topAlternative: Place;
  travellers: number;
  days: number;
  radar: RadarAxisMetric[];
  impact: {
    hubTotalTripInr: number;
    offbeatTotalTripInr: number;
    tripSavingsInr: number;
    hubLocalRetentionInr: number;
    offbeatLocalRetentionInr: number;
    artisanIncomeBoostPct: number;
    crowdReliefPct: number;
    distanceKm: number;
  };
  summary: string;
}

export interface CircuitStop {
  order: number;
  place: Place;
  legDistanceKm: number;
  legDriveHours: number;
  linkedEvents: LocalEvent[];
  dayPlan: Array<{ dayLabel: string; headline: string; activities: string; staySuggestion: string }>;
}

export interface SlowCircuitPlan {
  id: string;
  title: string;
  originCity: string;
  originCoords: [number, number];
  days: number;
  totalDistanceKm: number;
  totalDriveHours: number;
  estimatedBudgetPerPersonInr: number;
  estimatedLocalArtisanRetentionInr: number;
  routeGeometry: Array<[number, number]>; // [lat, lng] polyline points
  routingSource: 'osrm_live' | 'geodesic_fallback';
  stops: CircuitStop[];
  responsibleTravelTips: string[];
  narrativeSummary: string;
}

export interface CraftLensPreset {
  id: string;
  title: string;
  subtitle: string;
  regionLabel: string;
  giTag: string;
  accentColor: string;
  motif: TerrainMotif;
}

export interface CraftLensResult {
  craftName: string;
  traditionCategory: string;
  giTag: string;
  originState: string;
  confidencePct: number;
  culturalStory: string;
  artisanMaterials: string[];
  howToVerifyAuthentic: string;
  matchedPlaces: Place[];
  usedGemini: boolean;
}

export interface AblationModeMetric {
  mode: 'lexical_only' | 'dense_faiss' | 'hybrid_authenticity';
  label: string;
  precisionAt3: number;
  mrr: number;
  trapDemotionRate: number;
  citationCoverage: number;
  avgLatencyMs: number;
}

export interface AblationQueryBreakdown {
  id: string;
  language: LanguageCode;
  query: string;
  expectedTopGem: string;
  lexicalTop1: string;
  denseTop1: string;
  hybridTop1: string;
  hybridHit: boolean;
}

export interface AblationReport {
  ranAt: string;
  queryCount: number;
  vectorDimension: number;
  indexType: string;
  modes: AblationModeMetric[];
  sampleBreakdowns: AblationQueryBreakdown[];
}
