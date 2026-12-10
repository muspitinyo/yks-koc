// "Dün şunu yaptık" özeti. Hem uygulama hem service worker (sabah bildirimi) kullanır.
(function (g) {
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const dur = ms => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} saat${m % 60 ? ` ${m % 60} dk` : ''}` : `${m} dk`; };
  const list = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} ve ${a[a.length - 1]}`);

  // Takvimde o günün ne olduğu ve görevleri (app.js'teki kuralın aynısı)
  function dayInfo(S, PROGRAM, date) {
    let n = 0, k = 0, d = S.settings.start;
    if (date < d) return null;
    while (n < PROGRAM.length) {
      const isRev = parseD(d).getDay() === S.settings.rev;
      if (isRev) k++; else n++;
      if (d === date) return isRev ? { type: 'tekrar', k } : { type: 'ders', n, blocks: PROGRAM[n - 1].blocks };
      d = addDays(d, 1);
    }
    return null;
  }
  function konuOf(PROGRAM, id) {
    const m = /^L(\d+)-(\d+)$/.exec(id); if (!m) return id.startsWith('R') ? 'Haftalık tekrar' : id;
    return PROGRAM[+m[1] - 1].blocks[+m[2]].konu;
  }

  // Dünün özetini tek paragraf koç cümlesi olarak verir. today: 'YYYY-MM-DD'
  g.yksYesterday = function (S, PROGRAM, today) {
    const y = addDays(today, -1);
    const info = dayInfo(S, PROGRAM, y);
    const yd = parseD(y);
    const head = `Dün (${yd.getDate()} ${AY[yd.getMonth()]}${info ? (info.type === 'ders' ? `, Ders ${info.n}` : ', tekrar günü') : ''})`;
    const doneIds = Object.keys(S.done || {}).filter(id => S.done[id] === y);
    const doneKonu = [...new Set(doneIds.map(id => konuOf(PROGRAM, id)).filter(k => k !== 'Yanlış defteri'))];
    const st = Object.values((S.stats || {})[y] || {}).reduce((a, s) => ({ d: a.d + s.d, y: a.y + s.y, b: a.b + s.b }), { d: 0, y: 0, b: 0 });
    const total = st.d + st.y + st.b;
    const ms = Object.values((S.time || {})[y] || {}).reduce((a, v) => a + v, 0);
    const parts = [];
    if (doneKonu.length) parts.push(`${list(doneKonu)} çalıştın`);
    if (ms >= 60000) parts.push(`${dur(ms)} ders başında kaldın`);
    if (total) parts.push(`${total} soru çözdün: ${st.d} doğru, ${st.y} yanlış, ${st.b} boş (net ${Math.round((st.d - st.y / 4) * 100) / 100})`);
    if (!parts.length) {
      if (!info) return null;
      return { text: `${head} kayıt yok. Önemli değil, bugün kaldığın yerden devam!`, short: 'Dün kayıt yok. Bugün kaldığın yerden devam!' };
    }
    let text = `${head} ${list(parts)}.`;
    if (info && info.type === 'ders') {
      const ids = info.blocks.map((_, i) => `L${info.n}-${i}`);
      const left = ids.filter(id => !S.done[id] || S.done[id] > y);
      const rolling = left.filter(id => konuOf(PROGRAM, id) !== 'Yanlış defteri');
      if (!left.length) text += ' Bütün görevleri bitirdin, seri devam ediyor 🔥';
      else if (rolling.length) text += ` ${list(rolling.map(id => konuOf(PROGRAM, id)))} bugüne devretti.`;
    }
    const short = [doneKonu.length ? list(doneKonu.slice(0, 3)) + (doneKonu.length > 3 ? '…' : '') : '', ms >= 60000 ? dur(ms) : '', total ? `${total} soru, ${st.d}D ${st.y}Y ${st.b}B` : '']
      .filter(Boolean).join(' · ');
    return { text, short: 'Dün: ' + short };
  };
})(typeof self !== 'undefined' ? self : window);
