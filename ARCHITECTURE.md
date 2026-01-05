# X-Ray Architecture Document

## Overview

X-Ray is a debugging system for non-deterministic, multi-step algorithmic pipelines. Unlike traditional tracing (Jaeger, Zipkin) which answers "What happened and how long did it take?", X-Ray answers **"Why did the system make this decision?"**

---

## Data Model

```
┌──────────────────────────────────────────────────────────────────┐
│                            TRACE                                  │
│  One complete pipeline execution                                 │
├──────────────────────────────────────────────────────────────────┤
│  id            : string        (trc_xxxxxxxxxxxx)                │
│  pipeline_name : string        ("competitor_selection")          │
│  status        : enum          (running | completed | failed)    │
│  started_at    : timestamp                                       │
│  ended_at      : timestamp                                       │
│  input         : JSON          (initial pipeline input)          │
│  output        : JSON          (final pipeline output)           │
│  metadata      : JSON          (user_id, environment, tags)      │
└──────────────────────────────────────────────────────────────────┘
                                │
                                │ 1:N
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│                            STEP                                   │
│  One decision point within a trace                               │
├──────────────────────────────────────────────────────────────────┤
│  id            : string        (stp_xxxxxxxxxxxx)                │
│  trace_id      : FK → traces                                     │
│  name          : string        ("filter_by_price")               │
│  type          : enum          (llm|filter|transform|search|...) │
│  sequence      : integer       (execution order)                 │
│  started_at    : timestamp                                       │
│  ended_at      : timestamp                                       │
│  input_summary : JSON          (count, sample of inputs)         │
│  output_summary: JSON          (count, sample of outputs)        │
│  decision      : JSON          (filter rule, selection logic)    │
│  reasoning     : string        (why this decision was made)      │
│  metrics       : JSON          (input_count, filtered_percentage)│
└──────────────────────────────────────────────────────────────────┘
                                │
                                │ 1:N (optional)
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│                          CANDIDATE                                │
│  Individual item processed in a step                             │
├──────────────────────────────────────────────────────────────────┤
│  id              : string      (cnd_xxxxxxxxxxxx)                │
│  step_id         : FK → steps                                    │
│  candidate_ref   : string      (external ID: "PROD_123")         │
│  status          : enum        (included | excluded | selected)  │
│  score           : float       (relevance score if applicable)   │
│  rejection_reason: string      ("Price $75 > max $50")           │
│  data_snapshot   : JSON        (captured state at decision time) │
└──────────────────────────────────────────────────────────────────┘
```

### Data Model Rationale

**Why this structure?**

1. **Trace → Step → Candidate hierarchy** maps directly to how pipelines execute: one run contains multiple steps, each step processes multiple candidates.

2. **`metrics` stored on Step** enables queries like "find steps that filtered >90%" without scanning all candidates. This is critical for queryability.

3. **`type` field on Step** enables cross-pipeline queries by step type (e.g., "show all LLM steps across all pipelines").

4. **Candidates are optional** - for high-volume steps (5000 candidates), you can store only metrics. For debugging, you can capture full details.

**Alternatives Considered:**

- **Flat structure (all in one table):** Rejected because querying steps independent of traces becomes expensive.
- **Embedding candidates in step JSON:** Rejected because it prevents efficient candidate-level queries and makes pagination impossible.
- **Separate tables per pipeline:** Rejected because it prevents cross-pipeline analysis.

**What would break with different choices:**
- Without `metrics` on Step: Every query would require aggregating all candidates.
- Without `type` field: Cross-pipeline step analysis would require parsing step names.
- Without `sequence` field: Reconstructing execution order would require timestamp sorting.

---

## API Specification

### Base URL: `/api/v1`

### Ingest Endpoints

#### POST /traces
Create a new trace.

```json
Request:
{
  "pipeline_name": "competitor_selection",
  "input": { "product_id": "ABC123", "title": "Laptop Stand" },
  "metadata": { "user_id": "user_1" }
}

Response: 201
{
  "id": "trc_abc123def456",
  "pipeline_name": "competitor_selection",
  "status": "running",
  "started_at": "2024-01-15T10:00:00.000Z"
}
```

#### PATCH /traces/:id
Update trace (complete it, set output).

```json
Request:
{
  "status": "completed",
  "output": { "competitor_id": "XYZ789", "score": 0.95 }
}
```

#### POST /traces/:id/steps
Add a step to a trace.

```json
Request:
{
  "name": "filter_by_price",
  "type": "filter",
  "sequence": 3,
  "started_at": "2024-01-15T10:00:01.000Z",
  "ended_at": "2024-01-15T10:00:01.050Z",
  "input_summary": { "count": 100 },
  "output_summary": { "count": 60 },
  "decision": { "rule": "price <= 75" },
  "reasoning": "Removed products outside target price range",
  "metrics": {
    "input_count": 100,
    "output_count": 60,
    "filtered_count": 40,
    "filtered_percentage": 40
  }
}
```

#### POST /steps/:id/candidates
Add candidates to a step (batch).

```json
Request:
{
  "candidates": [
    { "candidate_ref": "prod_001", "status": "excluded", "rejection_reason": "Price $75 > max $50" },
    { "candidate_ref": "prod_002", "status": "included", "score": 0.85 }
  ]
}

Response: 201
{ "created": 2 }
```

### Query Endpoints

#### GET /traces
List traces with filters.

```
Query: ?pipeline_name=competitor_selection&status=completed&limit=20&offset=0
```

#### GET /traces/:id
Get trace with all steps.

#### GET /search/steps
Cross-pipeline step search.

```
Query: ?type=filter&metrics=filtered_percentage:gte:90

Response:
{
  "data": [
    {
      "step": { "id": "stp_x", "name": "aggressive_filter", "metrics": {...} },
      "trace": { "id": "trc_y", "pipeline_name": "competitor_selection" }
    }
  ]
}
```

#### GET /debug/:trace_id
Full debugging view with trace, steps, candidates, and timeline.

---

## Debugging Walkthrough

**Scenario:** A competitor selection run returns a bad match—a **phone case** matched against a **laptop stand**.

### Step 1: Get the Debug View

```bash
curl http://localhost:3000/api/v1/debug/trc_abc123
```

Response shows the complete trace with all steps and candidates.

### Step 2: Examine the Timeline

```json
{
  "timeline": [
    { "step": "generate_keywords", "duration_ms": 45, "output_count": 8 },
    { "step": "search_candidates", "duration_ms": 120, "output_count": 15 },
    { "step": "filter_by_price", "duration_ms": 5, "input_count": 15, "output_count": 10 },
    { "step": "filter_by_rating", "duration_ms": 3, "input_count": 10, "output_count": 8 },
    { "step": "llm_relevance_scoring", "duration_ms": 200, "input_count": 8, "output_count": 4 },
    { "step": "select_best", "duration_ms": 1, "output_count": 1 }
  ]
}
```

### Step 3: Identify the Problem Step

Check the `llm_relevance_scoring` step:

```json
{
  "step": {
    "name": "llm_relevance_scoring",
    "reasoning": "Scored 8 candidates for relevance; 4 passed threshold",
    "metrics": { "input_count": 8, "output_count": 4, "avg_score": 0.62 }
  },
  "candidates": [
    { "candidate_ref": "COMP_010", "status": "included", "score": 0.65 },
    { "candidate_ref": "COMP_001", "status": "included", "score": 0.80 }
  ]
}
```

**Finding:** The phone case (COMP_010) scored 0.65, which passed the 0.5 threshold.

### Step 4: Understand Why

Check the `decision` field of the scoring step:
- The phone case title contains "Aluminum" and "Stand" which matched keywords
- Category check wasn't strict enough

### Step 5: Find Similar Issues

```bash
curl "http://localhost:3000/api/v1/search/steps?type=llm&name=relevance"
```

Find all relevance scoring steps across pipelines to see if this is a pattern.

---

## Queryability

### Cross-Pipeline Queries

**Requirement:** "Show me all runs where the filtering step eliminated more than 90% of candidates"—regardless of pipeline.

**Solution:**

```bash
curl "http://localhost:3000/api/v1/search/steps?type=filter&metrics=filtered_percentage:gte:90"
```

**How the data model supports this:**

1. `type` field on Step enables filtering by step category
2. `metrics` JSON field stores queryable aggregates
3. SQLite `json_extract()` enables filtering on JSON fields
4. Step table joins to Trace for pipeline context

**Conventions for developers:**

1. Use consistent step `type` values: `llm`, `filter`, `transform`, `search`, `rank`, `select`
2. Always include standard metrics: `input_count`, `output_count`, `filtered_count`, `filtered_percentage`
3. Use descriptive step names that include the filter criterion: `filter_by_price`, `filter_by_rating`

---

## Performance & Scale

### The 5000 Candidate Problem

**Scenario:** A step takes 5,000 candidates as input and filters down to 30.

**Challenge:** Capturing full details for all 5,000 (including rejection reasons) = ~500KB per step.

**Solution: Capture Modes**

The SDK provides three capture modes:

| Mode | Behavior | Use Case |
|------|----------|----------|
| `full` | Capture all candidates | Small sets (<100), critical debugging |
| `summary` | Only store metrics on Step | High-volume steps (1000+) |
| `sample` | Capture first N + all included | Balance of detail and cost |

```typescript
await trace.filterStep({
  name: 'filter_by_price',
  input: candidates,  // 5000 items
  filter: (c) => ({ exclude: c.price > 100, reason: `Price ${c.price} > 100` }),
  captureMode: 'summary',  // Only metrics, no individual candidates
});
```

**Trade-offs:**

| Choice | Completeness | Storage Cost | Query Speed |
|--------|--------------|--------------|-------------|
| `full` | 100% | High (~500KB/step) | Slower |
| `summary` | Metrics only | Minimal (~1KB) | Fastest |
| `sample` | Top N + passing | Medium (~50KB) | Fast |

**Who decides?** The developer, per-step. They know which steps need full detail.

---

## Developer Experience

### Minimal Instrumentation

```typescript
import { XRay } from '@xray/sdk';

const xray = new XRay({ endpoint: 'http://localhost:3000/api/v1' });

async function myPipeline(input) {
  const trace = await xray.startTrace({
    pipeline: 'my_pipeline',
    input
  });

  // Your existing code runs normally
  const result = await doWork(input);

  await trace.end({ output: result });
  return result;
}
```

### Full Instrumentation

```typescript
const trace = await xray.startTrace({ pipeline: 'competitor_selection', input });

// Step 1: LLM keyword generation
const keywords = await trace.step({
  name: 'generate_keywords',
  type: 'llm',
  input: { title: product.title },
  execute: async (ctx) => {
    const result = await llm.generate(prompt);
    ctx.setReasoning('Generated keywords from product attributes');
    ctx.setMetrics({ keyword_count: result.length });
    return result;
  }
});

// Step 2: Filter with automatic candidate tracking
const filtered = await trace.filterStep({
  name: 'filter_by_price',
  input: candidates,
  filter: (c) => ({
    exclude: c.price > maxPrice,
    reason: `Price ${c.price} > ${maxPrice}`
  }),
  captureMode: 'full'
});

await trace.end({ output: selected, status: 'completed' });
```

### Graceful Degradation

**What happens if X-Ray backend is unavailable?**

Configurable via `onError`:

```typescript
const xray = new XRay({
  endpoint: 'http://localhost:3000/api/v1',
  onError: 'log'  // 'log' | 'throw' | 'ignore'
});
```

| Mode | Behavior |
|------|----------|
| `log` | Log error, pipeline continues normally |
| `throw` | Throw error, pipeline fails |
| `ignore` | Silent failure, pipeline continues |

The SDK generates local trace IDs, so even if the API is down, your pipeline runs without interruption.

---

## Real-World Application

**System:** ML-powered content recommendation engine at a previous project.

**Problem:** Users complained about irrelevant recommendations. We had logs showing items were recommended, but not *why* they were selected from thousands of candidates.

**How X-Ray would help:**

1. **Trace each recommendation request** with user context
2. **Record the candidate retrieval step** - which items entered the funnel
3. **Record each filter step** - why items were removed (user already seen, category mismatch, etc.)
4. **Record the ranking step** - LLM scores and reasoning
5. **Query across requests** - find patterns like "filter X removes 95% of candidates for users in segment Y"

**Retrofitting approach:**

1. Add `xray.startTrace()` at request entry
2. Wrap each pipeline stage in `trace.step()`
3. Use `captureMode: 'sample'` for high-volume steps
4. Add dashboard queries for common debugging patterns

---

## What Next?

If shipping this SDK for production:

### 1. Async Ingestion Pipeline
Current implementation is synchronous HTTP. For production:
- Message queue (Kafka, SQS) for step/candidate ingestion
- Background workers to process and store
- Reduces latency impact on pipelines

### 2. Storage Backend Options
- **TimescaleDB** for time-series queries on traces
- **ClickHouse** for analytics across millions of traces
- **S3 + Parquet** for cold storage of detailed candidates

### 3. Sampling & Rate Limiting
- Sample traces (e.g., 10% of production traffic)
- Per-pipeline rate limits
- Cost controls for storage

### 4. UI Dashboard
- Trace explorer with filtering
- Step-by-step visualization
- Candidate flow diagrams
- Metrics dashboards

### 5. Alerting
- Alert on unusual filter patterns
- Anomaly detection on step metrics
- Integration with PagerDuty/Slack

### 6. SDK Enhancements
- Automatic instrumentation for common frameworks
- OpenTelemetry compatibility
- Distributed trace correlation
- Span context propagation

### 7. Query Language
- Custom DSL for complex queries
- Natural language query interface using LLM
- Saved queries and scheduled reports
