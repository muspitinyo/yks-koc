'use strict';
/* YKS Koçum: 30 günlük TYT programı için takip uygulaması. Bütün veriler telefonda (IndexedDB). */

// ---------- Yardımcılar ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const todayStr = () => window.__TODAY || ymd(new Date());
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const GUN_KISA = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const fmtLong = s => { const d = parseD(s); return `${d.getDate()} ${AYLAR[d.getMonth()]} ${GUNLER[d.getDay()]}`; };
const fmtShort = s => { const d = parseD(s); return `${d.getDate()} ${AYLAR[d.getMonth()].slice(0, 3)}`; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const net = (d, y) => Math.round((d - y / 4) * 100) / 100;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2200); }

// ---------- Veri katmanı (IndexedDB) ----------
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('yks-koc', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore('kv');
        db.createObjectStore('wrongs', { keyPath: 'id' });
        db.createObjectStore('notes', { keyPath: 'date' });
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode); const s = t.objectStore(store);
      let out; const r = fn(s); if (r) r.onsuccess = () => (out = r.result);
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  },
  get: (store, key) => DB.tx(store, 'readonly', s => s.get(key)),
  all: store => DB.tx(store, 'readonly', s => s.getAll()),
  put: (store, val, key) => DB.tx(store, 'readwrite', s => (key === undefined ? s.put(val) : s.put(val, key))),
  del: (store, key) => DB.tx(store, 'readwrite', s => s.delete(key)),
  clear: store => DB.tx(store, 'readwrite', s => s.clear()),
};

// state: ayarlar, tamamlanan görevler, soru sayıları
let S = null;
const defaultState = () => ({
  v: 1,
  settings: { start: CONFIG.DEFAULT_START, rev: CONFIG.DEFAULT_REV, name: 'Şef', accent: 'bordo', theme: 'system', notif: { sabah: '07:00', aksam: '20:00' } },
  done: {},   // görevId -> tamamlandığı gün (YYYY-MM-DD)
  stats: {},  // gün -> görevId -> {d, y, b}
  time: {},   // gün -> görevId -> çalışılan ms
  timer: null, // {taskId, startedAt} çalışan zamanlayıcı
});
const save = () => DB.put('kv', S, 'state');

// ---------- Program takvimi ----------
// Başlangıçtan itibaren her gün sırayla: tekrar günü (seçilen hafta sonu günü) ya da sıradaki ders günü.
let CAL = null;
function buildCal() {
  const { start, rev } = S.settings;
  const byDate = {}, days = [];
  let n = 0, k = 0, d = start;
  while (n < PROGRAM.length) {
    const wd = parseD(d).getDay();
    const item = wd === rev ? { type: 'tekrar', k: ++k, date: d } : { type: 'ders', n: ++n, date: d };
    byDate[d] = item; days.push(item); d = addDays(d, 1);
  }
  const tasks = {}; // görevId -> görev
  for (const it of days) for (const t of tasksOf(it)) tasks[t.id] = t;
  CAL = { byDate, days, tasks, end: days[days.length - 1].date };
}
function tasksOf(it) {
  if (it.type === 'ders') {
    return PROGRAM[it.n - 1].blocks.map((b, i) => ({
      id: `L${it.n}-${i}`, date: it.date, ders: it.n, ...b,
      soruGirisi: b.konu !== 'Yanlış defteri',
    }));
  }
  return [{
    id: `R${it.k}`, date: it.date, tekrar: it.k, dk: null, alan: 'Tekrar', konu: `Haftalık tekrar (${it.k})`,
    soru: '', detay: 'Haftanın bütün konularını ve yanlışlarını gözden geçir. İçeriği sen belirlersin.', soruGirisi: false, isReview: true,
  }];
}
const tasksOnDate = d => (CAL.byDate[d] ? tasksOf(CAL.byDate[d]) : []);
// Bugüne kadar yapılmamış, önceki günlerden devreden görevler
// Yanlış defteri devretmez (Şef'in kararı); diğer bloklar bitene kadar devreder.
const rollsOver = t => t.konu !== 'Yanlış defteri';
const carried = d => Object.values(CAL.tasks).filter(t => t.date < d && rollsOver(t) && (!S.done[t.id] || S.done[t.id] >= d));
// Bir gün serisini sayar: o güne kadar planlanmış bütün görevler o günün sonunda bitmişse
function dayComplete(d) {
  if (d < S.settings.start || d > CAL.end) return null; // program dışı: nötr
  for (const t of Object.values(CAL.tasks)) {
    if (t.date > d || (t.date < d && !rollsOver(t))) continue;
    const dd = S.done[t.id];
    if (!dd || dd > d) return false;
  }
  return true;
}
function streak() {
  const today = todayStr();
  let cur = 0, d = today;
  if (dayComplete(d) === true) cur++;
  d = addDays(d, -1);
  while (true) {
    const c = dayComplete(d);
    if (c !== true) break;
    cur++; d = addDays(d, -1);
  }
  // En uzun seri
  let best = 0, run = 0;
  for (let x = S.settings.start; x <= today && x <= CAL.end; x = addDays(x, 1)) {
    if (dayComplete(x)) { run++; best = Math.max(best, run); } else run = 0;
  }
  return { cur, best };
}
function daysToExam() {
  const ms = new Date(CONFIG.EXAM) - new Date();
  return Math.max(0, Math.ceil(ms / 86400000));
}
// Hafta: tekrar gününde biten 7 günlük dilim
function weekOf(d) {
  const rev = S.settings.rev; let e = d;
  while (parseD(e).getDay() !== rev) e = addDays(e, 1);
  return { start: addDays(e, -6), end: e };
}

// ---------- Fotoğraf küçültme ----------
async function compress(file, max = 1400, q = 0.72) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * r); c.height = Math.round(img.naturalHeight * r);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  } finally { URL.revokeObjectURL(url); }
}
function pickImages(multiple = true) {
  return new Promise(res => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = multiple;
    i.onchange = () => res([...i.files]); i.click();
  });
}

// ---------- Ortak parçalar ----------
function statsFor(date, id) { return (S.stats[date] || {})[id] || { d: 0, y: 0, b: 0 }; }
function sumStats(list) { return list.reduce((a, s) => ({ d: a.d + s.d, y: a.y + s.y, b: a.b + s.b }), { d: 0, y: 0, b: 0 }); }
// Bir tarih aralığındaki bütün soru girişleri, konuya göre toplanmış
function statsByTopic(from, to) {
  const m = new Map();
  for (const [date, byId] of Object.entries(S.stats)) {
    if (date < from || date > to) continue;
    for (const [id, s] of Object.entries(byId)) {
      const t = CAL.tasks[id]; if (!t) continue;
      if (!s.d && !s.y && !s.b) continue;
      const key = `${t.alan} · ${t.konu}`;
      const cur = m.get(key) || { alan: t.alan, konu: t.konu, d: 0, y: 0, b: 0, first: id };
      cur.d += s.d; cur.y += s.y; cur.b += s.b; m.set(key, cur);
    }
  }
  return [...m.values()];
}
function sumTable(rows, emptyMsg) {
  if (!rows.length) return `<p class="muted small">${emptyMsg}</p>`;
  const tot = sumStats(rows);
  return `<table class="sum"><thead><tr><th>Konu</th><th class="d-c">D</th><th class="y-c">Y</th><th class="b-c">B</th><th>Net</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${esc(r.konu)}<div class="muted small">${esc(r.alan)}</div></td><td>${r.d}</td><td>${r.y}</td><td>${r.b}</td><td>${net(r.d, r.y)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>Toplam (${tot.d + tot.y + tot.b} soru)</td><td class="d-c">${tot.d}</td><td class="y-c">${tot.y}</td><td class="b-c">${tot.b}</td><td>${net(tot.d, tot.y)}</td></tr></tfoot></table>`;
}
function thumbsHtml(list, withCap = true) {
  if (!list.length) return '';
  return `<div class="thumbs">${list.map(w => `<button class="thumb" data-wrong="${w.id}"><img loading="lazy" src="${w.img}" alt="">
    ${w.solved ? '<span class="solved">✓</span>' : ''}${withCap ? `<span class="cap">${esc(w.konu)}<br>${fmtShort(w.date)}</span>` : ''}</button>`).join('')}</div>`;
}
// ---------- Zamanlayıcı ----------
// Başlangıç anı saklanır; uygulama kapansa da süre doğru akar. Duraklatınca süre o günün kaydına yazılır.
const fmtDur = ms => { const t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), sec = t % 60; return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`; };
const fmtMin = ms => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} sa ${m % 60} dk` : `${m} dk`; };
const runningMs = () => (S.timer ? Math.max(0, Date.now() - S.timer.startedAt) : 0);
function loggedMs(id) { let ms = 0; for (const day of Object.values(S.time)) ms += day[id] || 0; return ms; }
const taskMs = id => loggedMs(id) + (S.timer && S.timer.taskId === id ? runningMs() : 0);
function dayMs(from, to = from) {
  let ms = 0;
  for (const [d, byId] of Object.entries(S.time)) if (d >= from && d <= to) for (const v of Object.values(byId)) ms += v;
  if (S.timer && todayStr() >= from && todayStr() <= to) ms += runningMs();
  return ms;
}
function stopTimer() {
  if (!S.timer) return;
  const day = (S.time[todayStr()] ||= {});
  day[S.timer.taskId] = (day[S.timer.taskId] || 0) + runningMs();
  S.timer = null;
}
let audioCtx = null;
function unlockAudio() { try { audioCtx ||= new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch {} }
function alarm() {
  try {
    unlockAudio(); const t0 = audioCtx.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
      const t = t0 + i * 0.45; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.start(t); o.stop(t + 0.32);
    }
  } catch {}
  navigator.vibrate?.([300, 150, 300, 150, 300]);
}
async function timerAction(act, id) {
  if (act === 'start') { unlockAudio(); stopTimer(); const t = CAL.tasks[id]; S.timer = { taskId: id, startedAt: Date.now(), alerted: !!(t && t.dk && loggedMs(id) >= t.dk * 60000) }; }
  if (act === 'pause') stopTimer();
  if (act === 'finish') { if (S.timer && S.timer.taskId === id) stopTimer(); if (!S.done[id]) S.done[id] = todayStr(); toast(`Bitti · ${fmtMin(loggedMs(id))}`); }
  await save(); render();
}
function timerHtml(t) {
  const run = S.timer && S.timer.taskId === t.id; const ms = taskMs(t.id); const plan = t.dk ? t.dk * 60000 : 0;
  return `<div class="timer ${run ? 'run' : ''}">
    <span class="clock ${plan && ms > plan ? 'over' : ''}" data-clock="${t.id}">${fmtDur(ms)}</span>${plan ? `<span class="small muted"> / ${t.dk}:00</span>` : ''}
    <span class="grow"></span>
    ${run ? `<button class="btn sm ghost" data-timer="pause" data-id="${t.id}">⏸ Duraklat</button>`
      : `<button class="btn sm ${S.done[t.id] ? 'ghost' : ''}" data-timer="start" data-id="${t.id}">▶ ${ms ? 'Devam' : 'Başlat'}</button>`}
    ${(run || ms) && !S.done[t.id] ? `<button class="btn sm ghost" data-timer="finish" data-id="${t.id}">■ Bitir</button>` : ''}
  </div>`;
}
// Ekrandaki saatleri her saniye güncelle
setInterval(() => {
  if (!S || !S.timer) return;
  const id = S.timer.taskId, t = CAL.tasks[id];
  const ms = taskMs(id);
  for (const el of $$(`[data-clock="${id}"]`)) { el.textContent = fmtDur(ms); if (t && t.dk) el.classList.toggle('over', ms > t.dk * 60000); }
  if (t && t.dk && ms >= t.dk * 60000 && S.timer.alerted !== true) {
    S.timer.alerted = true; save(); alarm(); toast(`⏰ ${t.konu}: ${t.dk} dakika doldu`);
  }
  for (const el of $$('[data-clock-today]')) el.textContent = fmtMin(dayMs(todayStr()));
}, 1000);
function timerBar() {
  let bar = $('#timerbar');
  if (!S.timer) { if (bar) bar.remove(); return; }
  const t = CAL.tasks[S.timer.taskId]; if (!t) { S.timer = null; save(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'timerbar'; document.body.appendChild(bar); bar.onclick = e => { const b = e.target.closest('[data-timer]'); if (b) timerAction(b.dataset.timer, b.dataset.id); }; }
  bar.innerHTML = `<div class="grow"><div class="small">${esc(t.alan)} · çalışılıyor</div><b>${esc(t.konu)}</b></div>
    <span class="clock" data-clock="${t.id}">${fmtDur(taskMs(t.id))}</span>
    <button class="btn sm ghost" data-timer="pause" data-id="${t.id}">⏸</button><button class="btn sm ghost" data-timer="finish" data-id="${t.id}">■</button>`;
}

function taskCard(t, viewDate, opts = {}) {
  const doneOn = S.done[t.id];
  const late = !doneOn && t.date < viewDate && rollsOver(t);
  const st = statsFor(viewDate, t.id);
  const meta = [t.dk ? `${t.dk} dk` : '', t.alan].filter(Boolean).join(' · ');
  return `<div class="task ${doneOn ? 'done' : ''} ${late ? 'late' : ''}" data-task="${t.id}">
    <div class="task-head">
      <button class="check" data-toggle="${t.id}" aria-label="Tamamlandı">${doneOn ? '✓' : ''}</button>
      <div class="grow">
        <div class="small muted">${esc(meta)}${t.ders ? ` · Ders ${t.ders}` : ''}</div>
        <div class="task-title">${esc(t.konu)}</div>
        <div class="small">${esc(t.detay)}</div>
        <div style="margin-top:4px">${late ? `<span class="tag late">${fmtShort(t.date)} gününden devretti</span>` : ''}
          ${t.soru ? `<span class="tag">TYT'de ${esc(t.soru)}</span>` : ''}
          ${doneOn && doneOn !== t.date ? `<span class="tag ok">${fmtShort(doneOn)} bitti</span>` : ''}
          ${st.d + st.y + st.b ? `<span class="tag ok">${st.d}D ${st.y}Y ${st.b}B</span>` : ''}</div>
      </div>
    </div>
    ${!opts.readonly && viewDate === todayStr() ? `<div class="task-body">${timerHtml(t)}</div>` : (taskMs(t.id) ? `<div class="task-body small muted">⏱ ${fmtMin(taskMs(t.id))} çalışıldı</div>` : '')}
    ${t.isReview ? `<div class="task-body"><a class="btn sm" href="#/hafta/${t.date}">Haftalık tekrar ekranı</a></div>` : ''}
    ${t.soruGirisi && !opts.readonly ? `<div class="task-body">
      <button class="expand" data-expand="${t.id}">Soru gir / yanlış ekle ▾</button>
      <div class="entry" data-entry="${t.id}" hidden>
        <div class="dyb">
          <div class="d"><label class="d-c">Doğru</label><input inputmode="numeric" pattern="[0-9]*" type="number" min="0" data-stat="d" value="${st.d || ''}"></div>
          <div class="y"><label class="y-c">Yanlış</label><input inputmode="numeric" pattern="[0-9]*" type="number" min="0" data-stat="y" value="${st.y || ''}"></div>
          <div class="b"><label class="b-c">Boş</label><input inputmode="numeric" pattern="[0-9]*" type="number" min="0" data-stat="b" value="${st.b || ''}"></div>
        </div>
        <div class="small muted">${fmtShort(viewDate)} gününe kaydedilir.</div>
        <div class="thumbs-slot" data-thumbs="${t.id}"></div>
        <button class="btn ghost sm" data-addwrong="${t.id}">📷 Yanlış soru fotoğrafı ekle</button>
      </div></div>` : ''}
  </div>`;
}

// Görev kartlarının olayları (her ekranda aynı)
function bindTasks(root, viewDate, rerender) {
  root.addEventListener('click', async e => {
    const tm = e.target.closest('[data-timer]');
    if (tm) return timerAction(tm.dataset.timer, tm.dataset.id);
    const tg = e.target.closest('[data-toggle]');
    if (tg) {
      const id = tg.dataset.toggle;
      if (S.done[id]) delete S.done[id]; else { if (S.timer && S.timer.taskId === id) stopTimer(); S.done[id] = todayStr(); }
      await save(); rerender(); return;
    }
    const ex = e.target.closest('[data-expand]');
    if (ex) {
      const box = root.querySelector(`[data-entry="${ex.dataset.expand}"]`);
      box.hidden = !box.hidden; ex.textContent = box.hidden ? 'Soru gir / yanlış ekle ▾' : 'Kapat ▴';
      if (!box.hidden) loadTaskThumbs(root, ex.dataset.expand, viewDate);
      return;
    }
    const aw = e.target.closest('[data-addwrong]');
    if (aw) {
      const t = CAL.tasks[aw.dataset.addwrong];
      const files = await pickImages(true); if (!files.length) return;
      for (const f of files) {
        try { await DB.put('wrongs', { id: uid(), date: viewDate, taskId: t.id, alan: t.alan, konu: t.konu, img: await compress(f), note: '', solved: false, created: Date.now() }); }
        catch { toast('Fotoğraf okunamadı'); }
      }
      toast(`${files.length} yanlış eklendi`); loadTaskThumbs(root, t.id, viewDate); return;
    }
    const th = e.target.closest('[data-wrong]');
    if (th) openWrong(th.dataset.wrong, () => loadTaskThumbs(root, th.closest('[data-thumbs]')?.dataset.thumbs, viewDate));
  });
  root.addEventListener('change', async e => {
    const inp = e.target.closest('[data-stat]'); if (!inp) return;
    const id = inp.closest('[data-entry]').dataset.entry;
    const day = (S.stats[viewDate] ||= {});
    const cur = day[id] || { d: 0, y: 0, b: 0 };
    cur[inp.dataset.stat] = Math.max(0, parseInt(inp.value, 10) || 0);
    day[id] = cur; await save(); toast('Kaydedildi');
  });
}
async function loadTaskThumbs(root, id, date) {
  if (!id) return;
  const slot = root.querySelector(`[data-thumbs="${id}"]`); if (!slot) return;
  const ws = (await DB.all('wrongs')).filter(w => w.taskId === id && w.date === date);
  slot.innerHTML = thumbsHtml(ws, false);
}

// Yanlış soru tam ekran
async function openWrong(id, after) {
  const w = await DB.get('wrongs', id); if (!w) return;
  const m = $('#modal');
  m.innerHTML = `<div class="bar"><div><b>${esc(w.konu)}</b><div class="small">${esc(w.alan)} · ${fmtLong(w.date)}</div></div>
    <button class="btn ghost sm" data-close>Kapat</button></div>
    <img src="${w.img}" alt="">
    <textarea placeholder="Not: neden yanlış yaptın, doğru çözüm…" data-note>${esc(w.note)}</textarea>
    <div class="bar"><button class="btn sm ${w.solved ? '' : 'ghost'}" data-solved>${w.solved ? '✓ Çözdüm' : 'Çözdüm olarak işaretle'}</button>
    <button class="btn danger sm" data-del>Sil</button></div>`;
  m.hidden = false;
  const close = async () => { w.note = $('[data-note]', m).value; await DB.put('wrongs', w); m.hidden = true; m.innerHTML = ''; after && after(); };
  m.onclick = async e => {
    if (e.target.closest('[data-close]')) return close();
    if (e.target.closest('[data-solved]')) { w.solved = !w.solved; await DB.put('wrongs', w); const b = $('[data-solved]', m); b.textContent = w.solved ? '✓ Çözdüm' : 'Çözdüm olarak işaretle'; b.classList.toggle('ghost', !w.solved); }
    if (e.target.closest('[data-del]')) { if (confirm('Bu yanlış silinsin mi?')) { await DB.del('wrongs', id); m.hidden = true; m.innerHTML = ''; after && after(); } }
  };
}

// ---------- Ekranlar ----------
const V = {};

// Açık/kapalı bölümler hatırlanır
const openSecs = () => { try { return JSON.parse(localStorage.getItem('openSecs') || '{}'); } catch { return {}; } };
function section(key, icon, title, sub, body, opts = {}) {
  if (opts.href) return `<a class="sec-row" href="${opts.href}"><span class="sec-ic">${icon}</span><span class="grow"><span class="sec-t">${title}</span><span class="sec-s">${sub}</span></span><span class="chev">›</span></a>`;
  return `<details class="sec" data-sec="${key}" ${openSecs()[key] ? 'open' : ''}><summary class="sec-row"><span class="sec-ic">${icon}</span>
    <span class="grow"><span class="sec-t">${title}</span><span class="sec-s">${sub}</span></span><span class="chev">›</span></summary><div class="sec-body">${body}</div></details>`;
}

V.bugun = async el => {
  const today = todayStr(), y = addDays(today, -1);
  const it = CAL.byDate[today];
  const { cur, best } = streak();
  const todays = tasksOnDate(today);
  const carry = carried(today);
  const all = [...carry, ...todays];
  const doneCount = all.filter(t => S.done[t.id]).length;
  const yRows = statsByTopic(y, y);
  const yNote = await DB.get('notes', y);
  const todayNote = await DB.get('notes', today);
  const lessonsDone = CAL.days.filter(d => d.type === 'ders' && tasksOf(d).every(t => S.done[t.id])).length;
  const ysum = yksYesterday(S, PROGRAM, today);
  const wk = weekOf(today);
  const wkTasks = CAL.days.filter(d => d.date >= wk.start && d.date <= wk.end).flatMap(tasksOf);

  let title = 'Bugün';
  if (today < S.settings.start) title = 'Bugün';
  else if (!it) title = 'Program bitti';
  else if (it.type === 'ders') title = `Bugün · Ders ${it.n}`;
  else title = `Bugün · Tekrar günü`;
  const topics = it && it.type === 'ders' ? `${esc(todays[1].konu)} · ${esc(todays[2].konu)}<br>` : '';
  const todaySub = all.length ? `${topics}${doneCount}/${all.length} görev · <span data-clock-today>${fmtMin(dayMs(today))}</span>${carry.length ? ` · ${carry.length} devreden` : ''}`
    : (today < S.settings.start ? `Program ${fmtShort(S.settings.start)} başlıyor` : 'Görev yok');

  const todayBody = all.length ? `
      <div class="small muted pad-x">${doneCount === all.length ? 'Hepsi bitti, bugün seriye sayıldı 🔥' : 'Hepsi bitince gün seriye sayılır.'}</div>
      ${carry.length ? `<div class="sub-h">Devreden</div>${carry.map(t => taskCard(t, today)).join('')}` : ''}
      ${carry.length && todays.length ? '<div class="sub-h">Bugünün görevleri</div>' : ''}
      ${todays.map(t => taskCard(t, today)).join('')}`
    : `<p class="muted small pad-x">${today < S.settings.start ? `Program ${fmtLong(S.settings.start)} başlıyor. Görevlerin burada çıkacak.` : 'Bugün için görev yok.'}</p>`;

  const yBody = `<div class="pad-x">${sumTable(yRows, 'Dün soru girişi yok.')}</div>
      ${yNote ? `<a class="link-row" href="#/not/${y}">Dünün notu ›</a>` : ''}`;

  el.innerHTML = `
    <div class="pills">
      <span class="pill">⏳ <b>${daysToExam()}</b> gün</span>
      <span class="pill">🔥 <b>${cur}</b>${best > cur ? ` <span class="muted">/ ${best}</span>` : ''}</span>
      <span class="pill">📘 <b>${lessonsDone}</b>/${PROGRAM.length}</span>
    </div>
    ${backupDue() ? `<div class="banner"><span>💾</span><span class="grow"><b>Yedek zamanı</b><br><span class="small">${S.lastBackup ? `Son yedek ${Math.floor((Date.now() - S.lastBackup) / 86400000)} gün önce.` : 'Henüz hiç yedek almadın.'} Verilerin yalnız bu telefonda.</span></span><button class="btn sm" data-backup>Yedek al</button></div>` : ''}
    <div class="greet"><h1>Merhaba ${esc(S.settings.name || 'Şef')}</h1><div class="muted small">${fmtLong(today)}</div></div>
    <div class="cards">
      ${section('dun', '🗓️', 'Dün', ysum ? esc(ysum.text.replace(/^Dün \([^)]*\)\s*/, '').replace(/^./, c => c.toLocaleUpperCase('tr'))) : fmtLong(y), yBody)}
      ${section('bugun', '📚', esc(title), todaySub, todayBody)}
      ${section('not', '📝', 'Gün sonu notu', todayNote ? esc((todayNote.text || 'Fotoğraflı not').slice(0, 120)) : 'Henüz yazılmadı. Ne öğrendin, nerede zorlandın?', '', { href: `#/not/${today}` })}
      ${section('hafta', '📊', 'Bu hafta', `${wkTasks.filter(t => S.done[t.id]).length}/${wkTasks.length} görev · ${fmtMin(dayMs(wk.start, wk.end))}<br>Konular, yanlışlar ve notlar · ${GUNLER[S.settings.rev]} tekrar`, '', { href: `#/hafta/${wk.end}` })}
    </div>
  `;
  el.addEventListener('toggle', e => {
    const d = e.target.closest('[data-sec]'); if (!d) return;
    const o = openSecs(); o[d.dataset.sec] = d.open; localStorage.setItem('openSecs', JSON.stringify(o));
  }, true);
  bindTasks(el, today, () => render());
  el.addEventListener('click', e => { if (e.target.closest('[data-backup]')) exportData(); });
};
// Program başladıysa ve 7 günden uzun süredir yedek yoksa
function backupDue() {
  if (todayStr() < addDays(S.settings.start, 6)) return false;
  return !S.lastBackup || Date.now() - S.lastBackup > 7 * 86400000;
}

function programWeeks() {
  const weeks = [];
  for (const it of CAL.days) {
    const w = weekOf(it.date);
    let g = weeks.find(x => x.end === w.end); if (!g) weeks.push(g = { ...w, days: [], no: weeks.length + 1 });
    g.days.push(it);
  }
  return weeks;
}

V.program = async el => {
  const today = todayStr();
  const weeks = programWeeks();
  el.innerHTML = `<h1>Program</h1>
    <p class="muted small" style="margin:4px 0 14px">${fmtShort(S.settings.start)} – ${fmtShort(CAL.end)} · ${PROGRAM.length} ders günü</p>
    <div class="cards">${weeks.map(w => {
      const first = w.days[0].date, last = w.days[w.days.length - 1].date;
      const ts = w.days.flatMap(tasksOf); const doneN = ts.filter(t => S.done[t.id]).length;
      const lessons = w.days.filter(d => d.type === 'ders').map(d => d.n);
      const isNow = today >= w.start && today <= w.end;
      const allDone = doneN === ts.length;
      return `<a class="sec-row wk ${isNow ? 'now' : ''}" href="#/haftaprog/${w.end}">
        <span class="sec-ic">${allDone ? '✅' : isNow ? '📍' : last < today ? '⏳' : '📘'}</span>
        <span class="grow"><span class="sec-t">${w.no}. hafta ${isNow ? '<span class="tag">Bu hafta</span>' : ''}</span>
          <span class="sec-s">${fmtShort(first)} – ${fmtShort(last)} · Ders ${lessons[0]}${lessons.length > 1 ? `–${lessons[lessons.length - 1]}` : ''}</span>
          <span class="progress"><span style="width:${Math.round(doneN / ts.length * 100)}%"></span></span>
          <span class="sec-s">${doneN}/${ts.length} görev</span></span>
        <span class="chev">›</span></a>`;
    }).join('')}</div>`;
};

V.haftaprog = async (el, end) => {
  const today = todayStr();
  const w = programWeeks().find(x => x.end === weekOf(end).end);
  if (!w) { location.hash = '#/program'; return; }
  el.innerHTML = `<a class="back" href="#/program">‹ Program</a>
    <h1>${w.no}. hafta</h1>
    <p class="muted small" style="margin:4px 0 14px">${fmtLong(w.days[0].date)} – ${fmtLong(w.days[w.days.length - 1].date)}</p>
    <div class="daylist">${w.days.map(it => {
      const ts = tasksOf(it); const c = dayComplete(it.date);
      const doneN = ts.filter(t => S.done[t.id]).length;
      const d = parseD(it.date);
      let st = '';
      if (it.date === today) st = '<span class="dst today">Bugün</span>';
      else if (c || doneN === ts.length) st = '<span class="dst ok">✓</span>';
      else if (it.date < today) st = `<span class="dst miss">${doneN}/${ts.length}</span>`;
      return `<a class="drow ${it.date === today ? 'is-today' : ''}" href="#/gun/${it.date}">
        <span class="dnum"><b>${d.getDate()}</b><small>${GUN_KISA[d.getDay()]}</small></span>
        <span class="grow dname">${it.type === 'ders' ? `Ders ${it.n}` : '🔁 Tekrar günü'}</span>
        ${st}<span class="chev">›</span></a>`;
    }).join('')}</div>
    <a class="btn ghost block" style="margin-top:14px" href="#/hafta/${w.end}">📊 Haftalık tekrar ekranı</a>`;
};

V.gun = async (el, date) => {
  const it = CAL.byDate[date];
  const ts = tasksOnDate(date);
  const rows = statsByTopic(date, date);
  el.innerHTML = `<a class="back" href="#/haftaprog/${date}">‹ Hafta</a>
    <h1>${it ? (it.type === 'ders' ? `Ders ${it.n}` : `Tekrar günü ${it.k}`) : 'Gün'}</h1>
    <p class="muted">${fmtLong(date)}${it && it.type === 'ders' ? ' · 180 dk' : ''}</p>
    ${date > todayStr() ? '<div class="card warn small">Bu gün henüz gelmedi. Önden çalıştıysan işaretleyebilirsin.</div>' : ''}
    ${ts.map(t => taskCard(t, date <= todayStr() ? date : todayStr())).join('')}
    ${dayMs(date) ? `<p class="small">⏱ O gün çalışılan: <b>${fmtMin(dayMs(date))}</b></p>` : ''}
    <h2>O günün soruları</h2><div class="card">${sumTable(rows, 'Bu güne soru girişi yok.')}</div>
    <a class="btn ghost" href="#/not/${date}">O günün notu</a>`;
  bindTasks(el, date <= todayStr() ? date : todayStr(), () => render());
};

V.hafta = async (el, end) => {
  const w = weekOf(end);
  const days = CAL.days.filter(d => d.date >= w.start && d.date <= w.end);
  const lessonTasks = days.filter(d => d.type === 'ders').flatMap(tasksOf).filter(t => t.soruGirisi);
  const topics = []; const seen = new Set();
  for (const t of lessonTasks) { const k = t.alan + t.konu; if (!seen.has(k)) { seen.add(k); topics.push(t); } }
  const stats = statsByTopic(w.start, w.end);
  const statMap = new Map(stats.map(s => [s.alan + s.konu, s]));
  const rows = topics.map(t => statMap.get(t.alan + t.konu) || { alan: t.alan, konu: t.konu, d: 0, y: 0, b: 0 });
  for (const s of stats) if (!seen.has(s.alan + s.konu)) rows.push(s); // devreden görevlerden gelen konular
  const wrongs = (await DB.all('wrongs')).filter(x => x.date >= w.start && x.date <= w.end).sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
  const notes = (await DB.all('notes')).filter(n => n.date >= w.start && n.date <= w.end).sort((a, b) => a.date.localeCompare(b.date));
  const prev = addDays(w.end, -7), next = addDays(w.end, 7);
  const allTs = days.flatMap(tasksOf); const doneN = allTs.filter(t => S.done[t.id]).length;
  el.innerHTML = `<div class="row between"><a class="back" href="#/hafta/${prev}">‹ Önceki</a><a class="back" href="#/hafta/${next}">Sonraki ›</a></div>
    <h1>Haftalık tekrar</h1>
    <p class="muted">${fmtLong(w.start)} – ${fmtLong(w.end)}</p>
    ${allTs.length ? `<div class="card"><b>${doneN}/${allTs.length}</b> görev tamam · ⏱ ${fmtMin(dayMs(w.start, w.end))} çalışıldı<div class="progress"><div style="width:${Math.round(doneN / allTs.length * 100)}%"></div></div></div>` : ''}
    <h2>Haftanın konuları</h2>
    <div class="card">${rows.length ? sumTable(rows, '') : '<p class="muted small">Bu haftada ders günü yok.</p>'}
      ${rows.length ? '<p class="small muted">Yanlışı ve boşu çok olan konuya öncelik ver.</p>' : ''}</div>
    <h2>Haftanın yanlışları (${wrongs.length})</h2>
    ${wrongs.length ? `<p class="small muted">Her birini yeniden çöz, çözdüklerini işaretle. ${wrongs.filter(x => x.solved).length}/${wrongs.length} çözüldü.</p>${thumbsHtml(wrongs)}` : '<div class="card muted small">Bu hafta fotoğraflı yanlış yok.</div>'}
    <h2>Haftanın notları</h2>
    ${notes.length ? notes.map(noteCard).join('') : '<div class="card muted small">Bu hafta not yok.</div>'}`;
  el.onclick = e => { const th = e.target.closest('[data-wrong]'); if (th) openWrong(th.dataset.wrong, () => render()); };
};

let wrongFilter = 'Hepsi';
V.yanlislar = async el => {
  const all = (await DB.all('wrongs')).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  const alanlar = ['Hepsi', 'Çözülmedi', ...new Set(all.map(w => w.alan))];
  const list = all.filter(w => wrongFilter === 'Hepsi' || (wrongFilter === 'Çözülmedi' ? !w.solved : w.alan === wrongFilter));
  const byDate = {}; for (const w of list) (byDate[w.date] ||= []).push(w);
  el.innerHTML = `<h1>Yanlış defteri</h1>
    <p class="muted small">${all.length} yanlış · ${all.filter(w => !w.solved).length} çözülmedi. Yanlış eklemek için görevde "Soru gir / yanlış ekle"ye dokun.</p>
    <div class="chips">${alanlar.map(a => `<button class="chip ${a === wrongFilter ? 'on' : ''}" data-f="${esc(a)}">${esc(a)}</button>`).join('')}</div>
    ${Object.keys(byDate).length ? Object.entries(byDate).map(([d, ws]) => `<h3 style="margin-top:14px">${fmtLong(d)}</h3>${thumbsHtml(ws)}`).join('') : '<div class="card muted">Henüz yanlış yok.</div>'}`;
  el.onclick = e => {
    const f = e.target.closest('[data-f]'); if (f) { wrongFilter = f.dataset.f; render(); return; }
    const th = e.target.closest('[data-wrong]'); if (th) openWrong(th.dataset.wrong, () => render());
  };
};

const noteCard = n => `<a class="notecard" href="#/not/${n.date}"><div class="row between"><b>${fmtLong(n.date)}</b>
  ${n.imgs?.length ? `<span class="small muted">📷 ${n.imgs.length}</span>` : ''}</div><p>${esc(n.text || '(yalnız fotoğraf)')}</p></a>`;

V.notlar = async el => {
  const notes = (await DB.all('notes')).sort((a, b) => b.date.localeCompare(a.date));
  el.innerHTML = `<h1>Notlarım</h1>
    <a class="btn block" href="#/not/${todayStr()}" style="margin:10px 0">✎ Bugünün notu</a>
    ${notes.length ? notes.map(noteCard).join('') : '<div class="card muted">Henüz not yok. Her akşam gün sonu notunu yaz.</div>'}`;
};

V.not = async (el, date) => {
  const n = (await DB.get('notes', date)) || { date, text: '', imgs: [], created: Date.now() };
  const it = CAL.byDate[date];
  const ts = tasksOnDate(date).filter(t => t.soruGirisi && t.konu !== 'Paragraf');
  const draw = () => {
    el.innerHTML = `<a class="back" href="#/notlar">‹ Notlarım</a>
      <h1>Gün sonu notu</h1><p class="muted">${fmtLong(date)}${it ? ` · ${it.type === 'ders' ? `Ders ${it.n}` : `Tekrar günü ${it.k}`}` : ''}</p>
      ${ts.length ? `<p class="small muted">Konular: ${esc(ts.map(t => t.konu).join(', '))}</p>` : ''}
      <textarea data-text placeholder="Bugün ne öğrendim? Hangi formül, hangi tuzak? Yarın neye dikkat edeceğim?">${esc(n.text)}</textarea>
      <div class="thumbs">${n.imgs.map((src, i) => `<button class="thumb" data-img="${i}"><img src="${src}" alt=""></button>`).join('')}</div>
      <div class="row wrap"><button class="btn ghost" data-add>📷 Fotoğraf ekle</button><button class="btn" data-save>Kaydet</button>
      ${n.text || n.imgs.length ? '<button class="btn danger" data-del>Sil</button>' : ''}</div>`;
  };
  draw();
  const persist = async () => { n.text = $('[data-text]', el).value; n.updated = Date.now(); if (n.text.trim() || n.imgs.length) await DB.put('notes', n); };
  el.onclick = async e => {
    if (e.target.closest('[data-add]')) {
      n.text = $('[data-text]', el).value;
      const files = await pickImages(true);
      for (const f of files) { try { n.imgs.push(await compress(f, 1600, 0.75)); } catch { toast('Fotoğraf okunamadı'); } }
      await persist(); draw(); return;
    }
    if (e.target.closest('[data-save]')) { await persist(); toast('Not kaydedildi'); location.hash = '#/notlar'; return; }
    if (e.target.closest('[data-del]')) { if (confirm('Bu not silinsin mi?')) { await DB.del('notes', date); location.hash = '#/notlar'; } return; }
    const im = e.target.closest('[data-img]');
    if (im) {
      const i = +im.dataset.img; const m = $('#modal');
      m.innerHTML = `<div class="bar"><span></span><button class="btn ghost sm" data-close>Kapat</button></div><img src="${n.imgs[i]}" alt=""><div class="bar"><span></span><button class="btn danger sm" data-rm>Fotoğrafı sil</button></div>`;
      m.hidden = false;
      m.onclick = async ev => {
        if (ev.target.closest('[data-close]')) { m.hidden = true; m.innerHTML = ''; }
        if (ev.target.closest('[data-rm]')) { n.text = $('[data-text]', el).value; n.imgs.splice(i, 1); await persist(); if (!n.text.trim() && !n.imgs.length) await DB.del('notes', date); m.hidden = true; m.innerHTML = ''; draw(); }
      };
    }
  };
  el.addEventListener('focusout', e => { if (e.target.matches('[data-text]')) persist(); });
};

// ---------- Ayarlar: bildirim, yedek ----------
const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
function b64urlToU8(s) { const p = '='.repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); }

async function getSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  let reg = await navigator.serviceWorker.getRegistration();
  if (!reg) reg = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 3000))]);
  return reg ? reg.pushManager.getSubscription() : null;
}
const u8ToB64url = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// Bildirim anahtarı telefonda üretilir; gizli kısmı yalnız GitHub'daki gizli değere gider.
async function ensureVapid() {
  if (S.vapid) return S.vapid;
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  S.vapid = { pub: u8ToB64url(pub), priv: jwk.d }; await save();
  return S.vapid;
}
const setupCode = (sub) => JSON.stringify({ pub: S.vapid.pub, priv: S.vapid.priv, sub, times: S.settings.notif, name: S.settings.name });
async function enablePush() {
  if (!isStandalone()) { alert('Bildirimler için önce uygulamayı ana ekrana ekle: Safari\'de Paylaş → "Ana Ekrana Ekle". Sonra uygulamayı ana ekrandan aç.'); return; }
  if (!('PushManager' in window)) { alert('Bu cihaz web bildirimini desteklemiyor. iOS 16.4 veya üstü gerekir.'); return; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { alert('Bildirim izni verilmedi. Ayarlar → Bildirimler → YKS Koçum\'dan açabilirsin.'); return; }
  const v = await ensureVapid();
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub) await sub.unsubscribe();
  await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToU8(v.pub) });
  render();
}

async function exportData() {
  const data = { app: 'yks-koc', v: 1, exported: new Date().toISOString(), state: S, wrongs: await DB.all('wrongs'), notes: await DB.all('notes') };
  const name = `yks-koc-yedek-${todayStr()}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'YKS Koçum yedeği' }); S.lastBackup = Date.now(); await save(); render(); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  S.lastBackup = Date.now(); await save(); render();
}
async function importData() {
  const f = await new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'application/json,.json'; i.onchange = () => res(i.files[0]); i.click(); });
  if (!f) return;
  let data; try { data = JSON.parse(await f.text()); } catch { alert('Dosya okunamadı.'); return; }
  if (data.app !== 'yks-koc' || !data.state) { alert('Bu bir YKS Koçum yedeği değil.'); return; }
  if (!confirm(`${new Date(data.exported).toLocaleString('tr-TR')} tarihli yedek yüklensin mi? Telefondaki şu anki verilerin yerine geçer.`)) return;
  await DB.clear('wrongs'); await DB.clear('notes');
  for (const w of data.wrongs || []) await DB.put('wrongs', w);
  for (const n of data.notes || []) await DB.put('notes', n);
  S = { ...defaultState(), ...data.state }; await save(); buildCal(); toast('Yedek yüklendi'); location.hash = '#/';
}

const SICON = {"cal": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"4.5\" width=\"18\" height=\"16\" rx=\"3\"/><path d=\"M3 9.5h18M8 2.5v4M16 2.5v4\"/></svg>", "rep": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 12a9 9 0 0 1 15.5-6.2L21 8\"/><path d=\"M21 3v5h-5\"/><path d=\"M21 12a9 9 0 0 1-15.5 6.2L3 16\"/><path d=\"M3 21v-5h5\"/></svg>", "flag": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M5 21V4\"/><path d=\"M5 4h11l-2 4 2 4H5\"/></svg>", "moon": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z\"/></svg>", "bell": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8\"/><path d=\"M10.3 21a2 2 0 0 0 3.4 0\"/></svg>", "down": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 3v12M7 10l5 5 5-5\"/><path d=\"M5 21h14\"/></svg>", "up": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 15V3M7 8l5-5 5 5\"/><path d=\"M5 21h14\"/></svg>", "disk": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><ellipse cx=\"12\" cy=\"5\" rx=\"8\" ry=\"3\"/><path d=\"M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5\"/><path d=\"M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3\"/></svg>", "trash": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14\"/></svg>", "copy": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"8\" y=\"8\" width=\"13\" height=\"13\" rx=\"2\"/><path d=\"M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3\"/></svg>", "send": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m22 2-7 20-4-9-9-4z\"/><path d=\"M22 2 11 13\"/></svg>", "user": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21a8 8 0 0 1 16 0\"/></svg>", "sun": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4\"/></svg>"};

const ACCENTS = [['bordo', 'Bordo', '#7a2e3a'], ['orman', 'Orman', '#2f5d4a'], ['lacivert', 'Lacivert', '#2c3e66'], ['bakir', 'Bakır', '#8a5a2b']];
const TIMES = (() => { const a = []; for (let h = 5; h <= 23; h++) for (const m of ['00', '30']) a.push(`${String(h).padStart(2, '0')}:${m}`); return a; })();

V.ayarlar = async el => {
  const sub = await getSubscription().catch(() => null);
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
  const perm = 'Notification' in window ? Notification.permission : 'yok';
  const th = S.settings.theme || 'system';
  const row = (ic, cls, lbl, right = '') => `<div class="set-row"><span class="set-ic ${cls}">${SICON[ic]}</span><span class="lbl">${lbl}</span>${right}</div>`;
  const btnRow = (ic, cls, lbl, attr, extra = '') => `<button class="set-row ${extra}" ${attr}><span class="set-ic ${cls}">${SICON[ic]}</span><span class="lbl">${lbl}</span><span class="chev">›</span></button>`;
  const ago = S.lastBackup ? Math.floor((Date.now() - S.lastBackup) / 86400000) : null;

  el.innerHTML = `<h1>Ayarlar</h1>

    <div class="set-h">Görünüm</div>
    <div class="set">
      <div class="set-row"><span class="set-ic s">${SICON.moon}</span>
        <div class="seg" role="radiogroup">${[['light', 'Aydınlık'], ['dark', 'Karanlık'], ['system', 'Sistem']].map(([k, l]) => `<button class="${th === k ? 'on' : ''}" data-themepick="${k}">${l}</button>`).join('')}</div></div>
    </div>
    <div class="set">
      <div class="set-row"><span class="lbl">Renk</span>
        <div class="swatches">${ACCENTS.map(([k, l, c]) => `<button class="sw ${(S.settings.accent || 'bordo') === k ? 'on' : ''}" data-accentpick="${k}" style="--c:${c}" aria-label="${l}"><span></span><small>${l}</small></button>`).join('')}</div></div>
    </div>
    <div class="set-f">"Sistem" seçiliyse iPhone'un açık/koyu ayarını izler.</div>

    <div class="set-h">Profil</div>
    <div class="set">
      <div class="set-row"><span class="set-ic">${SICON.user}</span><span class="lbl">Adın</span><input type="text" class="txt" data-name maxlength="20" value="${esc(S.settings.name || 'Şef')}" placeholder="Şef"></div>
    </div>
    <div class="set-f">Ana ekranda ve sabah bildiriminde bu adla seslenilir.</div>

    <div class="set-h">Program</div>
    <div class="set">
      ${row('cal', '', 'Başlangıç', `<input type="date" data-set="start" value="${S.settings.start}">`)}
      ${row('rep', 'o', 'Tekrar günü', `<select data-set="rev"><option value="0" ${S.settings.rev === 0 ? 'selected' : ''}>Pazar</option><option value="6" ${S.settings.rev === 6 ? 'selected' : ''}>Cumartesi</option></select>`)}
      ${row('flag', 'g', 'Bitiş', `<span class="val">${fmtLong(CAL.end)}</span>`)}
    </div>
    <div class="set-f">Değiştirirsen işaretlediğin görevler korunur, günler yeniden dizilir.</div>

    <div class="set-h">Bildirimler</div>
    <div class="set">
      ${row('bell', 'r', 'Durum', `<span class="val"><span class="status-dot ${sub ? 'on' : ''}"></span>${sub ? 'Açık' : perm === 'granted' ? 'İzin var, kurulum eksik' : 'Kapalı'}</span>`)}
      ${row('sun', 'o', 'Sabah: çalışmaya başla', `<select data-notif="sabah">${TIMES.map(t => `<option ${S.settings.notif.sabah === t ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}
      ${row('moon', 's', 'Akşam: notunu yaz', `<select data-notif="aksam">${TIMES.map(t => `<option ${S.settings.notif.aksam === t ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}
      ${!sub ? btnRow('bell', 'r', '1. adım: Bildirimleri aç', 'data-push', 'act') : ''}
      ${btnRow('copy', 's', sub ? 'Kurulum kodunu kopyala' : '2. adım: Kurulum kodunu kopyala', 'data-copy', sub ? 'act' : '')}
      ${sub ? `${btnRow('send', 's', 'Deneme bildirimi', 'data-test')}
        ${btnRow('trash', 's', 'Kaydı kaldır', 'data-unsub', 'danger')}
        <textarea class="code" id="subjson" readonly rows="3">${S.vapid ? esc(setupCode(sub)) : ''}</textarea>` : ''}
    </div>
    ${sub && S.notifDirty ? '<div class="banner" style="margin-top:8px"><span>⚠️</span><span class="grow small">Saat ya da ad değişti. <b>Kurulum kodunu kopyala</b> ve GitHub\'da PUSH_CONFIG değerini güncelle, yoksa eski saatte gelir.</span></div>' : ''}
    <div class="set-f">${!isStandalone() ? 'Bildirim için uygulamayı ana ekrandan açman gerekir: Safari → Paylaş → Ana Ekrana Ekle.' : sub ? 'Kodu GitHub\'da PUSH_CONFIG gizli değerine yapıştır. Bir kere yeterli; kod gizlidir, paylaşma.' : `İzin durumu: ${perm}`}</div>

    <div class="set-h">Yedekleme</div>
    <div class="set">
      ${btnRow('down', 'g', 'Yedek al', 'data-export', 'act')}
      ${btnRow('up', 'o', 'Yedeği geri yükle', 'data-import')}
      ${row('disk', 's', 'Son yedek', `<span class="val">${ago === null ? 'Hiç' : ago === 0 ? 'Bugün' : `${ago} gün önce`}</span>`)}
      ${row('disk', 's', 'Kullanılan alan', `<span class="val">${est ? (est.usage / 1048576).toFixed(1) + ' MB' : '–'}</span>`)}
    </div>
    <div class="set-f">Veriler yalnız bu telefonda${persisted ? ' (kalıcı depolama açık)' : ''}. Haftada bir yedek alıp Dosyalar'a ya da iCloud Drive'a kaydet.</div>

    <div class="set-h">Tehlikeli bölge</div>
    <div class="set">${btnRow('trash', 'r', 'Bütün verileri sil', 'data-reset', 'danger')}</div>

    <div class="about">YKS Koçum · sürüm ${window.APP_VERSION || ''}</div>`;

  el.oninput = e => {
    const nm = e.target.closest('[data-name]'); if (!nm) return;
    S.settings.name = nm.value.trim() || 'Şef'; if (sub) S.notifDirty = true; save();
    const ta = $('#subjson'); if (ta && sub && S.vapid) ta.value = setupCode(sub);
  };
  el.onchange = async e => {
    const nt = e.target.closest('[data-notif]');
    if (nt) { S.settings.notif = { ...S.settings.notif, [nt.dataset.notif]: nt.value }; if (sub) S.notifDirty = true; await save(); render(); toast('Saat kaydedildi'); return; }
    const nm = e.target.closest('[data-name]');
    if (nm) { toast('Ad kaydedildi'); return; }
    const s = e.target.closest('[data-set]'); if (!s) return;
    if (s.dataset.set === 'start' && s.value) S.settings.start = s.value;
    if (s.dataset.set === 'rev') S.settings.rev = +s.value;
    await save(); buildCal(); render(); toast('Program güncellendi');
  };
  el.onclick = async e => {
    const tb = e.target.closest("[data-themepick]");
    if (tb) { S.settings.theme = tb.dataset.themepick; await save(); applyTheme(); render(); return; }
    const ac = e.target.closest("[data-accentpick]");
    if (ac) { S.settings.accent = ac.dataset.accentpick; await save(); applyTheme(); render(); return; }
    if (e.target.closest('[data-push]')) return enablePush().catch(err => alert('Bildirim açılamadı: ' + err.message));
    if (e.target.closest('[data-copy]') && !$('#subjson')) { toast('Önce 1. adım: Bildirimleri aç'); return; }
    if (e.target.closest('[data-copy]')) {
      const nmIn = $('[data-name]', el); if (nmIn) S.settings.name = nmIn.value.trim() || 'Şef';
      const ta = $('#subjson'); const cur = await getSubscription(); ta.value = setupCode(cur); ta.select();
      await navigator.clipboard.writeText(ta.value).then(async () => { toast('Kopyalandı'); S.notifDirty = false; await save(); render(); }, () => toast('Kopyalanamadı: kutudaki kodu basılı tutup kopyala')); return; }
    if (e.target.closest('[data-test]')) { const reg = await navigator.serviceWorker.ready; reg.showNotification('YKS Koçum', { body: 'Bildirimler çalışıyor 👍', icon: 'icons/icon-192.png' }); return; }
    if (e.target.closest('[data-unsub]')) { if (!confirm('Bildirim kaydı kaldırılsın mı?')) return; const s = await getSubscription(); if (s) await s.unsubscribe(); render(); return; }
    if (e.target.closest('[data-export]')) return exportData();
    if (e.target.closest('[data-import]')) return importData();
    if (e.target.closest('[data-reset]')) {
      if (confirm('Bütün veriler silinsin mi? Geri alınamaz.') && confirm('Emin misin?')) {
        await DB.clear('wrongs'); await DB.clear('notes'); S = defaultState(); await save(); buildCal(); applyTheme(); location.hash = '#/';
      }
    }
  };
};

// ---------- Tema ----------
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const pref = (S && S.settings.theme) || 'system';
  const dark = pref === 'dark' || (pref === 'system' && darkMQ.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.accent = (S && S.settings.accent) || 'bordo';
  localStorage.setItem('theme', pref); localStorage.setItem('accent', document.documentElement.dataset.accent);
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? '#0e0e10' : '#f6f7f9';
}
darkMQ.addEventListener?.('change', () => applyTheme());

// ---------- Yönlendirme ----------
async function render() {
  const h = location.hash.replace(/^#\/?/, '');
  const [route, arg] = h.split('/');
  const map = { '': 'bugun', program: 'program', gun: 'gun', hafta: 'hafta', haftaprog: 'haftaprog', yanlislar: 'yanlislar', notlar: 'notlar', not: 'not', ayarlar: 'ayarlar' };
  const name = map[route] || 'bugun';
  const tab = { gun: 'program', hafta: 'program', haftaprog: 'program', not: 'notlar' }[name] || name;
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  const keepY = render.lastRoute === h ? window.scrollY : 0;
  const old = $('#app'); const el = old.cloneNode(false); old.style.minHeight = old.offsetHeight + 'px';
  el.style.minHeight = old.offsetHeight + 'px'; old.replaceWith(el); // eski dinleyicileri temizler
  const dateArg = arg && /^\d{4}-\d{2}-\d{2}$/.test(arg) ? arg : todayStr();
  try { await V[name](el, dateArg); } catch (err) { console.error(err); el.innerHTML = `<div class="card">Bir hata oldu: ${esc(err.message)}</div>`; }
  timerBar();
  el.style.minHeight = '';
  window.scrollTo(0, keepY);
  render.lastRoute = h;
}

async function boot() {
  await DB.open();
  S = (await DB.get('kv', 'state')) || defaultState();
  S.settings = { ...defaultState().settings, ...(S.settings || {}) }; S.done ||= {}; S.stats ||= {}; S.time ||= {};
  await save();
  buildCal();
  applyTheme();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  window.addEventListener('hashchange', render);
  // Gün değişince ve uygulama öne gelince yenile
  let lastDay = todayStr();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && todayStr() !== lastDay) { lastDay = todayStr(); render(); } });
  await render();
  if ('serviceWorker' in navigator) {
    const hadCtrl = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadCtrl && !window.__reloaded) { window.__reloaded = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(e => console.warn('SW', e));
  }
}
boot();
