// 段3 道場：流派のスキルツリー（守り・剣）・熟練・巻物を解く手・修行中の技。純粋な関数だけ。
// 守りの巻物はマインスイーパ（scroll.js）、剣はピクロス（nonogram.js）、魔法は属性の数独（sudoku.js）、
// 弓は鏡で光を通す（mirrors.js）、召喚は部屋分け（rooms.js）、隠密は灯りを置く（lamps.js）。判定表 第6回・第13回・第18回・工程7d。
// 状態は state.dojo = { nodes: { [節]: { skill } }, scroll: 解いている巻物 | null, drawn: 作った巻物の数 }。
// 節の段は 熟練 ÷ 2（5段まで）。巻物を解くと熟練3、ミス1回につき −1（最低1）。判定表 第6回。

import { SECOND_RULE, SCROLL_SIZES, SKILL, DISCIPLE, skillGain } from '../data/dojo.js';
import { ALL_NODES, ALL_TECHS, SCHOOLS } from '../data/schools.js';
import { swordSpec } from '../data/sword.js';
import { magicSpec } from '../data/magic.js';
import { bowSpec } from '../data/bow.js';
import { summonSpec } from '../data/summon.js';
import { stealthSpec } from '../data/stealth.js';
import { TICKS_PER_SEC } from '../data/balance.js';
import { generate, numberAt, areaOf } from './scroll.js';
import { generateNono } from './nonogram.js';
import { generateSudo } from './sudoku.js';
import { generateBeams, SLASH, BACK, ROCK } from './mirrors.js';
import { generateRooms, roomCells } from './rooms.js';
import { generateLamps } from './lamps.js';

export const LEVEL_MAX = 5;

export function nodeOf(id) {
  return ALL_NODES.find((n) => n.id === id) ?? null;
}

// 流派が開いているか（地域のボスで school:<id> が開く。守りは道場と一緒）。
export function schoolOpen(state, school) {
  const u = state.open?.unlocks ?? [];
  return u.includes(`school:${school}`) || (school === 'guard' && u.includes('stage:dojo'));
}

export function skillOf(state, id) {
  return state.dojo?.nodes?.[id]?.skill ?? 0;
}

export function levelOf(state, id) {
  return Math.min(LEVEL_MAX, Math.floor(skillOf(state, id) / SKILL.perLevel));
}

// 節が開いているか（親が 1/5 以上）。奥義は needsAny.level（技の節2つが 3/5。判定表 第18回 G2）。
// 前の決まりで開いて熟練が入っている節は、そのまま開いている。
export function isNodeOpen(state, id) {
  const n = nodeOf(id);
  if (!n || n.locked || !schoolOpen(state, n.school)) return false;
  if (n.needsAny) {
    if (skillOf(state, id) > 0) return true;
    return n.needsAny.of.filter((p) => levelOf(state, p) >= (n.needsAny.level ?? 1)).length >= n.needsAny.n;
  }
  return n.needs.every((p) => levelOf(state, p) >= 1);
}

// 小さい節の強さの合計（割合）。
export function nodeStats(state) {
  const out = { hp: 0, atk: 0, taken: 0, regen: 0, speed: 0, bleed: 0 };
  for (const n of ALL_NODES) {
    if (!n.stat) continue;
    const lv = levelOf(state, n.id);
    for (const [k, v] of Object.entries(n.stat)) out[k] += v * lv;
  }
  return out;
}

// 節 node の、今の段 level（0〜4）から次の段へ上がるための巻物の形（判定表 第6回 D4・第7回）。
export function scrollSpec(node, level) {
  if (node.school === 'sword') return swordSpec(node, level);
  if (node.school === 'magic') return magicSpec(node, level);
  if (node.school === 'bow') return bowSpec(node, level);
  if (node.school === 'summon') return summonSpec(node, level);
  if (node.school === 'stealth') return stealthSpec(node, level);
  const small = SCROLL_SIZES.small, large = SCROLL_SIZES.large;
  const size = (rules, big) => {
    const s = big ? large : small;
    return { w: s.w, h: s.h, count: rules.length ? s.countRule : s.count, rules };
  };
  if (node.kind === 'small') {
    return level < 2 ? { ...size([], false), maxLevel: 2, maxGlobal: 0 } : { ...size([], true), maxLevel: 3, maxGlobal: 1 };
  }
  const main = node.rules ?? [node.rule];
  if (node.kind === 'secret') {
    return { ...size(main, true), maxLevel: 3, maxGlobal: level < 2 ? 1 : 2 };
  }
  if (level === 0) return { ...size(main, false), maxLevel: 3, maxGlobal: 0 };
  if (level === 1) return { ...size(main, false), maxLevel: 3, maxGlobal: 1 };
  if (level === 2) return { ...size(main, true), maxLevel: 3, maxGlobal: 1 };
  return { ...size([main[0], SECOND_RULE[main[0]]], true), maxLevel: 3, maxGlobal: 2 };
}

// この巻物で使える修行中の技 { 技: 回数 }。その節の技は「段＋1」回、ほかに覚えた同じ流派の技は1回ずつ。
export function techsFor(state, node, level) {
  const out = {};
  for (const n of ALL_NODES) {
    if (!n.tech || n.school !== node.school) continue;
    if (n.id === node.id) out[n.tech] = level + 1;
    else if (levelOf(state, n.id) >= 1) out[n.tech] = 1;
  }
  return out;
}

function clone(state) {
  return structuredClone(state);
}

function ensure(s) {
  if (!s.dojo) s.dojo = { nodes: {}, scroll: null, drawn: 0 };
  return s.dojo;
}

// 0 のマスを開けると数えるマスも開く。opened（配列）に足す。
function openArea(p, opened, start) {
  const stack = [start];
  while (stack.length) {
    const c = stack.pop();
    if (opened.includes(c)) continue;
    opened.push(c);
    if (numberAt(p, c) === 0) for (const j of areaOf(p.w, p.h, p.rules, c)) if (!p.mines[j] && !opened.includes(j)) stack.push(j);
  }
}

export function scrollCheck(state, id) {
  if (!state.open.unlocks.includes('stage:dojo')) return { ok: false, reason: '修練場は地域2のボスを倒すと開く' };
  const n = nodeOf(id);
  if (!n) return { ok: false, reason: 'ない節' };
  if (n.locked) return { ok: false, reason: n.locked };
  if (!schoolOpen(state, n.school)) return { ok: false, reason: `${SCHOOLS[n.school].name}の流派はまだ開いていない` };
  if (!isNodeOpen(state, id)) return { ok: false, reason: n.needsAny ? `${n.needsAny.of.map((x) => nodeOf(x).name).join('・')}のうち${n.needsAny.n}つを ${n.needsAny.level ?? 1}/5 にすると開く` : `${n.needs.map((x) => nodeOf(x).name).join('と')}を 1/5 にすると開く` };
  if (levelOf(state, id) >= LEVEL_MAX) return { ok: false, reason: 'もう 5/5' };
  if (state.dojo?.scroll) return { ok: false, reason: '解いている巻物がある' };
  return { ok: true };
}

// 節 id の巻物を開く（種つきで作る）。
export function startScroll(state, id) {
  const c = scrollCheck(state, id);
  if (!c.ok) return { state, ok: false, reason: c.reason };
  const s = clone(state);
  const d = ensure(s);
  const node = nodeOf(id);
  const level = levelOf(s, id);
  const no = ALL_NODES.indexOf(node) + 1;
  return makeScroll(s, node, level, (k) => no * 100000 + level * 10000 + d.drawn * 10 + k);
}

// 腕だめし（遊んだ人の要望 1.1.0）：開いている流派の巻物を、選んだ大きさ（段1〜5）で次々に解く。
// 熟練は入らず、門下生の形も増えない。変えルールは、その流派の節から順に巡る。
export const PRACTICE_SCHOOLS = Object.freeze(['guard', 'sword', 'magic', 'bow', 'summon', 'stealth']);
// 選べる大きさ（一辺）。修練場の2つの大きさに、作る道具が1秒以内に作れる大きさを足した（ピクロス15・守りと召喚と隠密10）。
// 弓（鏡）は 8×8 から作るのが急に遅くなり、魔法（数独）は 6×6 までなので、修練場と同じ。
export const PRACTICE_SIZES = Object.freeze({ guard: [5, 6, 8, 10], sword: [5, 7, 10, 15], magic: [4, 6], bow: [5, 7], summon: [5, 7, 10], stealth: [5, 7, 10] });
export function practiceSpec(school, node, size) {
  const z = PRACTICE_SIZES[school][size];
  if (school === 'magic') return scrollSpec(node, z === 4 ? 0 : 3);
  const base = scrollSpec(node, size === 0 ? 0 : 3);
  const spec = { ...base, w: z, h: z };
  if (school === 'guard') spec.count = Math.max(1, Math.round((base.count * z * z) / (base.w * base.h)));
  // ピクロス 15×15 は色と合計があると作るのに15秒を超える（tools/practice-check.mjs）。鏡だけ残す
  if (school === 'sword' && z >= 15) spec.rules = spec.rules.filter((r) => r === 'mirror');
  // 部屋分け 10×10 は「属性の印」と「隠れた数」が両方あると作るのに数分かかる（1.1.1）。隠れた数を外す
  if (school === 'summon' && z >= 10 && spec.rules.includes('elem')) spec.rules = spec.rules.filter((r) => r !== 'hidden');
  return spec;
}
export function practiceCheck(state, school, size) {
  if (!state.open.unlocks.includes('stage:dojo')) return { ok: false, reason: '修練場は地域2のボスを倒すと開く' };
  if (!SCHOOLS[school] || !schoolOpen(state, school)) return { ok: false, reason: 'まだ開いていない流派' };
  if (!(size >= 0 && size < PRACTICE_SIZES[school].length)) return { ok: false, reason: 'ない大きさ' };
  if (state.dojo?.scroll) return { ok: false, reason: '解いている巻物がある' };
  return { ok: true };
}
export function startPractice(state, school, size) {
  const c = practiceCheck(state, school, size);
  if (!c.ok) return { state, ok: false, reason: c.reason };
  const s = clone(state);
  const d = ensure(s);
  if (!d.practice) d.practice = { drawn: 0, solved: {} };
  const nodes = SCHOOLS[school].tree.filter((n) => !n.locked);
  // 作れない組み合わせ（大きい盤と重い変えルール）は次の節の変えルールへ
  for (let tries = 0; tries < nodes.length; tries++) {
    const n = d.practice.drawn;
    d.practice.drawn += 1;
    const node = nodes[n % nodes.length];
    const r = makeScroll(s, node, size, (k) => 7000000 + n * 50 + size * 10 + k, practiceSpec(school, node, size));
    if (!r.ok) continue;
    r.state.dojo.scroll.practice = { school, size, side: PRACTICE_SIZES[school][size] };
    r.state.dojo.scroll.techs = {};
    return r;
  }
  return { state, ok: false, reason: '巻物を作れなかった' };
}

function makeScroll(s, node, level, seedOf, given = null) {
  const d = s.dojo;
  const id = node.id;
  const spec = given ?? scrollSpec(node, level);
  if (['sudo', 'beam', 'rooms', 'lamps'].includes(spec.kind)) {
    const GEN = { sudo: generateSudo, beam: generateBeams, rooms: generateRooms, lamps: generateLamps };
    let g = null;
    for (let k = 0; k < 5 && !g; k++) g = GEN[spec.kind]({ ...spec, seed: seedOf(k) });
    if (!g) return { state: s, ok: false, reason: '巻物を作れなかった' };
    d.drawn += 1;
    const common = { kind: spec.kind, node: id, level, puzzle: g.puzzle, wrong: [], mistakes: 0, techs: techsFor(s, node, level), guard: false, hints: [], done: false };
    if (spec.kind === 'sudo') d.scroll = { ...common, values: {}, notes: {} };
    else if (spec.kind === 'rooms') d.scroll = { ...common, placed: [] };
    else d.scroll = { ...common, placed: {}, xs: [], sureX: [] };
    return { state: s, ok: true };
  }
  if (spec.kind === 'nono') {
    let g = null;
    for (let k = 0; k < 5 && !g; k++) g = generateNono({ ...spec, seed: seedOf(k) });
    if (!g) return { state: s, ok: false, reason: '巻物を作れなかった' };
    d.drawn += 1;
    d.scroll = {
      kind: 'nono', node: id, level, puzzle: g.puzzle, paint: {}, xs: [], sureX: [], wrong: [], mistakes: 0,
      techs: techsFor(s, node, level), guard: false, hints: [], done: false,
    };
    return { state: s, ok: true };
  }
  // 守り：最初に見えるマスから0の所を開いていくと、罠でないマスが全部開いてしまう巻物がある（十字＋連結など）。
  // それだと解き終わりにならず罠を押すしかないので、作り直す（遊んだ人の要望 1.2.0）
  let g = null, p = null, opened = [];
  for (let k = 0; k < 12 && !g; k++) {
    g = generate({ ...spec, seed: seedOf(k) });
    if (!g) continue;
    p = g.puzzle;
    opened = [];
    for (const i of p.shown) openArea(p, opened, i);
    if (opened.length >= p.mines.filter((m) => !m).length) g = null;
  }
  if (!g) return { state: s, ok: false, reason: '巻物を作れなかった' };
  d.drawn += 1;
  d.scroll = {
    node: id, level, puzzle: p, opened, flags: [], sure: [], wrong: [], mistakes: 0,
    techs: techsFor(s, node, level), guard: false, hints: [], done: false,
  };
  return { state: s, ok: true };
}

function finishIfDone(s, events) {
  const sc = s.dojo.scroll;
  if (sc.kind === 'nono') { finishNonoIfDone(s, events); return; }
  if (sc.kind === 'sudo') { if (sudoLeft(sc) === 0) finishScroll(s, events); return; }
  if (sc.kind === 'beam') { if (beamLeft(sc) === 0) finishScroll(s, events); return; }
  if (sc.kind === 'rooms') { if (sc.placed.length === sc.puzzle.rooms.length) finishScroll(s, events); return; }
  if (sc.kind === 'lamps') { if (lampLeft(sc) === 0) finishScroll(s, events); return; }
  const safe = sc.puzzle.mines.filter((m) => !m).length;
  if (sc.opened.length < safe) return;
  finishScroll(s, events);
}

// 解けた：熟練を足し、人が解いた形を覚える。
function finishScroll(s, events) {
  const sc = s.dojo.scroll;
  if (sc.practice) {
    // 腕だめしは数えるだけ（熟練・形・巻物の数は増えない）
    const k = sc.practice.school;
    s.dojo.practice.solved[k] = (s.dojo.practice.solved[k] ?? 0) + 1;
    s.dojo.scroll = null;
    events.push({ type: 'practice', school: k, size: sc.practice.size, side: sc.practice.side, mistakes: sc.mistakes, solved: s.dojo.practice.solved[k] });
    return;
  }
  const before = levelOf(s, sc.node);
  const gain = skillGain(sc.mistakes);
  const nd = s.dojo.nodes[sc.node] ?? { skill: 0 };
  s.dojo.nodes[sc.node] = { skill: Math.min(LEVEL_MAX * SKILL.perLevel, nd.skill + gain) };
  const after = levelOf(s, sc.node);
  s.dojo.scroll = null;
  // 人が解いた形を覚える（門下生が解けるようになる。判定表 第11回 A2）
  const shape = shapeKey({ ...sc.puzzle, kind: sc.kind });
  if (!s.dojo.shapes) s.dojo.shapes = [];
  if (!s.dojo.shapes.includes(shape)) s.dojo.shapes.push(shape);
  s.stats.scrolls = (s.stats.scrolls ?? 0) + 1;
  events.push({ type: 'scroll', node: sc.node, gain, mistakes: sc.mistakes, from: before, to: after });
}

// マスを開ける。罠ならミス（受け流しが構えてあれば数えない）。
export function scrollOpen(state, i) {
  const sc = state.dojo?.scroll;
  if (!sc || sc.opened.includes(i) || sc.wrong.includes(i) || sc.sure.includes(i)) return { state, ok: false };
  const s = clone(state);
  const t = s.dojo.scroll;
  const events = [];
  if (t.puzzle.mines[i]) {
    t.wrong.push(i);
    t.flags = t.flags.filter((j) => j !== i);
    if (t.guard) { t.guard = false; events.push({ type: 'parry' }); } else { t.mistakes += 1; events.push({ type: 'miss' }); }
  } else {
    openArea(t.puzzle, t.opened, i);
    t.flags = t.flags.filter((j) => !t.opened.includes(j));
    finishIfDone(s, events);
  }
  return { state: s, ok: true, events };
}

// 印を付ける・消す（自分用のメモ）。
export function scrollFlag(state, i) {
  const sc = state.dojo?.scroll;
  if (!sc || sc.opened.includes(i) || sc.wrong.includes(i) || sc.sure.includes(i)) return { state, ok: false };
  const s = clone(state);
  const t = s.dojo.scroll;
  t.flags = t.flags.includes(i) ? t.flags.filter((j) => j !== i) : [...t.flags, i];
  return { state: s, ok: true };
}

// 修行中の技を使う。
export function scrollTech(state, tech, i) {
  const sc = state.dojo?.scroll;
  if (!sc || !(sc.techs[tech] > 0) || !ALL_TECHS[tech]) return { state, ok: false };
  const s = clone(state);
  const t = s.dojo.scroll;
  const p = t.puzzle;
  const events = [];
  if (['sudo', 'beam', 'rooms', 'lamps'].includes(t.kind)) {
    const size = t.kind === 'sudo' ? p.n * p.n : t.kind === 'beam' ? p.solution.length : p.w * p.h;
    if (!(i >= 0 && i < size) || !revealTech(t, tech, i)) return { state, ok: false };
    t.techs[tech] -= 1;
    events.push({ type: 'tech', tech });
    finishIfDone(s, events);
    return { state: s, ok: true, events };
  }
  if (t.kind === 'nono') {
    if (!(i >= 0 && i < p.solution.length) || !nonoTech(t, tech, i)) return { state, ok: false };
    t.techs[tech] -= 1;
    events.push({ type: 'tech', tech });
    finishIfDone(s, events);
    return { state: s, ok: true, events };
  }
  const markSure = (c) => { if (!t.sure.includes(c) && !t.wrong.includes(c)) t.sure.push(c); t.flags = t.flags.filter((j) => j !== c); };
  if (tech === 'ukenagashi') {
    if (t.guard) return { state, ok: false };
    t.guard = true;
  } else {
    if (!(i >= 0 && i < p.mines.length)) return { state, ok: false };
    if (tech === 'mikiri') {
      if (p.mines[i]) markSure(i);
      else { openArea(p, t.opened, i); t.flags = t.flags.filter((j) => !t.opened.includes(j)); }
    } else if (tech === 'tategamae') {
      const cells = [i, ...[-p.w, -1, 1, p.w].map((d) => i + d).filter((j, k) => {
        if (j < 0 || j >= p.mines.length) return false;
        if (k === 1 && i % p.w === 0) return false;
        if (k === 2 && i % p.w === p.w - 1) return false;
        return true;
      })];
      t.hints.push({ tech, at: i, value: cells.filter((c) => p.mines[c]).length });
    } else if (tech === 'tateuchi') {
      const x = i % p.w, y = Math.floor(i / p.w);
      let row = 0, col = 0;
      for (let k = 0; k < p.w; k++) if (p.mines[y * p.w + k]) row += 1;
      for (let k = 0; k < p.h; k++) if (p.mines[k * p.w + x]) col += 1;
      t.hints.push({ tech, at: i, row, col });
    } else if (tech === 'shingan') {
      const x = i % p.w, y = Math.floor(i / p.w);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= p.w || ny >= p.h) continue;
        const c = ny * p.w + nx;
        if (p.mines[c]) markSure(c);
      }
    }
  }
  t.techs[tech] -= 1;
  events.push({ type: 'tech', tech });
  finishIfDone(s, events);
  return { state: s, ok: true, events };
}

// 巻物をやめる（熟練は入らない）。
export function quitScroll(state) {
  if (!state.dojo?.scroll) return { state, ok: false };
  const s = clone(state);
  s.dojo.scroll = null;
  return { state: s, ok: true };
}

// ───── 巻物の形（判定表 第11回 A2）：変えルールの組み合わせと盤の大きさ ─────

// 剣の巻物（ピクロス）は頭に nono/、魔法は sudo/、弓は beam/ を付けて守りと分ける。
const KIND_PREFIX = { nono: 'nono/', sudo: 'sudo/', beam: 'beam/', rooms: 'rooms/', lamps: 'lamps/' };
const KIND_NAME = { nono: '剣', sudo: '魔法', beam: '弓', rooms: '召喚', lamps: '隠密' };
export function shapeKey(spec) {
  const w = spec.kind === 'sudo' ? spec.n : spec.w;
  const h = spec.kind === 'sudo' ? spec.n : spec.h;
  return `${KIND_PREFIX[spec.kind] ?? ''}${[...(spec.rules ?? [])].sort().join('+') || 'base'}:${w}x${h}`;
}

const RULE_NAMES = {
  cross: '十字', connect: '連結', pair: '組', color: '色', sum: '合計', mirror: '鏡',
  react: '反応', cycle: '巡り', cage: '囲み', break: '割れる鏡', label: '番号',
  square: '正方形', elem: '属性', hidden: '隠れた数', diag: '斜め', short: '短い', around: 'まわり',
};
export function shapeName(key) {
  const m = key.match(/^(nono|sudo|beam|rooms|lamps)\//);
  const kind = m ? m[1] : null;
  const [rules, size] = key.replace(/^(nono|sudo|beam|rooms|lamps)\//, '').split(':');
  const r = rules === 'base' ? '土台' : rules.split('+').map((x) => RULE_NAMES[x] ?? x).join('＋');
  return `${kind ? KIND_NAME[kind] : '守り'} ${r} ${size.replace('x', '×')}`;
}

// 節 id の、今の段で解く巻物の形。
export function shapeOf(state, id) {
  const n = nodeOf(id);
  return shapeKey(scrollSpec(n, levelOf(state, id)));
}

// 前の版の保存から、人が解いた形を節の段で数える（段 L の節は 0〜L−1 段の巻物を解いている）。
export function shapesFromLevels(state) {
  const out = [];
  for (const n of ALL_NODES) {
    if (n.locked) continue;
    for (let lv = 0; lv < levelOf(state, n.id); lv++) {
      const k = shapeKey(scrollSpec(n, lv));
      if (!out.includes(k)) out.push(k);
    }
  }
  return out;
}

// ───── 門下生（判定表 第11回 A：地域4のボスで来る） ─────
// 90秒に1枚（工房の「門下生の速さ」で×0.8ずつ）解き、熟練2。技は使わずミスもしない。
// 解けるのは人が手で一度解いた形だけ。選んだ枝の中で、開いていて段が一番低い節から（同じなら根に近い方）。
// 人が解いている節は取らない（A5）。

// 枝の名前は流派をまたいで重ならない。根は同じ流派の枝を選んだときに入る。
export const DISCIPLE_BRANCHES = Object.freeze(['all', '受け', '返し', '息吹', '速さ', '重さ', '刃', '炎', '水氷', '雷', '速射', '狙い', '風', '獣', '精霊', '守護', '毒', '影', '煙']);
const BRANCH_SCHOOL = {
  受け: 'guard', 返し: 'guard', 息吹: 'guard', 速さ: 'sword', 重さ: 'sword', 刃: 'sword',
  炎: 'magic', 水氷: 'magic', 雷: 'magic', 速射: 'bow', 狙い: 'bow', 風: 'bow',
  獣: 'summon', 精霊: 'summon', 守護: 'summon', 毒: 'stealth', 影: 'stealth', 煙: 'stealth',
};

export function discipleTicks(state) {
  return Math.max(1, Math.round(DISCIPLE.everySec * TICKS_PER_SEC * DISCIPLE.speedMult ** (state.workshop?.disciple ?? 0)));
}

const depthMemo = new Map();
export function depthOf(id) {
  if (depthMemo.has(id)) return depthMemo.get(id);
  const n = nodeOf(id);
  const parents = n.needsAny ? n.needsAny.of : n.needs;
  const d = parents.length ? 1 + Math.min(...parents.map(depthOf)) : 0;
  depthMemo.set(id, d);
  return d;
}

// 門下生が次に解く節（なければ null）。
export function discipleTarget(state) {
  const d = state.dojo;
  const branch = d.disciple?.branch ?? 'all';
  const shapes = d.shapes ?? [];
  const busy = d.scroll?.node ?? null;
  let best = null;
  ALL_NODES.forEach((n, order) => {
    if (n.locked || n.id === busy) return;
    if (branch !== 'all' && n.branch !== branch && !(n.branch === '根' && n.school === BRANCH_SCHOOL[branch])) return;
    if (!isNodeOpen(state, n.id)) return;
    const lv = levelOf(state, n.id);
    if (lv >= LEVEL_MAX) return;
    if (!shapes.includes(shapeKey(scrollSpec(n, lv)))) return;
    const key = [lv, depthOf(n.id), order];
    if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] || (key[1] === best.key[1] && key[2] < best.key[2])))) best = { id: n.id, key };
  });
  return best?.id ?? null;
}

// 1刻み進める（状態をその場で変える。game.js の advance から呼ぶ）。
export function tickDisciple(s, events) {
  const d = ensure(s);
  if (!d.disciple) d.disciple = { branch: 'all', node: null, cd: 0 };
  const w = d.disciple;
  if (!w.node || w.node === d.scroll?.node || levelOf(s, w.node) >= LEVEL_MAX) {
    // 1秒ごとに次の節を探す
    if (w.node || s.tick % TICKS_PER_SEC === 0) {
      w.node = discipleTarget(s);
      w.cd = w.node ? discipleTicks(s) : 0;
    }
    return;
  }
  w.cd -= 1;
  if (w.cd > 0) return;
  const id = w.node;
  w.node = null;
  if (!shapes(d).includes(shapeOf(s, id))) return; // 人が段を上げて形が変わった
  const before = levelOf(s, id);
  const nd = d.nodes[id] ?? { skill: 0 };
  d.nodes[id] = { skill: Math.min(LEVEL_MAX * SKILL.perLevel, nd.skill + DISCIPLE.gain) };
  s.stats.discipleScrolls = (s.stats.discipleScrolls ?? 0) + 1;
  events.push({ type: 'disciple', node: id, gain: DISCIPLE.gain, from: before, to: levelOf(s, id) });
  w.node = discipleTarget(s);
  w.cd = w.node ? discipleTicks(s) : 0;
}

function shapes(d) {
  return d.shapes ?? [];
}

export function setDiscipleBranch(state, branch) {
  if (!DISCIPLE_BRANCHES.includes(branch)) return { state, ok: false };
  const s = clone(state);
  const d = ensure(s);
  d.disciple = { ...(d.disciple ?? { node: null, cd: 0 }), branch, node: null, cd: 0 };
  return { state: s, ok: true };
}

// ───── 剣の巻物（ピクロス。判定表 第13回 B・第14回） ─────
// 巻物の状態：{ kind: 'nono', node, level, puzzle, paint: { マス: 色 }, xs: [自分の×], sureX: [技で分かった塗らないマス],
//              wrong: [ミスしたマス], mistakes, techs, hints: [{ tech, at, value }], done }

function finishNonoIfDone(s, events) {
  const sc = s.dojo.scroll;
  const need = sc.puzzle.solution.filter((v) => v).length;
  if (Object.keys(sc.paint).length < need) return;
  finishScroll(s, events);
}

// 塗る（color：1＝赤・黒、2＝青）。答えと違えばミスで、そのマスは正しい形に直る。×のマスは塗れない（第14回 Q1）。
export function scrollPaint(state, i, color = 1) {
  const sc = state.dojo?.scroll;
  if (!sc || sc.kind !== 'nono') return { state, ok: false };
  const p = sc.puzzle;
  if (!(i >= 0 && i < p.solution.length) || sc.paint[i] !== undefined || sc.wrong.includes(i) || sc.xs.includes(i) || sc.sureX.includes(i)) return { state, ok: false };
  const s = clone(state);
  const t = s.dojo.scroll;
  const events = [];
  if (p.solution[i] === color) {
    t.paint[i] = color;
  } else {
    t.wrong.push(i);
    if (p.solution[i]) t.paint[i] = p.solution[i];
    if (t.guard) { t.guard = false; events.push({ type: 'parry' }); } else { t.mistakes += 1; events.push({ type: 'miss' }); }
  }
  finishNonoIfDone(s, events);
  return { state: s, ok: true, events };
}

// ×（自分用の印）を付ける・外す。on を省くと切り替え。
export function scrollMark(state, i, on) {
  const sc = state.dojo?.scroll;
  if (!sc || !['nono', 'beam', 'lamps'].includes(sc.kind)) return { state, ok: false };
  const filled = sc.kind === 'nono' ? sc.paint[i] !== undefined
    : sc.kind === 'lamps' ? sc.placed[i] !== undefined || sc.puzzle.wall[i]
      : sc.placed[i] !== undefined || sc.puzzle.shown.includes(i) || sc.puzzle.solution[i] === ROCK;
  if (filled || sc.wrong.includes(i) || sc.sureX.includes(i)) return { state, ok: false };
  const has = sc.xs.includes(i);
  const want = on ?? !has;
  if (want === has) return { state, ok: false };
  const s = clone(state);
  const t = s.dojo.scroll;
  t.xs = want ? [...t.xs, i] : t.xs.filter((j) => j !== i);
  return { state: s, ok: true };
}

// 剣の修行中の技：マスの答えを見せる（塗るマスは塗り、塗らないマスは確かな×）か、数を見せる。
function nonoTech(t, tech, i) {
  const p = t.puzzle;
  const x = i % p.w, y = Math.floor(i / p.w);
  const cellsAt = (list) => list.filter(([cx, cy]) => cx >= 0 && cy >= 0 && cx < p.w && cy < p.h).map(([cx, cy]) => cy * p.w + cx);
  const reveal = (cells) => {
    for (const c of cells) {
      if (t.paint[c] !== undefined || t.wrong.includes(c)) continue;
      t.xs = t.xs.filter((j) => j !== c);
      if (p.solution[c]) t.paint[c] = p.solution[c];
      else if (!t.sureX.includes(c)) t.sureX.push(c);
    }
  };
  if (tech === 'renda') reveal(cellsAt([[x, y], [x + 1, y], [x + 2, y]]));
  else if (tech === 'jujigiri') reveal(cellsAt([[x, y], [x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]));
  else if (tech === 'issen') reveal(cellsAt(Array.from({ length: p.w }, (_, k) => [k, y])));
  else if (tech === 'kenjun') reveal(cellsAt([[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]));
  else if (tech === 'shukketsu') {
    const around = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) around.push([x + dx, y + dy]);
    t.hints.push({ tech, at: i, value: cellsAt(around).filter((c) => p.solution[c]).length });
  } else return false;
  return true;
}

// ───── 魔法の巻物（属性の数独。判定表 第18回 B） ─────
// 巻物の状態：{ kind: 'sudo', node, level, puzzle, values: { マス: 属性 }, notes: { マス: [候補] }, wrong, mistakes, techs, hints }

export function sudoLeft(sc) {
  const p = sc.puzzle;
  let n = 0;
  for (let i = 0; i < p.solution.length; i++) if (!p.givens.includes(i) && sc.values[i] === undefined) n += 1;
  return n;
}

// 属性 v を置く。答えと違えばミスで、そのマスは正しい属性に直る（剣の塗り間違いと同じ。B3）。
export function scrollPlace(state, i, v) {
  const sc = state.dojo?.scroll;
  if (!sc || sc.kind !== 'sudo') return { state, ok: false };
  const p = sc.puzzle;
  if (!(i >= 0 && i < p.solution.length) || p.givens.includes(i) || sc.values[i] !== undefined || !(v >= 0 && v < p.n)) return { state, ok: false };
  const s = clone(state);
  const t = s.dojo.scroll;
  const events = [];
  t.values[i] = p.solution[i];
  delete t.notes[i];
  if (p.solution[i] !== v) {
    t.wrong.push(i);
    t.mistakes += 1;
    events.push({ type: 'miss' });
  }
  finishIfDone(s, events);
  return { state: s, ok: true, events };
}

// 候補の印を付ける・外す（ミスにならない）。
export function scrollNote(state, i, v) {
  const sc = state.dojo?.scroll;
  if (!sc || sc.kind !== 'sudo') return { state, ok: false };
  const p = sc.puzzle;
  if (!(i >= 0 && i < p.solution.length) || p.givens.includes(i) || sc.values[i] !== undefined || !(v >= 0 && v < p.n)) return { state, ok: false };
  const s = clone(state);
  const t = s.dojo.scroll;
  const cur = t.notes[i] ?? [];
  t.notes[i] = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v].sort((a, b) => a - b);
  if (!t.notes[i].length) delete t.notes[i];
  return { state: s, ok: true };
}

// ───── 弓の巻物（鏡で光を通す。判定表 第18回 C） ─────
// 巻物の状態：{ kind: 'beam', node, level, puzzle, placed: { マス: 1|2 }, xs: [自分の×], sureX: [分かった空き], wrong, mistakes, techs, hints }

export function beamLeft(sc) {
  const p = sc.puzzle;
  let n = 0;
  for (let i = 0; i < p.solution.length; i++) {
    if (p.solution[i] !== SLASH && p.solution[i] !== BACK) continue;
    if (!p.shown.includes(i) && sc.placed[i] === undefined) n += 1;
  }
  return n;
}

// 今の盤（見えている鏡・置いた鏡・岩）。未定は空き。光を描くのに使う。
export function beamCells(sc) {
  const p = sc.puzzle;
  return p.solution.map((v, i) => (v === ROCK ? ROCK : p.shown.includes(i) ? v : sc.placed[i] ?? 0));
}

// 鏡 v（1＝／、2＝＼）を置く。答えと違えばミス：そこが鏡なら正しい向きに直り、空きなら確かな空きになる（C3）。
export function scrollMirror(state, i, v) {
  const sc = state.dojo?.scroll;
  if (!sc || sc.kind !== 'beam') return { state, ok: false };
  const p = sc.puzzle;
  if (!(i >= 0 && i < p.solution.length) || p.solution[i] === ROCK || p.shown.includes(i) || sc.placed[i] !== undefined || sc.sureX.includes(i) || sc.xs.includes(i)) return { state, ok: false };
  if (v !== SLASH && v !== BACK) return { state, ok: false };
  const s = clone(state);
  const t = s.dojo.scroll;
  const events = [];
  const right = p.solution[i];
  if (right === v) {
    t.placed[i] = v;
  } else {
    t.wrong.push(i);
    t.mistakes += 1;
    events.push({ type: 'miss' });
    if (right === SLASH || right === BACK) t.placed[i] = right;
    else t.sureX.push(i);
  }
  finishIfDone(s, events);
  return { state: s, ok: true, events };
}

// 魔法と弓の修行中の技：マスの答えを見せる（第18回 E・F。巻物での手がかりは data/magic.js・bow.js）。
function revealTech(t, tech, i) {
  const p = t.puzzle;
  if (t.kind === 'rooms' || t.kind === 'lamps') return revealTech7d(t, tech, i);
  const w = t.kind === 'sudo' ? p.n : p.w;
  const h = t.kind === 'sudo' ? p.n : p.h;
  const x = i % w, y = Math.floor(i / w);
  const cellsAt = (list) => list.filter(([cx, cy]) => cx >= 0 && cy >= 0 && cx < w && cy < h).map(([cx, cy]) => cy * w + cx);
  const reveal = (cells) => {
    for (const c of cells) {
      if (t.kind === 'sudo') {
        if (p.givens.includes(c) || t.values[c] !== undefined) continue;
        t.values[c] = p.solution[c];
        delete t.notes[c];
      } else {
        const v = p.solution[c];
        if (v === ROCK || p.shown.includes(c) || t.placed[c] !== undefined || t.sureX.includes(c)) continue;
        t.xs = t.xs.filter((j) => j !== c);
        if (v === SLASH || v === BACK) t.placed[c] = v;
        else t.sureX.push(c);
      }
    }
  };
  const row = Array.from({ length: w }, (_, k) => [k, y]);
  if (tech === 'kakyu') reveal(cellsAt([[x, y], [x + 1, y]]));
  else if (tech === 'hyoso') reveal(cellsAt([[x, y], [x, y + 1], [x, y + 2]]));
  else if (tech === 'raigeki') reveal(cellsAt([[x, y], [w - 1 - x, h - 1 - y]]));
  else if (tech === 'inseki') {
    const bw = p.n === 4 ? 2 : 3, bh = 2;
    const bx = Math.floor(x / bw) * bw, by = Math.floor(y / bh) * bh;
    const box = [];
    for (let yy = by; yy < by + bh; yy++) for (let xx = bx; xx < bx + bw; xx++) box.push([xx, yy]);
    reveal(cellsAt(box));
  } else if (tech === 'mahouken' || tech === 'ryuusei') reveal(cellsAt(row));
  else if (tech === 'rensha') reveal(cellsAt([[x, y], [x + 1, y], [x + 2, y]]));
  else if (tech === 'kazeya') reveal(cellsAt([[x, y], [x, y - 1], [x, y + 1]]));
  else if (tech === 'kooriya') reveal(cellsAt([[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]));
  else if (tech === 'neraiuchi') {
    reveal(cellsAt([[x, y]]));
    const around = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) around.push([x + dx, y + dy]);
    t.hints.push({ tech, at: i, value: cellsAt(around).filter((c) => p.solution[c] === SLASH || p.solution[c] === BACK).length });
  } else return false;
  return true;
}

// ───── 召喚の巻物（部屋分け。工程7d） ─────
// 巻物の状態：{ kind: 'rooms', node, level, puzzle, placed: [置けた部屋の番号], wrong: [ミスした部屋の番号], mistakes, techs, hints }

// 部屋のあるマス → 部屋の番号
function roomAt(p, i) {
  return p.rooms.findIndex((r) => roomCells(r, p.w).includes(i));
}

// 長方形（2つの角のマス a・b）で部屋を切る。数字がちょうど1つの長方形だけ受け付ける。
// 答えと同じならその部屋が置け、違えばミスで正しい部屋が置かれる。
export function scrollRoom(state, a, b) {
  const sc = state.dojo?.scroll;
  if (!sc || sc.kind !== 'rooms') return { state, ok: false };
  const p = sc.puzzle;
  const N = p.w * p.h;
  if (!(a >= 0 && a < N && b >= 0 && b < N)) return { state, ok: false };
  const x0 = Math.min(a % p.w, b % p.w), x1 = Math.max(a % p.w, b % p.w);
  const y0 = Math.min(Math.floor(a / p.w), Math.floor(b / p.w)), y1 = Math.max(Math.floor(a / p.w), Math.floor(b / p.w));
  const rect = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  const cells = roomCells(rect, p.w);
  const taken = new Set(sc.placed.flatMap((k) => roomCells(p.rooms[k], p.w)));
  if (cells.some((c) => taken.has(c))) return { state, ok: false, reason: 'もう置いた部屋と重なる' };
  const inside = p.clues.map((c, k) => (cells.includes(c.at) ? k : -1)).filter((k) => k >= 0);
  if (inside.length !== 1) return { state, ok: false, reason: inside.length ? '数字が2つ以上ある' : '数字がない' };
  const k = inside[0];
  const s = clone(state);
  const t = s.dojo.scroll;
  const events = [];
  const r = p.rooms[k];
  t.placed.push(k);
  if (!(r.x === rect.x && r.y === rect.y && r.w === rect.w && r.h === rect.h)) {
    t.wrong.push(k);
    t.mistakes += 1;
    events.push({ type: 'miss' });
  }
  finishIfDone(s, events);
  return { state: s, ok: true, events };
}

// ───── 隠密の巻物（灯りを置く。工程7d） ─────
// 巻物の状態：{ kind: 'lamps', node, level, puzzle, placed: { マス: true }, xs: [自分の×], sureX: [分かった「置かない」], wrong, mistakes, techs, hints }

export function lampLeft(sc) {
  return sc.puzzle.lamps.filter((i) => !sc.placed[i]).length;
}

// 灯りを置く。答えでなければミスで、そのマスは確かな「置かない」になる。
export function scrollLamp(state, i) {
  const sc = state.dojo?.scroll;
  if (!sc || sc.kind !== 'lamps') return { state, ok: false };
  const p = sc.puzzle;
  if (!(i >= 0 && i < p.w * p.h) || p.wall[i] || sc.placed[i] || sc.sureX.includes(i) || sc.xs.includes(i)) return { state, ok: false };
  const s = clone(state);
  const t = s.dojo.scroll;
  const events = [];
  if (p.lamps.includes(i)) {
    t.placed[i] = true;
  } else {
    t.wrong.push(i);
    t.sureX.push(i);
    t.mistakes += 1;
    events.push({ type: 'miss' });
  }
  finishIfDone(s, events);
  return { state: s, ok: true, events };
}

function revealTech7d(t, tech, i) {
  const p = t.puzzle;
  const w = p.w, h = p.h;
  const x = i % w, y = Math.floor(i / w);
  const cellsAt = (list) => list.filter(([cx, cy]) => cx >= 0 && cy >= 0 && cx < w && cy < h).map(([cx, cy]) => cy * w + cx);
  const row = Array.from({ length: w }, (_, k) => [k, y]);
  if (t.kind === 'rooms') {
    const place = (cells) => {
      for (const c of cells) {
        const k = roomAt(p, c);
        if (k >= 0 && !t.placed.includes(k)) t.placed.push(k);
      }
    };
    if (tech === 'ookami') place(cellsAt([[x, y]]));
    else if (tech === 'hinosei') place(cellsAt([[x, y], [x + 1, y]]));
    else if (tech === 'kari') place(cellsAt([[x, y], [x, y + 1]]));
    else if (tech === 'ryuu') place(cellsAt(row));
    else if (tech === 'iwamori') { const r = p.rooms[roomAt(p, i)]; t.hints.push({ tech, at: i, value: r.w * r.h }); }
    else return false;
    return true;
  }
  const reveal = (cells) => {
    for (const c of cells) {
      if (p.wall[c] || t.placed[c] || t.sureX.includes(c)) continue;
      t.xs = t.xs.filter((j) => j !== c);
      if (p.lamps.includes(c)) t.placed[c] = true;
      else t.sureX.push(c);
    }
  };
  if (tech === 'dokuba') reveal(cellsAt([[x, y], [x + 1, y]]));
  else if (tech === 'kemuri') reveal(cellsAt([[x, y], [x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]));
  else if (tech === 'ansatsu') reveal(cellsAt(row));
  else if (tech === 'kagebunshin') reveal(cellsAt([[x, y], [w - 1 - x, h - 1 - y]]));
  else if (tech === 'kagenui') {
    const around = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) around.push([x + dx, y + dy]);
    t.hints.push({ tech, at: i, value: cellsAt(around).filter((c) => p.lamps.includes(c)).length });
  } else return false;
  return true;
}
