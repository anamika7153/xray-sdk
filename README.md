# X-Ray SDK & API

A debugging system for non-deterministic, multi-step algorithmic pipelines. X-Ray answers **"Why did the system make this decision?"** rather than just "What happened?"

## Live Demo

**Deployed API:** https://xray-api-9u8a.onrender.com

```bash
# Health check
curl https://xray-api-9u8a.onrender.com/health

# Create a trace
curl -X POST https://xray-api-9u8a.onrender.com/api/v1/traces \
  -H "Content-Type: application/json" \
  -d '{"pipeline_name": "test", "input": {"product": "laptop stand"}}'

# List traces
curl https://xray-api-9u8a.onrender.com/api/v1/traces
```

## Quick Start

### Prerequisites

- Node.js >= 18.0.0
- npm >= 9.0.0
- **OpenAI API Key** (required for the demo)

### Installation

```bash
# Clone the repository
git clone https://github.com/anamika7153/xray-sdk.git
cd xray-sdk

# Install dependencies
npm install

# Build all packages
npm run build

# Configure your OpenAI API key in .env
# Edit .env and set: OPENAI_API_KEY=sk-your-key-here
```

### Running the API Server

```bash
# Start the API server (default port 3000)
npm run dev:api
```

### Running the Demo

The demo uses **real OpenAI LLM calls** (gpt-4o-mini) for:
- Keyword generation from product titles
- Relevance scoring between products
- Best competitor selection

In a separate terminal:

```bash
# Run the competitor selection demo (requires OPENAI_API_KEY)
npm run dev:example
```

## Project Structure

```
xray/
├── sdk/                      # X-Ray SDK (npm package)
│   └── src/
│       ├── index.ts          # Public exports
│       ├── client.ts         # XRay client class
│       ├── trace.ts          # Trace class
│       └── types.ts          # Type definitions
│
├── api/                      # X-Ray API Server
│   └── src/
│       ├── index.ts          # Fastify server
│       ├── db/               # SQLite schema & queries
│       │   ├── schema.ts     # Database initialization
│       │   └── queries.ts    # Query functions
│       └── controllers/      # API controllers (MVC pattern)
│           ├── traces.ts     # Trace endpoints
│           ├── steps.ts      # Step endpoints
│           └── search.ts     # Search endpoints
│
├── example/                  # Demo pipeline
│   └── src/
│       ├── index.ts          # Pipeline orchestration
│       ├── data.ts           # Product catalog data
│       └── llm-service.ts    # OpenAI LLM integration
│
├── ARCHITECTURE.md           # Detailed architecture document
├── .env                      # Environment configuration
└── README.md
```

## Configuration

Copy `.env.example` to `.env` and configure:

```env
# API Server
PORT=3000
HOST=0.0.0.0
NODE_ENV=development

# Database
DATABASE_PATH=./data/xray.db

# SDK Configuration
XRAY_API_ENDPOINT=http://localhost:3000/api/v1
XRAY_ENABLED=true
XRAY_TIMEOUT=5000
XRAY_ON_ERROR=log

# OpenAI API (REQUIRED for demo)
OPENAI_API_KEY=sk-your-openai-api-key-here
```

## SDK Usage

### Basic Usage

```typescript
import { XRay } from '@xray/sdk';

const xray = new XRay({
  endpoint: 'http://localhost:3000/api/v1',
  onError: 'log'  // 'log' | 'throw' | 'ignore'
});

// Start a trace
const trace = await xray.startTrace({
  pipeline: 'my_pipeline',
  input: { userId: '123', query: 'laptop stand' },
  metadata: { environment: 'staging' }
});

// Record a step
const result = await trace.step({
  name: 'search_products',
  type: 'search',
  input: { query: 'laptop stand' },
  execute: async (ctx) => {
    const products = await searchAPI(query);
    ctx.setReasoning('Searched product catalog');
    ctx.setMetrics({ result_count: products.length });
    return products;
  }
});

// End the trace
await trace.end({ output: result, status: 'completed' });
```

### Filter Steps

```typescript
const filtered = await trace.filterStep({
  name: 'filter_by_price',
  input: candidates,
  filter: (item) => {
    if (item.price > 100) {
      return { exclude: true, reason: `Price ${item.price} > max 100` };
    }
    return { exclude: false };
  },
  captureMode: 'full',  // 'full' | 'summary' | 'sample'
  getRef: (item) => item.id
});
```

## API Endpoints

### Traces

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/traces` | Create a new trace |
| GET | `/api/v1/traces` | List traces with filters |
| GET | `/api/v1/traces/:id` | Get trace with steps |
| PATCH | `/api/v1/traces/:id` | Update trace |
| DELETE | `/api/v1/traces/:id` | Delete trace |

### Steps

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/traces/:id/steps` | Add step to trace |
| GET | `/api/v1/traces/:id/steps/:step_id` | Get step with candidates |
| POST | `/api/v1/steps/:id/candidates` | Add candidates (batch) |

### Search & Debug

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/search/steps` | Search steps across pipelines |
| GET | `/api/v1/debug/:trace_id` | Full debugging view |

### Example Queries

```bash
# List all traces for a pipeline
curl "http://localhost:3000/api/v1/traces?pipeline_name=competitor_selection"

# Get full debug view for a trace
curl "http://localhost:3000/api/v1/debug/trc_abc123"

# Find aggressive filters (>50% rejection)
curl "http://localhost:3000/api/v1/search/steps?type=filter&metrics=filtered_percentage:gte:50"

# Find all LLM steps
curl "http://localhost:3000/api/v1/search/steps?type=llm"
```

## Known Limitations

1. **SQLite for demo only** - Would use PostgreSQL or ClickHouse for production
2. **Synchronous ingestion** - Production would use async message queue
3. **No authentication** - Would add API keys and JWT for production
4. **No sampling** - Would add configurable trace sampling for high-traffic systems
5. **No UI** - API-only for this demo; would add React dashboard for production

## Future Improvements

1. **Async ingestion** via Kafka/SQS for lower latency impact
2. **OpenTelemetry compatibility** for distributed trace correlation
3. **Web dashboard** for trace exploration and visualization
4. **Alerting** on unusual patterns (e.g., filter rejecting >95%)
5. **Natural language queries** using LLM to query traces
6. **Automatic instrumentation** for common frameworks

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for detailed documentation including:

- Data model rationale
- API specification
- Debugging walkthrough
- Performance & scale considerations
- Developer experience guide

## License

MIT
