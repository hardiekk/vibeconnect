import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const envPath = path.join(rootDir, '.env');

if (!fs.existsSync(envPath)) {
  console.log('[check-env] No root .env file found. Copy .env.example to .env to configure services.');
  process.exit(0);
}

const raw = fs.readFileSync(envPath, 'utf8');
const env = {};
for (const line of raw.split('\n')) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const idx = trimmed.indexOf('=');
  if (idx > 0) {
    env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
}

const checks = [
  ['DATABASE_URL', 'PostgreSQL connection string'],
  ['SUPABASE_URL', 'Supabase project URL'],
  ['SUPABASE_ANON_KEY', 'Supabase anon key'],
  ['LIVEKIT_URL', 'LiveKit Cloud WebSocket URL'],
  ['LIVEKIT_API_KEY', 'LiveKit API key'],
  ['LIVEKIT_API_SECRET', 'LiveKit API secret'],
  ['RAZORPAY_KEY_ID', 'Razorpay test key ID'],
  ['RAZORPAY_KEY_SECRET', 'Razorpay test key secret'],
];

for (const [key, label] of checks) {
  const status = env[key] ? 'configured' : 'missing';
  console.log(`[check-env] ${key} (${label}): ${status}`);
}

