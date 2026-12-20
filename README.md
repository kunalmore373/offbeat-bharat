# Offbeat Bharat — AI-Powered Hidden-Gem Travel Discovery Platform

**Conversational Multilingual RAG · Python FastAPI · FAISS Vector Store (`768d`) · Authenticity Scoring · GI-Tag Craft Lens**

> **B.E. Computer Engineering Final Year Project (Project ID: BE-B-37 · 2026–27)**  
> **Institute:** JSPM's Bhivarabai Sawant Institute of Technology & Research (BSIOTR), Wagholi, Pune  
> **University:** Savitribai Phule Pune University (SPPU)  
> **Team:** Abhijeet Lipne · Kunal More · Santosh Panke · Sagar Shinde | **Guide:** Prof. Smita Khairnar

---

## 1. Problem Statement & Motivation

India recorded **2,948 million domestic tourist visits** in 2024, yet **~32%** concentrated in just two states (Uttar Pradesh & Tamil Nadu), with single monuments such as the Taj Mahal drawing **6.26 million** domestic visitors annually while hundreds of historic stepwells (*baoris / baravs*), GI-tagged handloom weaver clusters, and community conservation villages remain invisible on mainstream "Top 10" travel platforms.

**Offbeat Bharat** mines regional travel blogs, `r/IndiaTravel` community threads, local YouTube transcripts, and state craft archives into a **768-dimensional FAISS vector store**, enabling travellers to discover verified, low-crowd destinations across India in **English, Hindi (`हिन्दी`), and Marathi (`मराठी`)**.

---

## 2. System Architecture

```mermaid
flowchart LR
    subgraph Offline["Continuous Discovery & Indexing (backend/scraper.py)"]
        A["Regional Blogs + Reddit + Wikipedia + Gemini Search Grounding"] --> B["Ad/Boilerplate Cleaning + 80-Word Overlapping Chunks"]
        B --> C["768-d Embeddings (gemini-embedding-2 + Cross-Lingual Bridge)"]
        C --> D["FAISS Vector Index (faiss.IndexFlatIP)"]
    end

    subgraph Online["6-Stage FastAPI RAG Pipeline (backend/main.py)"]
        Q["Traveller Query / Voice (EN · HI · MR)"] --> S1["1. Security Gateway (Prompt Injection Filter)"]
        S1 --> S2["2. Response Cache"]
        S2 --> S3["3. Hybrid FAISS + Cross-Lingual Retrieval"]
        S3 --> S4["4. Authenticity Score Re-Ranking (0–100)"]
        S4 --> S5["5. Multi-Turn Grounded Gemini RAG Synthesis"]
        S5 --> S6["6. Leaflet Pins + OSRM Routes + 1:1 Citations"]
    end

    D --> S3
    FB["Post-Trip User Feedback Loop"] -->|Updates Score & Invalidates Cache| D
```

---

## 3. Flagship Features

1. **Multilingual Multi-Turn Grounded RAG (`Discover`):**
   - Natural-language conversation in **English, Hindi, and Marathi** with stateful turn memory (`previous_interaction_id` + session context) and strict `[1]..[N]` inline source citations.
2. **Bhasha Voice Sahayak (`EN / हिन्दी / मराठी` Voice-to-Voice):**
   - Speak queries directly via microphone (`gemini-transcribe-1` + Web Speech hybrid) and listen to warm spoken travel briefings (`gemini-3.8-flash-lite-tts` + browser synthesis fallback).
3. **Multimodal Craft & GI-Tag Heritage Lens (`Craft Lens`):**
   - Upload a photo of any traditional textile, folk painting, or stepwell (*Paithani, Pattachitra, Ajrakh, Sawantwadi Ganjifa, Baori/Barav*) to identify its GI-tag lineage, authentic materials, and zero-middlemen artisan villages.
4. **Overtourism vs. Offbeat Impact Simulator (`Simulator`):**
   - Interactive **5-axis Radar Chart** (*Crowd Peace, Cultural Lineage, Source Diversity, Budget Value, Artisan Retention*) quantifying trip savings and village income retention when shifting footfall away from congested benchmark hubs (*Taj Mahal, Baga Beach, Mall Road Manali, Mahabaleshwar Market*).
5. **Slow-Travel Road Circuit Architect & Printable PDF Dossier (`Simulator`):**
   - Nearest-neighbor multi-stop routing with live **OSRM highway polylines**, linked local festivals/weekly *haats*, and 1-click printable PDF trip dossiers.
6. **Continuous Scraping & FAISS Vector Inspector (`Pipeline`):**
   - Configurable background scheduler ingesting Wikipedia REST, `r/IndiaTravel`, and Google Search grounded gems with live Nominatim India-bounded geocoding.
7. **Automated Requirement Matrix (`R1–R7`) & IR Ablation Lab (`Verify`):**
   - Live execution of all 7 SPPU report verification tests plus a **12-query multilingual ablation benchmark** comparing *Lexical-Only* vs. *Dense FAISS* vs. *Hybrid FAISS + Authenticity Re-Ranking* (**81.9% Precision@3 · 95.8% MRR · 100% Tourist-Trap Demotion**).

---

## 4. Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, Leaflet (OpenStreetMap), Recharts, Lucide Icons, Vite 8 |
| **Backend API** | Python 3.11+, FastAPI, Uvicorn, Pydantic v2, HTTPX (`http://localhost:8000/docs` OpenAPI) |
| **Vector Database** | FAISS (`faiss-cpu` `IndexFlatIP`, 768 dimensions) + JSON metadata persistence (`data/`) |
| **AI & Multimodal** | Google GenAI SDK (`google-genai >= 3.8.0`): `gemini-helium`, `gemini-embedding-2`, `gemini-transcribe-1`, `gemini-3.8-flash-lite-tts` |
| **Maps & Routing** | OpenStreetMap Tiles, Nominatim India Geocoder, OSRM Driving Route API |

---

## 5. Local Setup & Running Instructions

### Prerequisites
- **Node.js** `>= 20` and **npm**
- **Python** `3.11+`

### 1. Install Frontend & Python Backend Dependencies
```bash
# Install React / Vite dependencies
npm install

# Create Python virtual environment and install FastAPI + FAISS
python -m venv .venv

# Windows PowerShell:
.\.venv\Scripts\pip install -r backend/requirements.txt

# macOS / Linux:
./.venv/bin/pip install -r backend/requirements.txt
```

### 2. Configure Environment Key (Optional — Offline Mode Supported)
Copy `.env.example` to `.env` (or `.env.local`) and add your Gemini API key:
```env
GEMINI_API_KEY="your_gemini_api_key_here"
```
*(Note: Even without `GEMINI_API_KEY`, the FastAPI + 768-d FAISS hybrid retrieval, Marathi/Hindi/English cross-lingual search, Overtourism Simulator, Circuit Builder, and R1–R7 + Ablation suites work deterministically offline!)*

### 3. Start Full-Stack Development Server
```bash
npm run dev
```
- **Web Application:** `http://localhost:3000`
- **FastAPI Interactive Swagger Docs:** `http://127.0.0.1:8000/docs`

### 4. Run Automated Tests & Type Checks
```bash
# TypeScript Core Security, Scoring & Cross-Lingual Unit Tests
npm test

# Python FastAPI + FAISS + Ablation Integration Tests
.\.venv\Scripts\python -m unittest discover -s backend/tests -p "test_*.py" -v

# Strict TypeScript Type Check & Production Bundle
npm run lint
npm run build
```

---

## 6. Repository Structure

```text
offbeat-bharat/
├── backend/                  # Python FastAPI + FAISS Vector Backend
│   ├── main.py               # FastAPI REST endpoints (RAG, Voice, Craft Lens, Simulator, Circuit, Ablation)
│   ├── vector_store.py       # 768-d faiss.IndexFlatIP vector engine & persistence manager
│   ├── gemini_service.py     # Gemini Helium RAG, Embeddings 2, Transcribe 1, TTS 3.8 & Vision
│   ├── scraper.py            # Wikipedia, Reddit, Search Grounding, Nominatim & OSRM routing
│   ├── core.py               # Security Gateway (EN/HI/MR), Authenticity Score & Cross-Lingual Bridge
│   ├── seed_data.py          # 25 seeded places (incl. Maharashtra & GI crafts) + 12-query IR benchmark
│   ├── requirements.txt      # Pinned Python dependencies
│   └── tests/test_backend.py # Automated backend & FAISS test suite
├── src/                      # React 19 + TypeScript Frontend
│   ├── components/
│   │   ├── DiscoverView.tsx         # Multi-turn RAG chat + Bhasha Voice Sahayak + live map
│   │   ├── CraftLensView.tsx        # Multimodal Craft & GI-Tag Heritage Lens
│   │   ├── SimulatorCircuitView.tsx # 5-axis Overtourism Radar + Road Circuit + PDF Dossier
│   │   ├── ExplorerView.tsx         # Filterable ranked destination cards
│   │   ├── MapAtlasView.tsx         # Full-screen India Atlas & event sidebar
│   │   ├── PipelineView.tsx         # Continuous scraper & FAISS chunk inspector
│   │   ├── VerifyView.tsx           # R1–R7 acceptance suite + IR Ablation Lab
│   │   ├── PlaceDossierModal.tsx    # Slide-over dossier & live post-trip feedback form
│   │   └── IndiaMap.tsx             # Custom Leaflet map with pins, events & road polylines
│   ├── lib/core.ts           # Shared client/test helpers & unit tests
│   └── types/domain.ts       # End-to-end TypeScript domain contracts
├── scripts/dev.mjs           # Unified launcher for FastAPI (:8000) + Vite (:3000)
└── public/assets/aistudio/   # Project report & external examination presentation PDFs
```

---

## 7. Academic Scope Note

Offbeat Bharat is a research and discovery prototype focused on grounded information retrieval, authenticity scoring, and decentralized cultural tourism. Live hotel booking, ticketing, and payment gateways are intentionally outside current project scope.
