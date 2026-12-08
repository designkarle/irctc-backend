const logger = require('../config/logger');

// Load balancers probe these every few seconds; logging each at info would bury
// real traffic. They're still visible at LOG_LEVEL=debug.
const PROBE_PATHS = new Set(['/livez', '/readyz', '/health']);

const reqLogger = (req, res, next) => {
     const start = process.hrtime.bigint();
     const isProbe = PROBE_PATHS.has(req.path);

     res.on('finish', () => {
          const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
          // requestId passed explicitly: the 'finish' callback isn't guaranteed to
          // run inside the request's AsyncLocalStorage context.
          logger.log(isProbe ? 'debug' : 'info', `${req.method} ${req.originalUrl} ${res.statusCode}`, {
               requestId: req.requestId,
               method: req.method,
               path: req.originalUrl,
               status: res.statusCode,
               durationMs: Math.round(durationMs),
          });
     });

     next();
};

module.exports = {
     reqLogger,
};
