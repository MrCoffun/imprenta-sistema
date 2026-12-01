const fs = require('fs');
const path = require('path');

const envPath = path.join(__dirname, '..', '.env');
const pass = (process.argv[2] || '').replace(/\s+/g, '');

if (!pass) {
    console.error('Uso: node scripts/set-smtp-pass.js "xxxx xxxx xxxx xxxx"');
    process.exit(1);
}

let text = fs.readFileSync(envPath, 'utf8');
const email = 'nicole.hernandez@sanna.pe';
const updates = {
    MAIL_ENABLED: 'true',
    MAIL_FROM: email,
    MAIL_TO: email,
    SMTP_USER: email,
    SMTP_HOST: 'smtp.office365.com',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_PASS: pass
};

for (const [key, value] of Object.entries(updates)) {
    const re = new RegExp(`^${key}=.*$`, 'm');
    if (re.test(text)) {
        text = text.replace(re, `${key}=${value}`);
    } else {
        text = `${text.trimEnd()}\n${key}=${value}\n`;
    }
}

fs.writeFileSync(envPath, text);
console.log('SMTP_PASS guardada (sin espacios), len=', pass.length);
