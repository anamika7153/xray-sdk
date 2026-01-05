/**
 * Database Query Helpers for sql.js
 */

import type { Database, SqlValue } from 'sql.js';
import { saveDatabase } from './schema.js';
import type { TraceRow, StepRow, CandidateRow } from './schema.js';

/**
 * Helper to convert sql.js result to object array
 */
function toObjects<T>(result: { columns: string[]; values: unknown[][] }): T[] {
  if (!result || !result.values) return [];
  return result.values.map(row => {
    const obj: Record<string, unknown> = {};
    result.columns.forEach((col, i) => {
      obj[col] = row[i];
    });
    return obj as T;
  });
}

/**
 * Helper to get first result as object
 */
function toObject<T>(result: { columns: string[]; values: unknown[][] }[]): T | undefined {
  if (!result || result.length === 0 || !result[0].values || result[0].values.length === 0) {
    return undefined;
  }
  const obj: Record<string, unknown> = {};
  result[0].columns.forEach((col, i) => {
    obj[col] = result[0].values[0][i];
  });
  return obj as T;
}

/**
 * Trace queries
 */
export const traceQueries = {
  create: (db: Database, id: string, pipeline_name: string, started_at: string, input: string, metadata: string | null) => {
    db.run(
      `INSERT INTO traces (id, pipeline_name, started_at, input, metadata) VALUES (?, ?, ?, ?, ?)`,
      [id, pipeline_name, started_at, input, metadata]
    );
    saveDatabase();
  },

  getById: (db: Database, id: string): TraceRow | undefined => {
    const result = db.exec(`SELECT * FROM traces WHERE id = ?`, [id]);
    return toObject<TraceRow>(result);
  },

  update: (db: Database, id: string, status: string | null, output: string | null, ended_at: string | null, metadata: string | null) => {
    db.run(
      `UPDATE traces SET
        status = COALESCE(?, status),
        output = COALESCE(?, output),
        ended_at = COALESCE(?, ended_at),
        metadata = COALESCE(?, metadata)
      WHERE id = ?`,
      [status, output, ended_at, metadata, id]
    );
    saveDatabase();
  },

  list: (db: Database, filters: {
    pipeline_name?: string;
    status?: string;
    from?: string;
    to?: string;
    limit: number;
    offset: number;
  }) => {
    const conditions: string[] = [];
    const params: SqlValue[] = [];

    if (filters.pipeline_name) {
      conditions.push('pipeline_name = ?');
      params.push(filters.pipeline_name);
    }
    if (filters.status) {
      conditions.push('status = ?');
      params.push(filters.status);
    }
    if (filters.from) {
      conditions.push('started_at >= ?');
      params.push(filters.from);
    }
    if (filters.to) {
      conditions.push('started_at <= ?');
      params.push(filters.to);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = db.exec(`SELECT COUNT(*) as total FROM traces ${whereClause}`, params);
    const total = countResult.length > 0 && countResult[0].values.length > 0
      ? (countResult[0].values[0][0] as number)
      : 0;

    const listResult = db.exec(
      `SELECT * FROM traces ${whereClause} ORDER BY started_at DESC LIMIT ? OFFSET ?`,
      [...params, filters.limit, filters.offset] as SqlValue[]
    );
    const data = listResult.length > 0 ? toObjects<TraceRow>(listResult[0]) : [];

    return { data, total };
  },

  delete: (db: Database, id: string) => {
    db.run(`DELETE FROM traces WHERE id = ?`, [id]);
    saveDatabase();
  },
};

/**
 * Step queries
 */
export const stepQueries = {
  create: (db: Database, params: {
    id: string;
    trace_id: string;
    name: string;
    type: string;
    sequence: number;
    started_at: string;
    ended_at: string;
    input_summary: string;
    output_summary: string;
    decision: string | null;
    reasoning: string | null;
    metrics: string;
  }) => {
    db.run(
      `INSERT INTO steps (id, trace_id, name, type, sequence, started_at, ended_at, input_summary, output_summary, decision, reasoning, metrics)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.id, params.trace_id, params.name, params.type, params.sequence,
        params.started_at, params.ended_at, params.input_summary, params.output_summary,
        params.decision, params.reasoning, params.metrics
      ]
    );
    saveDatabase();
  },

  getById: (db: Database, id: string): StepRow | undefined => {
    const result = db.exec(`SELECT * FROM steps WHERE id = ?`, [id]);
    return toObject<StepRow>(result);
  },

  getByTraceId: (db: Database, traceId: string): StepRow[] => {
    const result = db.exec(`SELECT * FROM steps WHERE trace_id = ? ORDER BY sequence ASC`, [traceId]);
    return result.length > 0 ? toObjects<StepRow>(result[0]) : [];
  },

  search: (db: Database, filters: {
    type?: string;
    name?: string;
    pipeline_name?: string;
    metrics_filter?: { field: string; op: string; value: number };
    limit: number;
    offset: number;
  }) => {
    const conditions: string[] = [];
    const params: SqlValue[] = [];

    if (filters.type) {
      conditions.push('s.type = ?');
      params.push(filters.type);
    }
    if (filters.name) {
      conditions.push('s.name LIKE ?');
      params.push(`%${filters.name}%`);
    }
    if (filters.pipeline_name) {
      conditions.push('t.pipeline_name = ?');
      params.push(filters.pipeline_name);
    }

    // Handle metrics filter (e.g., filtered_percentage >= 90)
    if (filters.metrics_filter) {
      const { field, op, value } = filters.metrics_filter;
      const operator = op === 'gte' ? '>=' : op === 'lte' ? '<=' : op === 'gt' ? '>' : op === 'lt' ? '<' : '=';
      conditions.push(`json_extract(s.metrics, '$.${field}') ${operator} ?`);
      params.push(value);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = db.exec(
      `SELECT COUNT(*) as total FROM steps s JOIN traces t ON s.trace_id = t.id ${whereClause}`,
      params
    );
    const total = countResult.length > 0 && countResult[0].values.length > 0
      ? (countResult[0].values[0][0] as number)
      : 0;

    const listResult = db.exec(
      `SELECT s.*, t.pipeline_name, t.status as trace_status
       FROM steps s JOIN traces t ON s.trace_id = t.id
       ${whereClause}
       ORDER BY s.started_at DESC
       LIMIT ? OFFSET ?`,
      [...params, filters.limit, filters.offset] as SqlValue[]
    );
    const data = listResult.length > 0 ? toObjects<StepRow & { pipeline_name: string; trace_status: string }>(listResult[0]) : [];

    return { data, total };
  },
};

/**
 * Candidate queries
 */
export const candidateQueries = {
  createMany: (db: Database, candidates: Array<{
    id: string;
    step_id: string;
    candidate_ref: string;
    status: string;
    score?: number;
    rejection_reason?: string;
    data_snapshot?: string;
  }>) => {
    for (const item of candidates) {
      db.run(
        `INSERT INTO candidates (id, step_id, candidate_ref, status, score, rejection_reason, data_snapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          item.id,
          item.step_id,
          item.candidate_ref,
          item.status,
          item.score ?? null,
          item.rejection_reason ?? null,
          item.data_snapshot ?? null
        ]
      );
    }
    saveDatabase();
    return candidates.length;
  },

  getByStepId: (db: Database, stepId: string): CandidateRow[] => {
    const result = db.exec(`SELECT * FROM candidates WHERE step_id = ? ORDER BY created_at ASC`, [stepId]);
    return result.length > 0 ? toObjects<CandidateRow>(result[0]) : [];
  },

  getByStepIdWithLimit: (db: Database, stepId: string, limit: number): CandidateRow[] => {
    const result = db.exec(
      `SELECT * FROM candidates WHERE step_id = ? ORDER BY created_at ASC LIMIT ?`,
      [stepId, limit]
    );
    return result.length > 0 ? toObjects<CandidateRow>(result[0]) : [];
  },
};

/**
 * Debug view query - get full trace with steps and key candidates
 */
export function getDebugView(db: Database, traceId: string) {
  const trace = traceQueries.getById(db, traceId);
  if (!trace) return null;

  const steps = stepQueries.getByTraceId(db, traceId);

  const stepsWithCandidates = steps.map(step => {
    // Get up to 50 candidates per step for debug view
    const candidates = candidateQueries.getByStepIdWithLimit(db, step.id, 50);
    return {
      step: {
        ...step,
        input_summary: JSON.parse(step.input_summary),
        output_summary: JSON.parse(step.output_summary),
        decision: step.decision ? JSON.parse(step.decision) : null,
        metrics: JSON.parse(step.metrics),
      },
      candidates: candidates.map(c => ({
        ...c,
        data_snapshot: c.data_snapshot ? JSON.parse(c.data_snapshot) : null,
      })),
    };
  });

  // Build timeline
  const timeline = steps.map(step => {
    const metrics = JSON.parse(step.metrics);
    const startTime = new Date(step.started_at).getTime();
    const endTime = new Date(step.ended_at).getTime();

    return {
      step: step.name,
      duration_ms: endTime - startTime,
      input_count: metrics.input_count,
      output_count: metrics.output_count,
    };
  });

  return {
    trace: {
      ...trace,
      input: JSON.parse(trace.input),
      output: trace.output ? JSON.parse(trace.output) : null,
      metadata: trace.metadata ? JSON.parse(trace.metadata) : null,
    },
    steps: stepsWithCandidates,
    timeline,
  };
}
