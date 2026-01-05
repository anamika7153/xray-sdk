/**
 * X-Ray SDK
 *
 * A lightweight SDK for debugging non-deterministic, multi-step algorithmic systems.
 * Captures decision context at each step: inputs, candidates, filters applied,
 * outcomes, and reasoning.
 *
 * @packageDocumentation
 */

// Main client
export { XRay } from './client.js';

// Trace class
export { Trace } from './trace.js';

// Types
export type {
  // Configuration
  XRayConfig,
  ResolvedXRayConfig,

  // Trace
  TraceInput,
  TraceStatus,
  TraceData,

  // Steps
  StepType,
  StepConfig,
  StepContext,
  StepData,

  // Filter
  FilterStepConfig,
  FilterResult,
  CaptureMode,

  // Candidates
  CandidateStatus,
  CandidateRecord,
  CandidateData,

  // API Responses
  PaginatedResponse,
  DebugView,
} from './types.js';

// Errors
export { XRayError } from './types.js';
