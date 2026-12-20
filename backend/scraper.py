"""Continuous Scraping Pipeline, Safe Nominatim Geocoding, and OSRM Road Routing."""

from __future__ import annotations

import asyncio
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple
from urllib.parse import quote, urlparse

import httpx

from .core import (
    chunk_document_text,
    clean_scraped_text,
    compute_authenticity_score,
    haversine_km,
)
from .gemini_service import (
    discover_gems_via_search_grounding,
    embed_chunks_individually,
    has_gemini_key,
)
from .vector_store import store, utc_now_iso

ALLOWED_FETCH_HOSTS = {
    "en.wikipedia.org",
    "nominatim.openstreetmap.org",
    "www.reddit.com",
    "router.project-osrm.org",
}

HEADERS = {
    "User-Agent": "OffbeatBharatAcademicPrototype/2.0 (SPPU-ComputerEngineering-BE-B-37)",
    "Accept": "application/json",
}


async def safe_public_fetch_json(raw_url: str, timeout_s: float = 7.0) -> Optional[Any]:
    try:
        parsed = urlparse(raw_url)
        if parsed.scheme != "https" or parsed.hostname not in ALLOWED_FETCH_HOSTS:
            return None
        async with httpx.AsyncClient(timeout=timeout_s, headers=HEADERS, follow_redirects=True) as client:
            res = await client.get(raw_url)
            if res.status_code != 200:
                return None
            return res.json()
    except Exception:
        return None


def is_within_india_bounds(lat: float, lng: float) -> bool:
    return 6.0 <= lat <= 37.6 and 68.0 <= lng <= 97.6


async def geocode_place_name(query: str) -> Optional[Dict[str, Any]]:
    clean = (query or "").strip()
    if not clean:
        return None
    cache_key = clean.lower()
    cached = store.state["geocodeCache"].get(cache_key)
    if cached:
        return {
            "lat": cached["lat"],
            "lng": cached["lng"],
            "displayName": cached["displayName"],
            "cached": True,
        }

    # Exact / whole-name match on seeded places (avoiding false-positive substring bug!)
    for p in store.state["places"]:
        p_name = p["name"].lower()
        p_first = p_name.split("(")[0].strip()
        if cache_key in (p_name, p_first, p["district"].lower()):
            entry = {
                "lat": p["lat"],
                "lng": p["lng"],
                "displayName": f"{p['name']}, {p['district']}, {p['state']}, India",
                "cachedAt": utc_now_iso(),
            }
            store.state["geocodeCache"][cache_key] = entry
            store.save()
            return {**entry, "cached": True}

    url = (
        f"https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q="
        f"{quote(f'{clean}, India')}"
    )
    results = await safe_public_fetch_json(url, timeout_s=6.5)
    if isinstance(results, list) and results:
        try:
            lat = round(float(results[0]["lat"]), 4)
            lng = round(float(results[0]["lon"]), 4)
            if is_within_india_bounds(lat, lng):
                entry = {
                    "lat": lat,
                    "lng": lng,
                    "displayName": str(results[0].get("display_name") or f"{clean}, India"),
                    "cachedAt": utc_now_iso(),
                }
                store.state["geocodeCache"][cache_key] = entry
                store.save()
                return {**entry, "cached": False}
        except (KeyError, ValueError, TypeError):
            pass
    return None


async def fetch_osrm_route(coords: Sequence[Tuple[float, float]]) -> Dict[str, Any]:
    """
    Fetches real driving geometry & distance across Indian highways via public OSRM,
    with smooth geodesic interpolation fallback if offline.
    coords: list of (lat, lng)
    """
    if len(coords) < 2:
        return {
            "geometry": [[c[0], c[1]] for c in coords],
            "distanceKm": 0.0,
            "durationHours": 0.0,
            "source": "geodesic_fallback",
        }

    coord_str = ";".join(f"{lng:.4f},{lat:.4f}" for lat, lng in coords)
    url = f"https://router.project-osrm.org/route/v1/driving/{coord_str}?overview=simplified&geometries=geojson"
    data = await safe_public_fetch_json(url, timeout_s=6.0)
    if isinstance(data, dict) and data.get("code") == "Ok" and data.get("routes"):
        route0 = data["routes"][0]
        raw_coords = route0.get("geometry", {}).get("coordinates") or []
        if len(raw_coords) >= 2:
            latlngs = [[round(float(pt[1]), 4), round(float(pt[0]), 4)] for pt in raw_coords]
            dist_km = round(float(route0.get("distance", 0.0)) / 1000.0, 1)
            dur_hr = round(float(route0.get("duration", 0.0)) / 3600.0, 1)
            return {
                "geometry": latlngs,
                "distanceKm": dist_km,
                "durationHours": max(0.5, dur_hr),
                "source": "osrm_live",
            }

    # Offline curved geodesic fallback
    poly: List[List[float]] = []
    total_km = 0.0
    for i in range(len(coords) - 1):
        lat1, lng1 = coords[i]
        lat2, lng2 = coords[i + 1]
        leg_km = haversine_km(lat1, lng1, lat2, lng2) * 1.28
        total_km += leg_km
        steps = 12
        for s in range(steps):
            t = s / steps
            arc = 0.14 * (4 * t * (1 - t))
            poly.append([round(lat1 + (lat2 - lat1) * t + arc, 4), round(lng1 + (lng2 - lng1) * t, 4)])
    poly.append([round(coords[-1][0], 4), round(coords[-1][1], 4)])
    return {
        "geometry": poly,
        "distanceKm": round(total_km, 1),
        "durationHours": round(max(0.8, total_km / 46.0), 1),
        "source": "geodesic_fallback",
    }


def infer_motif(text: str) -> str:
    low = text.lower()
    if re.search(r"stepwell|baori|vav|kund|barav", low):
        return "stepwell"
    if re.search(r"himalaya|spiti|ladakh|valley|mountain|peak|pass|sikkim|gurez|sahyadri", low):
        return "himalaya"
    if re.search(r"beach|coast|konkan|island|sea|shore", low):
        return "coast"
    if re.search(r"desert|rann|kutch|sand|arid", low):
        return "desert"
    if re.search(r"river|ferry|ghat|majuli|delta", low):
        return "river"
    if re.search(r"forest|jungle|rainforest|root bridge|sanctuary|tea", low):
        return "forest"
    return "deccan"


def slugify_id(text: str) -> str:
    return re.sub(r"^-|-$", "", re.sub(r"[^a-z0-9]+", "-", text.lower()))[:36]


async def fetch_wikipedia_summary(search_query: str) -> Optional[Dict[str, Any]]:
    search_url = (
        f"https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch="
        f"{quote(search_query)}&format=json&srlimit=1"
    )
    search_res = await safe_public_fetch_json(search_url, timeout_s=6.0)
    hits = (search_res or {}).get("query", {}).get("search") or []
    if not hits or not hits[0].get("title"):
        return None
    title = str(hits[0]["title"])
    summary_url = f"https://en.wikipedia.org/api/rest_v1/page/summary/{quote(title.replace(' ', '_'))}"
    return await safe_public_fetch_json(summary_url, timeout_s=6.0)


async def fetch_reddit_travel_posts(search_query: str) -> List[Dict[str, str]]:
    url = (
        f"https://www.reddit.com/r/IndiaTravel/search.json?q="
        f"{quote(search_query)}&restrict_sr=1&sort=relevance&limit=3"
    )
    res = await safe_public_fetch_json(url, timeout_s=6.0)
    children = ((res or {}).get("data") or {}).get("children") or []
    posts: List[Dict[str, str]] = []
    for ch in children:
        d = ch.get("data") or {}
        if d.get("title") and d.get("permalink"):
            posts.append(
                {
                    "title": str(d["title"]),
                    "selftext": clean_scraped_text(str(d.get("selftext") or d["title"]))[:600],
                    "url": f"https://www.reddit.com{d['permalink']}",
                    "author": f"u/{d['author']}" if d.get("author") else "r/IndiaTravel contributor",
                }
            )
    return posts


_is_pipeline_running = False
_scheduler_task: Optional[asyncio.Task[None]] = None


def get_is_pipeline_running() -> bool:
    return _is_pipeline_running


async def run_scrape_cycle(
    trigger: str = "manual",
    region_query: Optional[str] = None,
) -> Dict[str, Any]:
    global _is_pipeline_running
    if _is_pipeline_running and store.state["scrapeHistory"]:
        return store.state["scrapeHistory"][0]

    _is_pipeline_running = True
    started_at = utc_now_iso()
    cfg = store.state["pipelineConfig"]

    rq = (region_query or "").strip()
    if not rq:
        queue = cfg["regionQueue"] or ["Spiti Valley hidden villages Himachal Pradesh"]
        idx = int(cfg.get("nextRegionIndex", 0)) % len(queue)
        rq = queue[idx]
        cfg["nextRegionIndex"] = (idx + 1) % len(queue)

    sources_checked: List[str] = []
    new_place_names: List[str] = []
    docs_ingested = 0
    chunks_created = 0
    places_added = 0
    places_enriched = 0
    notes_parts: List[str] = []

    try:
        # 1. Wikipedia REST
        sources_checked.append("Wikipedia REST")
        wiki = await fetch_wikipedia_summary(rq)
        if wiki and wiki.get("extract") and wiki.get("title"):
            clean_ext = clean_scraped_text(str(wiki["extract"]))
            w_title = str(wiki["title"])
            doc_url = (
                ((wiki.get("content_urls") or {}).get("desktop") or {}).get("page")
                or f"https://en.wikipedia.org/wiki/{quote(w_title.replace(' ', '_'))}"
            )
            dup = any(
                d["url"] == doc_url or d["title"].lower() == w_title.lower() for d in store.state["documents"]
            )
            if not dup:
                matched_place = next(
                    (
                        p
                        for p in store.state["places"]
                        if len(p["name"].split()[0]) >= 4 and p["name"].split()[0].lower() in w_title.lower()
                    ),
                    None,
                )
                doc = {
                    "id": f"doc-wiki-{secrets.token_hex(4)}",
                    "title": w_title,
                    "sourceType": "wikipedia",
                    "url": doc_url,
                    "author": "Wikipedia Contributors",
                    "region": matched_place["region"] if matched_place else " ".join(rq.split()[:2]),
                    "state": matched_place["state"] if matched_place else "India",
                    "language": "en",
                    "excerpt": clean_ext[:220],
                    "content": clean_ext,
                    "hashtags": ["#wikipedia", "#scraped", *[f"#{t}" for t in rq.lower().split()[:3]]],
                    "fetchedAt": utc_now_iso(),
                    "placeId": matched_place["id"] if matched_place else None,
                }
                pieces = chunk_document_text(f"{doc['title']}. {doc['excerpt']} {doc['content']}", 80, 14)
                embs = await asyncio.to_thread(embed_chunks_individually, [(doc["title"], pc) for pc in pieces])
                created = store.append_document_and_chunks(doc, embs)
                docs_ingested += 1
                chunks_created += len(created)
                if matched_place:
                    matched_place["sourceIds"].append(doc["id"])
                    store.recompute_place_score(matched_place["id"])
                    places_enriched += 1
                notes_parts.append(f'Fetched Wikipedia summary for "{w_title}".')

        # 2. Reddit r/IndiaTravel
        sources_checked.append("Reddit r/IndiaTravel")
        reddit_posts = await fetch_reddit_travel_posts(rq)
        for post in reddit_posts[:2]:
            if any(d["url"] == post["url"] for d in store.state["documents"]):
                continue
            doc = {
                "id": f"doc-reddit-{secrets.token_hex(4)}",
                "title": post["title"],
                "sourceType": "reddit",
                "url": post["url"],
                "author": post["author"],
                "region": " ".join(rq.split()[:2]),
                "state": "India",
                "language": "en",
                "excerpt": post["selftext"][:210],
                "content": post["selftext"],
                "hashtags": ["#reddit", "#indiatravel", "#scraped", "#offbeat"],
                "fetchedAt": utc_now_iso(),
                "placeId": None,
            }
            pieces = chunk_document_text(f"{doc['title']}. {doc['excerpt']} {doc['content']}", 80, 14)
            embs = await asyncio.to_thread(embed_chunks_individually, [(doc["title"], pc) for pc in pieces])
            created = store.append_document_and_chunks(doc, embs)
            docs_ingested += 1
            chunks_created += len(created)
        if reddit_posts:
            notes_parts.append(f"Ingested {min(2, len(reddit_posts))} community threads from r/IndiaTravel.")

        # 3. Gemini Search Grounded Discovery (per-chunk embedding + strict India geocoding!)
        if has_gemini_key():
            sources_checked.append("Google Search Grounded Discovery")
            grounded = await asyncio.to_thread(discover_gems_via_search_grounding, rq)
            for cand in grounded.get("candidates", []):
                existing = next(
                    (
                        p
                        for p in store.state["places"]
                        if p["name"].lower() == cand["name"].lower()
                        or (len(cand["name"]) >= 5 and cand["name"].lower() in p["name"].lower())
                    ),
                    None,
                )
                doc_id = f"doc-web-{secrets.token_hex(4)}"
                doc = {
                    "id": doc_id,
                    "title": cand["sourceTitle"],
                    "sourceType": cand["sourceType"],
                    "url": cand["sourceUrl"],
                    "author": "Continuous Discovery Pipeline",
                    "region": cand["region"],
                    "state": cand["state"],
                    "language": "en",
                    "excerpt": cand["excerpt"],
                    "content": f"{cand['summary']} {cand['excerpt']} Best months: {cand['bestMonths']}. Activities: {cand['activityHint']}. Stay: {cand['stayHint']}.",
                    "hashtags": [t if t.startswith("#") else f"#{t}" for t in cand["tags"]],
                    "fetchedAt": utc_now_iso(),
                    "placeId": existing["id"] if existing else None,
                }
                if existing:
                    if not any(d["url"] == doc["url"] and d["title"] == doc["title"] for d in store.state["documents"]):
                        pieces = chunk_document_text(f"{doc['title']}. {doc['excerpt']} {doc['content']}", 80, 14)
                        embs = await asyncio.to_thread(embed_chunks_individually, [(doc["title"], pc) for pc in pieces])
                        created = store.append_document_and_chunks(doc, embs)
                        existing["sourceIds"].append(doc["id"])
                        store.recompute_place_score(existing["id"])
                        docs_ingested += 1
                        chunks_created += len(created)
                        places_enriched += 1
                    continue

                geo = await geocode_place_name(f"{cand['name']}, {cand['state']}")
                wiki_coords = (wiki or {}).get("coordinates") or {}
                lat = geo["lat"] if geo else wiki_coords.get("lat")
                lng = geo["lng"] if geo else wiki_coords.get("lon")
                # Never plot random fallback coordinates if geocoding fails!
                if lat is None or lng is None or not is_within_india_bounds(float(lat), float(lng)):
                    continue

                new_id = f"place-{slugify_id(cand['name'])}-{secrets.token_hex(2)}"
                doc["placeId"] = new_id
                pieces = chunk_document_text(f"{doc['title']}. {doc['excerpt']} {doc['content']}", 80, 14)
                embs = await asyncio.to_thread(embed_chunks_individually, [(doc["title"], pc) for pc in pieces])
                created = store.append_document_and_chunks(doc, embs)
                docs_ingested += 1
                chunks_created += len(created)

                authenticity = compute_authenticity_score(
                    name=cand["name"],
                    text_corpus=f"{cand['summary']} {' '.join(cand['tags'])} {doc['content']}",
                    source_types=[doc["sourceType"]],
                    crowd_level="low",
                    gi_tag=cand.get("giTag"),
                )
                new_place = {
                    "id": new_id,
                    "name": cand["name"],
                    "nameHi": cand["nameHi"],
                    "nameMr": cand.get("nameMr") or cand["nameHi"],
                    "district": cand["district"],
                    "state": cand["state"],
                    "region": cand["region"],
                    "lat": round(float(lat), 4),
                    "lng": round(float(lng), 4),
                    "summary": cand["summary"],
                    "summaryHi": cand["summaryHi"],
                    "summaryMr": cand.get("summaryMr") or cand["summaryHi"],
                    "type": cand["type"],
                    "budget": cand["budget"],
                    "duration": cand["duration"],
                    "season": cand["season"],
                    "bestMonths": cand["bestMonths"],
                    "crowdLevel": "low",
                    "elevationOrContext": f"{cand['region']} · Auto-discovered",
                    "motif": infer_motif(f"{cand['name']} {cand['summary']} {cand['state']}"),
                    "giTag": cand.get("giTag"),
                    "localRetentionPct": 82,
                    "nearestHub": f"{cand['district']}, {cand['state']}",
                    "tags": list(dict.fromkeys([*cand["tags"], "scraped", "offbeat"])),
                    "costEstimate": {
                        "budgetPerDayInr": cand["budgetPerDayInr"],
                        "midPerDayInr": cand["midPerDayInr"],
                        "stayRangeInr": f"₹{round(cand['budgetPerDayInr']*0.65)} – ₹{round(cand['midPerDayInr']*0.85)} / night",
                        "localTransportInr": "Local shared transport / walking",
                    },
                    "itinerary": [
                        {"day": "Day 1", "title": "Local Exploration & Cultural Walk", "detail": cand["activityHint"]},
                        {"day": "Day 2", "title": "Regional Craft & Slow Stay", "detail": f"Enjoy {cand['stayHint']} and rural trails."},
                    ],
                    "stays": [cand["stayHint"]],
                    "activities": [cand["activityHint"]],
                    "sourceIds": [doc_id],
                    "authenticity": authenticity,
                    "avgUserRating": 0.0,
                    "reviewCount": 0,
                    "origin": "scraped",
                    "discoveredAt": utc_now_iso(),
                }
                store.state["places"].append(new_place)
                store.state["places"].sort(key=lambda p: p["authenticity"]["total"], reverse=True)
                new_place_names.append(new_place["name"])
                places_added += 1

            if places_added > 0:
                notes_parts.append(f"Discovered & geocoded {places_added} new gem(s): {', '.join(new_place_names)}.")
        else:
            notes_parts.append("Gemini Search Grounding skipped (no GEMINI_API_KEY); indexed Wikipedia & Reddit.")

        now = datetime.now(timezone.utc)
        cfg["lastRunAt"] = now.isoformat().replace("+00:00", "Z")
        cfg["nextRunAt"] = (
            (now + timedelta(minutes=int(cfg.get("intervalMinutes", 60)))).isoformat().replace("+00:00", "Z")
            if cfg.get("autoScrapeEnabled")
            else None
        )
        if docs_ingested > 0 or places_added > 0:
            store.state["queryCache"] = {}

        run = {
            "id": f"run-{secrets.token_hex(4)}",
            "trigger": trigger,
            "regionQuery": rq,
            "startedAt": started_at,
            "completedAt": now.isoformat().replace("+00:00", "Z"),
            "status": "completed" if (docs_ingested > 0 or places_added > 0) else "partial",
            "sourcesChecked": sources_checked,
            "docsIngested": docs_ingested,
            "chunksCreated": chunks_created,
            "placesAdded": places_added,
            "placesEnriched": places_enriched,
            "newPlaceNames": new_place_names,
            "notes": " ".join(notes_parts) or "All discovered documents for this region were already indexed in FAISS.",
        }
        store.state["scrapeHistory"].insert(0, run)
        store.state["scrapeHistory"] = store.state["scrapeHistory"][:30]
        store.save()
        return run
    except Exception as exc:
        failed = {
            "id": f"run-{secrets.token_hex(4)}",
            "trigger": trigger,
            "regionQuery": rq,
            "startedAt": started_at,
            "completedAt": utc_now_iso(),
            "status": "failed",
            "sourcesChecked": sources_checked,
            "docsIngested": docs_ingested,
            "chunksCreated": chunks_created,
            "placesAdded": places_added,
            "placesEnriched": places_enriched,
            "newPlaceNames": new_place_names,
            "notes": f"Scrape error: {exc}",
        }
        store.state["scrapeHistory"].insert(0, failed)
        store.save()
        return failed
    finally:
        _is_pipeline_running = False


async def _scheduler_loop(interval_minutes: int) -> None:
    while True:
        await asyncio.sleep(max(60, interval_minutes * 60))
        if store.state["pipelineConfig"].get("autoScrapeEnabled"):
            await run_scrape_cycle(trigger="scheduled")


def restart_continuous_scheduler() -> None:
    global _scheduler_task
    if _scheduler_task and not _scheduler_task.done():
        _scheduler_task.cancel()
        _scheduler_task = None

    cfg = store.state["pipelineConfig"]
    if not cfg.get("autoScrapeEnabled"):
        cfg["nextRunAt"] = None
        store.save()
        return

    clamped = max(1, min(1440, int(cfg.get("intervalMinutes") or 60)))
    cfg["intervalMinutes"] = clamped
    cfg["nextRunAt"] = (datetime.now(timezone.utc) + timedelta(minutes=clamped)).isoformat().replace("+00:00", "Z")
    store.save()

    try:
        loop = asyncio.get_running_loop()
        _scheduler_task = loop.create_task(_scheduler_loop(clamped))
    except RuntimeError:
        pass
