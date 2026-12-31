---
name: benchmark
description: Measure the speed of turning layers on and off.
disable-model-invocation: true
---

# Benchmark

Other work uses this machine, and each distorts the other. **Even when this skill was called, ask the owner whether the machine is free now**, and wait for the answer.

1. Turn on both layers: `node src/cli.ts on tests`, `node src/cli.ts on benchmarks`.
2. Run `npm run benchmark`. The results go to `benchmarks/results.json`; to keep them somewhere else, give a path: `npm run benchmark -- <file>`.
3. Run nothing else until it ends.

Report the median and the range, never the best number alone, with the number of files, the versions of Git and Node.js, the system and the date.

To compare two versions, measure both on the same day, alternating them. An old number was taken under other conditions and proves nothing. A small gain does not pay for a risk to files.
