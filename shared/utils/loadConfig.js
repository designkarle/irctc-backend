/**
 * Fail fast, fail loud, fail at boot.
 *
 * Validates process.env against a schema ONCE, at startup. If anything is wrong
 * the service refuses to start and prints EVERY problem at once (not one per
 * restart), so the deployment fails at 4 PM with a clear message instead of the
 * first Tatkal user hitting ECONNREFUSED at 10 AM.
 *
 * The schema is built with Zod inside each service. This helper only calls
 * `schema.safeParse()`, so it has no npm dependencies of its own — shared/ has
 * no node_modules.
 *
 * Values are never printed: env vars hold secrets.
 */
function loadConfig(schema, serviceName, env = process.env) {
     const parsed = schema.safeParse(env);

     if (!parsed.success) {
          const problems = parsed.error.issues
               .map((issue) => {
                    const key = issue.path.join('.') || '(root)';
                    const missing = issue.path.length > 0 && env[issue.path[0]] === undefined;
                    return `  - ${key}: ${missing ? 'Required (not set)' : issue.message}`;
               })
               .join('\n');

          // The logger isn't built yet (it depends on this config), so console it is.
          // eslint-disable-next-line no-console
          console.error(`\n❌ Invalid configuration for ${serviceName}:\n${problems}\n`);
          process.exit(1);
     }

     return parsed.data;
}

/** "b1:9092, b2:9092" -> ['b1:9092', 'b2:9092'] */
const splitList = (value) =>
     String(value)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

module.exports = { loadConfig, splitList };
