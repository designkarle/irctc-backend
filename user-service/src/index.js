require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { config } = require('./config'); // validates env first — exits on bad config
const logger = require('./config/logger');

const authRoutes = require('./routes/auth.route');
const userRoutes = require('./routes/user.route');

const { corsMiddleware } = require('./middlewares/cors.middleware');
const errorHandler = require('./middlewares/error.middleware');
const { reqLogger } = require('./middlewares/req.middleware');
const { disconnectProducer } = require('./config/kafka');
const { installGracefulShutdown, closeHttpServer, readinessDrainStep } = require('../../shared/utils/gracefulShutdown');
const { registerHealthRoutes } = require('../../shared/utils/health');
const { requestContextMiddleware } = require('../../shared/utils/requestContext');
const prisma = require('./config/prisma');
const { RedisClient } = require('./config/redis');

const app = express();

let shuttingDown = false;

// FIRST: every log line after this point carries the request's correlation id.
app.use(requestContextMiddleware);
app.use(corsMiddleware);
app.use(helmet({
     crossOriginOpenerPolicy: false,
     crossOriginEmbedderPolicy: false,
}));
app.use(reqLogger);
app.use(express.json());
app.use(cookieParser());

// /readyz: Postgres (users) and Redis (OTP sessions + refresh-token JTIs have no
// DB fallback, so login/signup genuinely can't work without it).
registerHealthRoutes({
     app,
     service: config.SERVICE_NAME,
     isShuttingDown: () => shuttingDown,
     checks: {
          postgres: () => prisma.$queryRaw`SELECT 1`,
          redis: () => RedisClient.getInstance().ping(),
     },
});

app.use("/auth", authRoutes);
app.use("/user", userRoutes);

app.get("/", (req, res) => {
     res.send("Hello from index.js of user-service");
})

app.use(errorHandler)

const startServer = async () => {
     try {
          const server = app.listen(config.PORT, () => {
               logger.info(`${config.SERVICE_NAME} is running on port ${config.PORT}`);
          })
          // B7: ordered teardown instead of nesting everything inside server.close.
          installGracefulShutdown({
               logger,
               steps: [
                    readinessDrainStep(() => { shuttingDown = true; }, config.SHUTDOWN_DRAIN_DELAY_MS),
                    { name: 'http server', fn: () => closeHttpServer(server, logger) },
                    { name: 'kafka producer', fn: () => disconnectProducer() },
                    { name: 'prisma', fn: () => prisma.$disconnect() },
                    { name: 'redis', fn: () => RedisClient.closeConnection() },
               ],
          });
     } catch (error) {
          logger.error("Failed to Start Server", { err: error });
          process.exit(1);
     }
}
startServer();
