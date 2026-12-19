// Safe defaults for isolated unit tests. dotenv/config is loaded before this file,
// so real .env values take precedence when present.
process.env.NODE_ENV ??= "test";
process.env.DATABASE_URL ??= "postgresql://finpilot_app:test-only@127.0.0.1:5432/finpilot_test";
process.env.JWT_SECRET ??= "finpilot-unit-test-secret-at-least-32-characters-long";
process.env.FRONTEND_URL ??= "http://localhost:3000";
