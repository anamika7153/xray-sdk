/**
 * X-Ray SDK Type Definitions
 *
 * Core types for the X-Ray debugging system that captures
 * decision reasoning in multi-step algorithmic pipelines.
 */

// ============================================
// Configuration Types
// ============================================

/**
 * Configuration for the X-Ray client
 */
export interface XRayConfig {
  /** API endpoint URL (e.g., 'http://localhost:3000/api/v1') */
  endpoint: string;

  /** Enable/disable X-Ray tracing. Default: true */
  enabled?: boolean;

  /** HTTP request timeout in milliseconds. Default: 5000 */
  timeout?: number;

  /** Error handling strategy. Default: 'log' */
  onError?: 'log' | 'throw' | 'ignore';

  /** Batch size for candidate uploads. Default: 100 */
  batchSize?: number;
}

/**
 * Internal resolved configuration with defaults applied
 */
export interface ResolvedXRayConfig {
  endpoint: string;
  enabled: boolean;
  timeout: number;
  onError: 'log' | 'throw' | 'ignore';
  batchSize: number;
}

// ============================================
// Trace Types
// ============================================

/**
 * Input for creating a new trace
 */
export interface TraceInput {
  /** Pipeline identifier (e.g., 'competitor_selection') */
  pipeline: string;

  /** Initial input data for the pipeline */
  input: Record<string, unknown>;

  /** Optional metadata (user_id, environment, etc.) */
  metadata?: Record<string, unknown>;
}

/**
 * Trace status values
 */
export type TraceStatus = 'running' | 'completed' | 'failed';

/**
 * Trace data as returned from API
 */
export interface TraceData {
  id: string;
  pipeline_name: string;
  status: TraceStatus;
  started_at: string;
  ended_at?: string;
  input: Record<string, unknown>;
  output?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

// ============================================
// Step Types
// ============================================

/**
 * Step type categories
 */
export type StepType = 'llm' | 'filter' | 'transform' | 'search' | 'rank' | 'select';

/**
 * Context object passed to step execute function
 */
export interface StepContext {
  /** Set the output summary for this step */
  setOutput(output: unknown): void;

  /** Set reasoning explanation for this step */
  setReasoning(reasoning: string): void;

  /** Set metrics for this step (input_count, output_count, etc.) */
  setMetrics(metrics: Record<string, number>): void;

  /** Add a candidate record */
  addCandidate(
    ref: string,
    status: 'included' | 'excluded' | 'selected',
    reason?: string,
    score?: number,
    data?: Record<string, unknown>
  ): void;
}

/**
 * Configuration for a generic step
 */
export interface StepConfig<TInput, TOutput> {
  /** Step name (e.g., 'generate_keywords') */
  name: string;

  /** Step type category */
  type: StepType;

  /** Input data for this step */
  input: TInput;

  /** Execution function that performs the step logic */
  execute: (ctx: StepContext) => Promise<TOutput>;

  /** Optional static reasoning (can be overridden via ctx.setReasoning) */
  reasoning?: string;
}

/**
 * Result of a filter function
 */
export interface FilterResult {
  /** Whether to exclude this item */
  exclude: boolean;

  /** Reason for exclusion (required if exclude is true) */
  reason?: string;

  /** Optional score for ranking */
  score?: number;
}

/**
 * Capture mode for filter steps
 */
export type CaptureMode = 'full' | 'summary' | 'sample';

/**
 * Configuration for a filter step
 */
export interface FilterStepConfig<T> {
  /** Step name */
  name: string;

  /** Input array to filter */
  input: T[];

  /** Filter function that evaluates each item */
  filter: (item: T, index: number) => FilterResult;

  /** How much detail to capture. Default: 'summary' */
  captureMode?: CaptureMode;

  /** Sample size for 'sample' mode. Default: 100 */
  sampleSize?: number;

  /** Function to extract reference ID from item */
  getRef?: (item: T) => string;
}

/**
 * Step data as stored/returned from API
 */
export interface StepData {
  id: string;
  trace_id: string;
  name: string;
  type: StepType;
  sequence: number;
  started_at: string;
  ended_at: string;
  input_summary: Record<string, unknown>;
  output_summary: Record<string, unknown>;
  decision?: Record<string, unknown>;
  reasoning?: string;
  metrics: Record<string, number>;
}

// ============================================
// Candidate Types
// ============================================

/**
 * Candidate status values
 */
export type CandidateStatus = 'included' | 'excluded' | 'selected';

/**
 * Candidate record to be sent to API
 */
export interface CandidateRecord {
  candidate_ref: string;
  status: CandidateStatus;
  score?: number;
  rejection_reason?: string;
  data_snapshot?: Record<string, unknown>;
}

/**
 * Candidate data as returned from API
 */
export interface CandidateData {
  id: string;
  step_id: string;
  candidate_ref: string;
  status: CandidateStatus;
  score?: number;
  rejection_reason?: string;
  data_snapshot?: Record<string, unknown>;
}

// ============================================
// API Response Types
// ============================================

/**
 * Paginated list response
 */
export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Debug view response
 */
export interface DebugView {
  trace: TraceData;
  steps: Array<{
    step: StepData;
    candidates: CandidateData[];
  }>;
  timeline: Array<{
    step: string;
    duration_ms: number;
    input_count?: number;
    output_count?: number;
  }>;
}

// ============================================
// Error Types
// ============================================

/**
 * X-Ray SDK error
 */
export class XRayError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode?: number
  ) {
    super(message);
    this.name = 'XRayError';
  }
}
