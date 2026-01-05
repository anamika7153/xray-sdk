/**
 * X-Ray API Server
 *
 * Fastify-based API for the X-Ray debugging system
 */

import Fastify from 'fastify';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

import { initDatabase, closeDatabase, getDatabase } from './db/schema.js';
import { registerTraceController } from './controllers/traces.js';
import { registerStepController } from './controllers/steps.js';
import { registerSearchController } from './controllers/search.js';

// Load environment variables
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// Configuration
const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  host: process.env.HOST || '0.0.0.0',
  dbPath: process.env.DATABASE_PATH || './data/xray.db',
  logLevel: process.env.LOG_LEVEL || 'info',
};

// Initialize Fastify
const app = Fastify({
  logger: {
    level: config.logLevel,
    transport: {
      target: 'pino-pretty',
      options: {
        translateTime: 'HH:MM:ss Z',
        ignore: 'pid,hostname',
      },
    },
  },
});

// Error handler
app.setErrorHandler((error, request, reply) => {
  // Zod validation errors
  if (error.name === 'ZodError') {
    return reply.status(400).send({
      error: 'Validation error',
      details: JSON.parse(error.message),
    });
  }

  // Log unexpected errors
  request.log.error(error);

  return reply.status(500).send({
    error: 'Internal server error',
    message: process.env.NODE_ENV === 'development' ? error.message : undefined,
  });
});

// Health check
app.get('/health', async () => {
  return { status: 'ok', timestamp: new Date().toISOString() };
});

// Graceful shutdown
const shutdown = async () => {
  app.log.info('Shutting down...');
  await app.close();
  closeDatabase();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Start server
const start = async () => {
  try {
    // Initialize database (async for sql.js)
    const db = await initDatabase(config.dbPath);

    // API version prefix
    app.register(async (api) => {
      // Register controllers
      registerTraceController(api, db);
      registerStepController(api, db);
      registerSearchController(api, db);
    }, { prefix: '/api/v1' });

    await app.listen({ port: config.port, host: config.host });
    app.log.info(`X-Ray API server running at http://${config.host}:${config.port}`);
    app.log.info(`Database: ${config.dbPath}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

start();

export { app, getDatabase };
