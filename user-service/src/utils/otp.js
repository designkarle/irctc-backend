const { TooManyRequestsError } = require("./error");
const {config} = require('../config');
const {redis} = require('../config/redis');
const { requireRedis } = require('./cache');
const otpGenerator = require('otp-generator');
const crypto = require('crypto');

// B4: OTP sessions, send-rate counters and verify-attempt counters live ONLY in
// Redis — there is no database fallback, so these operations genuinely cannot
// proceed without it. requireRedis turns a transport failure into an explicit
// 503 AUTH_STORE_UNAVAILABLE rather than an opaque 500, while leaving domain
// errors (rate limits) untouched.

const RATE_MAX = parseInt(config.OTP_RATE_MAX_PER_HOUR || '5', 10);
const ATTEMPT_MAX = parseInt(config.OTP_MAX_VERIFY_ATTEMPTS || '5', 10);
const OTP_TTL = parseInt(config.OTP_TTL || '300', 10);
const HMAC_SECRET = config.OTP_HMAC_SECRET

/**
 * Count one event in a FIXED window that starts at the first event.
 *
 * The old code ran `INCR key` then `EXPIRE key 3600` on every event. EXPIRE
 * doesn't extend the timer, it REPLACES it, so the counter only cleared after a
 * full window with ZERO events. "5 per hour" silently became "5 without an
 * hour-long break": one OTP every 50 minutes was blocked on the 6th request,
 * though no single hour ever held more than 2. (Reported by a viewer, thanks!)
 *
 * Two more bugs lived in the same pattern:
 *   - Race: the count was read with GET and incremented later, so parallel
 *     requests all saw the same count and all got through.
 *   - Stuck key: a crash between INCR and EXPIRE left a key with NO TTL,
 *     blocking that email forever.
 *
 * Fix: both commands run in one MULTI transaction (atomic):
 *   SET key 0 EX window NX → creates the key WITH its timer, only if it doesn't
 *                            exist yet. An existing key's timer is never touched.
 *   INCR key               → returns the new count; callers decide on THAT value,
 *                            so there is no read-then-write gap.
 * (Redis 7 offers `EXPIRE key ttl NX` for this; docker-compose runs Redis 6.2.)
 *
 * @returns {Promise<number>} the count INCLUDING this event
 */
async function countInWindow(key, windowSeconds){
     const results = await redis
          .multi()
          .set(key, 0, 'EX', windowSeconds, 'NX')
          .incr(key)
          .exec();

     // ioredis returns [[err, value], ...]. Never trust a half-applied result.
     for (const [err] of results) {
          if (err) throw err;
     }
     return results[1][1];
}

function hmacFor(email, otp){
     return crypto.createHmac('sha256', HMAC_SECRET).update(email + ":" + otp).digest('hex');
}
async function generateAndStoreOtp(meta){
     return requireRedis('OTP generation', async () => {
          // How many OTPs this email may request per hour. Counted FIRST and
          // atomically, so parallel requests can't all slip under the limit.
          // A rejected request is counted too, but it never extends the window.
          const rateKey = `otp:rate:${meta.email}`;
          const sentCount = await countInWindow(rateKey, 3600);
          if(sentCount > RATE_MAX){
               throw new TooManyRequestsError(
                    "Too many OTP requests. Try again later.",
                    "OTP_RATE_LIMIT"
               )
          }

          const otp = otpGenerator.generate(6, {
               upperCaseAlphabets: false,
               lowerCaseAlphabets: false,
               specialChars: false
          })

          const otpSessionId = crypto.randomUUID();
          const hashed = hmacFor(meta.email, otp);
          await redis.set(`otp:session:${otpSessionId}`, JSON.stringify({
               hashedOtp: hashed,
               meta
          }), 'EX', OTP_TTL);
          return {otp, otpSessionId};
     });
}

async function verifyOtp(otp, otpSessionId){
     return requireRedis('OTP verification', async () => {
          const rawData = await redis.get(`otp:session:${otpSessionId}`);
          if(!rawData) return null;

          const {hashedOtp: storedOtp, meta} = JSON.parse(rawData);
          const attemptsKey = `otp:attempts:${meta.email}`;
          // Reserve this attempt BEFORE comparing. With the old GET-then-check,
          // parallel guesses all read the same count and were all compared, so a
          // 6-digit OTP could be brute-forced far past the 5-attempt limit.
          const attemptsCount = await countInWindow(attemptsKey, OTP_TTL);
          if(attemptsCount > ATTEMPT_MAX){
               throw new TooManyRequestsError("Too many attempts to verify OTP");
          }
          const hashedOtp = hmacFor(meta.email, otp);

          // timingSafeEqual throws on a length mismatch, which a malformed stored
          // value or a tampered session would produce. Treat that as "not a match".
          let matches = false;
          try {
               matches = crypto.timingSafeEqual(
                    Buffer.from(hashedOtp, 'hex'),
                    Buffer.from(storedOtp, 'hex')
               );
          } catch {
               matches = false;
          }

          if(matches){
               await redis.del(`otp:session:${otpSessionId}`, attemptsKey);
               await redis.del(`otp:rate:${meta.email}`);
               return meta;
          }else{
               // This attempt was already counted above.
               return null;
          }
     });
}

module.exports = {generateAndStoreOtp, verifyOtp};