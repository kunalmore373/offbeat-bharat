"""FAISS IndexFlatIP Vector Store & Persistent Knowledge Base Manager for Offbeat Bharat."""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional, Tuple

import faiss
import numpy as np

from .core import (
    VECTOR_DIM,
    chunk_document_text,
    compute_authenticity_score,
    deterministic_dense_embedding,
    hybrid_vector_score,
    lexical_similarity,
    tokenize,
)
from .seed_data import (
    DEFAULT_REGION_QUEUE,
    SEED_DOCUMENTS,
    SEED_EVENTS,
    SEED_REVIEWS,
    build_initial_places,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
STORE_PATH = DATA_DIR / "offbeat_store.json"
FAISS_INDEX_PATH = DATA_DIR / "faiss_hybrid.index"

SOURCE_LABELS: Dict[str, str] = {
    "regional_blog": "Regional Blogs",
    "reddit": "Reddit Communities",
    "youtube_transcript": "Local YouTube",
    "state_archive": "State Archives",
    "wikipedia": "Wikipedia / Wikivoyage",
    "web_grounded": "Web Search Grounded",
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def build_chunks_for_documents(docs: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    chunks: List[Dict[str, Any]] = []
    for doc in docs:
        full_text = f"{doc['title']}. {doc['excerpt']} {doc['content']}"
        pieces = chunk_document_text(full_text, max_words=80, overlap=14)
        for idx, piece in enumerate(pieces):
            meta_text = f"{doc['title']} {doc['state']} {doc['region']} {' '.join(doc.get('hashtags', []))} {piece}"
            chunks.append(
                {
                    "id": f"{doc['id']}-c{idx + 1}",
                    "documentId": doc["id"],
                    "placeId": doc.get("placeId"),
                    "text": piece,
                    "tokens": tokenize(meta_text),
                    "state": doc["state"],
                    "region": doc["region"],
                    "sourceType": doc["sourceType"],
                    "url": doc["url"],
                    "title": doc["title"],
                    "embedding": None,  # Populated when gemini-embedding-2 upgrades index
                    "embeddingModel": "faiss-multilingual-768",
                    "createdAt": doc["fetchedAt"],
                }
            )
    return chunks


def create_initial_store() -> Dict[str, Any]:
    documents = [dict(d) for d in SEED_DOCUMENTS]
    reviews = [dict(r) for r in SEED_REVIEWS]
    places = build_initial_places(documents, reviews)
    events = [dict(e) for e in SEED_EVENTS]
    chunks = build_chunks_for_documents(documents)
    geocode_cache: Dict[str, Dict[str, Any]] = {}

    for p in places:
        geocode_cache[p["name"].lower()] = {
            "lat": p["lat"],
            "lng": p["lng"],
            "displayName": f"{p['name']}, {p['district']}, {p['state']}, India",
            "cachedAt": p["discoveredAt"],
        }

    next_run = (datetime.now(timezone.utc) + timedelta(minutes=60)).isoformat().replace("+00:00", "Z")
    return {
        "schemaVersion": 2,
        "places": places,
        "documents": documents,
        "chunks": chunks,
        "events": events,
        "reviews": reviews,
        "scrapeHistory": [
            {
                "id": "run-seed-001",
                "trigger": "manual",
                "regionQuery": "Pan-India + Maharashtra GI-Craft Offbeat Knowledge Base",
                "startedAt": "2026-12-16T09:50:00Z",
                "completedAt": "2026-12-16T10:00:00Z",
                "status": "completed",
                "sourcesChecked": [
                    "Regional Blogs (EN/HI/MR)",
                    "Reddit r/IndiaTravel",
                    "Local YouTube Transcripts",
                    "Wikipedia REST",
                    "State Craft Archives",
                ],
                "docsIngested": len(documents),
                "chunksCreated": len(chunks),
                "placesAdded": len(places),
                "placesEnriched": 0,
                "newPlaceNames": [p["name"] for p in places[:6]],
                "notes": f"Indexed {len([p for p in places if not p.get('isBenchmarkHub')])} offbeat gems & {len([p for p in places if p.get('isBenchmarkHub')])} tourist-trap benchmarks into FAISS IndexFlatIP ({VECTOR_DIM}-dim).",
            }
        ],
        "securityLog": [],
        "queryCache": {},
        "geocodeCache": geocode_cache,
        "pipelineConfig": {
            "autoScrapeEnabled": True,
            "intervalMinutes": 60,
            "regionQueue": list(DEFAULT_REGION_QUEUE),
            "nextRegionIndex": 0,
            "lastRunAt": "2026-12-16T10:00:00Z",
            "nextRunAt": next_run,
        },
    }


class FaissStoreManager:
    """Manages persistent JSON metadata + live FAISS IndexFlatIP dense vector indices."""

    def __init__(self) -> None:
        self.hash_index: faiss.IndexFlatIP = faiss.IndexFlatIP(VECTOR_DIM)
        self.gemini_index: Optional[faiss.IndexFlatIP] = None
        self.state: Dict[str, Any] = self._load()
        self.rebuild_faiss_indices()

    def _load(self) -> Dict[str, Any]:
        try:
            if STORE_PATH.exists() and STORE_PATH.stat().st_size > 10:
                raw = STORE_PATH.read_text(encoding="utf-8")
                parsed = json.loads(raw)
                if (
                    isinstance(parsed, dict)
                    and parsed.get("schemaVersion") == 2
                    and isinstance(parsed.get("places"), list)
                    and isinstance(parsed.get("chunks"), list)
                ):
                    return parsed
        except Exception as exc:
            print(f"[store] Rebuilding fresh schema v2 store ({exc})")

        fresh = create_initial_store()
        self.save(fresh)
        return fresh

    def save(self, next_state: Optional[Dict[str, Any]] = None) -> None:
        target = next_state if next_state is not None else self.state
        try:
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            STORE_PATH.write_text(json.dumps(target, ensure_ascii=False, indent=2), encoding="utf-8")
            if self.hash_index.ntotal > 0:
                faiss.write_index(self.hash_index, str(FAISS_INDEX_PATH))
        except Exception as exc:
            print(f"[store] Failed saving store: {exc}")

    def rebuild_faiss_indices(self) -> None:
        chunks = self.state.get("chunks", [])
        self.hash_index = faiss.IndexFlatIP(VECTOR_DIM)
        if not chunks:
            self.gemini_index = None
            return

        # 1. Always build deterministic 768-dim multilingual FAISS IndexFlatIP
        hash_matrix = np.zeros((len(chunks), VECTOR_DIM), dtype=np.float32)
        for i, ch in enumerate(chunks):
            doc_str = f"{ch['title']} {ch['state']} {ch['region']} {ch['text']}"
            hash_matrix[i] = np.asarray(deterministic_dense_embedding(doc_str, VECTOR_DIM), dtype=np.float32)
        self.hash_index.add(hash_matrix)

        # 2. If all chunks hold valid 768-dim gemini-embedding-2 vectors, build neural FAISS index too
        all_gemini = all(
            isinstance(ch.get("embedding"), list) and len(ch["embedding"]) == VECTOR_DIM for ch in chunks
        )
        if all_gemini:
            gem_index = faiss.IndexFlatIP(VECTOR_DIM)
            gem_matrix = np.asarray([ch["embedding"] for ch in chunks], dtype=np.float32)
            norms = np.linalg.norm(gem_matrix, axis=1, keepdims=True)
            norms[norms == 0] = 1.0
            gem_matrix = gem_matrix / norms
            gem_index.add(gem_matrix)
            self.gemini_index = gem_index
        else:
            self.gemini_index = None

        try:
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            faiss.write_index(self.gemini_index or self.hash_index, str(FAISS_INDEX_PATH))
        except Exception:
            pass

    @property
    def uses_gemini_vectors(self) -> bool:
        return self.gemini_index is not None and self.gemini_index.ntotal == len(self.state["chunks"])

    def search_chunks(
        self,
        query: str,
        *,
        query_gemini_vec: Optional[List[float]] = None,
        mode: Literal["lexical_only", "dense_faiss", "hybrid"] = "hybrid",
        top_k: int = 8,
    ) -> List[Dict[str, Any]]:
        chunks = self.state.get("chunks", [])
        if not chunks:
            return []

        query_tokens = tokenize(query)

        # Compute dense FAISS inner-product scores across all chunks
        dense_scores: Dict[int, float] = {}
        if mode in ("dense_faiss", "hybrid"):
            if query_gemini_vec and len(query_gemini_vec) == VECTOR_DIM and self.uses_gemini_vectors and self.gemini_index:
                q_arr = np.asarray([query_gemini_vec], dtype=np.float32)
                norm = float(np.linalg.norm(q_arr))
                if norm > 0:
                    q_arr /= norm
                sims, idxs = self.gemini_index.search(q_arr, len(chunks))
            else:
                q_arr = np.asarray([deterministic_dense_embedding(query, VECTOR_DIM)], dtype=np.float32)
                sims, idxs = self.hash_index.search(q_arr, len(chunks))

            for sim_val, row_idx in zip(sims[0], idxs[0]):
                if row_idx >= 0:
                    dense_scores[int(row_idx)] = float(sim_val)

        scored: List[Dict[str, Any]] = []
        for idx, ch in enumerate(chunks):
            doc_text = f"{ch['title']} {ch['state']} {ch['region']} {ch['text']}"
            if mode == "lexical_only":
                score = round(lexical_similarity(query_tokens, ch["tokens"], doc_text), 4)
            elif mode == "dense_faiss":
                score = round(max(0.0, dense_scores.get(idx, 0.0)), 4)
            else:
                score = hybrid_vector_score(
                    query_tokens=query_tokens,
                    doc_tokens=ch["tokens"],
                    doc_text=doc_text,
                    dense_score=dense_scores.get(idx),
                )

            threshold = 0.04 if mode == "dense_faiss" else 0.06
            if score > threshold:
                scored.append({"chunk": ch, "score": score})

        scored.sort(key=lambda item: item["score"], reverse=True)
        return scored[:top_k]

    def append_document_and_chunks(
        self,
        doc: Dict[str, Any],
        chunk_embeddings: Optional[List[Optional[List[float]]]] = None,
    ) -> List[Dict[str, Any]]:
        self.state["documents"].insert(0, doc)
        pieces = chunk_document_text(f"{doc['title']}. {doc['excerpt']} {doc['content']}", max_words=80, overlap=14)
        created: List[Dict[str, Any]] = []
        for idx, text in enumerate(pieces):
            emb = chunk_embeddings[idx] if chunk_embeddings and idx < len(chunk_embeddings) else None
            meta_text = f"{doc['title']} {doc['state']} {doc['region']} {' '.join(doc.get('hashtags', []))} {text}"
            created.append(
                {
                    "id": f"{doc['id']}-c{idx + 1}",
                    "documentId": doc["id"],
                    "placeId": doc.get("placeId"),
                    "text": text,
                    "tokens": tokenize(meta_text),
                    "state": doc["state"],
                    "region": doc["region"],
                    "sourceType": doc["sourceType"],
                    "url": doc["url"],
                    "title": doc["title"],
                    "embedding": emb,
                    "embeddingModel": "gemini-embedding-2" if emb else "faiss-multilingual-768",
                    "createdAt": doc["fetchedAt"],
                }
            )
        self.state["chunks"] = created + self.state["chunks"]
        self.rebuild_faiss_indices()
        return created

    def recompute_place_score(self, place_id: str) -> Optional[Dict[str, Any]]:
        places = self.state["places"]
        idx = next((i for i, p in enumerate(places) if p["id"] == place_id), -1)
        if idx == -1:
            return None

        place = places[idx]
        place_docs = [
            d for d in self.state["documents"] if d["id"] in place["sourceIds"] or d.get("placeId") == place["id"]
        ]
        place_revs = [r for r in self.state["reviews"] if r["placeId"] == place["id"]]
        corpus = " ".join(
            [
                place["summary"],
                " ".join(place["tags"]),
                *[f"{d['title']} {d['excerpt']} {d['content']}" for d in place_docs],
            ]
        )
        authenticity = compute_authenticity_score(
            name=place["name"],
            text_corpus=corpus,
            source_types=[d["sourceType"] for d in place_docs],
            crowd_level=place["crowdLevel"],
            is_benchmark_hub=bool(place.get("isBenchmarkHub", False)),
            gi_tag=place.get("giTag"),
            user_ratings=[int(r["rating"]) for r in place_revs],
            hidden_reports=sum(1 for r in place_revs if r["authenticityPerception"] == "hidden_gem"),
            crowded_reports=sum(1 for r in place_revs if r["authenticityPerception"] == "crowded"),
        )
        avg_rating = round(sum(r["rating"] for r in place_revs) / len(place_revs), 1) if place_revs else 0.0

        updated = {
            **place,
            "authenticity": authenticity,
            "avgUserRating": avg_rating,
            "reviewCount": len(place_revs),
        }
        places[idx] = updated
        places.sort(key=lambda p: p["authenticity"]["total"], reverse=True)
        self.state["queryCache"] = {}
        self.save()
        return updated

    def get_pipeline_status(self, is_running: bool, gemini_connected: bool) -> Dict[str, Any]:
        counts: Dict[str, int] = {}
        for doc in self.state["documents"]:
            st = doc["sourceType"]
            counts[st] = counts.get(st, 0) + 1

        state_counts: Dict[str, int] = {}
        for p in self.state["places"]:
            if not p.get("isBenchmarkHub"):
                st = p["state"]
                state_counts[st] = state_counts.get(st, 0) + 1

        total_chunks = len(self.state["chunks"])
        active_vectors = self.gemini_index.ntotal if self.uses_gemini_vectors and self.gemini_index else self.hash_index.ntotal

        return {
            "engine": "Python FastAPI",
            "vectorBackend": (
                f"FAISS IndexFlatIP ({VECTOR_DIM}d · gemini-embedding-2)"
                if self.uses_gemini_vectors
                else f"FAISS IndexFlatIP ({VECTOR_DIM}d · Hybrid Cross-Lingual)"
            ),
            "geminiConnected": gemini_connected,
            "config": self.state["pipelineConfig"],
            "isRunning": is_running,
            "totals": {
                "places": len(self.state["places"]),
                "offbeatGems": sum(1 for p in self.state["places"] if not p.get("isBenchmarkHub")),
                "benchmarkHubs": sum(1 for p in self.state["places"] if p.get("isBenchmarkHub")),
                "documents": len(self.state["documents"]),
                "chunks": total_chunks,
                "embeddedChunks": active_vectors,
                "events": len(self.state["events"]),
                "reviews": len(self.state["reviews"]),
                "cacheEntries": len(self.state["queryCache"]),
                "blockedPrompts": len(self.state["securityLog"]),
            },
            "sourceBreakdown": sorted(
                [
                    {"sourceType": st, "label": SOURCE_LABELS.get(st, st), "count": cnt}
                    for st, cnt in counts.items()
                ],
                key=lambda x: x["count"],
                reverse=True,
            ),
            "recentRuns": self.state["scrapeHistory"][:12],
            "regionCoverage": sorted(
                [{"state": st, "count": cnt} for st, cnt in state_counts.items()],
                key=lambda x: x["count"],
                reverse=True,
            ),
        }


store = FaissStoreManager()
