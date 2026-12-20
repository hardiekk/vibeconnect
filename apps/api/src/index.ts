import { Pool } from 'pg';
import { createAppBundle } from './app.js';
import { loadConfig } from './config/env.js';
import { InMemoryRepository } from './db/memory-repository.js';
import { PostgresRepository } from './db/pg-repository.js';
import { logger } from './utils/logger.js';

const config = loadConfig();

let repo;
if (config.databaseUrl) {
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: 20,
    ssl: config.nodeEnv === 'production' ? { rejectUnauthorized: true } : undefined,
  });
  repo = new PostgresRepository(pool);
  logger.info('Connected PostgreSQL repository');
} else {
  // Non-persistent fallback only for unconfigured boot so setup/health screen renders cleanly
  repo = new InMemoryRepository();
  logger.warn(
    'DATABASE_URL not configured. Booting with ephemeral in-memory store for setup inspection only.'
  );
}

const { httpServer } = createAppBundle({ config, repo });

httpServer.listen(config.port, () => {
  logger.info(`${config.appName} API listening`, {
    port: config.port,
    readiness: config.readiness,
  });
});

