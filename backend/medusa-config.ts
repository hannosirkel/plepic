import { defineConfig, loadEnv } from "@medusajs/framework/utils";
import {
  readBackendRuntimeConfig,
  redisConnectionOptions,
  redisConnectionUrl,
} from "./src/config/runtime";
import { stripePaymentModule } from "./src/config/payment";
import { notificationModule } from "./src/config/notification";

loadEnv(process.env.NODE_ENV || "development", process.cwd());

const runtime = readBackendRuntimeConfig(process.env);

const redisUrl = redisConnectionUrl(runtime.redis);
const redisOptions = redisConnectionOptions(runtime.redis);

/**
 * **Five Redis wirings, because they are five separate things.**
 *
 * The backend and `plepic-worker` run the same image against the same Redis and
 * are supposed to be two halves of one system. They were not: with no Redis
 * anywhere in this file, `defineConfig` installs `event-bus-local`,
 * `workflow-engine-inmemory` and the in-memory locking provider in **both**
 * processes, so the worker consumed a queue nothing published to. Nothing
 * failed visibly — the backend runs in Medusa's default `shared` worker mode
 * and therefore fires its own subscribers, so orders confirmed, and
 * `worker.yaml` declares no probe, so "healthy" meant "running".
 *
 * Each line below fixes exactly one thing and none of them substitutes for
 * another:
 *
 * 1. `projectConfig.redisUrl` + `redisOptions` — **sessions, and nothing else.**
 *    `@medusajs/framework`'s express loader reads exactly this pair to build the
 *    `connect-redis` session store, and `ConfigManager.normalizeProjectConfig`
 *    reads `redisUrl` alone to decide whether to log *"redisUrl not found. A
 *    fake redis instance will be used."* Setting it silences that line and
 *    changes no module: outside Medusa Cloud, `resolveModules` installs the
 *    in-memory four regardless of what `projectConfig` says.
 * 2. **Event bus.** Without it, an event emitted in one process is delivered
 *    only to that process's subscribers.
 * 3. **Workflow engine.** Its option shape is nested and differs from the event
 *    bus's — the loader destructures `options.redis` — and it is required
 *    *separately*: a Redis event bus with an in-memory workflow engine still
 *    leaves async steps, retries and timeouts in whichever process began them,
 *    to die with that pod.
 * 4. **Locking.** Once two processes run workflows, per-process mutual
 *    exclusion excludes nothing. This one is the `locking` module with a
 *    provider, not a `locking-redis` module — Medusa's provider loader
 *    registers the in-memory provider as `LockingDefaultProvider` first, and
 *    then promotes a declared provider over it when that provider is marked
 *    `is_default` **or** when it is the only one in the list. Both are true
 *    below, so the promotion does not depend on which rule fires; `is_default`
 *    is written anyway, because it is the half that survives a second provider
 *    being added.
 * 5. **Caching.** Since Medusa 2.24 the Auth Module keeps MFA challenges, MFA
 *    rate-limit counters and OAuth `state` in the Caching Module. Its built-in
 *    provider is a per-process map, so a second backend replica, or a restart
 *    between an OAuth redirect and its callback, loses them. Like locking, it
 *    is the `caching` module with a `caching-redis` provider; declaring any
 *    provider switches the in-memory one off, and `is_default` is written for
 *    the same reason. Its keys carry the provider's own `mc:` prefix, beside
 *    the event bus's and workflow engine's in the same Redis.
 *
 * **Do not read these five as a reachability check.** What is fail-closed here
 * is naming a Redis, in `readBackendRuntimeConfig`; nothing in this file dials
 * one, and the loaders below report success when they have not connected —
 * against a closed port `event-bus-redis` logs *"Connection to Redis …
 * established"*, `workflow-engine-redis` logs it twice, `locking-redis` logs an
 * error, `caching-redis` warns that it will "continue with lazy connection",
 * and none of them throws. Reachability is checked one step earlier
 * instead: `src/config/redis-preflight.ts` authenticates and sends a `PING`
 * before any of this is loaded, in all four of the image's roles, so a Redis
 * that cannot be reached refuses the workload rather than letting these loaders
 * announce a connection they do not have. It is also what keeps a wrong
 * password out of the pod log — `ioredis` puts it there, and `README.md` has
 * both measurements.
 *
 * The keys these declarations land on are Medusa's, not ours:
 * `REVERSED_MODULE_PACKAGE_NAMES` maps each package name back onto
 * `Modules.EVENT_BUS`, `Modules.WORKFLOW_ENGINE`, `Modules.LOCKING` and
 * `Modules.CACHING`, which is why they *replace* the defaults instead of being
 * added beside them.
 * `tests/redis-modules.test.ts` runs each loader against these exact objects
 * and reads the connection it built, so a Medusa upgrade that moves an option
 * turns that suite red rather than leaving a worker that shares no queue.
 *
 * The password is in `redisOptions`, never in the URL — see
 * `redisConnectionUrl`.
 */
const redisEventBusModule = {
  resolve: "@medusajs/medusa/event-bus-redis",
  options: { redisUrl, redisOptions },
} as const;

const redisWorkflowEngineModule = {
  resolve: "@medusajs/medusa/workflow-engine-redis",
  options: { redis: { redisUrl, redisOptions } },
} as const;

const redisLockingModule = {
  resolve: "@medusajs/medusa/locking",
  options: {
    providers: [
      {
        resolve: "@medusajs/medusa/locking-redis",
        id: "locking-redis",
        is_default: true,
        options: { redisUrl, redisOptions },
      },
    ],
  },
} as const;

const redisCachingModule = {
  resolve: "@medusajs/medusa/caching",
  options: {
    providers: [
      {
        resolve: "@medusajs/medusa/caching-redis",
        id: "caching-redis",
        is_default: true,
        options: { redisUrl, redisOptions },
      },
    ],
  },
} as const;

/**
 * The File module is deliberately **not** overridden.
 *
 * `defineConfig` already registers `@medusajs/medusa/file-local`, whose
 * `upload_dir` defaults to `<cwd>/static` — the same directory the framework's
 * express loader serves at `/static/*` and the same directory the catalogue
 * import writes into. Overriding it bought nothing and cost a great deal: the
 * override set `backend_url` to the relative `/static`, and the provider does
 * `new URL(backend_url)` on every upload and presigned download, so every Admin
 * upload raised `TypeError: Invalid URL`. The import never used the provider —
 * it writes with `fs` and computes its own relative URLs — so the override was
 * dead configuration that was also broken.
 *
 * The default `backend_url` is `http://localhost:9000/static`, which is only
 * ever seen by an Admin user's own browser. It is not a per-environment value
 * this image bakes in, and the storefront drops any absolute media URL rather
 * than forwarding it, so it cannot reach a shopper. `tests/media-provider.test.ts`
 * exercises the provider this config registers.
 */
// biome-ignore lint/style/noCommonJs: Medusa loads this file as CommonJS and reads `module.exports`.
module.exports = defineConfig({
  /**
   * Medusa 2.23 loads `@medusajs/cloud` by default: admin widgets and a
   * settings page that fetch announcements from Medusa Cloud. This shop is not
   * hosted there and keeps Medusa's telemetry off, so the plugin is not loaded.
   * `disabled` is the switch `defineConfig`'s `resolvePlugins` reads to drop it;
   * `@medusajs/draft-order` stays, since `defineConfig` keeps its other defaults.
   */
  plugins: [{ resolve: "@medusajs/cloud", options: { disabled: true } }],
  projectConfig: {
    databaseUrl: runtime.databaseUrl,
    /**
     * **The line that makes `medusa db:migrate` and the API agree.**
     *
     * Without it the two paths chose `ssl` independently: the runtime's
     * `pgConnectionLoader` spread an `undefined` and fell through to `false`,
     * while the migration path's `loadDatabaseConfig` substituted
     * `getDefaultDriverOptions(clientUrl)` — which treats a URL matching
     * neither `localhost`, `127.0.0.1`, `ssl_mode=disable|false` nor
     * `sslmode=disable` as remote and returns
     * `{ connection: { ssl: { rejectUnauthorized: false } } }`. A Kubernetes
     * Service name is always remote by that rule, so the migrator sent an
     * SSLRequest to a server running `ssl = off` and was answered `'N'`. The
     * ten-second timer then reported a timeout that names an incorrect URL or
     * an SSL problem as its two candidate causes, without saying which, and
     * without the server's actual refusal.
     *
     * A URL parameter is not the alternative it looks like — though not because
     * nothing reaches the migrator. `?sslmode=disable` survives and does work;
     * the underscored `?ssl_mode=` spellings are stripped before either path
     * reads them. What no URL can express is `verify-full`: the heuristic
     * returns one of two objects, and verification is not one of them. This
     * setting is read directly by both paths and can say all three.
     * `resolveDatabaseDriverOptions` carries the measured table, and
     * `tests/database-ssl.test.ts` runs Medusa's own resolver against exactly
     * this object — and against those URL spellings — to keep it true.
     */
    databaseDriverOptions: runtime.databaseDriverOptions,
    http: runtime.http,
    redisUrl,
    redisOptions,
  },
  modules: [
    stripePaymentModule(runtime.stripe),
    notificationModule(runtime.smtp),
    redisEventBusModule,
    redisWorkflowEngineModule,
    redisLockingModule,
    redisCachingModule,
    /**
     * **Both entries are required.** `defineConfig` supplies
     * `@medusajs/medusa/fulfillment-manual` by default only while no
     * fulfillment module is declared; declaring one to add Omniva is what
     * makes listing the manual provider explicit rather than assumed. Without
     * it the three `Standard delivery` options `configureCommerce` creates
     * cannot be created and the predeploy Job dies on every environment — see
     * `src/commerce/configuration.ts`, which addresses both providers by the
     * ids declared in `src/commerce/shipping-model.ts`.
     */
    {
      resolve: "@medusajs/medusa/fulfillment",
      options: {
        providers: [
          { resolve: "@medusajs/medusa/fulfillment-manual", id: "manual" },
          { resolve: "./src/modules/omniva", id: "omniva" },
        ],
      },
    },
  ],
});
