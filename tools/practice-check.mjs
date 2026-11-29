// 腕だめしの巻物が、どの流派・大きさ・変えルール（節）でも作れるか、作る時間を測る（ゲームには出ない。1.1.0）。
// node tools/practice-check.mjs [1つの組で作る数=3] [流派（guard・sword・…）だけ]
import { createGame } from '../src/core/game.js';
import { startPractice, quitScroll, PRACTICE_SIZES } from '../src/core/dojo.js';
import { SCHOOLS } from '../src/data/schools.js';

const N = Number(process.argv[2] ?? 3);
const ONLY = process.argv[3];
let s = createGame();
s.open.unlocks.push('stage:dojo', ...Object.keys(SCHOOLS).map((k) => `school:${k}`));
console.log('| 流派 | 大きさ | 作れた | 1枚の平均 | 一番遅い |');
console.log('| --- | --- | --- | --- | --- |');
for (const [school, sizes] of Object.entries(PRACTICE_SIZES)) {
  if (ONLY && school !== ONLY) continue;
  const nodes = SCHOOLS[school].tree.filter((n) => !n.locked).length;
  sizes.forEach((z, size) => {
    let ok = 0, worst = 0, total = 0;
    for (let k = 0; k < nodes * N; k++) {
      const t0 = performance.now();
      const r = startPractice(s, school, size);
      const ms = performance.now() - t0;
      total += ms; worst = Math.max(worst, ms);
      if (r.ok) { ok += 1; s = quitScroll(r.state).state; } else s = r.state;
      s.dojo.practice = r.ok ? s.dojo.practice : s.dojo.practice; // 失敗しても数は進んでいない
    }
    console.log(`| ${SCHOOLS[school].name} | ${z}×${z} | ${ok}/${nodes * N} | ${(total / (nodes * N)).toFixed(0)}ms | ${worst.toFixed(0)}ms |`);
  });
}
