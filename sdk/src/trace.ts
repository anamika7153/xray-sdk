/**
 * Trace class - represents a single pipeline execution
 */

import { nanoid } from 'nanoid';
import type {
  ResolvedXRayConfig,
  StepConfig,
  FilterStepConfig,
  StepContext,
  CandidateRecord,
  TraceStatus,
  FilterResult,
} from './types.js';

/**
 * Internal step context implementation
 */
class StepContextImpl implements StepContext {
  private _output: unknown = null;
  private _reasoning: string = '';
  private _metrics: Record<string, number> = {};
  private _candidates: CandidateRecord[] = [];

  setOutput(output: unknown): void {
    this._output = output;
  }

  setReasoning(reasoning: string): void {
    this._reasoning = reasoning;
  }

  setMetrics(metrics: Record<string, number>): void {
    this._metrics = { ...this._metrics, ...metrics };
  }

  addCandidate(
    ref: string,
    status: 'included' | 'excluded' | 'selected',
    reason?: string,
    score?: number,
    data?: Record<string, unknown>
  ): void {
    this._candidates.push({
      candidate_ref: ref,
      status,
      rejection_reason: status === 'excluded' ? reason : undefined,
      score,
      data_snapshot: data,
    });
  }

  // Getters for internal use
  get output(): unknown {
    return this._output;
  }
  get reasoning(): string {
    return this._reasoning;
  }
  get metrics(): Record<string, number> {
    return this._metrics;
  }
  get candidates(): CandidateRecord[] {
    return this._candidates;
  }
}

/**
 * Trace class - tracks a single pipeline execution
 */
export class Trace {
  readonly id: string;
  readonly pipeline: string;

  private _config: ResolvedXRayConfig;
  private _stepSequence: number = 0;
  private _ended: boolean = false;

  constructor(
    id: string,
    pipeline: string,
    config: ResolvedXRayConfig
  ) {
    this.id = id;
    this.pipeline = pipeline;
    this._config = config;
  }

  /**
   * Get the trace ID
   */
  getId(): string {
    return this.id;
  }

  /**
   * Execute a step and record its execution
   */
  async step<TInput, TOutput>(config: StepConfig<TInput, TOutput>): Promise<TOutput> {
    if (this._ended) {
      throw new Error('Cannot add steps to an ended trace');
    }

    const startedAt = new Date().toISOString();
    const sequence = ++this._stepSequence;
    const ctx = new StepContextImpl();

    // Execute the step
    let result: TOutput;
    let error: Error | null = null;

    try {
      result = await config.execute(ctx);
    } catch (e) {
      error = e as Error;
      throw e;
    } finally {
      const endedAt = new Date().toISOString();

      // Prepare step data
      const stepData = {
        name: config.name,
        type: config.type,
        sequence,
        started_at: startedAt,
        ended_at: endedAt,
        input_summary: this._summarize(config.input),
        output_summary: this._summarize(ctx.output),
        decision: error ? { error: error.message } : undefined,
        reasoning: ctx.reasoning || config.reasoning,
        metrics: ctx.metrics,
      };

      // Send step to API
      await this._sendStep(stepData, ctx.candidates);
    }

    return result!;
  }

  /**
   * Execute a filter step with automatic candidate tracking
   */
  async filterStep<T>(config: FilterStepConfig<T>): Promise<T[]> {
    if (this._ended) {
      throw new Error('Cannot add steps to an ended trace');
    }

    const startedAt = new Date().toISOString();
    const sequence = ++this._stepSequence;

    const included: T[] = [];
    const candidates: CandidateRecord[] = [];
    const rejectionReasons: Record<string, number> = {};

    // Process each item
    for (let i = 0; i < config.input.length; i++) {
      const item = config.input[i];
      const result = config.filter(item, i);
      const ref = config.getRef ? config.getRef(item) : `item_${i}`;

      if (result.exclude) {
        // Track rejection reason
        const reason = result.reason || 'unspecified';
        rejectionReasons[reason] = (rejectionReasons[reason] || 0) + 1;

        // Capture candidate based on mode
        if (this._shouldCapture(config.captureMode || 'summary', i, config.sampleSize || 100)) {
          candidates.push({
            candidate_ref: ref,
            status: 'excluded',
            rejection_reason: reason,
            score: result.score,
          });
        }
      } else {
        included.push(item);

        if (this._shouldCapture(config.captureMode || 'summary', i, config.sampleSize || 100)) {
          candidates.push({
            candidate_ref: ref,
            status: 'included',
            score: result.score,
          });
        }
      }
    }

    const endedAt = new Date().toISOString();

    // Calculate metrics
    const metrics = {
      input_count: config.input.length,
      output_count: included.length,
      filtered_count: config.input.length - included.length,
      filtered_percentage: Math.round(
        ((config.input.length - included.length) / config.input.length) * 100
      ),
    };

    // Prepare step data
    const stepData = {
      name: config.name,
      type: 'filter' as const,
      sequence,
      started_at: startedAt,
      ended_at: endedAt,
      input_summary: { count: config.input.length },
      output_summary: { count: included.length },
      decision: { rejection_reasons: rejectionReasons },
      reasoning: `Filtered ${metrics.filtered_count} items (${metrics.filtered_percentage}%)`,
      metrics,
    };

    // Send step to API
    await this._sendStep(stepData, candidates);

    return included;
  }

  /**
   * End the trace
   */
  async end(result: { output: unknown; status?: TraceStatus }): Promise<void> {
    if (this._ended) {
      throw new Error('Trace already ended');
    }

    this._ended = true;

    const body = {
      status: result.status || 'completed',
      output: result.output,
      ended_at: new Date().toISOString(),
    };

    await this._fetch(`/traces/${this.id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  /**
   * Summarize data for storage (limit size)
   */
  private _summarize(data: unknown): Record<string, unknown> {
    if (data === null || data === undefined) {
      return {};
    }

    if (Array.isArray(data)) {
      return {
        count: data.length,
        sample: data.slice(0, 3),
      };
    }

    if (typeof data === 'object') {
      return data as Record<string, unknown>;
    }

    return { value: data };
  }

  /**
   * Determine if a candidate should be captured based on mode
   */
  private _shouldCapture(mode: 'full' | 'summary' | 'sample', index: number, sampleSize: number): boolean {
    switch (mode) {
      case 'full':
        return true;
      case 'summary':
        return false;
      case 'sample':
        return index < sampleSize;
      default:
        return false;
    }
  }

  /**
   * Send step data to API
   */
  private async _sendStep(
    stepData: Record<string, unknown>,
    candidates: CandidateRecord[]
  ): Promise<void> {
    // Create step
    const stepResponse = await this._fetch(`/traces/${this.id}/steps`, {
      method: 'POST',
      body: JSON.stringify(stepData),
    });

    if (!stepResponse.ok) {
      return; // Error handled by _fetch
    }

    const step = await stepResponse.json() as { id: string };

    // Send candidates in batches
    if (candidates.length > 0) {
      const batchSize = this._config.batchSize;
      for (let i = 0; i < candidates.length; i += batchSize) {
        const batch = candidates.slice(i, i + batchSize);
        await this._fetch(`/steps/${step.id}/candidates`, {
          method: 'POST',
          body: JSON.stringify({ candidates: batch }),
        });
      }
    }
  }

  /**
   * Make HTTP request to API
   */
  private async _fetch(path: string, options: RequestInit): Promise<Response> {
    if (!this._config.enabled) {
      // Return a fake successful response when disabled
      return new Response(JSON.stringify({ id: nanoid() }), { status: 200 });
    }

    const url = `${this._config.endpoint}${path}`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this._config.timeout);

      const response = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...options.headers,
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`API error ${response.status}: ${errorText}`);
      }

      return response;
    } catch (error) {
      this._handleError(error as Error);
      // Return fake response to allow pipeline to continue
      return new Response(JSON.stringify({ id: nanoid() }), { status: 200 });
    }
  }

  /**
   * Handle errors based on configuration
   */
  private _handleError(error: Error): void {
    switch (this._config.onError) {
      case 'throw':
        throw error;
      case 'log':
        console.error('[XRay SDK Error]', error.message);
        break;
      case 'ignore':
        // Do nothing
        break;
    }
  }
}
