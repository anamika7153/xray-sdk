/**
 * Step Controller
 */

import type { FastifyInstance } from 'fastify';
import type { Database } from 'sql.js';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { stepQueries, candidateQueries, traceQueries } from '../db/queries.js';

// Request schemas
const createStepSchema = z.object({
  name: z.string().min(1),
  type: z.enum(['llm', 'filter', 'transform', 'search', 'rank', 'select']),
  sequence: z.number().int().min(1),
  started_at: z.string(),
  ended_at: z.string(),
  input_summary: z.record(z.unknown()),
  output_summary: z.record(z.unknown()),
  decision: z.record(z.unknown()).optional(),
  reasoning: z.string().optional(),
  metrics: z.record(z.number()),
});

const createCandidatesSchema = z.object({
  candidates: z.array(z.object({
    candidate_ref: z.string().min(1),
    status: z.enum(['included', 'excluded', 'selected']),
    score: z.number().optional(),
    rejection_reason: z.string().optional(),
    data_snapshot: z.record(z.unknown()).optional(),
  })),
});

export function registerStepController(app: FastifyInstance, db: Database) {
  /**
   * POST /traces/:id/steps - Add a step to a trace
   */
  app.post('/traces/:id/steps', async (request, reply) => {
    const { id: traceId } = request.params as { id: string };
    const body = createStepSchema.parse(request.body);

    // Verify trace exists
    const trace = traceQueries.getById(db, traceId);
    if (!trace) {
      return reply.status(404).send({ error: 'Trace not found' });
    }

    const stepId = `stp_${nanoid(12)}`;

    stepQueries.create(db, {
      id: stepId,
      trace_id: traceId,
      name: body.name,
      type: body.type,
      sequence: body.sequence,
      started_at: body.started_at,
      ended_at: body.ended_at,
      input_summary: JSON.stringify(body.input_summary),
      output_summary: JSON.stringify(body.output_summary),
      decision: body.decision ? JSON.stringify(body.decision) : null,
      reasoning: body.reasoning || null,
      metrics: JSON.stringify(body.metrics),
    });

    const step = stepQueries.getById(db, stepId);

    return reply.status(201).send({
      id: step!.id,
      trace_id: step!.trace_id,
      name: step!.name,
      type: step!.type,
      sequence: step!.sequence,
      started_at: step!.started_at,
      ended_at: step!.ended_at,
      input_summary: JSON.parse(step!.input_summary),
      output_summary: JSON.parse(step!.output_summary),
      decision: step!.decision ? JSON.parse(step!.decision) : null,
      reasoning: step!.reasoning,
      metrics: JSON.parse(step!.metrics),
    });
  });

  /**
   * GET /traces/:id/steps/:step_id - Get a specific step with candidates
   */
  app.get('/traces/:id/steps/:step_id', async (request, reply) => {
    const { step_id } = request.params as { id: string; step_id: string };

    const step = stepQueries.getById(db, step_id);
    if (!step) {
      return reply.status(404).send({ error: 'Step not found' });
    }

    const candidates = candidateQueries.getByStepId(db, step_id);

    return reply.send({
      id: step.id,
      trace_id: step.trace_id,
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
      candidates: candidates.map(c => ({
        id: c.id,
        candidate_ref: c.candidate_ref,
        status: c.status,
        score: c.score,
        rejection_reason: c.rejection_reason,
        data_snapshot: c.data_snapshot ? JSON.parse(c.data_snapshot) : null,
      })),
    });
  });

  /**
   * POST /steps/:id/candidates - Add candidates to a step (batch)
   */
  app.post('/steps/:id/candidates', async (request, reply) => {
    const { id: stepId } = request.params as { id: string };
    const body = createCandidatesSchema.parse(request.body);

    // Verify step exists
    const step = stepQueries.getById(db, stepId);
    if (!step) {
      return reply.status(404).send({ error: 'Step not found' });
    }

    // Prepare candidates with IDs
    const candidatesWithIds = body.candidates.map(c => ({
      id: `cnd_${nanoid(12)}`,
      step_id: stepId,
      candidate_ref: c.candidate_ref,
      status: c.status,
      score: c.score,
      rejection_reason: c.rejection_reason,
      data_snapshot: c.data_snapshot ? JSON.stringify(c.data_snapshot) : undefined,
    }));

    const created = candidateQueries.createMany(db, candidatesWithIds);

    return reply.status(201).send({ created });
  });
}
