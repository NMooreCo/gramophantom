import { existsSync } from "node:fs";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Two projects, split by file.
//
//   node     tests/rights/**, and every tests/catalog/** file that needs no D1 or R2:
//            pure tests (policy, validator, d1-mapping, queue, provenance, generators)
//            and the script tests under tests/catalog/cli.
//   workerd  tests/worker/**, plus the tests/catalog/** files listed in WORKERD_CATALOG_TESTS
//            below. These run inside workerd with real local D1 and R2 (no network).
//
// Naming rule: the property tests keep their P<N>-<slug>.property.test.ts names, so the
// project cannot be told from the file name. A catalog test that needs D1 or R2 must be
// added to WORKERD_CATALOG_TESTS; anything not listed runs in node. Test files here never
// touch the network.
const WORKERD_CATALOG_TESTS = [
  "tests/catalog/importer.test.ts",
  "tests/catalog/fixture-verdicts.test.ts",
  "tests/catalog/publisher.test.ts",
  "tests/catalog/publisher-optional.test.ts",
  "tests/catalog/unlock.test.ts",
  "tests/catalog/P6-sha256-matches-bytes.property.test.ts",
  "tests/catalog/P12-refused-identical.property.test.ts",
  "tests/catalog/P15-published-stem-names-model.property.test.ts",
  "tests/catalog/P18-import-twice-equals-once.property.test.ts",
  "tests/catalog/P19-unlock-twice-equals-once.property.test.ts",
  "tests/catalog/P25-stored-facts-round-trip.property.test.ts",
];

// Files under tests/worker/ that run in node, because they import cloudflare.config.ts (which needs
// the `cf/config` package) or read files as text. Everything else under tests/worker/ runs in workerd.
const NODE_WORKER_TESTS = ["tests/worker/config.test.ts"];

// The D1 schema arrives in task 5.1. Until `migrations/` exists there is nothing to apply.
const migrationsDir = "migrations";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          environment: "node",
          include: ["tests/rights/**/*.test.ts", "tests/catalog/**/*.test.ts", "tests/app/**/*.test.ts", "tests/app/**/*.test.tsx", ...NODE_WORKER_TESTS],
          exclude: WORKERD_CATALOG_TESTS,
        },
      },
      {
        plugins: [
          cloudflareTest(async () => {
            const migrations = existsSync(migrationsDir) ? await readD1Migrations(migrationsDir) : [];
            return {
              config: true,
              miniflare: {
                // Test-only binding; tests/worker/apply-migrations.ts applies it.
                bindings: { TEST_MIGRATIONS: migrations },
              },
            };
          }),
        ],
        test: {
          name: "workerd",
          include: ["tests/worker/**/*.test.ts", ...WORKERD_CATALOG_TESTS],
          exclude: NODE_WORKER_TESTS,
          setupFiles: ["./tests/worker/apply-migrations.ts"],
        },
      },
    ],
  },
});
