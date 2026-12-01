import 'dotenv/config';
import { closeDatabase, initializeDatabase } from './db.ts';
import { createApp } from './app.ts';
import { flushViews } from './engagement.ts';
import { flushAnalytics } from './analytics.ts';
import { startEditorialSchedule } from './editorialSchedule.ts';
const production = process.env.NODE_ENV === 'production';

await initializeDatabase();
const app = createApp({ production });

const port = Number(production
  ? process.env.PORT || 3000
  : process.env.API_PORT || process.env.PORT || 3001);
startEditorialSchedule();
const server = app.listen(port, () => console.log(`codecSTUDIO API listening on port ${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      flushViews(); flushAnalytics(); // Numbers counted but not yet written are saved before the database closes.
      closeDatabase();
      process.exit(0);
    });
  });
}
