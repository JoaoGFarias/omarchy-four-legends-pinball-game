#!/usr/bin/env bash
# Mutation testing of the rules with StrykerJS: changes the rules in thousands of small ways and
# expects the tests to notice every one. Fails if any change goes unnoticed.
#
# Stryker is installed from scripts/mutation-deps/package-lock.json into a temporary folder, and only a
# copy of the project is changed, so nothing is added to this folder. Needs Node 22 or newer, and npm.
# Set STRYKER_DIR to a folder that already has it installed to skip that step.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/game-mutation.XXXXXX")
trap 'rm -rf "$work"' EXIT

deps=${STRYKER_DIR:-$work}
if [[ -z ${STRYKER_DIR:-} ]]; then
  cp "$here"/scripts/mutation-deps/package*.json "$work/"
  (cd "$work" && npm ci --no-audit --no-fund --loglevel=error)
fi

mkdir "$work/proj"
cp -r "$here"/{src,test,testlib,package.json,stryker.config.json} "$work/proj/"
status=0
(cd "$work/proj" && node "$deps/node_modules/@stryker-mutator/core/bin/stryker.js" run --concurrency "${JOBS:-$(($(nproc) / 2))}") >"$work/log" 2>&1 || status=$?

report=$work/proj/reports/mutation/mutation.json
[[ -f $report ]] || { tail -40 "$work/log"; exit 1; }
node --input-type=module - "$report" <<'JS'
import fs from 'node:fs';
const { files } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), tally = {};
for (const [file, { source, mutants }] of Object.entries(files)) {
  const lines = source.split('\n');
  for (const m of mutants) {
    tally[m.status] = (tally[m.status] ?? 0) + 1;
    if (!['Survived', 'NoCoverage'].includes(m.status)) continue;
    const { start, end } = m.location, was = start.line === end.line ? lines[start.line - 1].slice(start.column - 1, end.column - 1) : lines[start.line - 1].slice(start.column - 1) + ' ...';
    console.log(`${m.status} ${file}:${start.line}:${start.column} ${m.mutatorName}: ${was} -> ${String(m.replacement).replace(/\s+/g, ' ')}`);
  }
}
console.log(Object.entries(tally).map(([k, n]) => `${k} ${n}`).join(', '));
JS
[[ -z ${KEEP_REPORT:-} ]] || cp "$report" "$KEEP_REPORT"
TMPDIR=$work node "$here/scripts/retry-timeouts.mjs" "$report" "$here" "${JOBS:-$(($(nproc) / 2))}" || status=1
exit "$status"
