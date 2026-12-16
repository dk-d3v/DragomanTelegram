// Prints the extension id that Chrome derives from the key in a manifest.json.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { key } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const hash = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
console.log([...hash].map((digit) => String.fromCharCode(97 + parseInt(digit, 16))).join(''));
