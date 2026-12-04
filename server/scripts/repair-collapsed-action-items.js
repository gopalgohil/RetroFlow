// One-off repair: retro cards that were assigned/exported to a sprint but are missing from the
// sprint backlog (an old export bug merged action items that shared the same text into one).
// Usage: node scripts/repair-collapsed-action-items.js <PROJECT_KEY> [--apply]
import 'dotenv/config';
import mongoose from 'mongoose';
import { repairCollapsedActionItems } from '../services/repairActionItems.service.js';

const [key, flag] = process.argv.slice(2);
if (!key) { console.error('Project key required'); process.exit(1); }

await mongoose.connect(process.env.MONGODB_URI);
console.log(`DB: ${mongoose.connection.host}/${mongoose.connection.name}`);
await repairCollapsedActionItems(key, { apply: flag === '--apply' });
await mongoose.disconnect();
