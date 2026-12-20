import { GoogleGenAI } from '@google/genai';
import type { LanguageCode, Place, SourceDocument, VectorChunk } from '../src/types/domain';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export function hasGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export async function embedTexts(texts: string[]): Promise<number[][] | null> {
  const ai = getAiClient();
  if (!ai || texts.length === 0) return null;

  try {
    const out: number[][] = [];
    for (const item of texts.slice(0, 12)) {
      const result = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: item,
        config: { outputDimensionality: 768 },
      });
      const vec = result.embeddings?.[0]?.values ?? [];
      if (vec.length === 0) return null;
      out.push(vec);
    }
    return out;
  } catch (err) {
    console.warn('[embeddings] Falling back to lexical hybrid vector score:', (err as Error).message);
    return null;
  }
}

export async function synthesizeGroundedRagAnswer(params: {
  query: string;
  language: LanguageCode;
  chunks: Array<{ chunk: VectorChunk; score: number }>;
  rankedPlaces: Place[];
}): Promise<{ text: string; usedGemini: boolean; error?: string }> {
  const ai = getAiClient();

  const contextLines = params.chunks.map((c, idx) => {
    return `[${idx + 1}] Title: ${c.chunk.title} | Source: ${c.chunk.sourceType} | State: ${c.chunk.state} | URL: ${c.chunk.url}\nExcerpt: ${c.chunk.text}`;
  });

  const placeLines = params.rankedPlaces.map((p) => {
    return `- ${p.name} (${p.state}) | Authenticity Score: ${p.authenticity.total}/100 (${p.authenticity.band}) | Crowd: ${p.crowdLevel} | Budget/day: ₹${p.costEstimate.budgetPerDayInr}–₹${p.costEstimate.midPerDayInr} | Best: ${p.bestMonths}`;
  });

  if (!ai) {
    return {
      text: buildLocalGroundedSummary(params.query, params.language, params.rankedPlaces, params.chunks),
      usedGemini: false,
      error: 'GEMINI_API_KEY is not configured in Secrets; showing verified local RAG synthesis.',
    };
  }

  const languageDirective =
    params.language === 'mr'
      ? 'Respond strictly in natural, fluent Marathi (Devanagari script).'
      : params.language === 'hi'
        ? 'Respond strictly in natural, clear Hindi (Devanagari script). Keep place names accurate with brief context.'
        : 'Respond strictly in concise, warm, well-structured English.';

  const systemInstruction = `You are Offbeat Bharat, a grounded conversational travel discovery guide for India.
${languageDirective}
STRICT GROUNDING RULES:
1. Recommend ONLY destinations and facts explicitly present in the RETRIEVED SOURCES below. Never invent places, dates, or fake URLs.
2. Cite sources inline using bracket numbers like [1], [2] matching the source list.
3. Highlight WHY each offbeat gem beats overcrowded tourist hubs, mentioning its Authenticity Score, approximate INR budget/day, and best season when available.
4. If the retrieved context includes a benchmark tourist-trap hub (e.g., Taj Mahal, Baga Beach, Mall Road Manali), explicitly contrast its lower authenticity score against the higher-scoring offbeat alternative.
5. Keep the answer concise (under 210 words), friendly, and easy to scan with short bullet points. No markdown headings bigger than bold labels. Never claim booking or ticketing features.`;

  const input = `USER QUERY: ${params.query}

RANKED PLACES (sorted by Authenticity Score + relevance):
${placeLines.join('\n')}

RETRIEVED SOURCES:
${contextLines.join('\n\n')}`;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input,
      store: false,
      generation_config: { thinking_level: 'low' },
    });

    const output = interaction.output_text?.trim();
    if (output) {
      return { text: output, usedGemini: true };
    }
    return {
      text: buildLocalGroundedSummary(params.query, params.language, params.rankedPlaces, params.chunks),
      usedGemini: false,
    };
  } catch (err) {
    const msg = (err as Error).message || 'Gemini synthesis unavailable';
    console.warn('[rag] Gemini call failed, using deterministic grounded summary:', msg);
    return {
      text: buildLocalGroundedSummary(params.query, params.language, params.rankedPlaces, params.chunks),
      usedGemini: false,
      error: msg,
    };
  }
}

function buildLocalGroundedSummary(
  query: string,
  language: LanguageCode,
  rankedPlaces: Place[],
  chunks: Array<{ chunk: VectorChunk; score: number }>,
): string {
  if (rankedPlaces.length === 0) {
    return language === 'hi'
      ? `"${query}" के लिए वर्तमान ज्ञान-कोश में पर्याप्त सत्यापित स्रोत नहीं मिले। कृपया पाइपलाइन टैब से इस क्षेत्र की लाइव स्क्रैपिंग चलाएँ।`
      : `No verified sources matched "${query}" closely enough. Try running a targeted scrape in the Pipeline tab to enrich this region.`;
  }

  const lines: string[] = [];
  if (language === 'hi') {
    lines.push(`**सत्यापित ऑफबीट सुझाव** (प्रामाणिकता स्कोर के आधार पर रैंक किए गए):`);
    rankedPlaces.slice(0, 4).forEach((p, idx) => {
      const citeIdx = chunks.findIndex((c) => c.chunk.placeId === p.id || c.chunk.title.toLowerCase().includes(p.name.split(' ')[0].toLowerCase()));
      const ref = citeIdx >= 0 ? ` [${citeIdx + 1}]` : '';
      lines.push(
        `• **${p.nameHi} (${p.state})** — स्कोर ${p.authenticity.total}/100${ref}: ${p.summaryHi} (दैनिक बजट ₹${p.costEstimate.budgetPerDayInr}–₹${p.costEstimate.midPerDayInr}, श्रेष्ठ समय: ${p.bestMonths}).`,
      );
    });
  } else {
    lines.push(`**Verified recommendations** ranked by local authenticity score:`);
    rankedPlaces.slice(0, 4).forEach((p) => {
      const citeIdx = chunks.findIndex((c) => c.chunk.placeId === p.id || c.chunk.title.toLowerCase().includes(p.name.split(' ')[0].toLowerCase()));
      const ref = citeIdx >= 0 ? ` [${citeIdx + 1}]` : '';
      lines.push(
        `• **${p.name} (${p.state})** — Authenticity ${p.authenticity.total}/100${ref}: ${p.summary} Approx. ₹${p.costEstimate.budgetPerDayInr}–₹${p.costEstimate.midPerDayInr}/day · Best: ${p.bestMonths}.`,
      );
    });
  }
  return lines.join('\n');
}

export interface DiscoveredGemCandidate {
  name: string;
  nameHi: string;
  district: string;
  state: string;
  region: string;
  summary: string;
  summaryHi: string;
  type: Place['type'];
  budget: Place['budget'];
  duration: Place['duration'];
  season: Place['season'];
  bestMonths: string;
  tags: string[];
  budgetPerDayInr: number;
  midPerDayInr: number;
  stayHint: string;
  activityHint: string;
  sourceTitle: string;
  sourceUrl: string;
  sourceType: SourceDocument['sourceType'];
  excerpt: string;
}

export async function discoverGemsViaSearchGrounding(regionQuery: string): Promise<{
  candidates: DiscoveredGemCandidate[];
  citations: Array<{ title: string; url: string }>;
}> {
  const ai = getAiClient();
  if (!ai) {
    return { candidates: [], citations: [] };
  }

  try {
    // Grounded search turn first (cannot mix google_search tool with strict schema in some models, so fetch grounded prose + url_citations)
    const searchTurn = await ai.interactions.create({
      model: 'gemini-helium',
      tools: [{ type: 'google_search' }],
      input: `Find 2 real, authentic, lesser-known offbeat villages, stepwells, artisan clusters, or quiet valleys in India related to: "${regionQuery}". Mention the exact place name, district, state, why locals love it, best season, typical budget in INR, and authentic cultural activities or local markets.`,
      store: false,
      generation_config: { thinking_level: 'low' },
    });

    const citations: Array<{ title: string; url: string }> = [];
    for (const step of searchTurn.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                citations.push({ title: ann.title || ann.url, url: ann.url });
              }
            }
          }
        }
      }
    }

    const prose = searchTurn.output_text?.trim();
    if (!prose) return { candidates: [], citations };

    // Structure the grounded prose into strict JSON candidates
    const structured = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Extract up to 2 real offbeat Indian destinations from this grounded summary and return strict JSON.\n\nSUMMARY:\n${prose}\n\nAVAILABLE SOURCES:\n${citations.slice(0, 5).map((c, i) => `${i + 1}. ${c.title} - ${c.url}`).join('\n')}`,
      store: false,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            places: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  nameHi: { type: 'string' },
                  district: { type: 'string' },
                  state: { type: 'string' },
                  region: { type: 'string' },
                  summary: { type: 'string' },
                  summaryHi: { type: 'string' },
                  type: { type: 'string', enum: ['heritage', 'nature', 'artisan', 'market', 'spiritual', 'culinary'] },
                  budget: { type: 'string', enum: ['budget', 'mid', 'flexible'] },
                  duration: { type: 'string', enum: ['day', 'weekend', 'extended'] },
                  season: { type: 'string', enum: ['winter', 'summer', 'monsoon', 'year_round'] },
                  bestMonths: { type: 'string' },
                  tags: { type: 'array', items: { type: 'string' } },
                  budgetPerDayInr: { type: 'integer' },
                  midPerDayInr: { type: 'integer' },
                  stayHint: { type: 'string' },
                  activityHint: { type: 'string' },
                  sourceTitle: { type: 'string' },
                  sourceUrl: { type: 'string' },
                  excerpt: { type: 'string' },
                },
                required: ['name', 'state', 'summary', 'type', 'bestMonths'],
              },
            },
          },
          required: ['places'],
        },
      },
    });

    const parsed = JSON.parse(structured.output_text || '{"places":[]}') as {
      places?: Array<Partial<DiscoveredGemCandidate>>;
    };

    const candidates: DiscoveredGemCandidate[] = (parsed.places ?? [])
      .filter((p) => p.name && p.state && p.summary)
      .slice(0, 2)
      .map((p, idx) => {
        const cite = citations[idx] ?? citations[0];
        const fallbackUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent((p.name || '').replace(/\s+/g, '_'))}`;
        const rawUrl = p.sourceUrl && p.sourceUrl.startsWith('http') ? p.sourceUrl : cite?.url || fallbackUrl;
        const lowerUrl = rawUrl.toLowerCase();
        let sourceType: SourceDocument['sourceType'] = 'web_grounded';
        if (lowerUrl.includes('reddit.com')) sourceType = 'reddit';
        else if (lowerUrl.includes('youtube.com')) sourceType = 'youtube_transcript';
        else if (lowerUrl.includes('wikipedia.org') || lowerUrl.includes('wikivoyage.org')) sourceType = 'wikipedia';
        else if (lowerUrl.includes('blog') || lowerUrl.includes('medium.com') || lowerUrl.includes('travel')) sourceType = 'regional_blog';

        return {
          name: String(p.name).trim(),
          nameHi: String(p.nameHi || p.name).trim(),
          district: String(p.district || p.region || p.state).trim(),
          state: String(p.state).trim(),
          region: String(p.region || p.state).trim(),
          summary: String(p.summary).trim(),
          summaryHi: String(p.summaryHi || p.summary).trim(),
          type: (p.type || 'heritage') as Place['type'],
          budget: (p.budget || 'budget') as Place['budget'],
          duration: (p.duration || 'weekend') as Place['duration'],
          season: (p.season || 'winter') as Place['season'],
          bestMonths: String(p.bestMonths || 'Oct – Mar').trim(),
          tags: Array.isArray(p.tags) ? p.tags.slice(0, 6).map((t) => String(t).toLowerCase()) : ['offbeat', 'lesser-known'],
          budgetPerDayInr: Number(p.budgetPerDayInr) > 400 ? Number(p.budgetPerDayInr) : 1600,
          midPerDayInr: Number(p.midPerDayInr) > 800 ? Number(p.midPerDayInr) : 3200,
          stayHint: String(p.stayHint || 'Local community homestay'),
          activityHint: String(p.activityHint || 'Heritage village walk and regional food'),
          sourceTitle: String(p.sourceTitle || cite?.title || `${p.name} Travel Source`),
          sourceUrl: rawUrl,
          sourceType,
          excerpt: String(p.excerpt || p.summary).slice(0, 240),
        };
      });

    return { candidates, citations };
  } catch (err) {
    console.warn('[scraper] Gemini search grounding skipped:', (err as Error).message);
    return { candidates: [], citations: [] };
  }
}
