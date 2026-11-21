import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// Runs before each workerd test file. Applies every D1 migration to the local test database.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
