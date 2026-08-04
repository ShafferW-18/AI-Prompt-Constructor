import { runCli } from './application.js';

const controller = new AbortController();
let forcedExit: NodeJS.Timeout | undefined;
process.once('SIGINT', () => {
  controller.abort();
  forcedExit = setTimeout(() => process.exit(130), 1000);
});

let stdin: Promise<string> | undefined;
function readStdin(): Promise<string> {
  stdin ??= new Promise((resolve, reject) => {
    let text = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk: string) => { text += chunk; });
    process.stdin.on('end', () => resolve(text));
    process.stdin.on('error', reject);
  });
  return stdin;
}

void runCli(process.argv.slice(2), {
  stdin: readStdin,
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  signal: controller.signal,
}).then((code) => {
  if (forcedExit) clearTimeout(forcedExit);
  process.exitCode = controller.signal.aborted ? 130 : code;
});
