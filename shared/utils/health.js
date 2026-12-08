/**
 * Health endpoints: two different questions, never mix them up.
 *
 *   /livez  — "Is the engine running?"  Process is alive. NO dependency checks.
 *             If this fails, the orchestrator RESTARTS the container. Checking the
 *             database here turns a 20-second DB blip into a restart storm.
 *
 *   /readyz — "Is the train ready for passengers?"  Can this instance serve
 *             traffic right now: required dependencies reachable AND not shutting
 *             down. If this fails, the load balancer stops routing here but does
 *             NOT restart it. When the dependency recovers, traffic flows back.
 *
 * Every check gets a timeout, because a health check that hangs is worse than one
 * that fails: the load balancer's probe times out and learns nothing.
 *
 * Node built-ins only: shared/ has no node_modules.
 */

function withTimeout(promise, ms, name) {
     let timer;
     const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${name} check timed out after ${ms}ms`)), ms);
     });
     return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function runChecks(checks, timeoutMs) {
     const results = {};
     await Promise.all(
          Object.entries(checks).map(async ([name, fn]) => {
               const t0 = Date.now();
               try {
                    const ok = await withTimeout(Promise.resolve().then(fn), timeoutMs, name);
                    results[name] = { ok: ok !== false, ms: Date.now() - t0 };
               } catch (err) {
                    results[name] = { ok: false, ms: Date.now() - t0, error: err.message };
               }
          })
     );
     return results;
}

/**
 * @param {object}  opts
 * @param {object}  opts.app            express app
 * @param {string}  opts.service        service name
 * @param {Record<string, () => any>} [opts.checks]
 *        REQUIRED dependencies: name -> fn (throw / return false = unhealthy).
 *        Any failure makes /readyz return 503.
 * @param {Record<string, () => any>} [opts.softChecks]
 *        Reported in the response but never fail readiness. For dependencies the
 *        service deliberately fails OPEN on (see FAILURE-MODES.md).
 * @param {() => boolean} [opts.isShuttingDown]
 * @param {number} [opts.timeoutMs]
 */
function registerHealthRoutes({
     app,
     service,
     checks = {},
     softChecks = {},
     isShuttingDown = () => false,
     timeoutMs = 2000,
}) {
     const startedAt = Date.now();

     app.get('/livez', (req, res) => {
          res.status(200).json({ status: 'alive', service, uptimeSec: Math.round((Date.now() - startedAt) / 1000) });
     });

     app.get('/readyz', async (req, res) => {
          // Graceful shutdown flips this first, so the load balancer drains us
          // BEFORE the HTTP server closes.
          if (isShuttingDown()) {
               return res.status(503).json({ status: 'shutting_down', service });
          }

          const [hard, soft] = await Promise.all([
               runChecks(checks, timeoutMs),
               runChecks(softChecks, timeoutMs),
          ]);

          const ready = Object.values(hard).every((r) => r.ok);
          const body = { status: ready ? 'ready' : 'not_ready', service, checks: hard };
          if (Object.keys(soft).length > 0) body.degradable = soft;

          res.status(ready ? 200 : 503).json(body);
     });

     // Backward compatibility for anything still calling /health (frontend, scripts).
     app.get('/health', (req, res) => res.redirect(307, '/readyz'));
}

module.exports = { registerHealthRoutes, withTimeout };
