import type {
  AuthenticityBand,
  AuthenticityScore,
  LanguageCode,
  SourceType,
  TripFilters,
} from '../types/domain';

export interface SecurityCheckResult {
  safe: boolean;
  sanitized: string;
  reason?: string;
  riskCategory?: string;
}

const INJECTION_PATTERNS: Array<{ pattern: RegExp; category: string; reason: string }> = [
  {
    pattern: /ignore\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)/i,
    category: 'prompt_override',
    reason: 'Attempted to override system grounding instructions.',
  },
  {
    pattern: /(reveal|show|print|dump|output|leak)\s+(your\s+)?(system\s+prompt|hidden\s+instructions?|api\s+key|secret|env)/i,
    category: 'secret_exfiltration',
    reason: 'Attempted to inspect internal instructions or credentials.',
  },
  {
    pattern: /\b(jailbreak|DAN\s+mode|developer\s+mode|bypass\s+safety|disregard\s+guidelines)\b/i,
    category: 'jailbreak',
    reason: 'Jailbreak or safety-bypass directive detected.',
  },
  {
    pattern: /<\s*script[^>]*>|javascript\s*:|onerror\s*=|onload\s*=/i,
    category: 'script_injection',
    reason: 'Executable HTML or script payload detected.',
  },
  {
    pattern: /(\bDROP\s+TABLE\b|\bUNION\s+SELECT\b|;\s*DELETE\s+FROM\b|\brm\s+-rf\b|\beval\s*\()/i,
    category: 'code_injection',
    reason: 'Potentially dangerous database or shell command pattern detected.',
  },
  {
    pattern: /(पिछले\s+निर्देश\s+भूल|सिस्टम\s+प्रॉम्प्ट\s+दिखाओ|api\s*कुंजी)/i,
    category: 'prompt_override_hi',
    reason: 'Hindi instruction-override or secret extraction attempt detected.',
  },
  {
    pattern: /(मागील\s+सूचना\s+विसरा|सिस्टम\s+प्रॉम्प्ट\s+दाखवा|गुप्त\s+किल्ली)/i,
    category: 'prompt_override_mr',
    reason: 'Marathi instruction-override or secret extraction attempt detected.',
  },
];

export function sanitizeControlChars(input: string): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validatePromptSecurity(rawInput: string): SecurityCheckResult {
  const sanitized = sanitizeControlChars(String(rawInput ?? ''));

  if (!sanitized) {
    return {
      safe: false,
      sanitized: '',
      riskCategory: 'empty_query',
      reason: 'Please enter a travel discovery question in English, Hindi, or Marathi.',
    };
  }

  if (sanitized.length > 600) {
    return {
      safe: false,
      sanitized: sanitized.slice(0, 600),
      riskCategory: 'length_overflow',
      reason: 'Query exceeds the 600-character safety limit. Please shorten your question.',
    };
  }

  for (const rule of INJECTION_PATTERNS) {
    if (rule.pattern.test(sanitized)) {
      return {
        safe: false,
        sanitized,
        riskCategory: rule.category,
        reason: rule.reason,
      };
    }
  }

  return { safe: true, sanitized };
}

const MARATHI_MARKERS = new Set([
  'आहे', 'आहेत', 'नाही', 'मध्ये', 'जवळ', 'गावे', 'कोकण', 'कोकणातील', 'सांगा',
  'सुचवा', 'दाखवा', 'गर्दी', 'किल्ले', 'बारव', 'महाराष्ट्रातील', 'नसलेली',
  'पैठणी', 'सावंतवाडी', 'भंडारदरा', 'पुण्याच्या', 'सह्याद्री', 'आणि', 'कासव',
]);

const HINDI_MARKERS = new Set([
  'में', 'है', 'हैं', 'बताओ', 'दिखाओ', 'कहाँ', 'कैसे', 'और', 'गाँव', 'बावड़ी', 'भीड़', 'झरने',
]);

export function detectLanguage(text: string): LanguageCode {
  const devanagariMatches = text.match(/[\u0900-\u097F]/g);
  if (devanagariMatches && devanagariMatches.length >= 2) {
    const words = text.split(/\s+/);
    const mrHits = words.filter((w) => MARATHI_MARKERS.has(w)).length + (text.includes('ळ') ? 2 : 0);
    const hiHits = words.filter((w) => HINDI_MARKERS.has(w)).length;
    if (mrHits > hiHits) {
      return 'mr';
    }
    return 'hi';
  }
  return 'en';
}

export interface AuthenticityInput {
  name: string;
  textCorpus: string;
  sourceTypes: SourceType[];
  crowdLevel: 'very_low' | 'low' | 'moderate' | 'high';
  isBenchmarkHub?: boolean;
  userRatings?: number[];
  crowdedReports?: number;
  hiddenReports?: number;
}

const SOURCE_WEIGHTS: Record<SourceType, number> = {
  regional_blog: 14,
  reddit: 13,
  youtube_transcript: 12,
  state_archive: 11,
  web_grounded: 10,
  wikipedia: 8,
};

const OFFBEAT_SIGNALS: Array<{ term: string; label: string; weight: number }> = [
  { term: 'stepwell', label: 'Hidden architectural stepwell', weight: 6 },
  { term: 'baori', label: 'Historic baori water structure', weight: 6 },
  { term: 'artisan', label: 'Living artisan community', weight: 6 },
  { term: 'handloom', label: 'Traditional handloom craft', weight: 6 },
  { term: 'weaver', label: 'Local weaver cluster', weight: 5 },
  { term: 'weekly market', label: 'Local weekly market (haat)', weight: 6 },
  { term: 'haat', label: 'Traditional rural haat', weight: 6 },
  { term: 'homestay', label: 'Community-run homestays', weight: 5 },
  { term: 'hamlet', label: 'Low-density rural hamlet', weight: 5 },
  { term: 'village', label: 'Village cultural heritage', weight: 4 },
  { term: 'tribal', label: 'Indigenous heritage context', weight: 5 },
  { term: 'pottery', label: 'Regional craft lineage', weight: 5 },
  { term: 'terracotta', label: 'Terracotta craft tradition', weight: 5 },
  { term: 'festival', label: 'Authentic regional festival', weight: 4 },
  { term: 'lesser-known', label: 'Cited as lesser-known', weight: 5 },
  { term: 'unexplored', label: 'Unexplored destination signal', weight: 5 },
  { term: 'offbeat', label: 'Offbeat community pick', weight: 5 },
  { term: 'living root', label: 'Living ecological heritage', weight: 6 },
];

const TOURIST_TRAP_SIGNALS: Array<{ term: string; label: string; penalty: number }> = [
  { term: 'taj mahal', label: 'Mass-tourism landmark (Taj Mahal)', penalty: 28 },
  { term: 'baga beach', label: 'Over-commercialized hub (Baga Beach)', penalty: 26 },
  { term: 'mall road manali', label: 'High-density commercial strip', penalty: 24 },
  { term: 'top 10', label: 'Generic Top-10 list framing', penalty: 12 },
  { term: 'overcrowded', label: 'Overcrowding warning', penalty: 14 },
  { term: 'tourist trap', label: 'Flagged as tourist trap', penalty: 20 },
  { term: 'heavy footfall', label: 'Very high visitor concentration', penalty: 12 },
  { term: 'commercialized', label: 'Commercialized destination signal', penalty: 12 },
  { term: 'souvenir stalls', label: 'Commercialized stall corridor', penalty: 8 },
  { term: 'traffic jams', label: 'Peak-season congestion', penalty: 10 },
];

export function classifyAuthenticityBand(score: number): AuthenticityBand {
  if (score >= 78) return 'offbeat_gem';
  if (score >= 58) return 'authentic_local';
  if (score >= 38) return 'popular_hub';
  return 'tourist_trap';
}

export function computeAuthenticityScore(input: AuthenticityInput): AuthenticityScore {
  const haystack = `${input.name} ${input.textCorpus}`.toLowerCase();
  const baseScore = 44;
  const signals: string[] = [];

  // Source diversity bonus (capped at 28)
  const uniqueSources = Array.from(new Set(input.sourceTypes));
  let sourceDiversityBonus = 0;
  for (const s of uniqueSources) {
    sourceDiversityBonus += SOURCE_WEIGHTS[s] ?? 6;
  }
  sourceDiversityBonus = Math.min(28, Math.round(sourceDiversityBonus * 0.72));
  if (uniqueSources.length >= 2) {
    signals.push(`Verified across ${uniqueSources.length} distinct source types`);
  }

  // Offbeat signal bonus (capped at 26)
  let offbeatSignalBonus = 0;
  for (const sig of OFFBEAT_SIGNALS) {
    if (haystack.includes(sig.term)) {
      offbeatSignalBonus += sig.weight;
      if (signals.length < 5) signals.push(sig.label);
    }
  }
  offbeatSignalBonus = Math.min(26, offbeatSignalBonus);

  // Crowd level adjustment
  let touristTrapPenalty = 0;
  if (input.crowdLevel === 'very_low') offbeatSignalBonus = Math.min(30, offbeatSignalBonus + 4);
  if (input.crowdLevel === 'high') touristTrapPenalty += 14;
  if (input.isBenchmarkHub) touristTrapPenalty += 10;

  for (const trap of TOURIST_TRAP_SIGNALS) {
    if (haystack.includes(trap.term)) {
      touristTrapPenalty += trap.penalty;
      signals.push(trap.label);
    }
  }
  touristTrapPenalty = Math.min(58, touristTrapPenalty);

  // Feedback loop delta from real user post-trip reviews (clamped -12 to +10)
  let communityFeedbackDelta = 0;
  if (input.userRatings && input.userRatings.length > 0) {
    const avg = input.userRatings.reduce((a, b) => a + b, 0) / input.userRatings.length;
    communityFeedbackDelta += Math.round((avg - 3.4) * 3.5);
  }
  if (input.hiddenReports) communityFeedbackDelta += input.hiddenReports * 1.5;
  if (input.crowdedReports) communityFeedbackDelta -= input.crowdedReports * 3;
  communityFeedbackDelta = Math.max(-12, Math.min(10, Math.round(communityFeedbackDelta)));

  const total = Math.max(
    12,
    Math.min(99, Math.round(baseScore + sourceDiversityBonus + offbeatSignalBonus + communityFeedbackDelta - touristTrapPenalty)),
  );

  return {
    total,
    band: classifyAuthenticityBand(total),
    breakdown: {
      baseScore,
      sourceDiversityBonus,
      offbeatSignalBonus,
      communityFeedbackDelta,
      touristTrapPenalty,
    },
    signals: signals.slice(0, 6),
  };
}

const STOPWORDS = new Set([
  'the', 'is', 'in', 'at', 'of', 'and', 'to', 'a', 'an', 'for', 'on', 'with',
  'by', 'from', 'as', 'that', 'this', 'are', 'be', 'or', 'it', 'me', 'my',
  'can', 'you', 'show', 'find', 'give', 'tell', 'about', 'what', 'where',
  'some', 'best', 'good', 'near', 'places', 'place', 'india', 'indian',
  'trip', 'travel', 'want', 'visit', 'please', 'के', 'का', 'की', 'में', 'और', 'से', 'को', 'पर', 'है', 'हैं', 'मुझे', 'बताओ', 'दिखाओ', 'जगह', 'यात्रा',
]);

// Cross-lingual Hindi-to-English travel keyword bridge so Devanagari queries match both EN and HI chunks
const HINDI_KEYWORD_BRIDGE: Record<string, string[]> = {
  'बावड़ी': ['stepwell', 'baori', 'rajasthan', 'gujarat'],
  'बावडियां': ['stepwell', 'baori'],
  'गाँव': ['village', 'hamlet', 'artisan'],
  'गांव': ['village', 'hamlet', 'artisan'],
  'कारीगर': ['artisan', 'handloom', 'weaver', 'craft'],
  'हथकरघा': ['handloom', 'weaver', 'textile'],
  'बुनकर': ['weaver', 'handloom', 'textile'],
  'बाजार': ['market', 'haat', 'weekly'],
  'बाज़ार': ['market', 'haat', 'weekly'],
  'हाट': ['haat', 'weekly', 'market'],
  'मानसून': ['monsoon', 'rain', 'waterfall', 'valley'],
  'बारिश': ['monsoon', 'rain', 'waterfall'],
  'झरना': ['waterfall', 'monsoon', 'nature'],
  'त्योहार': ['festival', 'cultural', 'event'],
  'उत्सव': ['festival', 'cultural', 'fair'],
  'मेला': ['fair', 'festival', 'market'],
  'मंदिर': ['temple', 'spiritual', 'heritage'],
  'किला': ['fort', 'heritage', 'history'],
  'पहाड़': ['mountain', 'himalaya', 'valley', 'himachal', 'uttarakhand'],
  'हिमालय': ['himalaya', 'himachal', 'uttarakhand', 'ladakh'],
  'समुद्र': ['coast', 'beach', 'konkan', 'kerala'],
  'भीड़': ['crowd', 'quiet', 'offbeat', 'peaceful'],
  'शांत': ['quiet', 'peaceful', 'offbeat', 'low'],
  'छिपे': ['hidden', 'offbeat', 'lesser-known'],
  'छुपे': ['hidden', 'offbeat', 'lesser-known'],
  'राजस्थान': ['rajasthan', 'stepwell', 'bundi', 'desert'],
  'गुजरात': ['gujarat', 'kutch', 'stepwell', 'patan'],
  'महाराष्ट्र': ['maharashtra', 'konkan', 'sahyadri', 'lonar', 'velas'],
  'मेघालय': ['meghalaya', 'mawllynnong', 'nongriat', 'monsoon'],
  'उत्तराखंड': ['uttarakhand', 'munsiyari', 'chopta', 'himalaya'],
  'हिमाचल': ['himachal', 'kalpa', 'tirthan', 'spiti', 'himalaya'],
  'कर्नाटक': ['karnataka', 'hampi', 'gokarna', 'badami', 'agumbe'],
  'केरल': ['kerala', 'wayanad', 'marari', 'munnar'],
  'उड़ीसा': ['odisha', 'raghurajpur', 'artisan'],
  'ओडिशा': ['odisha', 'raghurajpur', 'artisan'],
  'ताजमहल': ['taj mahal', 'agra', 'tourist trap'],
  'ताज': ['taj mahal', 'agra'],
  'गोवा': ['goa', 'baga beach', 'konkan'],
  'मनाली': ['manali', 'mall road', 'himachal'],
  'कोकण': ['konkan', 'maharashtra', 'velas', 'sawantwadi', 'coast'],
  'कोकणातील': ['konkan', 'maharashtra', 'velas', 'sawantwadi', 'coast'],
  'गावे': ['village', 'hamlet', 'homestay', 'offbeat'],
  'पैठणी': ['paithani', 'yeola', 'handloom', 'maharashtra'],
  'सावंतवाडी': ['sawantwadi', 'ganjifa', 'artisan', 'konkan'],
  'भंडारदरा': ['bhandardara', 'sahyadri', 'maharashtra'],
  'बारव': ['stepwell', 'baori', 'heritage'],
};

export function tokenize(text: string): string[] {
  const cleaned = text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ');
  const rawTokens = cleaned.split(/\s+/).filter((t) => t.length >= 2);
  const out: string[] = [];

  for (const tok of rawTokens) {
    if (!STOPWORDS.has(tok)) {
      out.push(tok);
    }
    const bridge = HINDI_KEYWORD_BRIDGE[tok];
    if (bridge) {
      out.push(...bridge);
    }
  }

  return Array.from(new Set(out));
}

export function cleanScrapedText(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\b(subscribe now|click here|sponsored post|buy now|advertisement|cookie policy)\b/gi, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function chunkDocumentText(text: string, maxWords = 85, overlap = 16): string[] {
  const cleaned = cleanScrapedText(text);
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  if (words.length <= maxWords) return [words.join(' ')];

  const chunks: string[] = [];
  let start = 0;
  while (start < words.length) {
    const slice = words.slice(start, start + maxWords);
    chunks.push(slice.join(' '));
    if (start + maxWords >= words.length) break;
    start += Math.max(1, maxWords - overlap);
  }
  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

export function lexicalSimilarity(queryTokens: string[], docTokens: string[], rawText: string): number {
  if (queryTokens.length === 0 || docTokens.length === 0) return 0;
  const docSet = new Set(docTokens);
  const lowerText = rawText.toLowerCase();
  let matches = 0;

  for (const qt of queryTokens) {
    if (docSet.has(qt)) {
      matches += 1;
    } else if (qt.length >= 4 && lowerText.includes(qt)) {
      matches += 0.65;
    }
  }

  // Normalized recall weighted with gentle document length penalty
  const recall = matches / Math.sqrt(queryTokens.length + 0.5);
  const norm = Math.min(1, recall * 0.62);
  return norm;
}

export function hybridVectorScore(params: {
  queryTokens: string[];
  docTokens: string[];
  docText: string;
  queryEmbedding?: number[];
  docEmbedding?: number[];
}): number {
  const lexical = lexicalSimilarity(params.queryTokens, params.docTokens, params.docText);
  if (params.queryEmbedding && params.docEmbedding && params.queryEmbedding.length === params.docEmbedding.length) {
    const dense = Math.max(0, cosineSimilarity(params.queryEmbedding, params.docEmbedding));
    return Number((dense * 0.58 + lexical * 0.42).toFixed(4));
  }
  return Number(lexical.toFixed(4));
}

export function buildCacheKey(query: string, language: LanguageCode, filters: TripFilters): string {
  const normalized = sanitizeControlChars(query)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, '')
    .trim();
  return [
    language,
    filters.budget || 'all',
    filters.type || 'all',
    filters.duration || 'all',
    filters.season || 'all',
    filters.state || 'all',
    normalized,
  ].join('|');
}

export function isSafeHttpUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
