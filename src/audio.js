// 全息作战系统音效 + 背景音乐播放器（全部程序化合成，零外部音频文件）
// 音效：WebAudio 实时合成；内置曲目：生成式环境音乐；用户曲目：本地音频文件（blob）

let ctx = null, master = null, sfxBus = null, musicBus = null, reverbIn = null;

/* ---------------- 文件 → DataURL（用于打包进 HTML） ---------------- */
function fileToDataURL(f) {
  return new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => res(null);
    r.readAsDataURL(f);
  });
}

/* ---------------- 曲库持久化（IndexedDB，file:// 下可用） ---------------- */
const DB_NAME = 'gx_travel_music', STORE = 'tracks';
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    try {
      const q = indexedDB.open(DB_NAME, 1);
      q.onupgradeneeded = () => {
        const d = q.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
      };
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    } catch (e) { reject(e); }
  });
  return dbp;
}
async function idbPut(rec) {
  try {
    const d = await db();
    // 合并更新（如后来补了歌词），避免覆盖已存的 blob
    if (rec.keepBlob) {
      const old = await new Promise((res) => {
        const q = d.transaction(STORE, 'readonly').objectStore(STORE).get(rec.id);
        q.onsuccess = () => res(q.result); q.onerror = () => res(null);
      });
      if (old && old.blob) rec.blob = old.blob;
      delete rec.keepBlob;
    }
    return await new Promise((res, rej) => {
      const t = d.transaction(STORE, 'readwrite');
      t.objectStore(STORE).put(rec);
      t.oncomplete = res; t.onerror = () => rej(t.error);
    });
  } catch (_) {}
}
async function idbDel(id) {
  try { const d = await db(); return await new Promise((res) => {
    const t = d.transaction(STORE, 'readwrite');
    t.objectStore(STORE).delete(id); t.oncomplete = res; t.onerror = res;
  }); } catch (_) {}
}
async function idbAll() {
  try { const d = await db(); return await new Promise((res) => {
    const t = d.transaction(STORE, 'readonly');
    const q = t.objectStore(STORE).getAll();
    q.onsuccess = () => res(q.result || []); q.onerror = () => res([]);
  }); } catch (_) { return []; }
}
async function idbClear() {
  try { const d = await db(); return await new Promise((res) => {
    const t = d.transaction(STORE, 'readwrite');
    t.objectStore(STORE).clear(); t.oncomplete = res; t.onerror = res;
  }); } catch (_) {}
}
let noiseBuf = null;

const state = {
  inited: false,
  sfxOn: true,
  sfxVol: 1.6,          // 音效音量（0~2.5），默认高于 1 以便压过背景音乐
  musicVol: 0.42,
  playing: false,
  cur: 0,
  tracks: [],
  genStart: 0,
};

const listeners = new Set();
const emit = () => listeners.forEach((f) => { try { f(); } catch (_) {} });

/* ---------------- 基础 ---------------- */
function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.9;
  master.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = state.sfxOn ? state.sfxVol : 0;
  // 总线低通：削掉高频毛刺，声音更温润（原来的方波/锯齿波太"电子"太吵）
  const sfxLP = ctx.createBiquadFilter();
  sfxLP.type = 'lowpass'; sfxLP.frequency.value = 4600; sfxLP.Q.value = 0.4;
  sfxBus.connect(sfxLP); sfxLP.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = state.musicVol;
  const musLP = ctx.createBiquadFilter();
  musLP.type = 'lowpass'; musLP.frequency.value = 6800; musLP.Q.value = 0.4;
  musicBus.connect(musLP); musLP.connect(master);
  reverbIn = makeReverb(master);
  // 预生成 2 秒白噪声
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  state.inited = true;
  return ctx;
}

function makeReverb(dest) {
  const input = ctx.createGain();
  const d1 = ctx.createDelay(1.0), d2 = ctx.createDelay(1.0);
  d1.delayTime.value = 0.21; d2.delayTime.value = 0.37;
  const f1 = ctx.createGain(), f2 = ctx.createGain();
  f1.gain.value = 0.44; f2.gain.value = 0.38;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
  const wet = ctx.createGain(); wet.gain.value = 0.42;
  input.connect(d1); input.connect(d2);
  d1.connect(f1); f1.connect(lp); lp.connect(d2);
  d2.connect(f2); f2.connect(d1);
  d1.connect(wet); d2.connect(wet);
  wet.connect(dest);
  return input;
}

function resume() {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume().catch(() => {});
}

function tone({ f0, f1, dur = 0.1, type = 'sine', vol = 0.1, attack = 0.006, delay = 0, bus, dry }) {
  if (!ensure()) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(bus || sfxBus);
  if (!dry) g.connect(reverbIn);
  o.start(t0); o.stop(t0 + dur + 0.05);
}

function noise({ dur = 0.3, f0 = 800, f1, q = 1.5, vol = 0.12, type = 'bandpass', delay = 0, bus }) {
  if (!ensure()) return;
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0);
  if (f1) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.03, dur * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f); f.connect(g); g.connect(bus || sfxBus); g.connect(reverbIn);
  src.start(t0, Math.random()); src.stop(t0 + dur + 0.05);
}

/* ---------------- UI 交互音效 ----------------
   只做「鼠标操作界面 / 点击选项」的声音：短促、单音、干声、无旋律、不带混响尾巴。
   不做镜头飞行、导览上下电、系统启动这类带配乐感的音效（那会像 BGM）。 */
const sfx = {
  // 鼠标悬停到可点对象：极短的一声"嗒"
  hover() {
    if (!state.sfxOn) return;
    tone({ f0: 1320, dur: 0.028, vol: 0.055, attack: 0.002, dry: true });
  },
  // 点击：短促"嗒"
  click() {
    if (!state.sfxOn) return;
    tone({ f0: 880, dur: 0.045, vol: 0.085, attack: 0.003, dry: true });
  },
  // 切换类（开关/展开收起）：两声轻响
  toggle() {
    if (!state.sfxOn) return;
    tone({ f0: 990, dur: 0.03, vol: 0.065, attack: 0.002, dry: true });
    tone({ f0: 1320, dur: 0.03, vol: 0.055, attack: 0.002, delay: 0.045, dry: true });
  },
  // 选中列表项 / 筛选项
  select() {
    if (!state.sfxOn) return;
    tone({ f0: 1175, dur: 0.035, vol: 0.070, attack: 0.002, dry: true });
  },
};

/* ---------------- 生成式环境音乐 ---------------- */
const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  mixo: [0, 2, 4, 5, 7, 9, 10],
};

const GEN = [
  { id: 'g1', name: '全息指挥中心 · 待机', bpm: 60, root: 110.00, scale: 'minor',
    prog: [0, 5, 3, 4], padWave: 'sawtooth', cutoff: 720, arpDiv: 2, arpWave: 'triangle',
    arpOct: 2, bell: 0.22, bass: true },
  { id: 'g2', name: '深空巡航', bpm: 70, root: 98.00, scale: 'dorian',
    prog: [0, 3, 6, 4], padWave: 'triangle', cutoff: 1100, arpDiv: 3, arpWave: 'sine',
    arpOct: 2, bell: 0.38, bass: true },
  { id: 'g3', name: '星图扫描', bpm: 82, root: 130.81, scale: 'lydian',
    prog: [0, 4, 1, 5], padWave: 'sawtooth', cutoff: 1500, arpDiv: 4, arpWave: 'triangle',
    arpOct: 3, bell: 0.5, bass: true },
  { id: 'g4', name: '边境警戒', bpm: 90, root: 87.31, scale: 'phrygian',
    prog: [0, 1, 0, 6], padWave: 'sawtooth', cutoff: 900, arpDiv: 4, arpWave: 'square',
    arpOct: 2, bell: 0.14, bass: true },
  { id: 'g5', name: '黎明部署', bpm: 64, root: 146.83, scale: 'mixo',
    prog: [0, 5, 3, 4], padWave: 'sine', cutoff: 1800, arpDiv: 2, arpWave: 'sine',
    arpOct: 3, bell: 0.6, bass: false },
];

function degFreq(t, d, oct = 0) {
  const sc = SCALES[t.scale], n = sc.length;
  const o = Math.floor(d / n) + oct;
  const i = ((d % n) + n) % n;
  return t.root * Math.pow(2, (sc[i] + 12 * o) / 12);
}

function padVoice(freq, t0, dur, t) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.075, t0 + 1.4);
  g.gain.setValueAtTime(0.075, t0 + dur - 0.3);
  g.gain.linearRampToValueAtTime(0.0001, t0 + dur + 1.9);
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = t.cutoff; f.Q.value = 0.6;
  [-8, 0, 8].forEach((det) => {
    const o = ctx.createOscillator();
    o.type = t.padWave; o.frequency.value = freq; o.detune.value = det;
    o.connect(f); o.start(t0); o.stop(t0 + dur + 2.0);
  });
  f.connect(g); g.connect(musicBus); g.connect(reverbIn);
}

function arpVoice(freq, t0, t) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.085, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
  const o = ctx.createOscillator();
  o.type = t.arpWave; o.frequency.value = freq;
  o.connect(g); g.connect(musicBus); g.connect(reverbIn);
  o.start(t0); o.stop(t0 + 0.65);
}

function bellVoice(freq, t0) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.055, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.4);
  [[1, 1], [2.01, 0.4], [3.02, 0.16]].forEach(([m, v]) => {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq * m;
    const gg = ctx.createGain(); gg.gain.value = v;
    o.connect(gg); gg.connect(g); o.start(t0); o.stop(t0 + 2.5);
  });
  g.connect(musicBus); g.connect(reverbIn);
}

function bassVoice(freq, t0, dur) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.15, t0 + 0.6);
  g.gain.setValueAtTime(0.15, t0 + dur - 0.5);
  g.gain.linearRampToValueAtTime(0.0001, t0 + dur + 1.0);
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
  o.connect(g); g.connect(musicBus);
  o.start(t0); o.stop(t0 + dur + 1.1);
}

let timer = null, nextChord = 0, nextArp = 0, chordIdx = 0, arpStep = 0, curGen = null;

function stopGen() {
  if (timer) { clearInterval(timer); timer = null; }
  curGen = null;
}

function schedule() {
  if (!state.playing || !curGen) return;
  const t = curGen, beat = 60 / t.bpm, chordDur = beat * 4;
  const horizon = ctx.currentTime + 0.6;
  while (nextChord < horizon) {
    const d = t.prog[chordIdx % t.prog.length];
    [0, 2, 4].forEach((s) => padVoice(degFreq(t, d + s, 1), nextChord, chordDur, t));
    if (t.bass) bassVoice(degFreq(t, d, -1), nextChord, chordDur);
    chordIdx++;
    nextChord += chordDur;
  }
  const arpDur = beat / t.arpDiv;
  while (nextArp < horizon) {
    const d = t.prog[(chordIdx - 1 + t.prog.length) % t.prog.length];
    const pat = [0, 2, 4, 7, 4, 2, 5, 4];
    arpVoice(degFreq(t, d + pat[arpStep % pat.length], t.arpOct), nextArp, t);
    if (Math.random() < t.bell * 0.5) {
      bellVoice(degFreq(t, d + [4, 7, 9, 11][Math.floor(Math.random() * 4)], t.arpOct + 1), nextArp + arpDur * 0.5);
    }
    arpStep++;
    nextArp += arpDur;
  }
}

function startGen(t) {
  stopGen();
  curGen = t;
  chordIdx = 0; arpStep = 0;
  nextChord = ctx.currentTime + 0.12;
  nextArp = ctx.currentTime + 0.5;
  state.genStart = ctx.currentTime;
  timer = setInterval(schedule, 110);
  schedule();
}

/* ---------------- LRC 歌词 ---------------- */
function parseLrc(text) {
  const lines = [];
  const meta = {};
  const re = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  text.split(/\r?\n/).forEach((raw) => {
    const line = raw.trim();
    if (!line) return;
    const tm = line.match(/^\[(ti|ar|al|by):(.*)\]$/i);
    if (tm) { meta[tm[1].toLowerCase()] = tm[2].trim(); return; }
    re.lastIndex = 0;
    let m, last = 0;
    const stamps = [];
    while ((m = re.exec(line))) {
      const ms = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) : 0;
      stamps.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + ms / 1000);
      last = re.lastIndex;
    }
    const txt = line.slice(last).trim();
    if (stamps.length) stamps.forEach((t) => lines.push({ t, text: txt }));
    else if (txt) lines.push({ t: -1, text: txt });
  });
  lines.sort((a, b) => a.t - b.t);
  return { lines, meta };
}

/** 归一化曲名，用于把 .lrc 配对到同名音轨 */
const normName = (n) => n.toLowerCase().replace(/\.[^.]+$/, '')
  .replace(/[\s_\-—·•()（）【】\[\]【】'\".,，。!！?？]/g, '');

/* ---------------- 播放器 ---------------- */
function stopAll() {
  stopGen();
  state.tracks.forEach((tr) => { if (tr.el) { try { tr.el.pause(); } catch (_) {} } });
}

function playCurrent() {
  if (!ensure()) return;
  resume();
  const tr = state.tracks[state.cur];
  if (!tr) { emit(); return; }
  stopAll();
  state.playing = true;
  if (tr.kind === 'gen') startGen(tr.gen);
  else {
    // 恢复的曲目在 init 时 AudioContext 尚未创建，此处惰性接入
    if (!tr._wired) {
      try {
        const src = ctx.createMediaElementSource(tr.el);
        src.connect(musicBus);
        tr._wired = true;
      } catch (_) {}
    }
    tr.el.currentTime = 0;
    tr.el.play().catch(() => {});
  }
  emit();
}

function pause() {
  stopAll();
  state.playing = false;
  emit();
}

const music = {
  toggle() { state.playing ? pause() : playCurrent(); },
  play() { playCurrent(); },
  pause() { pause(); },
  next() {
    if (!state.tracks.length) { emit(); return; }
    state.cur = (state.cur + 1) % state.tracks.length; playCurrent();
  },
  prev() {
    if (!state.tracks.length) { emit(); return; }
    state.cur = (state.cur - 1 + state.tracks.length) % state.tracks.length; playCurrent();
  },
  select(i) { if (i < 0 || i >= state.tracks.length) return; state.cur = i; playCurrent(); },
  setVolume(v) {
    state.musicVol = Math.max(0, Math.min(1, v));
    if (musicBus) musicBus.gain.value = state.musicVol;
    emit();
  },
  get progress() {
    const tr = state.tracks[state.cur];
    if (!tr) return { t: 0, dur: 0 };
    if (tr.kind === 'file' && tr.el && isFinite(tr.el.duration)) return { t: tr.el.currentTime, dur: tr.el.duration };
    const beat = 60 / (tr.gen ? tr.gen.bpm : 60);
    const cyc = beat * 4 * (tr.gen ? tr.gen.prog.length : 1);
    const t = ctx ? ctx.currentTime - state.genStart : 0;
    return { t: Math.max(0, t % cyc), dur: cyc, loop: true };
  },
  /** 把本地文件加入播放器：音频建轨，.lrc 歌词配对到同名音轨 */
  addFiles(files) {
    if (!files || !files.length) return { audio: 0, lyrics: 0 };
    if (!ensure()) return { audio: 0, lyrics: 0 };
    let nAudio = 0, nLrc = 0;
    const pending = state.pendingLrc || (state.pendingLrc = {});
    const lrcFiles = [];

    [...files].forEach((f) => {
      const isLrc = /\.lrc$/i.test(f.name) || f.type === 'text/plain' && /\.lrc$/i.test(f.name);
      if (isLrc) { lrcFiles.push(f); return; }
      // 只接受常见歌曲格式；MIME 为 audio/* 但扩展名不在白名单的也拒绝
      const extOk = /\.(mp3|wav|flac|m4a|aac|ogg)$/i.test(f.name);
      if (!extOk) return;
      const url = URL.createObjectURL(f);
      const el = new Audio();
      el.src = url; el.preload = 'auto'; el.loop = false;
      const tr = { id: 'f' + Date.now() + '_' + nAudio, kind: 'file',
        name: f.name.replace(/\.[^.]+$/, ''), el, url, size: f.size, lrc: null, _blob: f };
      el.addEventListener('ended', () => {
        if (state.playing && state.tracks[state.cur] === tr) music.next();
      });
      el.addEventListener('error', () => {
        tr.error = '此格式浏览器无法解码';
        emit();
        // 当前曲目无法解码时自动跳到下一首，避免卡在"播放中但无声"
        if (state.playing && state.tracks[state.cur] === tr) {
          setTimeout(() => { if (state.tracks[state.cur] === tr) music.next(); }, 400);
        }
      });
      // 本地歌曲直连音乐总线，不进混响（之前接了 reverbIn 导致明显回响/尾音）
      try { const src = ctx.createMediaElementSource(el); src.connect(musicBus); tr._wired = true; }
      catch (_) {}
      // 之前先加入的同名歌词
      const key = normName(tr.name);
      if (pending[key]) { tr.lrc = pending[key]; delete pending[key]; }
      state.tracks.push(tr);
      // 持久化：把原始 File（Blob）存进 IndexedDB，下次打开可恢复
      idbPut({ id: tr.id, name: tr.name, blob: f, lrcText: null });
      nAudio++;
    });

    // 处理 .lrc：配对到已存在的同名音轨，否则暂存等后续音频
    return Promise.all(lrcFiles.map((f) => f.text().then((t) => ({ f, t })))).then((arr) => {
      arr.forEach(({ f, t }) => {
        const parsed = parseLrc(t);
        if (!parsed.lines.length) return;
        const key = normName(f.name);
        const hit = state.tracks.find((tr) => normName(tr.name) === key && !tr.lrc);
        if (hit) {
          hit.lrc = parsed;
          idbPut({ id: hit.id, name: hit.name, blob: hit._blob || null, lrcText: t, keepBlob: true });
        }
        else {
          pending[key] = parsed;
          idbPut({ id: 'lrc_' + key, name: key, lrcText: t, orphan: true });
        }
        nLrc++;
      });
      if (nAudio || nLrc) emit();
      return { audio: nAudio, lyrics: nLrc };
    });
  },
  /** 当前曲目的歌词进度：返回 {prev,cur,next,has} */
  lyricAt(t) {
    const tr = state.tracks[state.cur];
    if (!tr || !tr.lrc || !tr.lrc.lines.length) return { has: false };
    const L = tr.lrc.lines.filter((x) => x.t >= 0);
    if (!L.length) return { has: true, prev: '', cur: tr.lrc.lines.map((x) => x.text).join(' '), next: '' };
    let i = -1;
    for (let k = 0; k < L.length; k++) { if (L[k].t <= t) i = k; else break; }
    return {
      has: true,
      prev: i > 0 ? L[i - 1].text : '',
      cur: i >= 0 ? L[i].text : '',
      next: i + 1 < L.length ? L[i + 1].text : '',
      idx: i, total: L.length,
    };
  },
  /** 删除指定曲目（自动处理正在播放的情况） */
  remove(i) {
    if (i < 0 || i >= state.tracks.length) return false;
    const [tr] = state.tracks.splice(i, 1);
    if (tr && tr.id) idbDel(tr.id);
    try {
      if (tr.el) { tr.el.pause(); tr.el.src = ''; tr.el.load?.(); }
      if (tr.url) URL.revokeObjectURL(tr.url);
    } catch (_) {}
    if (!state.tracks.length) {
      pause();
    } else if (state.playing) {
      if (i < state.cur) state.cur--;
      if (state.cur >= state.tracks.length) state.cur = 0;
      playCurrent();
    } else if (state.cur >= state.tracks.length) {
      state.cur = 0;
    }
    emit();
    return true;
  },
  /** 一键清空所有曲目 */
  clearAll() {
    if (!state.tracks.length) return 0;
    const n = state.tracks.length;
    pause();
    idbClear();
    state.tracks.forEach((tr) => {
      try {
        if (tr.el) { tr.el.pause(); tr.el.src = ''; tr.el.load?.(); }
        if (tr.url) URL.revokeObjectURL(tr.url);
      } catch (_) {}
    });
    state.tracks.length = 0;
    state.cur = 0;
    emit();
    return n;
  },
  /** 递归扫描一个目录句柄（限制深度与数量，避免卡死） */
  async scanDirectory(handle) {
    if (!handle) return { audio: 0, lyrics: 0 };
    ensure();
    const files = [];
    const walk = async (h, depth) => {
      if (depth > 3 || files.length >= 600) return;
      try {
        for await (const e of h.values()) {
          if (files.length >= 600) break;
          if (e.kind === 'file') files.push(await e.getFile());
          else if (e.kind === 'directory' && depth < 3) await walk(e, depth + 1);
        }
      } catch (_) {}
    };
    await walk(handle, 0);
    return await music.addFiles(files);   // addFiles 是 music 对象的方法，不能裸调用
  },
  /** 导出曲库为可嵌入 HTML 的纯数据（含音频 base64） */
  async exportLibrary() {
    const out = [];
    for (const t of state.tracks) {
      if (t.kind !== 'file') continue;
      let data = null;
      try { data = t._dataURL || await fileToDataURL(t._blob || t.el.src ? (t._blob || null) : null); } catch (_) {}
      if (!data && t._blob) data = await fileToDataURL(t._blob);
      out.push({ name: t.name, data, lrc: t.lrc ? t.lrc.lines : null });
    }
    return out;
  },
  /** 从内嵌数据恢复曲目（无 IndexedDB 依赖） */
  loadEmbedded(list) {
    if (!Array.isArray(list) || !list.length) return 0;
    let n = 0;
    list.forEach((r) => {
      if (!r.data) return;
      const url = r.data;
      const el = new Audio(); el.src = url; el.preload = 'auto';
      const tr = { id: 'e' + Date.now() + '_' + n, kind: 'file',
        name: r.name, el, url, size: 0, _wired: false,
        lrc: r.lrc ? { lines: r.lrc, meta: {} } : null };
      el.addEventListener('ended', () => {
        if (state.playing && state.tracks[state.cur] === tr) music.next();
      });
      state.tracks.push(tr);
      n++;
    });
    if (n) emit();
    return n;
  },
  get tracks() { return state.tracks; },
  get cur() { return state.cur; },
  get playing() { return state.playing; },
  get volume() { return state.musicVol; },
};

const audio = {
  sfx,
  music,
  state,
  /** 内部节点（仅供实测电平用） */
  get _ctx() { return ctx; },
  get _master() { return master; },
  resume,
  get ready() { return !!ctx; },
  get suspended() { return !ctx || ctx.state === 'suspended'; },
  setSfx(on) {
    state.sfxOn = !!on;
    if (sfxBus) sfxBus.gain.value = state.sfxOn ? state.sfxVol : 0;
    emit();
  },
  /** 独立音效音量 0~2.5（与背景音乐音量分离） */
  setSfxVolume(v) {
    state.sfxVol = Math.max(0, Math.min(2.5, v));
    if (sfxBus) sfxBus.gain.value = state.sfxOn ? state.sfxVol : 0;
    emit();
  },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  async init() {
    // 不预置内置曲目；从 IndexedDB 恢复用户此前添加的歌曲
    const recs = await idbAll();
    const pendingLrc = {};
    recs.filter((r) => r.orphan && r.lrcText).forEach((r) => {
      try { pendingLrc[normName(r.name)] = parseLrc(r.lrcText); } catch (_) {}
    });
    for (const r of recs.filter((x) => x.blob && !x.orphan)) {
      const url = URL.createObjectURL(r.blob);
      const el = new Audio(); el.src = url; el.preload = 'auto';
      const tr = { id: r.id, kind: 'file', name: r.name, el, url,
        size: r.blob.size, _blob: r.blob, lrc: null };
      el.addEventListener('ended', () => {
        if (state.playing && state.tracks[state.cur] === tr) music.next();
      });
      el.addEventListener('error', () => { tr.error = '此格式浏览器无法解码'; emit(); });
      try { const src = ctx ? ctx.createMediaElementSource(el) : null; if (src) src.connect(musicBus); }
      catch (_) {}
      const lk = normName(r.name);
      if (r.lrcText) { try { tr.lrc = parseLrc(r.lrcText); } catch (_) {} }
      else if (pendingLrc[lk]) { tr.lrc = pendingLrc[lk]; }
      state.tracks.push(tr);
    }
    emit();
  },
};

export default audio;
