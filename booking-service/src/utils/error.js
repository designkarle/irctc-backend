class AppError extends Error {
     constructor(message, statusCode, code) {
          super(message);
          // 'StaleStateError' instead of the generic 'Error' — shows up in logs
          // (config/logger.js serialises err.name) and in test assertions.
          this.name = this.constructor.name;
          this.statusCode = statusCode;
          this.code = code;
          Error.captureStackTrace(this, this.constructor);
     }
}

class BadRequestError extends AppError {
     constructor(message, code = 'BAD_REQUEST') {
          super(message, 400, code);
     }
}

class UnauthorizedError extends AppError {
     constructor(message, code = 'UNAUTHORIZED') {
          super(message, 401, code);
     }
}

class ForbiddenError extends AppError {
     constructor(message, code = 'FORBIDDEN') {
          super(message, 403, code);
     }
}

class NotFoundError extends AppError {
     constructor(message, code = 'NOT_FOUND') {
          super(message, 404, code);
     }
}

class ConflictError extends AppError {
     constructor(message, code = 'CONFLICT') {
          super(message, 409, code);
     }
}

class TooManyRequestsError extends AppError {
     constructor(message, code = 'TOO_MANY_REQUESTS') {
          super(message, 429, code);
     }
}

class InternalServerError extends AppError {
     constructor(message = 'Internal Server Error', code = 'SERVER_ERROR') {
          super(message, 500, code);
     }
}

class StaleStateError extends ConflictError {
     constructor(message = 'Booking state changed by another process', code = 'STALE_STATE') {
          super(message, code);
     }
}

module.exports = {
     AppError,
     BadRequestError,
     UnauthorizedError,
     ForbiddenError,
     NotFoundError,
     ConflictError,
     TooManyRequestsError,
     InternalServerError,
     StaleStateError,
};
