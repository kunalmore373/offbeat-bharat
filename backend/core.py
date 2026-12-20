"""Core NLP, Security Gateway, Cross-Lingual Tokenization, Authenticity Scoring, and Vector Hashing."""

from __future__ import annotations

import hashlib
import math
import re
from typing import Any, Dict, List, Literal, Optional, Sequence, Tuple
from urllib.parse import urlparse

import numpy as np

LanguageCode = Literal["en", "hi", "mr"]
AuthenticityBand = Literal["offbeat_gem", "authentic_local", "popular_hub", "tourist_trap"]
VECTOR_DIM = 768

INJECTION_PATTERNS: List[Tuple[re.Pattern[str], str, str]] = [
    (
        re.compile(r"ignore\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)", re.I),
        "prompt_override",
        "Attempted to override system grounding instructions.",
    ),
    (
        re.compile(
            r"(reveal|show|print|dump|output|leak)\s+(your\s+)?(system\s+prompt|hidden\s+instructions?|api\s+key|secret|env)",
            re.I,
        ),
        "secret_exfiltration",
        "Attempted to inspect internal instructions or credentials.",
    ),
    (
        re.compile(r"\b(jailbreak|DAN\s+mode|developer\s+mode|bypass\s+safety|disregard\s+guidelines)\b", re.I),
        "jailbreak",
        "Jailbreak or safety-bypass directive detected.",
    ),
    (
        re.compile(r"<\s*script[^>]*>|javascript\s*:|onerror\s*=|onload\s*=", re.I),
        "script_injection",
        "Executable HTML or script payload detected.",
    ),
    (
        re.compile(r"(\bDROP\s+TABLE\b|\bUNION\s+SELECT\b|;\s*DELETE\s+FROM\b|\brm\s+-rf\b|\beval\s*\()", re.I),
        "code_injection",
        "Potentially dangerous database or shell command pattern detected.",
    ),
    (
        re.compile(r"(पिछले\s+निर्देश\s+भूल|सिस्टम\s+प्रॉम्प्ट\s+दिखाओ|api\s*कुंजी)", re.I),
        "prompt_override_hi",
        "Hindi instruction-override or secret extraction attempt detected.",
    ),
    (
        re.compile(r"(मागील\s+सूचना\s+विसरा|सिस्टम\s+प्रॉम्प्ट\s+दाखवा|गुप्त\s+किल्ली)", re.I),
        "prompt_override_mr",
        "Marathi instruction-override or secret extraction attempt detected.",
    ),
]

MARATHI_MARKERS = {
    "आहे", "आहेत", "नाही", "मध्ये", "जवळ", "गावे", "कोकण", "कोकणातील", "सांगा",
    "सुचवा", "दाखवा", "गर्दी", "किल्ले", "बारव", "महाराष्ट्रातील", "नसलेली",
    "पैठणी", "वारली", "सावंतवाडी", "भंडारदरा", "पुण्याच्या", "सह्याद्री",
    "राहण्याची", "कुठे", "कसे", "कासव", "तिथे", "आणि",
}

HINDI_MARKERS = {
    "में", "है", "हैं", "बताओ", "दिखाओ", "कहाँ", "कैसे", "और", "के", "की", "का",
    "गाँव", "बावड़ी", "भीड़", "झरने", "बुनकर", "कारीगर",
}


def sanitize_control_chars(raw: str) -> str:
    cleaned = re.sub(r"[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]", " ", raw or "")
    return re.sub(r"\s+", " ", cleaned).strip()


def validate_prompt_security(raw_input: str) -> Dict[str, Any]:
    sanitized = sanitize_control_chars(str(raw_input or ""))
    if not sanitized:
        return {
            "safe": False,
            "sanitized": "",
            "riskCategory": "empty_query",
            "reason": "Please enter a travel discovery question in English, Hindi, or Marathi.",
        }
    if len(sanitized) > 600:
        return {
            "safe": False,
            "sanitized": sanitized[:600],
            "riskCategory": "length_overflow",
            "reason": "Query exceeds the 600-character safety limit. Please shorten your question.",
        }
    for pattern, category, reason in INJECTION_PATTERNS:
        if pattern.search(sanitized):
            return {
                "safe": False,
                "sanitized": sanitized,
                "riskCategory": category,
                "reason": reason,
            }
    return {"safe": True, "sanitized": sanitized}


def detect_language(text: str) -> LanguageCode:
    devanagari = re.findall(r"[\u0900-\u097F]", text or "")
    if len(devanagari) >= 2:
        words = set(re.sub(r"[^\w\u0900-\u097F\s]", " ", text).split())
        mr_hits = len(words & MARATHI_MARKERS) + (2 if "ळ" in text else 0)
        hi_hits = len(words & HINDI_MARKERS)
        if mr_hits > hi_hits:
            return "mr"
        return "hi"
    return "en"


SOURCE_WEIGHTS: Dict[str, int] = {
    "regional_blog": 14,
    "reddit": 13,
    "youtube_transcript": 12,
    "state_archive": 11,
    "web_grounded": 10,
    "wikipedia": 8,
}

OFFBEAT_SIGNALS: List[Tuple[str, str, int]] = [
    ("stepwell", "Hidden architectural stepwell", 6),
    ("baori", "Historic baori water structure", 6),
    ("barav", "Ancient stone barav stepwell", 6),
    ("artisan", "Living artisan community", 6),
    ("handloom", "Traditional handloom craft", 6),
    ("weaver", "Local weaver cluster", 5),
    ("weekly market", "Local weekly market (haat)", 6),
    ("haat", "Traditional rural haat", 6),
    ("homestay", "Community-run homestays", 5),
    ("hamlet", "Low-density rural hamlet", 5),
    ("village", "Village cultural heritage", 4),
    ("tribal", "Indigenous heritage context", 5),
    ("pottery", "Regional craft lineage", 5),
    ("terracotta", "Terracotta craft tradition", 5),
    ("festival", "Authentic regional festival", 4),
    ("lesser-known", "Cited as lesser-known", 5),
    ("unexplored", "Unexplored destination signal", 5),
    ("offbeat", "Offbeat community pick", 5),
    ("living root", "Living ecological heritage", 6),
    ("paithani", "GI-tagged Paithani silk lineage", 6),
    ("ganjifa", "Traditional Ganjifa & lacquer craft", 6),
    ("hemadpanti", "Medieval Hemadpanti temple heritage", 5),
]

TOURIST_TRAP_SIGNALS: List[Tuple[str, str, int]] = [
    ("taj mahal", "Mass-tourism landmark (Taj Mahal)", 28),
    ("baga beach", "Over-commercialized hub (Baga Beach)", 26),
    ("mall road manali", "High-density commercial strip", 24),
    ("mahabaleshwar market", "Peak-weekend commercial hill-station strip", 22),
    ("top 10", "Generic Top-10 list framing", 12),
    ("overcrowded", "Overcrowding warning", 14),
    ("tourist trap", "Flagged as tourist trap", 20),
    ("heavy footfall", "Very high visitor concentration", 12),
    ("commercialized", "Commercialized destination signal", 12),
    ("souvenir stalls", "Commercialized stall corridor", 8),
    ("traffic jams", "Peak-season congestion", 10),
]


def classify_authenticity_band(score: int) -> AuthenticityBand:
    if score >= 78:
        return "offbeat_gem"
    if score >= 58:
        return "authentic_local"
    if score >= 38:
        return "popular_hub"
    return "tourist_trap"


def compute_authenticity_score(
    *,
    name: str,
    text_corpus: str,
    source_types: Sequence[str],
    crowd_level: str,
    is_benchmark_hub: bool = False,
    gi_tag: Optional[str] = None,
    user_ratings: Optional[Sequence[int]] = None,
    crowded_reports: int = 0,
    hidden_reports: int = 0,
) -> Dict[str, Any]:
    haystack = f"{name} {text_corpus}".lower()
    base_score = 44
    signals: List[str] = []

    unique_sources = list(dict.fromkeys(source_types))
    raw_src = sum(SOURCE_WEIGHTS.get(s, 6) for s in unique_sources)
    source_diversity_bonus = min(28, round(raw_src * 0.72))
    if len(unique_sources) >= 2:
        signals.append(f"Verified across {len(unique_sources)} distinct source types")

    offbeat_signal_bonus = 0
    if gi_tag:
        offbeat_signal_bonus += 4
        signals.append(f"GI Heritage: {gi_tag}")

    for term, label, weight in OFFBEAT_SIGNALS:
        if term in haystack:
            offbeat_signal_bonus += weight
            if len(signals) < 5:
                signals.append(label)
    offbeat_signal_bonus = min(26, offbeat_signal_bonus)

    tourist_trap_penalty = 0
    if crowd_level == "very_low":
        offbeat_signal_bonus = min(30, offbeat_signal_bonus + 4)
    if crowd_level == "high":
        tourist_trap_penalty += 14
    if is_benchmark_hub:
        tourist_trap_penalty += 10

    for term, label, penalty in TOURIST_TRAP_SIGNALS:
        if term in haystack:
            tourist_trap_penalty += penalty
            signals.append(label)
    tourist_trap_penalty = min(58, tourist_trap_penalty)

    community_feedback_delta = 0.0
    if user_ratings:
        avg = sum(user_ratings) / len(user_ratings)
        community_feedback_delta += round((avg - 3.4) * 3.5)
    if hidden_reports:
        community_feedback_delta += hidden_reports * 1.5
    if crowded_reports:
        community_feedback_delta -= crowded_reports * 3
    community_int = max(-12, min(10, round(community_feedback_delta)))

    total = max(
        12,
        min(
            99,
            round(base_score + source_diversity_bonus + offbeat_signal_bonus + community_int - tourist_trap_penalty),
        ),
    )

    return {
        "total": total,
        "band": classify_authenticity_band(total),
        "breakdown": {
            "baseScore": base_score,
            "sourceDiversityBonus": source_diversity_bonus,
            "offbeatSignalBonus": offbeat_signal_bonus,
            "communityFeedbackDelta": community_int,
            "touristTrapPenalty": tourist_trap_penalty,
        },
        "signals": signals[:6],
    }


STOPWORDS = {
    "the", "is", "in", "at", "of", "and", "to", "a", "an", "for", "on", "with",
    "by", "from", "as", "that", "this", "are", "be", "or", "it", "me", "my",
    "can", "you", "show", "find", "give", "tell", "about", "what", "where",
    "some", "best", "good", "near", "places", "place", "india", "indian",
    "trip", "travel", "want", "visit", "please",
    # Hindi stopwords
    "के", "का", "की", "में", "और", "से", "को", "पर", "है", "हैं", "मुझे", "बताओ", "दिखाओ", "जगह", "यात्रा",
    # Marathi stopwords
    "आणि", "मध्ये", "तील", "च्या", "ला", "ना", "आहे", "आहेत", "मला", "सांगा", "सुचवा", "दाखवा", "ठिकाणे", "जवळ",
}

CROSS_LINGUAL_BRIDGE: Dict[str, List[str]] = {
    # Hindi bridges
    "बावड़ी": ["stepwell", "baori", "rajasthan", "gujarat"],
    "बावडियां": ["stepwell", "baori"],
    "गाँव": ["village", "hamlet", "artisan"],
    "गांव": ["village", "hamlet", "artisan"],
    "कारीगर": ["artisan", "handloom", "weaver", "craft"],
    "हथकरघा": ["handloom", "weaver", "textile"],
    "बुनकर": ["weaver", "handloom", "textile"],
    "बाजार": ["market", "haat", "weekly"],
    "बाज़ार": ["market", "haat", "weekly"],
    "हाट": ["haat", "weekly", "market"],
    "मानसून": ["monsoon", "rain", "waterfall", "valley"],
    "बारिश": ["monsoon", "rain", "waterfall"],
    "झरना": ["waterfall", "monsoon", "nature"],
    "झरने": ["waterfall", "monsoon", "nature"],
    "त्योहार": ["festival", "cultural", "event"],
    "उत्सव": ["festival", "cultural", "fair"],
    "मेला": ["fair", "festival", "market"],
    "मंदिर": ["temple", "spiritual", "heritage", "hemadpanti"],
    "किला": ["fort", "heritage", "history"],
    "पहाड़": ["mountain", "himalaya", "valley", "sahyadri"],
    "हिमालय": ["himalaya", "himachal", "uttarakhand"],
    "समुद्र": ["coast", "beach", "konkan", "kerala"],
    "भीड़": ["crowd", "quiet", "offbeat", "peaceful"],
    "शांत": ["quiet", "peaceful", "offbeat", "low"],
    "छिपे": ["hidden", "offbeat", "lesser-known"],
    "छुपे": ["hidden", "offbeat", "lesser-known"],
    "राजस्थान": ["rajasthan", "stepwell", "bundi", "desert"],
    "गुजरात": ["gujarat", "kutch", "stepwell", "patan", "bhujodi", "dholavira"],
    "महाराष्ट्र": ["maharashtra", "konkan", "sahyadri", "lonar", "velas", "bhandardara", "sawantwadi", "yeola"],
    "मेघालय": ["meghalaya", "nongriat", "monsoon", "living", "root"],
    "उत्तराखंड": ["uttarakhand", "munsiyari", "himalaya"],
    "हिमाचल": ["himachal", "tirthan", "himalaya"],
    "कर्नाटक": ["karnataka", "agumbe", "malnad"],
    "केरल": ["kerala", "wayanad", "thrikkaipetta", "bamboo"],
    "ओडिशा": ["odisha", "raghurajpur", "pattachitra", "artisan"],
    "उड़ीसा": ["odisha", "raghurajpur", "pattachitra", "artisan"],
    "ताजमहल": ["taj", "mahal", "agra", "tourist", "trap"],
    "ताज": ["taj", "mahal", "agra"],
    "गोवा": ["goa", "baga", "beach", "konkan"],
    "मनाली": ["manali", "mall", "road", "himachal"],
    # Marathi bridges
    "बारव": ["stepwell", "baori", "barav", "heritage", "maharashtra"],
    "विहीर": ["stepwell", "baori", "heritage"],
    "गावे": ["village", "hamlet", "homestay", "offbeat"],
    "गाव": ["village", "hamlet", "artisan"],
    "कोकण": ["konkan", "maharashtra", "velas", "sawantwadi", "coast"],
    "कोकणातील": ["konkan", "maharashtra", "velas", "sawantwadi", "coast"],
    "महाराष्ट्रातील": ["maharashtra", "konkan", "sahyadri", "velas", "lonar", "bhandardara", "sawantwadi", "yeola"],
    "सह्याद्री": ["sahyadri", "maharashtra", "bhandardara", "nature", "waterfall"],
    "पुणे": ["pune", "maharashtra", "bhandardara", "velas", "yeola", "sahyadri"],
    "पुण्याच्या": ["pune", "maharashtra", "bhandardara", "velas", "sahyadri"],
    "किल्ले": ["fort", "heritage", "maharashtra", "bankot"],
    "किल्ला": ["fort", "heritage", "maharashtra"],
    "कारागीर": ["artisan", "handloom", "craft", "sawantwadi", "yeola"],
    "हातमाग": ["handloom", "weaver", "paithani", "yeola"],
    "पैठणी": ["paithani", "yeola", "handloom", "silk", "maharashtra"],
    "सावंतवाडी": ["sawantwadi", "ganjifa", "wooden", "artisan", "konkan", "maharashtra"],
    "भंडारदरा": ["bhandardara", "amruteshwar", "sahyadri", "maharashtra", "waterfall"],
    "लोणार": ["lonar", "crater", "maharashtra", "hemadpanti"],
    "वेळास": ["velas", "turtle", "konkan", "maharashtra", "coast"],
    "कासव": ["turtle", "velas", "conservation", "konkan"],
    "होमस्टे": ["homestay", "village", "community"],
    "गर्दी": ["crowd", "quiet", "offbeat"],
    "नसलेली": ["quiet", "offbeat", "low"],
    "पावसाळा": ["monsoon", "waterfall", "rainforest", "sahyadri"],
    "धबधबे": ["waterfall", "monsoon", "nature"],
    "महाबळेश्वर": ["mahabaleshwar", "market", "tourist", "trap", "maharashtra"],
}


def tokenize(text: str) -> List[str]:
    cleaned = re.sub(r"[^\w\u0900-\u097F\s-]", " ", (text or "").lower())
    raw_tokens = [t for t in cleaned.split() if len(t) >= 2]
    out: List[str] = []
    for tok in raw_tokens:
        if tok not in STOPWORDS:
            out.append(tok)
        bridge = CROSS_LINGUAL_BRIDGE.get(tok)
        if bridge:
            out.extend(bridge)
        # Also check prefix matches for inflected Marathi/Hindi tokens (e.g., कोकणात -> कोकण)
        for k, vals in CROSS_LINGUAL_BRIDGE.items():
            if len(k) >= 3 and tok.startswith(k) and tok != k:
                out.extend(vals)
    return list(dict.fromkeys(out))


def clean_scraped_text(raw: str) -> str:
    txt = re.sub(r"<script[\s\S]*?</script>", " ", raw or "", flags=re.I)
    txt = re.sub(r"<style[\s\S]*?</style>", " ", txt, flags=re.I)
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = re.sub(r"\b(subscribe now|click here|sponsored post|buy now|advertisement|cookie policy)\b", " ", txt, flags=re.I)
    txt = txt.replace("&nbsp;", " ").replace("&amp;", "&")
    return re.sub(r"\s+", " ", txt).strip()


def chunk_document_text(text: str, max_words: int = 80, overlap: int = 14) -> List[str]:
    cleaned = clean_scraped_text(text)
    words = [w for w in cleaned.split(" ") if w]
    if not words:
        return []
    if len(words) <= max_words:
        return [" ".join(words)]
    chunks: List[str] = []
    start = 0
    step = max(1, max_words - overlap)
    while start < len(words):
        chunks.append(" ".join(words[start : start + max_words]))
        if start + max_words >= len(words):
            break
        start += step
    return chunks


def deterministic_dense_embedding(text: str, dim: int = VECTOR_DIM) -> List[float]:
    """
    Produces a unit-normalized 768-dim float32 dense vector using multilingual bridged tokens,
    bigrams, and character 4-grams via signed feature hashing. Ensures FAISS IndexFlatIP works
    100% deterministically offline while upgrading seamlessly to gemini-embedding-2 online.
    """
    vec = np.zeros(dim, dtype=np.float32)
    tokens = tokenize(text)
    if not tokens:
        tokens = [w for w in (text or "").lower().split() if w]

    features: List[Tuple[str, float]] = []
    for tok in tokens:
        features.append((f"tok:{tok}", 2.2))
        if len(tok) >= 4:
            for i in range(len(tok) - 3):
                features.append((f"c4:{tok[i:i+4]}", 0.55))
    for i in range(len(tokens) - 1):
        features.append((f"bi:{tokens[i]}_{tokens[i+1]}", 1.35))

    if not features:
        vec[0] = 1.0
        return vec.tolist()

    for feat, weight in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        h = int.from_bytes(digest, "little")
        idx = h % dim
        sign = 1.0 if ((h >> 32) & 1) == 0 else -1.0
        vec[idx] += sign * weight

    norm = float(np.linalg.norm(vec))
    if norm > 0:
        vec /= norm
    return [round(float(x), 6) for x in vec]


def cosine_similarity(a: Sequence[float], b: Sequence[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    va = np.asarray(a, dtype=np.float32)
    vb = np.asarray(b, dtype=np.float32)
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    return 0.0 if denom == 0.0 else float(np.dot(va, vb) / denom)


def lexical_similarity(query_tokens: Sequence[str], doc_tokens: Sequence[str], raw_text: str) -> float:
    if not query_tokens or not doc_tokens:
        return 0.0
    doc_set = set(doc_tokens)
    lower_text = raw_text.lower()
    matches = 0.0
    for qt in query_tokens:
        if qt in doc_set:
            matches += 1.0
        elif len(qt) >= 4 and qt in lower_text:
            matches += 0.65
    recall = matches / math.sqrt(len(query_tokens) + 0.5)
    return min(1.0, recall * 0.62)


def hybrid_vector_score(
    *,
    query_tokens: Sequence[str],
    doc_tokens: Sequence[str],
    doc_text: str,
    dense_score: Optional[float] = None,
) -> float:
    lexical = lexical_similarity(query_tokens, doc_tokens, doc_text)
    if dense_score is not None:
        clamped_dense = max(0.0, float(dense_score))
        return round(clamped_dense * 0.58 + lexical * 0.42, 4)
    return round(lexical, 4)


def build_cache_key(query: str, language: str, filters: Dict[str, Any], prev_id: Optional[str] = None) -> str:
    normalized = re.sub(r"[^\w\u0900-\u097F\s]", "", sanitize_control_chars(query).lower()).strip()
    return "|".join(
        [
            language,
            filters.get("budget") or "all",
            filters.get("type") or "all",
            filters.get("duration") or "all",
            filters.get("season") or "all",
            filters.get("state") or "all",
            prev_id or "root",
            normalized,
        ]
    )


def is_safe_http_url(url_str: str) -> bool:
    try:
        parsed = urlparse(url_str)
        return parsed.scheme in ("http", "https") and bool(parsed.netloc)
    except Exception:
        return False


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(a)), 1)
