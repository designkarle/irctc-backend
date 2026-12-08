/**
 * Correlation IDs ("request IDs") — the PNR number of a request.
 *
 * One id is created when a request enters the system (or adopted from the
 * client's `x-request-id`), and it follows that request everywhere:
 *
 *   HTTP in   → requestContextMiddleware puts it in AsyncLocalStorage
 *   logs      → every service's logger reads it via getRequestId()
 *   HTTP out  → attachToAxios() adds it to every outgoing call
 *   Kafka out → kafkaHeaders() adds it to message headers (stored on the outbox row)
 *   Kafka in  → withDLQ() restores it with runWithRequestId()
 *
 * AsyncLocalStorage is a "backpack" that travels with the request through every
 * `await`, so no function needs a requestId parameter.
 *
 * Node built-ins only: shared/ has no node_modules.
 */
const { AsyncLocalStorage } = require('node:async_hooks');
const crypto = require('node:crypto');

const storage = new AsyncLocalStorage();
const HEADER = 'x-request-id';

// Accept a client-supplied id only if it is short and boring. It ends up in
// every log line, so it must not be a vehicle for log injection or giant values.
const VALID_ID = /^[A-Za-z0-9._:-]{1,128}$/;

const getRequestId = () => storage.getStore()?.requestId;

/** Express middleware: adopt or create the id, expose it, run the request inside the context. */
function requestContextMiddleware(req, res, next) {
     const incoming = req.headers[HEADER];
     const requestId = typeof incoming === 'string' && VALID_ID.test(incoming) ? incoming : crypto.randomUUID();

     req.requestId = requestId;
     // Write it back onto the request headers too: the gateway proxy forwards
     // req.headers downstream, so this is how the id reaches the next service.
     req.headers[HEADER] = requestId;
     res.setHeader(HEADER, requestId);

     storage.run({ requestId }, next);
}

/** Run any function (e.g. a Kafka handler) inside a context. Creates an id if none is given. */
const runWithRequestId = (requestId, fn) =>
     storage.run({ requestId: requestId || crypto.randomUUID() }, fn);

/** axios: attach the current id to every outgoing call made with this instance. */
function attachToAxios(axiosInstance) {
     axiosInstance.interceptors.request.use((cfg) => {
          const id = getRequestId();
          if (id) cfg.headers[HEADER] = id;
          return cfg;
     });
     return axiosInstance;
}

/** Kafka: headers carrying the current id (empty object outside a request). */
const kafkaHeaders = (extra = {}) => {
     const id = getRequestId();
     return id ? { ...extra, [HEADER]: id } : extra;
};

/** Kafka: read the id back (headers arrive as Buffers). */
const requestIdFromKafka = (message) => message?.headers?.[HEADER]?.toString();

module.exports = {
     HEADER,
     getRequestId,
     requestContextMiddleware,
     runWithRequestId,
     attachToAxios,
     kafkaHeaders,
     requestIdFromKafka,
};
