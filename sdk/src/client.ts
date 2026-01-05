/**
 * XRay Client - main entry point for the SDK
 */

import { nanoid } from 'nanoid';
import { Trace } from './trace.js';
import type {
  XRayConfig,
  ResolvedXRayConfig,
  TraceInput,
  XRayError,
} from './types.js';

/**
 * Default configuration values
 */
const DEFAULT_CONFIG: Omit<ResolvedXRayConfig, 'endpoint'> = {
  enabled: true,
  timeout: 5000,
  onError: 'log',
  batchSize: 100,
};

/**
 * XRay client for debugging non-deterministic pipelines
 *
 * @example
 * ```typescript
 * const xray = new XRay({
 *   endpoint: 'http://localhost:3000/api/v1',
 *   onError: 'log'
 * });
 *
 * const trace = await xray.startTrace({
 *   pipeline: 'competitor_selection',
 *   input: { productId: 'ABC123' }
 * });
 *
 * const result = await trace.step({
 *   name: 'filter_candidates',
 *   type: 'filter',
 *   input: candidates,
 *   execute: async (ctx) => {
 *     const filtered = candidates.filter(c => c.price < 100);
 *     ctx.setReasoning('Filtered by price threshold');
 *     return filtered;
 *   }
 * });
 *
 * await trace.end({ output: result, status: 'completed' });
 * ```
 */
export class XRay {
  private _config: ResolvedXRayConfig;

  constructor(config: XRayConfig) {
    // Validate endpoint
    if (!config.endpoint) {
      throw new Error('XRay: endpoint is required');
    }

    // Merge with defaults
    this._config = {
      ...DEFAULT_CONFIG,
      ...config,
      // Remove trailing slash from endpoint
      endpoint: config.endpoint.replace(/\/$/, ''),
    };
  }

  /**
   * Check if X-Ray tracing is enabled
   */
  isEnabled(): boolean {
    return this._config.enabled;
  }

  /**
   * Get current configuration (read-only)
   */
  getConfig(): Readonly<ResolvedXRayConfig> {
    return { ...this._config };
  }

  /**
   * Start a new trace for a pipeline execution
   *
   * @param input - Trace initialization parameters
   * @returns A new Trace instance
   */
  async startTrace(input: TraceInput): Promise<Trace> {
    // Generate local ID first (used even if API is down)
    const localId = `trc_${nanoid(12)}`;

    if (!this._config.enabled) {
      // Return a trace that works but doesn't send data
      return new Trace(localId, input.pipeline, this._config);
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this._config.timeout);

      const response = await fetch(`${this._config.endpoint}/traces`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          pipeline_name: input.pipeline,
          input: input.input,
          metadata: input.metadata,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`API error ${response.status}: ${errorText}`);
      }

      const data = await response.json() as { id: string };
      return new Trace(data.id, input.pipeline, this._config);
    } catch (error) {
      this._handleError(error as Error);
      // Return a trace anyway so pipeline can continue
      return new Trace(localId, input.pipeline, this._config);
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
