/**
 * Search Controller - Cross-pipeline queries
 */

import type { FastifyInstance } from 'fastify';
import type { Database } from 'sql.js';
import { z } from 'zod';
import { stepQueries } from '../db/queries.js';

// Request schemas
const searchStepsSchema = z.object({
  type: z.enum(['llm', 'filter', 'transform', 'search', 'rank', 'select']).optional(),
  name: z.string().optional(),
  pipeline_name: z.string().optional(),
  // Metrics filter format: "field:op:value" e.g., "filtered_percentage:gte:90"
  metrics: z.string().optional(),
  limit: z.coerce.number().min(1).max(100).default(20),
  offset: z.coerce.number().min(0).default(0),
});

/**
 * Parse metrics filter string
 * Format: "field:op:value" or "field.subfield:op:value"
 * Example: "filtered_percentage:gte:90"
 */
function parseMetricsFilter(filter: string): { field: string; op: string; value: number } | null {
  const parts = filter.split(':');
  if (parts.length !== 3) return null;

  const [field, op, valueStr] = parts;
  const value = parseFloat(valueStr);

  if (isNaN(value)) return null;
  if (!['eq', 'gt', 'gte', 'lt', 'lte'].includes(op)) return null;

  return { field, op, value };
}

export function registerSearchController(app: FastifyInstance, db: Database) {
  /**
   * GET /search/steps - Search steps across all pipelines
   *
   * Query parameters:
   * - type: Filter by step type
   * - name: Filter by step name (partial match)
   * - pipeline_name: Filter by pipeline
   * - metrics: Filter by metrics (format: "field:op:value")
   * - limit: Max results (default 20)
   * - offset: Pagination offset (default 0)
   *
   * Example: GET /search/steps?type=filter&metrics=filtered_percentage:gte:90
   */
  app.get('/search/steps', async (request, reply) => {
    const query = searchStepsSchema.parse(request.query);

    let metricsFilter: { field: string; op: string; value: number } | undefined;
    if (query.metrics) {
      const parsed = parseMetricsFilter(query.metrics);
      if (!parsed) {
        return reply.status(400).send({
          error: 'Invalid metrics filter format. Use "field:op:value" (e.g., "filtered_percentage:gte:90")',
        });
      }
      metricsFilter = parsed;
    }

    const result = stepQueries.search(db, {
      type: query.type,
      name: query.name,
      pipeline_name: query.pipeline_name,
      metrics_filter: metricsFilter,
      limit: query.limit,
      offset: query.offset,
    });

    return reply.send({
      data: result.data.map((row) => ({
        step: {
          id: row.id,
          name: row.name,
          type: row.type,
          sequence: row.sequence,
          started_at: row.started_at,
          ended_at: row.ended_at,
          input_summary: JSON.parse(row.input_summary),
          output_summary: JSON.parse(row.output_summary),
          decision: row.decision ? JSON.parse(row.decision) : null,
          reasoning: row.reasoning,
          metrics: JSON.parse(row.metrics),
        },
        trace: {
          id: row.trace_id,
          pipeline_name: row.pipeline_name,
          status: row.trace_status,
        },
      })),
      total: result.total,
      limit: query.limit,
      offset: query.offset,
    });
  });
}
