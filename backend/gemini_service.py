"""Gemini API Service for FastAPI Backend (RAG, Embeddings 2, Transcribe 1, TTS 3.8, Craft Lens, Search Grounding)."""

from __future__ import annotations

import base64
import json
import os
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

from dotenv import load_dotenv
from google import genai
from google.genai import types

from .core import LanguageCode, VECTOR_DIM, detect_language

ROOT_DIR = Path(__file__).resolve().parent.parent
# Load BOTH .env.local and .env (fixing P0 bug where .env.local was ignored!)
load_dotenv(ROOT_DIR / ".env.local", override=False)
load_dotenv(ROOT_DIR / ".env", override=False)

_client_v1: Optional[genai.Client] = None
_client_beta: Optional[genai.Client] = None


def get_api_key() -> Optional[str]:
    key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if not key or key in ("MY_GEMINI_API_KEY", "YOUR_GEMINI_API_KEY"):
        return None
    return key


def has_gemini_key() -> bool:
    return get_api_key() is not None


def get_client(beta: bool = False) -> Optional[genai.Client]:
    global _client_v1, _client_beta
    key = get_api_key()
    if not key:
        return None
    if beta:
        if _client_beta is None:
            _client_beta = genai.Client(api_key=key, http_options={"api_version": "v1beta"})
        return _client_beta
    if _client_v1 is None:
        _client_v1 = genai.Client(api_key=key)
    return _client_v1


def embed_single_text(text: str, *, is_query: bool = False, title: str = "") -> Optional[List[float]]:
    """
    Calls gemini-embedding-2 per individual item (never assuming list batching returns N vectors!)
    with 768 Matryoshka output dimensionality and proper task/document formatting.
    """
    client = get_client(beta=False)
    if not client or not text.strip():
        return None
    formatted = (
        f"task: search result | query: {text.strip()}"
        if is_query
        else f"title: {title.strip() or 'Offbeat Bharat Source'} | text: {text.strip()}"
    )
    try:
        resp = client.models.embed_content(
            model="gemini-embedding-2",
            contents=formatted,
            config=types.EmbedContentConfig(output_dimensionality=VECTOR_DIM),
        )
        if resp.embeddings and resp.embeddings[0].values:
            vals = list(resp.embeddings[0].values)
            if len(vals) == VECTOR_DIM:
                return vals
    except Exception as exc:
        print(f"[embeddings] gemini-embedding-2 fallback to local FAISS vector: {exc}")
    return None


def embed_chunks_individually(chunks: Sequence[Tuple[str, str]]) -> List[Optional[List[float]]]:
    """Embeds (title, text) pairs individually for gemini-embedding-2 safety."""
    if not has_gemini_key():
        return [None for _ in chunks]
    return [embed_single_text(text, is_query=False, title=title) for title, text in chunks]


def build_local_grounded_summary(
    query: str,
    language: LanguageCode,
    ranked_places: List[Dict[str, Any]],
    citations: List[Dict[str, Any]],
    history: Optional[List[Dict[str, Any]]] = None,
) -> str:
    if not ranked_places:
        if language == "mr":
            return f'"{query}" साठी सध्याच्या ज्ञानकोशात पुरेसे सत्यापित स्रोत सापडले नाहीत. कृपया Pipeline टॅबमधून या परिसराचे लाईव्ह स्क्रॅपिंग चालवा.'
        if language == "hi":
            return f'"{query}" के लिए वर्तमान ज्ञान-कोश में पर्याप्त सत्यापित स्रोत नहीं मिले। कृपया पाइपलाइन टैब से इस क्षेत्र की लाइव स्क्रैपिंग चलाएँ।'
        return f'No verified sources matched "{query}" closely enough. Try running a targeted scrape in the Pipeline tab to enrich this region.'

    # Map placeId / documentId to exact 1-based UI citation index (fixing P1 citation index mismatch!)
    doc_to_idx = {c["documentId"]: i + 1 for i, c in enumerate(citations)}

    def cite_tag_for_place(place: Dict[str, Any]) -> str:
        for sid in place.get("sourceIds", []):
            if sid in doc_to_idx:
                return f" [{doc_to_idx[sid]}]"
        for i, c in enumerate(citations):
            if c.get("placeName") == place["name"]:
                return f" [{i + 1}]"
        return " [1]" if citations else ""

    lines: List[str] = []
    follow_note = bool(history and len(history) > 0)

    if language == "mr":
        prefix = "**संभाषण संदर्भानुसार सत्यापित ऑफबीट पर्याय:**" if follow_note else "**प्रामाणिकता गुणांनुसार रँक केलेले सत्यापित ऑफबीट पर्याय:**"
        lines.append(prefix)
        for p in ranked_places[:4]:
            ref = cite_tag_for_place(p)
            nm = p.get("nameMr") or p.get("nameHi") or p["name"]
            sm = p.get("summaryMr") or p.get("summaryHi") or p["summary"]
            gi = f" · जीआय वारसा: {p['giTag']}" if p.get("giTag") else ""
            lines.append(
                f"• **{nm} ({p['state']})** — प्रामाणिकता {p['authenticity']['total']}/100{ref}: {sm} (अंदाजे खर्च ₹{p['costEstimate']['budgetPerDayInr']}–₹{p['costEstimate']['midPerDayInr']}/दिवस · उत्तम काळ: {p['bestMonths']}{gi})."
            )
    elif language == "hi":
        prefix = "**पिछली बातचीत के संदर्भ सहित सत्यापित ऑफबीट सुझाव:**" if follow_note else "**प्रामाणिकता स्कोर के आधार पर सत्यापित ऑफबीट सुझाव:**"
        lines.append(prefix)
        for p in ranked_places[:4]:
            ref = cite_tag_for_place(p)
            gi = f" · GI विरासत: {p['giTag']}" if p.get("giTag") else ""
            lines.append(
                f"• **{p['nameHi']} ({p['state']})** — स्कोर {p['authenticity']['total']}/100{ref}: {p['summaryHi']} (दैनिक बजट ₹{p['costEstimate']['budgetPerDayInr']}–₹{p['costEstimate']['midPerDayInr']} · श्रेष्ठ समय: {p['bestMonths']}{gi})."
            )
    else:
        prefix = "**Context-aware verified recommendations** ranked by local authenticity:" if follow_note else "**Verified offbeat recommendations** ranked by local authenticity score:"
        lines.append(prefix)
        for p in ranked_places[:4]:
            ref = cite_tag_for_place(p)
            gi = f" · {p['giTag']}" if p.get("giTag") else ""
            lines.append(
                f"• **{p['name']} ({p['state']})** — Authenticity {p['authenticity']['total']}/100{ref}: {p['summary']} Approx. ₹{p['costEstimate']['budgetPerDayInr']}–₹{p['costEstimate']['midPerDayInr']}/day · Best: {p['bestMonths']}{gi}."
            )
    return "\n".join(lines)


def synthesize_grounded_rag_answer(
    *,
    query: str,
    language: LanguageCode,
    citations: List[Dict[str, Any]],
    ranked_places: List[Dict[str, Any]],
    previous_interaction_id: Optional[str] = None,
    history: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    client = get_client(beta=False)

    # Number context lines using the EXACT deduplicated `citations` list shown in UI!
    context_lines = [
        f"[{idx + 1}] Title: {c['title']} | Source: {c['sourceType']} | Place: {c.get('placeName') or 'India'} | URL: {c['url']}\nExcerpt: {c['excerpt']}"
        for idx, c in enumerate(citations)
    ]
    place_lines = [
        f"- {p['name']} ({p['state']}) | Authenticity: {p['authenticity']['total']}/100 ({p['authenticity']['band']}) | Crowd: {p['crowdLevel']} | GI Craft: {p.get('giTag') or 'Local Heritage'} | Local Retention: {p.get('localRetentionPct', 80)}% | Budget/day: ₹{p['costEstimate']['budgetPerDayInr']}–₹{p['costEstimate']['midPerDayInr']} | Nearest Hub: {p.get('nearestHub') or p['district']} | Best: {p['bestMonths']}"
        for p in ranked_places
    ]

    if not client:
        return {
            "text": build_local_grounded_summary(query, language, ranked_places, citations, history),
            "usedGemini": False,
            "interactionId": None,
        }

    lang_map = {
        "en": "Respond strictly in concise, warm, well-structured English.",
        "hi": "Respond strictly in natural, clear Hindi (Devanagari script). Keep place names accurate.",
        "mr": "Respond strictly in natural, fluent Marathi (Devanagari script — मराठी). Keep place names and craft terms accurate.",
    }
    system_instruction = f"""You are Offbeat Bharat, an academic & community-grounded AI travel discovery guide for India.
{lang_map.get(language, lang_map['en'])}
STRICT GROUNDING RULES:
1. Recommend ONLY destinations and facts explicitly present in RANKED PLACES and RETRIEVED SOURCES below. Never invent places, dates, or fake URLs.
2. Cite sources inline using bracket numbers [1], [2] that strictly match the RETRIEVED SOURCES numbering below.
3. Highlight WHY each offbeat gem beats overcrowded tourist hubs: mention its Authenticity Score (/100), GI-tag or artisan heritage, approximate ₹/day budget, and best season.
4. If a benchmark tourist-trap hub (Taj Mahal, Baga Beach, Mall Road Manali, Mahabaleshwar Market) appears, explicitly contrast its lower authenticity score against the higher-scoring offbeat alternatives.
5. Respect multi-turn conversation context when answering follow-ups (e.g. how to reach, itinerary days, comparing first vs second place).
6. Keep under 210 words with clean bullet points (**bold** labels allowed). Never claim booking or payment processing."""

    history_block = ""
    if history:
        recent = history[-3:]
        formatted_turns = [f"User: {h.get('query','')}\nGuide: {h.get('answer','')[:240]}" for h in recent]
        history_block = "RECENT CONVERSATION CONTEXT:\n" + "\n---\n".join(formatted_turns) + "\n\n"

    prompt_input = f"""{history_block}CURRENT USER QUERY: {query}

RANKED PLACES (sorted by Authenticity Score + FAISS hybrid relevance):
{chr(10).join(place_lines) if place_lines else 'None matched'}

RETRIEVED SOURCES (use [1]..[{len(context_lines)}] for inline citations):
{chr(10).join(context_lines) if context_lines else 'None matched'}"""

    try:
        kwargs: Dict[str, Any] = {
            "model": "gemini-helium",
            "system_instruction": system_instruction,
            "input": prompt_input,
            "store": True,
            "generation_config": {"thinking_level": "low"},
        }
        if previous_interaction_id:
            kwargs["previous_interaction_id"] = previous_interaction_id

        interaction = client.interactions.create(**kwargs)
        output = (interaction.output_text or "").strip()
        if output:
            return {
                "text": output,
                "usedGemini": True,
                "interactionId": getattr(interaction, "id", None),
            }
    except Exception as exc:
        # Retry once without previous_interaction_id if expired
        if previous_interaction_id:
            try:
                interaction = client.interactions.create(
                    model="gemini-helium",
                    system_instruction=system_instruction,
                    input=prompt_input,
                    store=True,
                    generation_config={"thinking_level": "low"},
                )
                output = (interaction.output_text or "").strip()
                if output:
                    return {
                        "text": output,
                        "usedGemini": True,
                        "interactionId": getattr(interaction, "id", None),
                    }
            except Exception:
                pass
        return {
            "text": build_local_grounded_summary(query, language, ranked_places, citations, history),
            "usedGemini": False,
            "error": str(exc),
            "interactionId": None,
        }

    return {
        "text": build_local_grounded_summary(query, language, ranked_places, citations, history),
        "usedGemini": False,
        "interactionId": None,
    }


# --- SHOWSTOPPER #1: BHASHA VOICE SAHAYAK (Transcribe 1 + TTS 3.8) ---

CUSTOM_VOCAB = [
    "Offbeat Bharat", "Bundi", "Baori", "Barav", "Raghurajpur", "Pattachitra", "Velas",
    "Sawantwadi", "Ganjifa", "Bhandardara", "Amruteshwar", "Yeola", "Paithani", "Nongriat",
    "Munsiyari", "Tirthan", "Chettinad", "Athangudi", "Bhujodi", "Ajrakh", "Dholavira",
    "Majuli", "Khonoma", "Lonar", "Mahabaleshwar", "Sahyadri", "Konkan",
]


def transcribe_voice_query(audio_base64: str, mime_type: str = "audio/webm") -> Dict[str, Any]:
    client = get_client(beta=True)
    if not client:
        return {
            "transcript": "",
            "detectedLanguage": "en",
            "usedGemini": False,
            "error": "GEMINI_API_KEY not configured; use browser live speech recognition or add key in .env.",
        }

    clean_b64 = audio_base64.split(",", 1)[-1].strip()
    raw_bytes = base64.b64decode(clean_b64)
    ext = ".wav" if "wav" in mime_type else ".mp3" if "mp3" in mime_type else ".webm"
    clean_mime = mime_type.split(";")[0].strip() or "audio/webm"

    tmp_path: Optional[str] = None
    try:
        with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
            tmp.write(raw_bytes)
            tmp_path = tmp.name

        uploaded = client.files.upload(file=tmp_path, config={"mime_type": clean_mime})
        interaction = client.interactions.create(
            model="gemini-transcribe-1",
            input=[{"type": "audio", "uri": uploaded.uri, "mime_type": clean_mime}],
            store=False,
            generation_config={
                "transcription_config": {
                    "mode": "smart",
                    "custom_vocabulary": CUSTOM_VOCAB,
                    "language_codes": ["en-IN", "hi-IN", "mr-IN"],
                }
            },
        )
        transcript = (interaction.output_text or "").strip()
        lang = detect_language(transcript)
        return {
            "transcript": transcript,
            "detectedLanguage": lang,
            "usedGemini": True,
        }
    except Exception as exc:
        return {
            "transcript": "",
            "detectedLanguage": "en",
            "usedGemini": False,
            "error": str(exc),
        }
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


def synthesize_voice_guide_tts(text: str, language: LanguageCode = "en") -> Dict[str, Any]:
    client = get_client(beta=True)
    # Strip markdown markers & bracket citations for smooth spoken audio
    import re
    clean_spoken = re.sub(r"\[\d+\]", "", text)
    clean_spoken = re.sub(r"[*#_`•]+", " ", clean_spoken)
    clean_spoken = re.sub(r"\s+", " ", clean_spoken).strip()[:650]

    if not client:
        return {
            "audioBase64": None,
            "mimeType": None,
            "spokenText": clean_spoken,
            "usedGemini": False,
        }

    style_by_lang = {
        "en": "warm, knowledgeable Indian cultural travel storyteller at a calm conversational pace",
        "hi": "warm, natural Hindi travel storyteller speaking clearly and welcomingly",
        "mr": "warm, fluent Marathi cultural travel guide speaking naturally and respectfully",
    }

    try:
        interaction = client.interactions.create(
            model="gemini-3.8-flash-lite-tts",
            input=[
                {
                    "type": "user_input",
                    "content": [
                        {
                            "type": "text",
                            "text": clean_spoken,
                            "annotations": [
                                {
                                    "type": "speech_metadata",
                                    "style": style_by_lang.get(language, style_by_lang["en"]),
                                }
                            ],
                        }
                    ],
                }
            ],
            response_format={"type": "audio"},
            store=False,
            generation_config={"speech_config": [{"voice": "Kore"}]},
        )
        out_audio = getattr(interaction, "output_audio", None)
        if out_audio and getattr(out_audio, "data", None):
            return {
                "audioBase64": out_audio.data,
                "mimeType": getattr(out_audio, "mime_type", None) or "audio/wav",
                "spokenText": clean_spoken,
                "usedGemini": True,
            }
    except Exception as exc:
        print(f"[tts] Gemini 3.8 TTS fallback to browser SpeechSynthesis: {exc}")

    return {
        "audioBase64": None,
        "mimeType": None,
        "spokenText": clean_spoken,
        "usedGemini": False,
    }


# --- SHOWSTOPPER #4: MULTIMODAL CRAFT & HERITAGE LENS ---

def analyze_craft_image_multimodal(
    image_base64: str,
    mime_type: str,
    places: List[Dict[str, Any]],
    language: LanguageCode = "en",
) -> Optional[Dict[str, Any]]:
    client = get_client(beta=False)
    if not client or not image_base64:
        return None

    clean_b64 = image_base64.split(",", 1)[-1].strip()
    clean_mime = mime_type.split(";")[0].strip() or "image/jpeg"

    catalog_hint = "\n".join(
        f"- id={p['id']} | {p['name']} ({p['state']}) | GI={p.get('giTag') or 'Regional Heritage'} | Specialty={p.get('artisanSpecialty') or p['summary'][:90]}"
        for p in places
        if not p.get("isBenchmarkHub")
    )

    lang_note = (
        "Write culturalStory and howToVerifyAuthentic in Marathi (मराठी)."
        if language == "mr"
        else "Write culturalStory and howToVerifyAuthentic in Hindi (हिन्दी)."
        if language == "hi"
        else "Write culturalStory and howToVerifyAuthentic in crisp English."
    )

    schema = {
        "type": "object",
        "properties": {
            "craftName": {"type": "string"},
            "traditionCategory": {"type": "string"},
            "giTag": {"type": "string"},
            "originState": {"type": "string"},
            "confidencePct": {"type": "integer"},
            "culturalStory": {"type": "string"},
            "artisanMaterials": {"type": "array", "items": {"type": "string"}},
            "howToVerifyAuthentic": {"type": "string"},
            "matchedPlaceIds": {"type": "array", "items": {"type": "string"}},
        },
        "required": [
            "craftName",
            "traditionCategory",
            "giTag",
            "originState",
            "confidencePct",
            "culturalStory",
            "artisanMaterials",
            "howToVerifyAuthentic",
            "matchedPlaceIds",
        ],
    }

    try:
        interaction = client.interactions.create(
            model="gemini-helium",
            input=[
                {
                    "type": "text",
                    "text": (
                        f"Identify the Indian traditional craft, handloom textile, folk painting, or heritage stepwell/temple architecture in this image. "
                        f"Map it to 1-3 best matching offbeat villages from our verified catalog below.\n{lang_note}\n\nVERIFIED VILLAGE CATALOG:\n{catalog_hint}"
                    ),
                },
                {
                    "type": "image",
                    "data": clean_b64,
                    "mime_type": clean_mime,
                },
            ],
            store=False,
            generation_config={"thinking_level": "low"},
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": schema,
            },
        )
        raw = (interaction.output_text or "").strip()
        if raw:
            return json.loads(raw)
    except Exception as exc:
        print(f"[craft-lens] Multimodal Gemini call failed: {exc}")
    return None


# --- CONTINUOUS SEARCH GROUNDED SCRAPER ---

def discover_gems_via_search_grounding(region_query: str) -> Dict[str, Any]:
    client = get_client(beta=False)
    if not client:
        return {"candidates": [], "citations": []}

    try:
        search_turn = client.interactions.create(
            model="gemini-helium",
            tools=[{"type": "google_search"}],
            input=(
                f'Find 2 real, authentic, lesser-known offbeat villages, stepwells, GI-tag artisan clusters, or quiet valleys in India related to: "{region_query}". '
                "Mention exact place name, district, state, Hindi & Marathi name, why locals love it, best season, daily budget in INR, and authentic cultural activities."
            ),
            store=False,
            generation_config={"thinking_level": "low"},
        )

        citations: List[Dict[str, str]] = []
        for step in getattr(search_turn, "steps", None) or []:
            if getattr(step, "type", None) == "model_output":
                for block in getattr(step, "content", None) or []:
                    if getattr(block, "type", None) == "text":
                        for ann in getattr(block, "annotations", None) or []:
                            if getattr(ann, "type", None) == "url_citation" and getattr(ann, "url", None):
                                citations.append({"title": getattr(ann, "title", None) or ann.url, "url": ann.url})

        prose = (search_turn.output_text or "").strip()
        if not prose:
            return {"candidates": [], "citations": citations}

        schema = {
            "type": "object",
            "properties": {
                "places": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": {"type": "string"},
                            "nameHi": {"type": "string"},
                            "nameMr": {"type": "string"},
                            "district": {"type": "string"},
                            "state": {"type": "string"},
                            "region": {"type": "string"},
                            "summary": {"type": "string"},
                            "summaryHi": {"type": "string"},
                            "summaryMr": {"type": "string"},
                            "type": {"type": "string", "enum": ["heritage", "nature", "artisan", "market", "spiritual", "culinary"]},
                            "budget": {"type": "string", "enum": ["budget", "mid", "flexible"]},
                            "duration": {"type": "string", "enum": ["day", "weekend", "extended"]},
                            "season": {"type": "string", "enum": ["winter", "summer", "monsoon", "year_round"]},
                            "bestMonths": {"type": "string"},
                            "giTag": {"type": "string"},
                            "tags": {"type": "array", "items": {"type": "string"}},
                            "budgetPerDayInr": {"type": "integer"},
                            "midPerDayInr": {"type": "integer"},
                            "stayHint": {"type": "string"},
                            "activityHint": {"type": "string"},
                            "sourceTitle": {"type": "string"},
                            "sourceUrl": {"type": "string"},
                            "excerpt": {"type": "string"},
                        },
                        "required": ["name", "state", "summary", "type", "bestMonths"],
                    },
                }
            },
            "required": ["places"],
        }

        structured = client.interactions.create(
            model="gemini-helium",
            input=(
                f"Extract up to 2 real offbeat Indian destinations from this grounded summary and return strict JSON.\n\n"
                f"SUMMARY:\n{prose}\n\nAVAILABLE SOURCES:\n"
                + "\n".join(f"{i+1}. {c['title']} - {c['url']}" for i, c in enumerate(citations[:5]))
            ),
            store=False,
            generation_config={"thinking_level": "minimal"},
            response_format={"type": "text", "mime_type": "application/json", "schema": schema},
        )
        parsed = json.loads(structured.output_text or '{"places":[]}')
        candidates: List[Dict[str, Any]] = []
        for idx, p in enumerate((parsed.get("places") or [])[:2]):
            if not (p.get("name") and p.get("state") and p.get("summary")):
                continue
            cite = citations[idx] if idx < len(citations) else (citations[0] if citations else None)
            fallback_url = f"https://en.wikipedia.org/wiki/{str(p['name']).strip().replace(' ', '_')}"
            raw_url = p.get("sourceUrl") if str(p.get("sourceUrl", "")).startswith("http") else (cite["url"] if cite else fallback_url)
            low = raw_url.lower()
            src_type = (
                "reddit"
                if "reddit.com" in low
                else "youtube_transcript"
                if "youtube.com" in low
                else "wikipedia"
                if ("wikipedia.org" in low or "wikivoyage.org" in low)
                else "regional_blog"
                if ("blog" in low or "medium.com" in low or "travel" in low)
                else "web_grounded"
            )
            candidates.append(
                {
                    "name": str(p["name"]).strip(),
                    "nameHi": str(p.get("nameHi") or p["name"]).strip(),
                    "nameMr": str(p.get("nameMr") or p.get("nameHi") or p["name"]).strip(),
                    "district": str(p.get("district") or p.get("region") or p["state"]).strip(),
                    "state": str(p["state"]).strip(),
                    "region": str(p.get("region") or p["state"]).strip(),
                    "summary": str(p["summary"]).strip(),
                    "summaryHi": str(p.get("summaryHi") or p["summary"]).strip(),
                    "summaryMr": str(p.get("summaryMr") or p.get("summaryHi") or p["summary"]).strip(),
                    "type": p.get("type") or "heritage",
                    "budget": p.get("budget") or "budget",
                    "duration": p.get("duration") or "weekend",
                    "season": p.get("season") or "winter",
                    "bestMonths": str(p.get("bestMonths") or "Oct – Mar").strip(),
                    "giTag": str(p.get("giTag") or "").strip() or None,
                    "tags": [str(t).lower() for t in (p.get("tags") or ["offbeat", "lesser-known"])[:6]],
                    "budgetPerDayInr": int(p["budgetPerDayInr"]) if int(p.get("budgetPerDayInr") or 0) > 400 else 1600,
                    "midPerDayInr": int(p["midPerDayInr"]) if int(p.get("midPerDayInr") or 0) > 800 else 3200,
                    "stayHint": str(p.get("stayHint") or "Community-run village homestay"),
                    "activityHint": str(p.get("activityHint") or "Heritage walk and artisan studio visit"),
                    "sourceTitle": str(p.get("sourceTitle") or (cite["title"] if cite else f"{p['name']} Source")),
                    "sourceUrl": raw_url,
                    "sourceType": src_type,
                    "excerpt": str(p.get("excerpt") or p["summary"])[:240],
                }
            )
        return {"candidates": candidates, "citations": citations}
    except Exception as exc:
        print(f"[scraper] Search grounding skipped: {exc}")
        return {"candidates": [], "citations": []}
