// k6 — search baseline: ramp 0 → 100 virtual users over a minute on the search
// endpoint. Records the numbers we'll compare against on AWS in Episode 11.
//
//   k6 run -e FROM=<code> -e TO=<code> -e DATE=<YYYY-MM-DD> e2e/load/search-baseline.js
//
// Hits search-service DIRECTLY (local only). Through the gateway, /search/trains is
// limited to 60 requests/minute per IP, and 100 VUs from one laptop send ~6000/min:
// we'd be measuring the rate limiter (correctly answering 429), not search.
// To measure the full path anyway: -e SEARCH_URL=http://localhost:4000/api/search
import http from 'k6/http';
import { check, sleep } from 'k6';

const SEARCH = __ENV.SEARCH_URL || 'http://localhost:4002';
const FROM = __ENV.FROM || 'NDLS';
const TO = __ENV.TO || 'BCT';
const DATE = __ENV.DATE || '';

export const options = {
     stages: [
          { duration: '1m', target: 100 },   // ramp up
          { duration: '30s', target: 100 },  // hold
          { duration: '10s', target: 0 },    // ramp down
     ],
     thresholds: {
          http_req_duration: ['p(95)<300'],  // the slowest 5% still under 300 ms
          http_req_failed: ['rate<0.01'],    // under 1% errors
     },
};

export default function () {
     const query = `from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(TO)}${DATE ? `&date=${DATE}` : ''}`;
     const res = http.get(`${SEARCH}/trains?${query}`);

     check(res, { 'status 200': (r) => r.status === 200 });

     sleep(1); // think time: a real user doesn't search continuously
}
