// Stryker counts a change that makes the tests run too long as noticed. But its copy of the code runs about
// ten times slower than the real one, so a change nobody noticed can run out of time too. This tries each
// of those again on the plain code, where only a change that never ends takes long.
//   node scripts/retry-timeouts.mjs <report.json> <project folder> <jobs>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const [report, project, jobs] = process.argv.slice(2), { files } = JSON.parse(fs.readFileSync(report, 'utf8'));
const command = JSON.parse(fs.readFileSync(path.join(project, 'stryker.config.json'), 'utf8')).commandRunner.command;
const queue = Object.entries(files).flatMap(([file, { source, mutants }]) => mutants.filter(m => m.status === 'Timeout').map(m => ({ file, source, m })));
const count = { noticed: 0, endless: 0, missed: 0 };

function change(source, { start, end }, text) {
  const lines = source.split('\n'), at = ({ line, column }) => lines.slice(0, line - 1).reduce((sum, l) => sum + l.length + 1, 0) + column - 1;
  return source.slice(0, at(start)) + text + source.slice(at(end));
}
const run = cwd => new Promise(done => {
  const child = spawn('bash', ['-c', command], { cwd, stdio: 'ignore', detached: true });
  const timer = setTimeout(() => { process.kill(-child.pid, 'SIGKILL'); done('endless'); }, 20000);
  child.on('exit', code => { clearTimeout(timer); done(code === null ? 'endless' : code ? 'noticed' : 'missed'); });
});
await Promise.all(Array.from({ length: Number(jobs) }, async () => {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), 'retry-'));
  for (const name of ['src', 'test', 'testlib', 'package.json']) fs.cpSync(path.join(project, name), path.join(dir, name), { recursive: true });
  for (let next; (next = queue.pop());) {
    const { file, source, m } = next, target = path.join(dir, file);
    fs.writeFileSync(target, change(source, m.location, m.replacement));
    const result = await run(dir);
    count[result]++;
    if (result === 'missed') console.log(`Survived ${file}:${m.location.start.line}:${m.location.start.column} ${m.mutatorName} -> ${m.replacement.replace(/\s+/g, ' ')}`);
    fs.writeFileSync(target, source);
  }
  fs.rmSync(dir, { recursive: true });
}));
console.log(`Of the timeouts, ${count.noticed} fail the tests, ${count.endless} never end, ${count.missed} went unnoticed`);
process.exit(count.missed ? 1 : 0);
