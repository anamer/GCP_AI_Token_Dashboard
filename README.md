# Vertex AI Token Consumption & Observability Dashboard (GCP)

A full-stack Google Cloud observability dashboard for tracking **Vertex AI Publisher Model** token consumption (Input, Output, Cached, and Thoughts), estimated list-price spend, invocation volume, HTTP/gRPC error & throttling (`429`) rates, latency percentiles (TTFT & end-to-end), and character counts across any GCP project you specify.

Built with **Python FastAPI**, **Google Cloud Monitoring v3**, and **React 18 + TypeScript + Vite 6 + ECharts 5** with an Apple-inspired fluid interface (Light & Dark themes, frosted vibrancy chrome, spring physics, interactive tooltips, auto-refresh with live countdown, and a gesture-driven slide-over inspection drawer). Runs locally with your existing `gcloud` credentials and packages into a single non-root container for **Google Cloud Run**.

> **Zero-setup preview:** Launch the app and click **Demo Data** in the top bar to explore a deterministic multi-model, multi-region synthetic dataset immediately without authenticating to GCP.

---

## Run Locally (Quick Start)

### Option A — Instant Single-Server Launch (Fastest)
If dependencies are already installed (`.venv/` exists and `frontend/dist/` is built):

```bash
.venv/bin/uvicorn backend.main:app --host 127.0.0.1 --port 8080
```

Open **http://127.0.0.1:8080** in your browser:
- Enter any GCP **Project ID** in the top bar and click **Inspect** to query live Cloud Monitoring metrics using your local `gcloud` Application Default Credentials (ADC).
- Or click **Demo Data** to explore the full UI immediately with zero GCP setup.

---

### Option B — Fresh Local Setup (From Scratch)

#### Prerequisites
- **Python 3.10+** (tested on Python 3.12 and 3.14)
- **Node.js 20+** and **npm 10+**
- **Google Cloud CLI (`gcloud`)** for querying live GCP projects

#### 1. Authenticate with Google Cloud (ADC)
```bash
# Authenticate your gcloud CLI session and Application Default Credentials
# Note: --no-launch-browser is for interactive login commands
# (excluding non-interactive subcommands like print-access-token, list, revoke, and set-quota-project).
gcloud auth login --no-launch-browser
gcloud auth application-default login --no-launch-browser
```

Optional — verify active credentials or set a default quota project (non-interactive commands do not use `--no-launch-browser`):
```bash
gcloud auth list
gcloud auth application-default set-quota-project YOUR_PROJECT_ID
```

> **Required GCP Permissions:** Your Google Cloud identity needs **`roles/monitoring.viewer`** on any GCP Project ID you inspect, and the **Cloud Monitoring API** (`monitoring.googleapis.com`) must be enabled on that project:
> ```bash
> gcloud services enable monitoring.googleapis.com --project=YOUR_PROJECT_ID
> ```

#### 2. Create the Python Virtual Environment & Install Backend Dependencies
```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

#### 3. Build the Frontend & Start the Unified Server
```bash
cd frontend
npm install
npm run build
cd ..

.venv/bin/uvicorn backend.main:app --host 127.0.0.1 --port 8080
```
Open **http://127.0.0.1:8080**.

---

### Option C — Local Development Mode (Hot Reload)
Run FastAPI and Vite in two terminals for instant frontend Hot Module Replacement (HMR) and backend auto-reload:

**Terminal 1 — FastAPI Backend (`:8000`):**
```bash
.venv/bin/uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — Vite Frontend Dev Server (`:5173`):**
```bash
cd frontend
npm run dev
```
Open **http://localhost:5173**. Vite automatically proxies all `/api/*` requests to `http://127.0.0.1:8000`.

---

## Screenshots

All screenshots below are captured in **Demo Data** mode (`demo-project`).

### Overview — Light Mode (Default)
![Overview Dashboard in Light Mode](docs/screenshots/overview-light.png)
*Default Light theme featuring the translucent top bar, Project ID combobox, manual/auto-refresh split control, 8-card KPI strip (Total, Input, Output Tokens, Est. Spend with In/Out split, Invocations, Error & 429 Rate, P95 First Token, P95 End-to-End), and the interactive Input / Output Token Consumption Over Time chart.*

### Overview — Dark Mode, Auto-Refresh Countdown & Frosted Info Tooltip
![Overview Dashboard in Dark Mode with Auto-Refresh and Est. Spend Tooltip](docs/screenshots/overview-dark.png)
*Obsidian Dark mode with Auto-Refresh set to **5m** (displaying the live `Next in 4m 59s` countdown badge) and the interactive frosted-glass **Est. Spend (List)** tooltip open with a direct link to Google Cloud Vertex AI Pricing.*

### Models Breakdown & Fluid Slide-Over Model Inspection Drawer
![Models Breakdown Table and Slide-Over Model Inspection Drawer](docs/screenshots/models-drawer.png)
*Searchable, multi-column sortable per-model breakdown table with the gesture-driven slide-over **ModelDrawer** open for `gemini-4-argon` — surfacing exact Input/Output/Total token counts, estimated spend, TTFT & E2E percentiles, Token Breakdown Over Time, Token Type Breakdown, regional split, and applied unit pricing rates.*

### Latency & Reliability
![Latency and Reliability Workspace Tab](docs/screenshots/latency-reliability.png)
*Stacked **Invocations & Response Codes** (`200`, `429` Throttled, `400`, `500`) alongside **Time to First Token (TTFT)** and **End-to-End Invocation Latency** `p50` / `p95` / `p99` curves computed from raw Cloud Monitoring `DISTRIBUTION` histograms.*

### Regions & Characters
![Regions and Characters Workspace Tab](docs/screenshots/regions-characters.png)
*Regional **Input vs. Output Token** distribution across GCP serving locations (`us-central1`, `europe-west4`, `us-east4`, `asia-northeast1`, `global`), **Regional P95 Latency Comparison**, the **Regional Serving Summary** table, and `character_count` telemetry.*

---

## Table of Contents

1. [Run Locally (Quick Start)](#run-locally-quick-start)
2. [Screenshots](#screenshots)
3. [Architecture & Project Structure](#architecture--project-structure)
4. [Cloud Monitoring Metrics & Data Pipeline](#cloud-monitoring-metrics--data-pipeline)
5. [Dashboard Views & Interactive Features](#dashboard-views--interactive-features)
6. [Built-In Estimated Cost Pricing](#built-in-estimated-cost-pricing)
7. [Backend REST API Reference](#backend-rest-api-reference)
8. [Environment Variables & Guardrails](#environment-variables--guardrails)
9. [Docker & Google Cloud Run Deployment](#docker--google-cloud-run-deployment)
10. [Security & Privacy Best Practices](#security--privacy-best-practices)
11. [Running Automated Tests](#running-automated-tests)
12. [Troubleshooting](#troubleshooting)
13. [License](#license)

---

## Architecture & Project Structure

```mermaid
graph LR
    Browser["React 18 + TypeScript + Vite SPA<br/>(Apple-Design Fluid UI & ECharts)"] -->|/api/*| API["FastAPI Backend<br/>(Uvicorn ASGI)"]
    API -->|Lookup / Store| Cache["In-Memory TTL Cache<br/>(60s default, bypassable)"]
    API -->|AuthProvider| Auth["GCP ADC / Cloud Run SA<br/>(Extensible to User OAuth)"]
    API -->|5 Concurrent Queries| Mon["Cloud Monitoring v3 API<br/>(PublisherModel Metrics)"]
    API -->|demo=true| Demo["Deterministic Demo Generator"]
    API -->|Production / Docker| Static["Bundled Static UI<br/>(frontend/dist)"]
```

### Key Architectural Highlights
- **Single-container Cloud Run design**: In production (and Option A locally), FastAPI serves both `/api/*` endpoints and the compiled Vite SPA (`frontend/dist`) on `$PORT` (`8080`), with SPA fallback routing for clean browser reloads.
- **Clean Auth Abstraction ([`backend/auth.py`](backend/auth.py))**: Uses an `AuthProvider` protocol implemented by `ADCAuthProvider`, supporting local `gcloud` ADC, service account JSON keys, and Cloud Run metadata service accounts seamlessly — while preserving a clean seam to plug in per-user OAuth bearer tokens without modifying query orchestration.
- **Smart Quota Project Fallback**: Mirrors the `X-Goog-User-Project` header pattern in [`token_curl.sh`](token_curl.sh) by passing the target `project_id` as quota project first, then automatically retrying with default ADC quota credentials if the caller holds `roles/monitoring.viewer` without `serviceusage.services.use` (`USER_PROJECT_DENIED`).
- **Single-Pass Period-over-Period Deltas**: Queries `[start - duration, end]` in a single Cloud Monitoring call per metric (all 5 metrics concurrently via `asyncio.gather`) and partitions aligned points into current vs. previous windows to compute exact `%` and percentage-point (`pp`) deltas without doubling API round trips.
- **True Histogram Re-Aggregation**: Latency metrics are fetched as raw `DISTRIBUTION` histograms rather than pre-computed scalar percentiles, enabling mathematically accurate `p50` / `p95` / `p99` and `mean` recalculation across any client-side combination of **Model**, **Region**, and **Time** filters in `<1ms` with zero extra GCP API calls.
- **Graceful Partial-Metric Degradation**: If an optional metric (such as `character_count` or `first_token_latencies`) is empty or unavailable for a model, the backend records a structured `metric_statuses` entry so the rest of the dashboard renders without failing.

### Directory Layout

```text
Tokens_Dashboard/
├── token_curl.sh                      # Original reference cURL query (preserved untouched)
├── token_py_sdk.py                    # Original reference Python SDK query (preserved untouched)
├── docs/
│   └── screenshots/                   # High-DPI Demo Mode screenshots embedded in README
│       ├── overview-light.png
│       ├── overview-dark.png
│       ├── models-drawer.png
│       ├── latency-reliability.png
│       └── regions-characters.png
├── backend/
│   ├── __init__.py
│   ├── main.py                        # FastAPI app, REST routes, CORS, TTL cache, SPA static serving
│   ├── config.py                      # Env settings, GCP Project ID regex validation, ALLOWED_PROJECTS
│   ├── auth.py                        # AuthProvider protocol & ADCAuthProvider (local ADC + Cloud Run SA)
│   ├── models.py                      # Pydantic v2 telemetry, histogram, pricing, and health contracts
│   ├── monitoring_client.py           # Concurrent Cloud Monitoring v3 client across all 5 Vertex AI metrics
│   ├── histograms.py                  # Distribution bucket extraction, histogram merging, percentile math
│   ├── pricing.py                     # Built-in Vertex AI list pricing catalog, label normalizer & estimator
│   ├── demo_data.py                   # Deterministic synthetic dataset matching exact live schemas
│   └── cache.py                       # Thread-safe bounded in-memory TTL cache
├── frontend/
│   ├── package.json                   # React 18, TypeScript, Vite 6, ECharts 5, Motion 12, Lucide icons
│   ├── vite.config.ts                 # Dev proxy (/api -> :8000) & vendor chunk splitting
│   ├── index.html                     # Semantic HTML5 shell & metadata
│   └── src/
│       ├── main.tsx                   # React entrypoint
│       ├── App.tsx                    # Top-level state, AbortController queries, auto-refresh timer, tabs
│       ├── api/client.ts              # Typed fetch client & structured GCP error parsing
│       ├── types/telemetry.ts         # TypeScript interfaces mirroring backend Pydantic models
│       ├── styles/
│       │   ├── tokens.css             # Apple-design Light/Dark tokens, vibrancy glass, a11y media queries
│       │   └── global.css             # Typography, surfaces, 4×2 KPI grid, tooltips, fluid drawer styles
│       ├── utils/
│       │   ├── analytics.ts           # Zero-latency client-side multi-facet aggregator (KPIs, models, regions)
│       │   ├── format.ts              # Compact formatters, Apple palette, client-side histogram math
│       │   ├── spring.ts              # WWDC fluid physics: spring presets, projectMomentum(), rubberband()
│       │   └── export.ts              # Summary CSV, Time-Series CSV, and JSON Snapshot downloaders
│       └── components/
│           ├── TopBar.tsx             # Translucent chrome: Project combobox, Demo, Auto-Refresh, Export, Theme
│           ├── FilterBar.tsx          # Spring tabs, time presets, custom range, Bucket selector, multi-filters
│           ├── KpiStrip.tsx           # 8 primary KPI cards (incl. Input/Output tokens) + frosted InfoTooltips
│           ├── InfoTooltip.tsx        # Accessible click/hover frosted popover with click-outside & Esc dismiss
│           ├── OverviewTab.tsx        # Input/Output token timeline, In vs Out by model, donut, spend & table
│           ├── ModelsTab.tsx          # Searchable, sortable full per-model telemetry breakdown table
│           ├── ReliabilityTab.tsx     # Invocations by response code, TTFT & E2E percentiles, histograms
│           ├── RegionsTab.tsx         # Regional Input/Output volume, P95 latency comparison, character_count
│           ├── ModelDrawer.tsx        # Fluid slide-over inspection sheet (1:1 drag, rubber-band, momentum)
│           ├── ChartCard.tsx          # Responsive SVG ECharts wrapper with glassmorphic tooltips
│           └── StatusBanner.tsx       # Inline actionable error, ADC guidance, and partial-metric notices
├── tests/
│   ├── test_api.py                    # FastAPI TestClient integration tests (health, demo, guardrails, SPA)
│   ├── test_histograms.py             # Distribution extraction, merging, and percentile math tests
│   └── test_pricing.py                # Model pattern matching, token normalization, and cost calculation tests
├── requirements.txt                   # Python dependencies
├── pytest.ini                         # Pytest configuration
├── Dockerfile                         # Multi-stage Cloud Run container build (Node 22 -> Python 3.12-slim)
├── .dockerignore
├── .env.example                       # Documented environment variable template
├── .gitignore
├── LICENSE                            # BSD Zero Clause License (0BSD)
└── README.md
```

---

## Cloud Monitoring Metrics & Data Pipeline

All live queries filter on monitored resource `resource.type = "aiplatform.googleapis.com/PublisherModel"` and execute concurrently:

| Metric (`aiplatform.googleapis.com/...`) | Kind / Type | Alignment & Reducer | Group-By Labels | Purpose & Graceful Fallback |
| --- | --- | --- | --- | --- |
| `publisher/online_serving/token_count` | `DELTA` / `INT64` | `ALIGN_SUM` / `REDUCE_SUM` | `model_user_id`, `location`, `metric.label.type` | Primary token consumption normalized into `input`, `output`, `cached`, `thoughts`, and `other`. |
| `publisher/online_serving/model_invocation_count` | `DELTA` / `INT64` | `ALIGN_SUM` / `REDUCE_SUM` | `model_user_id`, `location`, `metric.label.response_code` | Request counts, avg tokens/request, and status code breakdown (`200`, `429`, `4xx`, `5xx`). Automatically falls back without `response_code` if omitted by the descriptor. |
| `publisher/online_serving/first_token_latencies` | `DELTA` / `DISTRIBUTION` | `ALIGN_DELTA` / `REDUCE_SUM` | `model_user_id`, `location` | Streaming Time-to-First-Token (TTFT) histograms merged into exact `p50`, `p95`, `p99`, and `mean` (ms). |
| `publisher/online_serving/model_invocation_latencies` | `DELTA` / `DISTRIBUTION` | `ALIGN_DELTA` / `REDUCE_SUM` | `model_user_id`, `location` | End-to-end invocation latency histograms merged into exact `p50`, `p95`, `p99`, and `mean` (ms). |
| `publisher/online_serving/character_count` | `DELTA` / `INT64` | `ALIGN_SUM` / `REDUCE_SUM` | `model_user_id`, `location`, `metric.label.type` | Character volume where emitted by models; gracefully renders an informational empty state if unused. |

### Input & Output Token Label Normalization
Different Vertex AI publisher models emit slightly different values for `metric.label.type`. [`backend/pricing.py`](backend/pricing.py) normalizes raw labels into five canonical buckets while preserving `raw_type` in API responses and CSV exports:

| Canonical Bucket | Matched `metric.label.type` Substrings (case-insensitive) | Used In |
| --- | --- | --- |
| `input` | `input`, `prompt`, `request` | Input Tokens KPI, Input:Output ratio, Input Spend, charts & tables |
| `output` | `output`, `candidate`, `completion`, `generated`, `response` | Output Tokens KPI, Input:Output ratio, Output Spend, charts & tables |
| `cached` | `cache`, `cached` | Context-cache token counters, Input-side cached spend |
| `thoughts` | `thought`, `reason`, `think` | Thinking / reasoning token counters, Output-side thinking spend |
| `other` | *(unrecognized or empty label)* | Preserved so total token sums never drop telemetry |

### Time Presets & Bucket Alignment Periods
The **Bucket** selector controls Cloud Monitoring's `alignment_period` — how much time each chart data point or bar aggregates along the X-axis. Changing bucket size only adjusts chart resolution; overall KPI totals across the selected time window remain identical.

| Preset | Default Bucket (`granularity=auto`) | Manual Overrides Supported |
| --- | --- | --- |
| `1h` | `5m` (300s) | `5m`, `1h`, `6h`, `1d` |
| `24h` | `1h` (3,600s) | `5m`, `1h`, `6h`, `1d` |
| `7d` | `6h` (21,600s) | `5m`*, `1h`, `6h`, `1d` |
| `30d` | `1d` (86,400s) | `6h`, `1d` |
| `90d` | `1d` (86,400s) | `6h`, `1d` |
| `custom` | Auto-selected by span (max 180 days) | `5m`, `1h`, `6h`, `1d` |

*\*Automatically clamped so no series exceeds 400 alignment buckets per query.*

### How Latency Histograms & Percentiles Are Calculated
Instead of averaging pre-aggregated percentiles (which is mathematically invalid across models, regions, or time buckets):
1. **Extraction ([`backend/histograms.py`](backend/histograms.py))**: Extracts exponential, linear, or explicit bucket boundaries and `bucket_counts` from each Cloud Monitoring `Distribution` protobuf.
2. **Exact Merging**: Histograms with identical bucket boundaries are summed element-wise (`count`, `bucket_counts`, and sample-weighted `mean`). Disparate bucket schemas fall back safely to midpoint allocation onto the sorted union of bounds.
3. **Linear Percentile Interpolation**: For a target percentile $p \in [0, 100]$, the rank $r = (p / 100) \cdot N$ is located inside the first bucket whose cumulative count reaches $r$, and the latency value is linearly interpolated across `[lower_bound, upper_bound]` of that bucket. The same pure math runs in TypeScript ([`frontend/src/utils/format.ts`](frontend/src/utils/format.ts)) so changing **Models** or **Regions** filters recalculates exact `p50` / `p95` / `p99` client-side instantaneously.

---

## Dashboard Views & Interactive Features

### Persistent Top Bar & Controls
- **Project ID Combobox**: Enter any GCP Project ID manually (validated against GCP's 6–30 char lowercase slug rule). Up to 8 recently inspected projects persist in `localStorage` (with one-click removal), or displays the operator's `ALLOWED_PROJECTS` list when configured on Cloud Run.
- **Demo Data Toggle**: Instant switch between live Cloud Monitoring telemetry and a deterministic 6-model, 5-region synthetic dataset.
- **Manual & Configurable Auto-Refresh with Live Countdown**:
  - Defaults to **Manual (`Off`)** — data refreshes only when you click the **Refresh** button (which sends `force_refresh=true` to bypass the backend TTL cache).
  - Click the chevron beside **Refresh** to enable automatic refreshes every **1m**, **5m**, **15m**, or **60m**.
  - When active, a sticky live countdown badge (e.g., `5m · Next in 4m 59s`) ticks every second, automatically resynchronizes via the browser `visibilitychange` event when returning to a backgrounded tab, resets after each settled fetch, and triggers a cache-bypassing refresh when it hits zero.
- **Light & Dark Theme Toggle**: Defaults to crisp Apple-style Light mode (`#F5F5F7` canvas + luminous cards + frosted vibrancy chrome) and switches cleanly to Dark obsidian mode (`#0B0C10`), persisted in `localStorage`.

### Global Multi-Select Filters & Interactive Info Tooltips
- **Instant Client-Side Filters**: Filter simultaneously by **Models**, **Regions**, and **Token Types** (`Input`, `Output`, `Cached`, `Thoughts`, `Other`) with `0ms` recalculation across all KPIs, charts, histograms, tables, and exports — zero extra GCP API calls.
- **Built-in Contextual Info Tooltips (`?`)**: Accessible hover/click frosted-glass popovers (with click-outside and `Escape` dismissal) explain the four key technical metrics right where you need them:

| Control / KPI | Tooltip Explains |
| --- | --- |
| **Bucket** (`FilterBar`) | Cloud Monitoring `alignment_period`, what `Auto` picks for each time preset, and why overall KPI totals remain identical when changing bucket granularity. |
| **Est. Spend (List)** (`KpiStrip`) | How standard Vertex AI PAYG list rates are matched per 1M tokens, caveats (regional premiums, Provisioned Throughput, >200k prompt tiers, discounts), plus a direct link to [Google Cloud Vertex AI Pricing](https://cloud.google.com/vertex-ai/generative-ai/pricing). |
| **P95 First Token** (`KpiStrip`) | What 95th-percentile TTFT means for streaming UX and how `first_token_latencies` `DISTRIBUTION` histograms (`ALIGN_DELTA` + `REDUCE_SUM`) are merged and linearly interpolated. |
| **P95 End-to-End** (`KpiStrip`) | What 95th-percentile total invocation latency means and how `model_invocation_latencies` `DISTRIBUTION` histograms are merged and linearly interpolated across active filters. |

### Workspace Tabs
1. **Overview**:
   - **8-Card KPI Strip (4×2 responsive grid)** with tabular numerals and period-over-period `%` / `pp` delta pills:
     1. **Total Tokens** (with `in:out` ratio)
     2. **Input Tokens** (`%` of total + cached subtext)
     3. **Output Tokens** (`%` of total + thoughts subtext)
     4. **Est. Spend (List)** (with Input vs. Output dollar split)
     5. **Invocations** (with average `tok/req`)
     6. **Error & 429 Rate** (with throttled `429` count and inverted color semantics)
     7. **P95 First Token** (`p50` · `p99` subtext)
     8. **P95 End-to-End** (`p50` · `p99` subtext)
   - **Token Consumption Over Time** stacked Area / Stacked Bar chart defaulting to **Input / Output** (toggleable to **By Model** or **By Region**).
   - **Input vs. Output Tokens by Model** stacked bar chart, **Token Composition** donut chart, and **Estimated List Spend by Model** horizontal bar chart.
   - **Top Publisher Models** table with explicit Input, Output, and Total Token columns plus inline token-mix bars.
2. **Models**:
   - Full searchable, multi-column sortable breakdown table across Input, Output, Cached, Thoughts, Total Tokens (with `%` delta), Est. Spend, Requests, Avg Tokens/Req, Error/429 %, P95 TTFT, and P95 E2E Latency.
3. **Latency & Reliability**:
   - **Invocations & Response Codes** stacked timeline (`200`, `429` Quota/Throttled, `4xx`, `5xx`) with status count chips.
   - **TTFT** and **End-to-End Latency** percentile trend charts (`p50`, `p95`, `p99`).
   - **Merged Latency Distribution Histogram** toggleable between TTFT and End-to-End.
4. **Regions & Characters**:
   - **Input vs. Output Tokens by GCP Region** and **Regional P95 Latency Comparison** charts.
   - Full **Regional Serving Summary** table.
   - **Character Count Consumption** timeline for `character_count` telemetry.

### Fluid Slide-Over Model Inspection Drawer & Accessibility
Clicking any model row (or spend bar) opens [`ModelDrawer.tsx`](frontend/src/components/ModelDrawer.tsx) from the right edge with:
- Exact Input/Output/Total token counts, estimated spend, invocations, TTFT & E2E `p50`/`p95`/`p99`, **Token Breakdown Over Time** (automatically switching to stacked bars for sparse datasets with ≤ 3 active buckets), visual token-type bars, regional breakdown, HTTP response codes, and applied unit pricing rates.
- **Direct Manipulation Physics ([`frontend/src/utils/spring.ts`](frontend/src/utils/spring.ts))**: Grab the drawer header or left edge strip to drag horizontally 1:1 with your pointer (`setPointerCapture`), feel progressive rubber-band resistance (`rubberband()`) past the resting edge, or flick right to dismiss with exponential-decay momentum projection (`projectMomentum()`, deceleration rate `0.994`) into interruptible critically damped springs (`APPLE_SPRING_SMOOTH`, `APPLE_SPRING_SNAPPY`, `APPLE_SPRING_MOMENTUM`).
- **Accessibility**: Respects `prefers-reduced-motion: reduce` (cross-fades without slides/springs), `prefers-reduced-transparency: reduce` (solid opaque surfaces), `prefers-contrast: more`, semantic ARIA roles (`tablist`, `dialog`, `tooltip`), keyboard focus outlines, and `Escape` dismissal.

### Data Exports (CSV & JSON)
Click **Export** in the top bar to download the currently filtered view:

| Export Option | Filename Pattern | Contents |
| --- | --- | --- |
| **Model Summary (.csv)** | `vertex_ai_tokens_<project>_<preset>.csv` | 26 columns: `project_id`, `window_start`, `window_end`, `model`, `family`, `input_tokens`, `output_tokens`, `cached_tokens`, `thoughts_tokens`, `other_tokens`, `total_tokens`, `previous_period_tokens`, `estimated_cost_usd`, `invocations`, `error_count`, `throttled_429_count`, `error_rate_pct`, `avg_tokens_per_request`, `ttft_p50_ms`..`p99_ms`, `e2e_p50_ms`..`p99_ms`, `character_count`, `regions`. |
| **Token Time-Series (.csv)** | `vertex_ai_timeseries_<project>_<preset>.csv` | 7 columns: `timestamp_utc`, `project_id`, `model`, `location`, `token_type`, `raw_type`, `token_count`. |
| **Full Snapshot (.json)** | `vertex_ai_snapshot_<project>_<preset>.json` | Pretty-printed JSON with `exported_at`, `meta`, `active_filters`, `kpis`, `models`, `regions`, and `metric_statuses`. |

---

## Built-In Estimated Cost Pricing

Estimated dollar spend is computed from a read-only built-in Vertex AI list pricing catalog in [`backend/pricing.py`](backend/pricing.py) (USD per 1M tokens, standard Global PAYG list rates — reference: [Google Cloud Vertex AI Pricing](https://cloud.google.com/vertex-ai/generative-ai/pricing)):

| Model Pattern | Family | Input / 1M | Output / 1M | Cached / 1M | Thoughts / 1M |
| --- | --- | ---: | ---: | ---: | ---: |
| `gemini-4-argon` | Gemini 4 | $4.00 | $20.00 | $0.20 | $20.00 |
| `gemini-4-carbon` | Gemini 4 | $4.00 | $20.00 | $0.20 | $20.00 |
| `gemini-4-neon` | Gemini 4 | $3.00 | $15.00 | $0.15 | $15.00 |
| `gemini-4-hydrogen` | Gemini 4 | $1.50 | $7.50 | $0.075 | $7.50 |
| `gemini-3-pro` | Gemini 3 | $2.00 | $12.00 | $0.20 | $12.00 |
| `gemini-3-flash` | Gemini 3 | $0.50 | $3.00 | $0.05 | $3.00 |
| `gemini-2.5-pro` | Gemini 2.5 | $1.25 | $10.00 | $0.125 | $10.00 |
| `gemini-2.5-flash` | Gemini 2.5 | $0.30 | $2.50 | $0.03 | $2.50 |
| `gemini-2.5-flash-lite` | Gemini 2.5 | $0.10 | $0.40 | $0.01 | $0.40 |
| `gemini-2.0-flash` | Gemini 2.0 | $0.15 | $0.60 | $0.0375 | $0.60 |
| `gemini-2.0-flash-lite` | Gemini 2.0 | $0.075 | $0.30 | $0.01875 | $0.30 |
| `gemini-1.5-pro` | Gemini 1.5 | $1.25 | $5.00 | $0.3125 | $5.00 |
| `gemini-1.5-flash` | Gemini 1.5 | $0.075 | $0.30 | $0.01875 | $0.30 |
| `claude-opus-5` | Claude | $4.00 | $20.00 | $0.40 | $20.00 |
| `claude-sonnet-5` | Claude | $2.00 | $10.00 | $0.20 | $10.00 |
| `claude-haiku-5` | Claude | $0.10 | $0.50 | $0.01 | $0.50 |
| `claude-opus-4` | Claude | $15.00 | $75.00 | $1.50 | $75.00 |
| `claude-sonnet-4` / `3-7` / `3-5` | Claude | $3.00 | $15.00 | $0.30 | $15.00 |
| `claude-3-5-haiku` | Claude | $0.80 | $4.00 | $0.08 | $4.00 |
| `gemini-embedding` / `text-embedding` | Embeddings | $0.15 / $0.025 | $0.00 | $0.00 | — |
| `llama-4` / `llama-3` / `mistral-large` | Open MaaS | $0.25 / $0.35 / $2.00 | $0.90 / $0.70 / $6.00 | $0.05 / $0.07 / $0.20 | — |

> **Notes:**
> - Version suffixes (e.g., `-001`, `@20250501`, `-preview`, `-exp`, `-latest`) and publisher path prefixes (`publishers/google/models/...`) are normalized automatically; longest-pattern matching ensures variants like `gemini-2.5-flash-lite` take precedence over `gemini-2.5-flash`.
> - Models not present in the catalog return `null` and render clearly as **`Unpriced`** rather than `$0.00`.
> - Figures are **estimated list-price spend** (non-global regional surcharges, Provisioned Throughput, committed use discounts, and prompt-tier thresholds >200k tokens may differ from your final Cloud Billing invoice).

---

## Backend REST API Reference

FastAPI auto-generates interactive Swagger / OpenAPI docs at **`/docs`** when running locally.

### `GET /api/health`
Returns service readiness, active GCP auth mode (`gcloud_adc`, `cloud_run_service_account`, `service_account_key`, `expired`, `auth_error`, or `unconfigured`), auto-detected or configured `default_project_id`, and `allowed_projects` status. Pass `?verify=true` to actively verify that the loaded credentials can refresh an access token (used automatically by the UI when an HTTP `500` or auth error occurs).

<details>
<summary>Example <code>GET /api/health</code> JSON response</summary>

```json
{
  "status": "ok",
  "auth_mode": "gcloud_adc",
  "auth_ready": true,
  "auth_detail": "Authenticated via local Application Default Credentials (gcloud ADC).",
  "default_project_id": "your-project-id",
  "allowed_projects_configured": false,
  "allowed_projects": [],
  "cache_ttl_seconds": 60
}
```
</details>

### `GET /api/dashboard`
Fetches current + previous-period telemetry across all 5 Vertex AI PublisherModel metrics for a GCP project.

| Query Param | Required | Default | Description |
| --- | --- | --- | --- |
| `project_id` | Yes | — | Target GCP Project ID (6–30 chars: lowercase letters, digits, hyphens). |
| `preset` | No | `7d` | `1h`, `24h`, `7d`, `30d`, `90d`, or `custom`. |
| `start_time` | If `custom` | `null` | ISO-8601 UTC start timestamp (e.g. `2026-12-01T00:00:00Z`). |
| `end_time` | If `custom` | `null` | ISO-8601 UTC end timestamp (max 180-day span). |
| `granularity` | No | `auto` | `auto`, `5m`, `1h`, `6h`, or `1d`. |
| `demo` | No | `false` | Return deterministic synthetic telemetry instead of calling GCP. |
| `force_refresh` | No | `false` | Bypass the backend in-memory TTL cache. |

<details>
<summary>Example <code>GET /api/dashboard?project_id=demo-project&amp;preset=7d&amp;demo=true</code> payload shape</summary>

```json
{
  "meta": {
    "project_id": "demo-project",
    "preset": "7d",
    "start_time": "2026-12-04T00:00:00Z",
    "end_time": "2026-12-11T00:00:00Z",
    "previous_start_time": "2026-11-27T00:00:00Z",
    "previous_end_time": "2026-12-04T00:00:00Z",
    "alignment_seconds": 21600,
    "granularity_label": "6h",
    "is_demo": true,
    "cached": false,
    "fetched_at": "2026-12-11T00:00:00Z",
    "cache_age_seconds": 0.0,
    "query_duration_ms": 14
  },
  "buckets": ["2026-12-04T00:00:00Z", "..."],
  "models": ["gemini-4-argon", "gemini-4-hydrogen", "..."],
  "locations": ["us-central1", "europe-west4", "..."],
  "token_types": ["input", "output", "cached", "thoughts"],
  "token_points": [
    {
      "ts": "2026-12-04T00:00:00Z",
      "model": "gemini-4-argon",
      "location": "us-central1",
      "token_type": "input",
      "raw_type": "input",
      "count": 1482000
    }
  ],
  "invocation_points": [
    {
      "ts": "2026-12-04T00:00:00Z",
      "model": "gemini-4-argon",
      "location": "us-central1",
      "response_code": "200",
      "count": 1120
    }
  ],
  "ttft_points": [
    {
      "ts": "2026-12-04T00:00:00Z",
      "model": "gemini-4-argon",
      "location": "us-central1",
      "histogram": {
        "count": 1120,
        "mean": 482.5,
        "bounds": [50.0, 100.0, 200.0, 400.0, 800.0, 1600.0],
        "bucket_counts": [4, 22, 160, 480, 390, 58, 6]
      }
    }
  ],
  "latency_points": ["..."],
  "character_points": ["..."],
  "previous_tokens": ["..."],
  "previous_invocations": ["..."],
  "previous_ttft": ["..."],
  "previous_latency": ["..."],
  "previous_characters": ["..."],
  "pricing": { "gemini-4-argon": { "input_per_1m": 4.0, "output_per_1m": 20.0 } },
  "metric_statuses": [{ "metric": "token_count", "status": "demo", "series_count": 30 }]
}
```
</details>

#### Structured Error Codes
| HTTP | `detail.code` | Cause |
| --- | --- | --- |
| `400` | `INVALID_PROJECT_ID` / `INVALID_TIME_RANGE` | Invalid GCP project ID syntax or invalid custom start/end bounds. |
| `401` | `ADC_NOT_FOUND` / `UNAUTHENTICATED` | Missing or expired GCP credentials. |
| `403` | `PROJECT_NOT_ALLOWED` / `PERMISSION_DENIED` | Project blocked by `ALLOWED_PROJECTS` or caller lacks `roles/monitoring.viewer`. |
| `404` | `PROJECT_NOT_FOUND` | Project does not exist or Cloud Monitoring is uninitialized. |
| `500` | `INTERNAL_SERVER_ERROR` | Unexpected backend/transport error; triggers an automatic authentication check (`auth_check`) and surfaces CLI setup commands in the UI. |
| `502` | `GCP_API_ERROR` | Upstream Cloud Monitoring API error. |

### `GET /api/pricing`
Returns the complete built-in `ModelPricingRate[]` reference catalog as JSON.

### Extending Authentication (Per-User OAuth)
[`backend/auth.py`](backend/auth.py) isolates credential creation behind the `AuthProvider` protocol (`get_monitoring_client(quota_project_id)` and `describe()`). To query Cloud Monitoring on behalf of individual logged-in users on Cloud Run (e.g., via IAP or Google Sign-In OAuth), implement a custom `AuthProvider` wrapping `google.oauth2.credentials.Credentials(token=user_bearer_token)` and return it from `create_default_auth_provider()` — no changes are needed in [`backend/monitoring_client.py`](backend/monitoring_client.py).

---

## Environment Variables & Guardrails

Copy [`.env.example`](.env.example) to `.env` for local overrides, or set via `--set-env-vars` on Cloud Run:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8000` (`8080` in Docker) | HTTP listen port (injected automatically by Cloud Run). |
| `HOST` | `0.0.0.0` | Bind address. |
| `DEFAULT_PROJECT_ID` | *(auto-detected from ADC)* | Optional GCP Project ID pre-filled in the UI on load. |
| `ALLOWED_PROJECTS` | *(unrestricted)* | Optional comma-separated allowlist of queryable GCP Project IDs (e.g., `prod-ai-1,staging-ai-2`). Strongly recommended on Cloud Run. |
| `CACHE_TTL_SECONDS` | `60` | In-memory TTL cache duration in seconds (`0` disables caching; max `3600`). |
| `LOG_LEVEL` | `INFO` | Python logging level (`DEBUG`, `INFO`, `WARNING`, `ERROR`). |
| `FRONTEND_DIST_DIR` | `./frontend/dist` | Path to built Vite static bundle served by FastAPI. |

---

## Docker & Google Cloud Run Deployment

### 1. Build & Test the Container Locally
```bash
docker build -t vertex-ai-tokens-dashboard .

# Run locally in Demo Mode or with your local ADC credentials mounted read-only:
docker run --rm -p 8080:8080 \
  -e GOOGLE_APPLICATION_CREDENTIALS=/tmp/keys/adc.json \
  -v "$HOME/.config/gcloud/application_default_credentials.json:/tmp/keys/adc.json:ro" \
  vertex-ai-tokens-dashboard
```
Open **http://localhost:8080**.

### 2. Provision a Cloud Run Service Account & IAM Roles
```bash
export HOST_PROJECT="your-cloud-run-host-project"
export TARGET_PROJECT="your-vertex-ai-project"
export REGION="us-central1"
export SA_NAME="vertex-tokens-dashboard-sa"
export SA_EMAIL="${SA_NAME}@${HOST_PROJECT}.iam.gserviceaccount.com"

# Create a dedicated least-privilege service account
gcloud iam service-accounts create "${SA_NAME}" \
  --project="${HOST_PROJECT}" \
  --display-name="Vertex AI Tokens Dashboard"

# Grant Monitoring Viewer on each target GCP project you want to inspect
gcloud projects add-iam-policy-binding "${TARGET_PROJECT}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/monitoring.viewer"
```
> Repeat `gcloud projects add-iam-policy-binding` for every additional project you want to inspect, and list them in `ALLOWED_PROJECTS`.

### 3. Deploy to Google Cloud Run
```bash
gcloud run deploy vertex-ai-tokens-dashboard \
  --source . \
  --project "${HOST_PROJECT}" \
  --region "${REGION}" \
  --service-account "${SA_EMAIL}" \
  --set-env-vars "DEFAULT_PROJECT_ID=${TARGET_PROJECT},ALLOWED_PROJECTS=${TARGET_PROJECT},CACHE_TTL_SECONDS=60" \
  --no-allow-unauthenticated
```

### 4. Access Securely
With `--no-allow-unauthenticated`, only authorized IAM principals can access your dashboard:
```bash
gcloud run services proxy vertex-ai-tokens-dashboard \
  --project "${HOST_PROJECT}" \
  --region "${REGION}" \
  --port 8080
```
Or place the Cloud Run service behind **Identity-Aware Proxy (IAP)** / an internal Load Balancer for team-wide SSO access.

---

## Security & Privacy Best Practices

- **Least-Privilege IAM**: The backend only executes read-only `ListTimeSeries` calls against Cloud Monitoring; grant strictly `roles/monitoring.viewer` (never `Editor` or `Owner`).
- **Enforce `ALLOWED_PROJECTS` in Shared Deployments**: Always set `ALLOWED_PROJECTS` on Cloud Run so callers cannot probe arbitrary projects accessible to the service account.
- **Keep Cloud Run Private**: Deploy with `--no-allow-unauthenticated` and front with `gcloud run services proxy` or IAP.
- **No Committed Credentials or Local Overrides**: `.env`, service account keys, virtual environments, and build outputs are excluded via [`.gitignore`](.gitignore) and [`.dockerignore`](.dockerignore). The Docker image runs as a non-root `appuser`.

---

## Running Automated Tests

```bash
# Backend unit & FastAPI integration tests (17 tests)
.venv/bin/pytest -v tests/

# Frontend strict TypeScript check & Vite production bundle
cd frontend && npm run build
```

---

## Troubleshooting

| Symptom | Cause & Fix |
| --- | --- |
| **`Request failed with HTTP 500` / `UNAUTHENTICATED`** | The app automatically runs an active GCP authentication check (`/api/health?verify=true`) and displays an inline panel with live auth status, required IAM role (`roles/monitoring.viewer`), API enablement (`monitoring.googleapis.com`), and copyable CLI commands. Re-authenticate with `gcloud auth login --no-launch-browser` and `gcloud auth application-default login --no-launch-browser` *(note: `--no-launch-browser` is for interactive login commands only, excluding non-interactive subcommands like `print-access-token`, `list`, `revoke`, and `set-quota-project`)*. |
| **`ADC_NOT_FOUND` / `ADC Unconfigured`** | Run `gcloud auth application-default login --no-launch-browser` locally (note: `--no-launch-browser` is for interactive login commands, excluding non-interactive subcommands like `print-access-token`, `list`, `revoke`, and `set-quota-project`), or toggle **Demo Data** in the top bar. |
| **`403 PERMISSION_DENIED`** | Ensure your user or Cloud Run service account has **`roles/monitoring.viewer`** on the target project and that `monitoring.googleapis.com` is enabled (`gcloud services enable monitoring.googleapis.com --project=YOUR_PROJECT_ID`). |
| **`403 PROJECT_NOT_ALLOWED`** | The server has `ALLOWED_PROJECTS` configured and the requested project is not on the list. Add the project ID to `ALLOWED_PROJECTS`. |
| **Zero Vertex AI traffic shown** | `aiplatform.googleapis.com/publisher/online_serving/token_count` only records calls to Vertex AI Publisher Models (Gemini / Model Garden). Try expanding the time range (`30d` / `90d`), verifying you queried the right GCP Project ID, or checking if your app calls the Gemini Developer API (`generativelanguage.googleapis.com`) instead of Vertex AI. |
| **Empty `character_count` or `first_token_latencies`** | Newer Gemini models primarily emit `token_count` (not `character_count`), and `first_token_latencies` is populated primarily for streaming requests. The dashboard automatically displays all available metrics without failing. |
| **Stale data right after making test calls** | Cloud Monitoring ingestion typically lags by ~1–3 minutes, and the backend caches responses for `CACHE_TTL_SECONDS` (`60s`). Click **Refresh** (or enable **Auto-Refresh** at `1m`/`5m`) to bypass the backend cache (`force_refresh=true`). |

---

## License

Released under the **BSD Zero Clause License (`0BSD`)** — see [LICENSE](LICENSE) for details.
