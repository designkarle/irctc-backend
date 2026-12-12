// Your settings first (.env), then whatever `npm run seed` generated (seed.env).
// dotenv never overwrites a variable that is already set, so .env wins.
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '.env'), quiet: true });
dotenv.config({ path: path.join(__dirname, 'seed.env'), quiet: true });
