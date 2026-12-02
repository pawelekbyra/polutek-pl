const hasRemoteTarget = Boolean(process.env.E2E_BASE_URL);
const requiredForLocalServer = [
  'BETTER_AUTH_SECRET',
  'DATABASE_URL',
];

const missing = hasRemoteTarget
  ? []
  : requiredForLocalServer.filter((name) => !process.env[name]);

if (missing.length > 0) {
  console.error('E2E smoke requires either E2E_BASE_URL for a deployed/staging app or local runtime env.');
  console.error(`Missing local env: ${missing.join(', ')}`);
  console.error('Set the variables from .env.example (local run), or run with E2E_BASE_URL=https://your-test-url.example (e.g. the app on the serwerek server).');
  process.exit(1);
}
