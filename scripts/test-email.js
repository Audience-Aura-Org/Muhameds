'use strict';
// Sends one test message using the settings in .env, to confirm order emails will arrive.
const nodemailer = require('nodemailer');
const { loadConfig } = require('../src/config');

async function main() {
  const config = loadConfig();
  if (!config.smtp.host) {
    console.error('SMTP_HOST is not set, so emails are only saved to data/outbox. Add your mail settings to .env first.');
    process.exit(1);
  }
  const transport = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
  const info = await transport.sendMail({
    from: config.mailFrom,
    to: config.adminNotifyEmail,
    subject: `${config.brand} test email`,
    text: 'Your store can send email. New orders will be sent to this address.',
  });
  console.log(`Test email accepted for ${config.adminNotifyEmail} (${info.response}). Check that inbox and its spam folder.`);
}

main().catch((err) => {
  console.error(`Could not send the test email: ${err.message}`);
  process.exit(1);
});
