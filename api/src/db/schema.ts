/**
 * SQLite Database Schema and Connection using sql.js
 */

import initSqlJs, { Database } from 'sql.js';
import path from 'path';
import fs from 'fs';

let db: Database | null = null;
let dbPath: string = '';

/**
 * Initialize the database with schema
 */
export async function initDatabase(databasePath: string): Promise<Database> {
  dbPath = databasePath;

  // Initialize SQL.js
  const SQL = await initSqlJs();

  // Ensure directory exists
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // Try to load existing database or create new one
  try {
    if (fs.existsSync(dbPath)) {
      const buffer = fs.readFileSync(dbPath);
      db = new SQL.Database(buffer);
    } else {
      db = new SQL.Database();
    }
  } catch {
    db = new SQL.Database();
  }

  // Create tables
  db.run(`
    CREATE TABLE IF NOT EXISTS traces (
      id TEXT PRIMARY KEY,
      pipeline_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
      started_at TEXT NOT NULL,
      ended_at TEXT,
      input TEXT NOT NULL,
      output TEXT,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  db.run(`CREATE INDEX IF NOT EXISTS idx_traces_pipeline_name ON traces(pipeline_name)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_traces_status ON traces(status)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_traces_started_at ON traces(started_at)`);

  db.run(`
    CREATE TABLE IF NOT EXISTS steps (
      id TEXT PRIMARY KEY,
      trace_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('llm', 'filter', 'transform', 'search', 'rank', 'select')),
      sequence INTEGER NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT NOT NULL,
      input_summary TEXT NOT NULL,
      output_summary TEXT NOT NULL,
      decision TEXT,
      reasoning TEXT,
      metrics TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (trace_id) REFERENCES traces(id) ON DELETE CASCADE
    )
  `);

  db.run(`CREATE INDEX IF NOT EXISTS idx_steps_trace_id ON steps(trace_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_steps_type ON steps(type)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_steps_name ON steps(name)`);

  db.run(`
    CREATE TABLE IF NOT EXISTS candidates (
      id TEXT PRIMARY KEY,
      step_id TEXT NOT NULL,
      candidate_ref TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('included', 'excluded', 'selected')),
      score REAL,
      rejection_reason TEXT,
      data_snapshot TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (step_id) REFERENCES steps(id) ON DELETE CASCADE
    )
  `);

  db.run(`CREATE INDEX IF NOT EXISTS idx_candidates_step_id ON candidates(step_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_candidates_status ON candidates(status)`);

  // Save initial database
  saveDatabase();

  return db;
}

/**
 * Save database to file
 */
export function saveDatabase(): void {
  if (db && dbPath) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(dbPath, buffer);
  }
}

/**
 * Get database instance
 */
export function getDatabase(): Database {
  if (!db) {
    throw new Error('Database not initialized');
  }
  return db;
}

/**
 * Close database
 */
export function closeDatabase(): void {
  if (db) {
    saveDatabase();
    db.close();
    db = null;
  }
}

/**
 * Database types
 */
export interface TraceRow {
  id: string;
  pipeline_name: string;
  status: 'running' | 'completed' | 'failed';
  started_at: string;
  ended_at: string | null;
  input: string;
  output: string | null;
  metadata: string | null;
  created_at: string;
}

export interface StepRow {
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
  created_at: string;
}

export interface CandidateRow {
  id: string;
  step_id: string;
  candidate_ref: string;
  status: 'included' | 'excluded' | 'selected';
  score: number | null;
  rejection_reason: string | null;
  data_snapshot: string | null;
  created_at: string;
}
