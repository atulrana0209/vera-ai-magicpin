'use strict';

require('dotenv').config();

/**
 * Central configuration loader.
 * All environment variables are resolved here exactly once.
 * Import this module everywhere you need configuration — never read
 * process.env directly in other modules.
 */

function optionalEnv(key, defaultValue) {
  return process.env[key] !== undefined ? process.env[key] : defaultValue;
}

function optionalInt(key, defaultValue) {
  const raw = process.env[key];
  if (raw === undefined || raw === '') {return defaultValue;}
  const parsed = parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`Environment variable ${key} must be an integer, got: "${raw}"`);
  }
  return parsed;
}

const config = {
  env: optionalEnv('NODE_ENV', 'development'),
  port: optionalInt('PORT', 3000),

  isProduction: optionalEnv('NODE_ENV', 'development') === 'production',
  isDevelopment: optionalEnv('NODE_ENV', 'development') === 'development',

  log: {
    level: optionalEnv('LOG_LEVEL', 'info'),
    dir: optionalEnv('LOG_DIR', 'logs'),
  },

  rateLimit: {
    windowMs: optionalInt('RATE_LIMIT_WINDOW_MS', 60_000),
    max: optionalInt('RATE_LIMIT_MAX', 900),
  },

  proxyHops: optionalInt('TRUST_PROXY_HOPS', 0),
  teardownToken: optionalEnv('TEARDOWN_TOKEN', ''),
  context: {
    maxSizeBytes: optionalInt('MAX_CONTEXT_SIZE_BYTES', 512_000),
  },

  bot: {
    teamName: optionalEnv('TEAM_NAME', 'Team Vera'),
    teamMembers: optionalEnv('TEAM_MEMBERS', 'Your Name')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean),
    model: optionalEnv('BOT_MODEL', 'vera-deterministic-engine-v2'),
    approach: optionalEnv(
      'BOT_APPROACH',
      'Trigger-specific composition with versioned contexts, recipient consent, simulated time and conversation memory.'
    ),
    contactEmail: optionalEnv('CONTACT_EMAIL', 'team@example.com'),
    version: optionalEnv('BOT_VERSION', '2.1.0'),
    submittedAt: optionalEnv('BOT_SUBMITTED_AT', new Date().toISOString()),
  },
};

module.exports = config;
