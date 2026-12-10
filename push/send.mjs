// GitHub Actions tarafından çalıştırılır: seçilen saatte kayıtlı telefona bildirim gönderir.
// PUSH_CONFIG: uygulamadaki "Kurulum kodu" ({pub, priv, sub, times, name}); birden çok telefon için dizi olabilir.
const raw = process.env.PUSH_CONFIG;
if (!raw) { console.log('PUSH_CONFIG gizli değeri yok; bildirim atlanıyor.'); process.exit(0); }
let cfgs = JSON.parse(raw);
if (!Array.isArray(cfgs)) cfgs = [cfgs];

// Bu çalışmanın Türkiye saati: zamanlama satırından (gecikse de doğru yarım saati verir)
let slot = null;
if (process.env.SCHEDULE) {
  const [m, h] = process.env.SCHEDULE.split(' ').map(Number);
  slot = `${String((h + 3) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
const forced = !slot && process.env.TUR ? process.env.TUR : null;

const jobs = [];
for (const c of cfgs) {
  const times = c.times || { sabah: '07:00', aksam: '20:00' };
  const name = c.name || 'Şef';
  const MESAJ = {
    sabah: { title: `Günaydın ${name} ☀️`, body: 'Çalışma vakti! Bugünün görevleri hazır.', url: './#/', tag: 'sabah' },
    aksam: { title: 'Gün sonu 📝', body: 'Soru sayılarını gir, yanlışlarını ekle ve notunu yaz. Görevler bitince seri yanar 🔥', url: './#/not/', tag: 'aksam' },
  };
  for (const kind of ['sabah', 'aksam']) if (forced ? forced === kind : times[kind] === slot) jobs.push({ c, msg: MESAJ[kind] });
}
if (!jobs.length) { console.log(`Saat ${slot}: gönderilecek bildirim yok.`); process.exit(0); }

const { execSync } = await import('node:child_process');
execSync('npm install --no-audit --no-fund --silent', { stdio: 'inherit' });
const webpush = (await import('web-push')).default;
let fail = 0;
for (const { c, msg } of jobs) {
  try {
    webpush.setVapidDetails('https://github.com/muspitinyo/yks-koc', c.pub, c.priv);
    await webpush.sendNotification(c.sub, JSON.stringify(msg), { TTL: 3 * 3600, urgency: 'high' });
    console.log(`Gönderildi: ${msg.tag}`);
  } catch (e) {
    fail++;
    console.error('Gönderilemedi:', e.statusCode, e.body || e.message);
    if (e.statusCode === 404 || e.statusCode === 410) console.error('Kayıt süresi dolmuş: uygulamada Ayarlar → Bildirimler → kurulum kodunu yeniden kopyalayıp PUSH_CONFIG gizli değerini güncelle.');
  }
}
if (fail === jobs.length) process.exit(1);
