// Starts the launcher the way Chrome does and asks the native host for its status.
import { spawn } from 'node:child_process';

const child = spawn(`"${process.argv[2]}"`, { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
const fail = (reason) => { console.error(reason); process.exit(1); };
const timer = setTimeout(() => fail('The native host did not answer within 30 seconds.'), 30_000);

let data = Buffer.alloc(0);
child.stdout.on('data', (chunk) => {
  data = Buffer.concat([data, chunk]);
  if (data.length < 4 || data.length < 4 + data.readUInt32LE(0)) return;
  clearTimeout(timer);
  try {
    const status = JSON.parse(data.subarray(4, 4 + data.readUInt32LE(0)).toString('utf8'));
    console.log(JSON.stringify(status));
    process.exitCode = status.type === 'status' ? 0 : 1;
  } catch {
    fail(`The launcher printed something that is not a frame: ${data.toString('latin1').slice(0, 200)}`);
  }
  child.stdin.end();
});
child.on('close', () => { if (data.length === 0) fail('The native host ended without an answer.'); });

const body = Buffer.from(JSON.stringify({ id: 'install-test', type: 'status' }));
const head = Buffer.alloc(4);
head.writeUInt32LE(body.length);
child.stdin.write(Buffer.concat([head, body]));
