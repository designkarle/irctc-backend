// middlewares/error.middleware.js
//
// Rules (same in every service):
//   1. ALWAYS log unexpected errors with full detail — server-side only. The old
//      version skipped this in production, the one place we can't attach a debugger.
//   2. NEVER return stack traces or internals to the client.
//   3. NEVER log req.body — it can contain passwords, OTPs and tokens.
//   4. Give the client the requestId so support can find the exact request.
const { AppError } = require('../utils/error');
const logger = require('../config/logger');

module.exports = (err, req, res, next) => {
     if (res.headersSent) return next(err);

     const requestId = req.requestId;

     if (err instanceof AppError) {
          // Expected errors. 4xx = the caller's fault → warn, no stack needed.
          // 5xx AppErrors (e.g. a dependency is down) still need a human → error.
          const meta = { code: err.code, status: err.statusCode, path: req.path, method: req.method };
          if (err.statusCode >= 500) logger.error('Request failed', { ...meta, err });
          else logger.warn('Request rejected', meta);

          if (err.retryAfter) res.setHeader('Retry-After', err.retryAfter);
          return res.status(err.statusCode).json({
               success: false,
               error: err.code,
               message: err.message,
               requestId,
          });
     }

     // Malformed JSON / oversized body from express.json(): the client's fault, so
     // a 400 — not a 500 that pages someone at 2 AM.
     if (err.type === 'entity.parse.failed' || (err.status >= 400 && err.status < 500 && err.expose)) {
          logger.warn('Request rejected by body parser', { type: err.type, status: err.status, path: req.path, method: req.method });
          return res.status(err.status || 400).json({
               success: false,
               error: 'BAD_REQUEST',
               message: err.type === 'entity.parse.failed' ? 'Malformed JSON body' : err.message,
               requestId,
          });
     }

     // Unexpected: ALWAYS log full detail. Never log req.body.
     logger.error('Unhandled error', { err, path: req.path, method: req.method });

     return res.status(500).json({
          success: false,
          error: 'SERVER_ERROR',
          message: 'Internal Server Error',
          requestId, // the user can quote this to support
     });
};
