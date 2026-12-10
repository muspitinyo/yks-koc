// GitHub Actions tarafından çalıştırılır: kayıtlı telefona bildirim gönderir.
import webpush from 'web-push';

const kind = process.argv[2] || 'sabah';
const MESAJ = {
  sabah: { title: 'Günaydın Şef ☀️', body: 'Çalışma vakti! Bugünün görevleri hazır. İlk blok: 25 dk paragraf.', url: './#/', tag: 'sabah' },
  aksam: { title: 'Gün sonu 📝', body: 'Soru sayılarını gir, yanlışlarını ekle ve notunu yaz. Görevler bitince seri yanar 🔥', url: './#/not/', tag: 'aksam' },
};
const msg = MESAJ[kind];
if (!msg) throw new Error('Bilinmeyen bildirim türü: ' + kind);

const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTION } = process.env;
if (!VAPID_PRIVATE_KEY || !PUSH_SUBSCRIPTION) {
  console.log('PUSH_SUBSCRIPTION ya da VAPID_PRIVATE_KEY tanımlı değil; bildirim atlanıyor.');
  process.exit(0);
}
webpush.setVapidDetails('https://github.com/', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

let subs = JSON.parse(PUSH_SUBSCRIPTION);
if (!Array.isArray(subs)) subs = [subs];
let fail = 0;
for (const sub of subs) {
  try {
    await webpush.sendNotification(sub, JSON.stringify(msg), { TTL: 3 * 3600, urgency: 'high' });
    console.log('Gönderildi:', sub.endpoint.slice(0, 40) + '…');
  } catch (e) {
    fail++;
    console.error('Gönderilemedi:', e.statusCode, e.body || e.message);
    if (e.statusCode === 404 || e.statusCode === 410) console.error('Kayıt süresi dolmuş: uygulamada Ayarlar → Bildirimler kodunu yeniden kopyalayıp PUSH_SUBSCRIPTION gizli değerini güncelle.');
  }
}
if (fail === subs.length) process.exit(1);
