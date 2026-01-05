/**
 * Trace Controller
 */

import type { FastifyInstance } from 'fastify';
import type { Database } from 'sql.js';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { traceQueries, stepQueries, getDebugView } from '../db/queries.js';

// Request schemas
const createTraceSchema = z.object({
  pipeline_name: z.string().min(1),
  input: z.record(z.unknown()),
  metadata: z.record(z.unknown()).optional(),
});

const updateTraceSchema = z.object({
  status: z.enum(['running', 'completed', 'failed']).optional(),
  output: z.record(z.unknown()).optional(),
  ended_at: z.string().optional(),
  metadata: z.record(z.unknown()).optional(),
});

const listTracesSchema = z.object({
  pipeline_name: z.string().optional(),
  status: z.enum(['running', 'completed', 'failed']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  limit: z.coerce.number().min(1).max(100).default(20),
  offset: z.coerce.number().min(0).default(0),
});

export function registerTraceController(app: FastifyInstance, db: Database) {
  /**
   * POST /traces - Create a new trace
   */
  app.post('/traces', async (request, reply) => {
    const body = createTraceSchema.parse(request.body);

    const id = `trc_${nanoid(12)}`;
    const startedAt = new Date().toISOString();

    traceQueries.create(
      db,
      id,
      body.pipeline_name,
      startedAt,
      JSON.stringify(body.input),
      body.metadata ? JSON.stringify(body.metadata) : null
    );

    const trace = traceQueries.getById(db, id);

    return reply.status(201).send({
      id: trace!.id,
      pipeline_name: trace!.pipeline_name,
      status: trace!.status,
      started_at: trace!.started_at,
      input: JSON.parse(trace!.input),
      metadata: trace!.metadata ? JSON.parse(trace!.metadata) : null,
    });
  });

  /**
   * GET /traces - List traces with filters
   */
  app.get('/traces', async (request, reply) => {
    const query = listTracesSchema.parse(request.query);

    const result = traceQueries.list(db, {
      pipeline_name: query.pipeline_name,
      status: query.status,
      from: query.from,
      to: query.to,
      limit: query.limit,
      offset: query.offset,
    });

    return reply.send({
      data: result.data.map(trace => ({
        id: trace.id,
        pipeline_name: trace.pipeline_name,
        status: trace.status,
        started_at: trace.started_at,
        ended_at: trace.ended_at,
        input: JSON.parse(trace.input),
        output: trace.output ? JSON.parse(trace.output) : null,
        metadata: trace.metadata ? JSON.parse(trace.metadata) : null,
      })),
      total: result.total,
      limit: query.limit,
      offset: query.offset,
    });
  });

  /**
   * GET /traces/:id - Get a single trace with steps
   */
  app.get('/traces/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    const trace = traceQueries.getById(db, id);
    if (!trace) {
      return reply.status(404).send({ error: 'Trace not found' });
    }

    const steps = stepQueries.getByTraceId(db, id);

    return reply.send({
      id: trace.id,
      pipeline_name: trace.pipeline_name,
      status: trace.status,
      started_at: trace.started_at,
      ended_at: trace.ended_at,
      input: JSON.parse(trace.input),
      output: trace.output ? JSON.parse(trace.output) : null,
      metadata: trace.metadata ? JSON.parse(trace.metadata) : null,
      steps: steps.map(step => ({
        id: step.id,
        name: step.name,
        type: step.type,
        sequence: step.sequence,
        started_at: step.started_at,
        ended_at: step.ended_at,
        input_summary: JSON.parse(step.input_summary),
        output_summary: JSON.parse(step.output_summary),
        decision: step.decision ? JSON.parse(step.decision) : null,
        reasoning: step.reasoning,
        metrics: JSON.parse(step.metrics),
      })),
    });
  });

  /**
   * PATCH /traces/:id - Update a trace
   */
  app.patch('/traces/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = updateTraceSchema.parse(request.body);

    const existing = traceQueries.getById(db, id);
    if (!existing) {
      return reply.status(404).send({ error: 'Trace not found' });
    }

    traceQueries.update(
      db,
      id,
      body.status || null,
      body.output ? JSON.stringify(body.output) : null,
      body.ended_at || null,
      body.metadata ? JSON.stringify(body.metadata) : null
    );

    const trace = traceQueries.getById(db, id);

    return reply.send({
      id: trace!.id,
      pipeline_name: trace!.pipeline_name,
      status: trace!.status,
      started_at: trace!.started_at,
      ended_at: trace!.ended_at,
      input: JSON.parse(trace!.input),
      output: trace!.output ? JSON.parse(trace!.output) : null,
      metadata: trace!.metadata ? JSON.parse(trace!.metadata) : null,
    });
  });

  /**
   * DELETE /traces/:id - Delete a trace
   */
  app.delete('/traces/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    const existing = traceQueries.getById(db, id);
    if (!existing) {
      return reply.status(404).send({ error: 'Trace not found' });
    }

    traceQueries.delete(db, id);

    return reply.status(204).send();
  });

  /**
   * GET /debug/:trace_id - Get full debugging view
   */
  app.get('/debug/:trace_id', async (request, reply) => {
    const { trace_id } = request.params as { trace_id: string };

    const debugView = getDebugView(db, trace_id);
    if (!debugView) {
      return reply.status(404).send({ error: 'Trace not found' });
    }

    return reply.send(debugView);
  });
}
