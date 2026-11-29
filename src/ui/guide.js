// 遊び方・手ほどき・開いたものの知らせ（遊んだ人の要望 1.1.0）。
// - 遊び方は項目のタブに分け、まだ開いていない段の項目は出さない。✕・枠の外・Esc で閉じる。いつも一番上から開く。
// - 手ほどき：最初の数手だけ、荷車の上に「次にすること」を1行出す。
// - ボスを倒して開いたものは窓で知らせ、その場所を光らせる（触ると消える）。
import { isOpen, region } from '../core/game.js';

const $ = (id) => document.getElementById(id);

// 開いたかどうか（遊び方の項目・手ほどき）。region:N は地域が開いたか。
function has(s, key) {
  if (!key) return true;
  const [what, arg] = key.split(':');
  if (what === 'region') return s.open.regions.includes(Number(arg));
  if (what === 'exit') return s.open.exits.includes(arg);
  return isOpen(s, key);
}

// 開いたものの説明と、光らせる場所
const SCHOOL_PUZZLE = { guard: '罠の推理', sword: 'ピクロス', magic: '属性の数独', bow: '鏡と光', summon: '部屋分け', stealth: '灯り' };
const SCHOOL_NAME = { guard: '守り', sword: '剣', magic: '魔法', bow: '弓', summon: '召喚', stealth: '隠密' };
function info(key) {
  const [what, arg] = key.split(':');
  if (what === 'region') return { name: `地域${arg}「${region(Number(arg)).name}」`, text: '上の「地域」の選び箱で選ぶと、次の出発から行ける（「帰る」ですぐ）。', at: ['.region-row'] };
  if (what === 'school') return { name: `${SCHOOL_NAME[arg]}の流派`, text: `修練場の巻物が「${SCHOOL_PUZZLE[arg]}」になる流派。新しい札を覚えられる。`, at: ['#dojo-side', '#tab-3'] };
  const T = {
    'exit:workshop': { name: '使い道「工房」', text: '素材を入れてためると、荷車を広げたり職人を鍛えたりできる。', at: ['#workshop', '[data-exit="workshop"]'] },
    'stage:forge': { name: '鍛冶場', text: '使い道「鍛冶の材料」に入れた素材で、武器・防具・アクセサリーを打つ。', at: ['#forge-side', '#tab-2'] },
    'crafter:merge': { name: 'まとめ職人', text: '荷車の物を自動でまとめる。工房で休ませたり、5個を待たせたりできる。', at: ['#workshop'] },
    'stage:dojo': { name: '修練場', text: '巻物（パズル）を解いて技を覚え、戦いで使う「技の並び」を組む。', at: ['#dojo-side', '#tab-3'] },
    'crafter:forge': { name: '鍛冶職人', text: 'あなたが手で打った一番の手順で、装備を打ち続ける（鍛冶場の装備の下で入り切り）。', at: ['#gear'] },
    disciple: { name: '門下生', text: 'あなたが一度解いた形の巻物を、自動で解いて節を上げる。', at: ['#disciple'] },
    split: { name: '振り分け', text: '荷車の物を、決めた割合で使い道へ自動で入れる。', at: ['#split'] },
  };
  return T[key] ?? null;
}

// 手ほどきの手順。done が真になるまで出す（need が開いてから）。
const STEPS = [
  { text: '同じ素材を<b>3つ</b>そろえて、1つをほかの2つの<b>上に重ねる</b>とまとまる（ドラッグ）。', done: (m, s) => m.tut.merge || s.cleared.length > 0 },
  { text: 'まとめた物を右の使い道<b>「鍛錬」</b>へドラッグ。レベルが上がって強くなる。', done: (m, s) => m.tut.grow || s.cleared.length > 0 },
  { text: '<b>「旅支度」</b>に入れると、勇者が長く冒険できる（切れると村へ帰る）。', done: (m, s) => m.tut.prep || s.cleared.length > 0 },
  { text: '道の終わりの<b>◆ボス</b>を倒そう。届かない・勝てないときは鍛錬で強くなる。', done: (m, s) => s.cleared.length > 0 },
  { need: 'stage:forge', text: '<b>鍛冶場</b>が開いた。使い道「鍛冶の材料」に素材を入れて、武器を打とう。', done: (m, s) => (s.stats.crafted ?? 0) > 0 },
  { need: 'stage:dojo', text: '<b>修練場</b>が開いた。節を選んで巻物（パズル）を解くと、技を覚える。', done: (m, s) => (s.stats.scrolls ?? 0) > 0 },
  { need: 'stage:dojo', text: '修練場の<b>技の並び</b>に札を並べると、戦いで使う。', done: (m, s) => Object.values(s.lineup?.byRegion ?? {}).some((l) => l.length > 0) },
];

export function createGuide({ getState, getMeta }) {
  const meta = () => {
    const m = getMeta();
    m.tut ??= {};
    m.newMarks ??= [];
    return m;
  };

  // ───── 窓：✕・枠の外のクリックで閉じる ─────
  for (const dlg of document.querySelectorAll('dialog')) {
    dlg.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) { dlg.close(); return; }
      if (e.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
    });
  }

  // ───── 遊び方 ─────
  const help = $('help');
  function showTab(id) {
    for (const b of help.querySelectorAll('.help-tabs [data-help]')) b.setAttribute('aria-selected', String(b.dataset.help === id));
    for (const sec of help.querySelectorAll('.help-body > section')) sec.hidden = sec.dataset.help !== id;
    help.querySelector('.help-body').scrollTop = 0;
  }
  help.querySelector('.help-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-help]');
    if (b) showTab(b.dataset.help);
  });
  function openHelp() {
    const s = getState();
    for (const el of help.querySelectorAll('[data-need]')) el.hidden = !has(s, el.dataset.need);
    showTab('basic');
    help.showModal();
    help.querySelector('.help-body').scrollTop = 0;
  }

  // ───── 開いたものの知らせ ─────
  function onEvents(events) {
    const keys = events.filter((e) => e.type === 'unlock' && info(e.key)).map((e) => e.key);
    if (!keys.length) return;
    const m = meta();
    for (const k of keys) if (!m.newMarks.includes(k)) m.newMarks.push(k);
    $('unlock-list').innerHTML = keys.map((k) => { const x = info(k); return `<li><b>${x.name}</b><br><span class="small">${x.text}</span></li>`; }).join('');
    const u = $('unlock');
    if (!u.open && !$('ending').open) u.showModal();
  }
  // 触ったら光を消す
  document.addEventListener('pointerdown', (e) => {
    const m = meta();
    if (!m.newMarks.length) return;
    m.newMarks = m.newMarks.filter((k) => !info(k)?.at.some((sel) => e.target.closest(sel)));
    lastMarks = '';
  }, true);

  // ───── 描く ─────
  let lastMarks = '';
  let lastCoach = '';
  function render() {
    const m = meta();
    const s = getState();
    // 光らせる所（描き直しで消えるので、印が変わったときと毎秒つけ直す）
    const key = m.newMarks.join(',') + '|' + Math.floor(performance.now() / 1000);
    if (key !== lastMarks) {
      lastMarks = key;
      const on = new Set();
      for (const k of m.newMarks) for (const sel of info(k)?.at ?? []) for (const el of document.querySelectorAll(sel)) on.add(el);
      for (const el of document.querySelectorAll('.is-new')) if (!on.has(el)) el.classList.remove('is-new');
      for (const el of on) el.classList.add('is-new');
    }
    // 手ほどき
    const step = m.tut.off ? null : STEPS.find((st) => has(s, st.need) && !st.done(m, s));
    const text = step?.text ?? '';
    if (text !== lastCoach) {
      lastCoach = text;
      $('coach').hidden = !text;
      $('coach-text').innerHTML = text ? `次にすること：${text}` : '';
    }
  }
  $('coach-skip').addEventListener('click', () => { meta().tut.off = true; lastCoach = null; });

  return {
    openHelp,
    onEvents,
    render,
    noteMove(merged) { if (merged) meta().tut.merge = true; },
    noteFeed(exit) { meta().tut[exit] = true; },
  };
}
