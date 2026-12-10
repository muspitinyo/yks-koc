// GitHub Actions tarafından çalıştırılır: kayıtlı telefona bildirim gönderir.
import webpush from 'web-push';

const kind = process.argv[2] || 'sabah';
const MESAJ = {
  sabah: { title: 'Günaydın Şef ☀️', body: 'Çalışma vakti! Bugünün görevleri hazır. İlk blok: 25 dk paragraf.', url: './#/', tag: 'sabah' },
  aksam: { title: 'Gün sonu 📝', body: 'Soru sayılarını gir, yanlışlarını ekle ve notunu yaz. Görevler bitince seri yanar 🔥', url: './#/not/', tag: 'aksam' },
};
const msg = MESAJ[kind];
if (!msg) throw new Error('Bilinmeyen bildirim türü: ' + kind);

// PUSH_CONFIG: uygulamadaki "Kurulum kodu" ({pub, priv, sub}); birden çok telefon için dizi olabilir.
const raw = process.env.PUSH_CONFIG;
if (!raw) { console.log('PUSH_CONFIG gizli değeri yok; bildirim atlanıyor.'); process.exit(0); }
let cfgs = JSON.parse(raw);
if (!Array.isArray(cfgs)) cfgs = [cfgs];
let fail = 0;
for (const { pub, priv, sub } of cfgs) {
  try {
    webpush.setVapidDetails('https://github.com/muspitinyo/yks-koc', pub, priv);
    await webpush.sendNotification(sub, JSON.stringify(msg), { TTL: 3 * 3600, urgency: 'high' });
    console.log('Gönderildi.');
  } catch (e) {
    fail++;
    console.error('Gönderilemedi:', e.statusCode, e.body || e.message);
    if (e.statusCode === 404 || e.statusCode === 410) console.error('Kayıt süresi dolmuş: uygulamada Ayarlar → Bildirimler → kurulum kodunu yeniden kopyalayıp PUSH_CONFIG gizli değerini güncelle.');
  }
}
if (fail === cfgs.length) process.exit(1);
