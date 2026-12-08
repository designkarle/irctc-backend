// Validate at the boundary: the FULL shape of every input, in one place, before
// it touches business logic. Wrong shape → 400 with a clear message. Never a 500,
// and never "whatever happens downstream".
const { BadRequestError } = require('../utils/error');

const validate = (schema, source = 'body') => (req, res, next) => {
     const result = schema.safeParse(req[source] ?? {});
     if (!result.success) {
          const details = result.error.issues
               .map((i) => `${i.path.join('.') || source}: ${i.message}`)
               .join('; ');
          return next(new BadRequestError(details, 'VALIDATION_ERROR'));
     }

     // Parsed + coerced + unknown keys stripped.
     if (source === 'query') {
          // Express 5 exposes req.query as a getter; shadow it on this request.
          Object.defineProperty(req, 'query', { value: result.data, writable: true, configurable: true, enumerable: true });
     } else {
          req[source] = result.data;
     }
     next();
};

module.exports = { validate };
