'use strict';
const { loadConfig } = require('./config');
const { openDb } = require('./db');
const { createMailer } = require('./email');
const { createApp } = require('./app');

async function main() {
  const config = loadConfig();
  const db = await openDb(config);
  const mailer = createMailer(config, db);
  const app = createApp(config, db, mailer);
  app.listen(config.port, () => {
    console.log(`${config.brand} is running at http://localhost:${config.port}`);
    console.log(`Order dashboard: http://localhost:${config.port}/admin`);
    if (!config.smtp.host) console.log(`SMTP is not set up, so emails are saved to ${config.outboxDir}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
