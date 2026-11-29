// 遊んだ人の要望（1.1.0）：まとめ職人を休ませる・腕だめし（巻物を無限に解く）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advance, setCrafterOn } from '../src/core/game.js';
import { startPractice, practiceCheck, startScroll, scrollPaint, levelOf, quitScroll } from '../src/core/dojo.js';
import { ALL_NODES } from '../src/data/schools.js';

const I1 = { kind: 'iron', rank: 1 };

test('まとめ職人を休ませると荷車に触らない。戻すとまたまとめる', () => {
  let s = createGame();
  s.board.cells[0] = I1; s.board.cells[5] = I1; s.board.cells[9] = I1;
  s.run.prep = 1e9;
  s.open.unlocks.push('crafter:merge');
  const off = setCrafterOn(s, false).state;
  assert.equal(advance(off, 60).events.filter((e) => e.type === 'crafterMerge').length, 0);
  const on = setCrafterOn(off, true).state;
  assert.equal(advance(on, 60).events.filter((e) => e.type === 'crafterMerge').length, 1);
});

function sword() {
  const s = createGame();
  s.open.unlocks.push('stage:dojo', 'school:guard', 'school:sword');
  return s;
}

// ピクロスの答えを全部塗る
function paintAll(s) {
  const p = s.dojo.scroll.puzzle;
  let st = s;
  const events = [];
  p.solution.forEach((v, i) => {
    if (!v || !st.dojo.scroll) return;
    const r = scrollPaint(st, i, v);
    st = r.state;
    events.push(...(r.events ?? []));
  });
  return { state: st, events };
}

test('腕だめし：開いている流派だけ、大きさは流派ごとの表から、解いても熟練は入らない', () => {
  const s = sword();
  assert.equal(practiceCheck(s, 'magic', 0).ok, false, 'まだ開いていない流派');
  assert.equal(practiceCheck(s, 'sword', 4).ok, false, 'ピクロスの大きさは4通り');
  const r = startPractice(s, 'sword', 2);
  assert.equal(r.ok, true);
  assert.equal(r.state.dojo.scroll.kind, 'nono');
  assert.deepEqual(r.state.dojo.scroll.practice, { school: 'sword', size: 2, side: 10 });
  assert.equal(r.state.dojo.scroll.puzzle.w, 10);
  const before = ALL_NODES.filter((n) => n.school === 'sword').map((n) => levelOf(r.state, n.id));
  const done = paintAll(r.state);
  assert.equal(done.state.dojo.scroll, null, '解けた');
  const ev = done.events.find((e) => e.type === 'practice');
  assert.equal(ev?.solved, 1);
  assert.equal(done.events.some((e) => e.type === 'scroll'), false, '熟練の知らせは出ない');
  assert.deepEqual(ALL_NODES.filter((n) => n.school === 'sword').map((n) => levelOf(done.state, n.id)), before);
  assert.equal(done.state.dojo.shapes?.length ?? 0, s.dojo.shapes?.length ?? 0, '門下生の形は増えない');
});

test('腕だめし：続けると毎回ちがう巻物、ふつうの巻物とは同時に開けない', () => {
  let s = sword();
  const seen = new Set();
  for (let k = 0; k < 6; k++) {
    const r = startPractice(s, 'sword', 1);
    assert.equal(r.ok, true);
    seen.add(JSON.stringify(r.state.dojo.scroll.puzzle.solution));
    assert.equal(startScroll(r.state, 'kamae').ok, false, '解いている巻物がある');
    s = quitScroll(r.state).state;
  }
  assert.ok(seen.size >= 5, `${seen.size}種類`);
});

test('素材の絵はランクで変わる（1〜3・4〜6・7 で3つ）', async () => {
  const { materialArt } = await import('../src/art/sprites.js');
  const { KINDS } = await import('../src/data/balance.js');
  for (const k of Object.keys(KINDS)) {
    const a = [1, 4, 7].map((r) => materialArt(k, 32, r));
    for (const svg of a) assert.match(svg, /^<svg/);
    assert.equal(new Set(a).size, 3, k);
    assert.equal(materialArt(k, 32, 2), a[0]);
    assert.equal(materialArt(k, 32, 6), a[1]);
  }
});

test('腕だめしの大きい盤は、作るのが遅い変えルールの組を外す（ピクロス15・部屋分け10）', async () => {
  const { practiceSpec, PRACTICE_SIZES } = await import('../src/core/dojo.js');
  const { SCHOOLS } = await import('../src/data/schools.js');
  for (const n of SCHOOLS.sword.tree.filter((x) => !x.locked)) {
    assert.deepEqual(practiceSpec('sword', n, PRACTICE_SIZES.sword.indexOf(15)).rules.filter((r) => r !== 'mirror'), [], n.id);
  }
  for (const n of SCHOOLS.summon.tree.filter((x) => !x.locked)) {
    const r = practiceSpec('summon', n, PRACTICE_SIZES.summon.indexOf(10)).rules;
    assert.ok(!(r.includes('elem') && r.includes('hidden')), n.id);
  }
});

test('守りの巻物：最初から罠でないマスが全部開いている巻物は出さない（十字＋連結。1.2.0）', async () => {
  const { startScroll, scrollOpen } = await import('../src/core/dojo.js');
  const { SCHOOLS } = await import('../src/data/schools.js');
  const tree = SCHOOLS.guard.tree;
  for (const lv of [1, 2, 3]) {
    for (let rep = 0; rep < 6; rep++) {
      let s = createGame();
      s.open.unlocks.push('stage:dojo', 'school:guard');
      for (const n of tree) s.dojo.nodes[n.id] = { skill: 6 };
      s.dojo.nodes.shingan = { skill: lv * 2 };
      s.dojo.drawn = rep * 7 + lv;
      const r = startScroll(s, 'shingan');
      assert.equal(r.ok, true);
      s = r.state;
      const p = s.dojo.scroll.puzzle;
      const safe = p.mines.filter((m) => !m).length;
      assert.ok(s.dojo.scroll.opened.length < safe, '開けるマスが残っている');
      for (let i = 0; i < p.mines.length && s.dojo.scroll; i++) if (!p.mines[i] && !s.dojo.scroll.opened.includes(i)) s = scrollOpen(s, i).state;
      assert.equal(s.dojo.scroll, null, '全部開けると解き終わる');
    }
  }
});
