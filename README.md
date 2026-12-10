# YKS Koçum

30 günlük TYT programını takip eden kişisel çalışma koçu. iPhone'da Safari üzerinden ana ekrana eklenen bir web uygulaması (PWA). Bütün veriler telefonda kalır.

## Telefona kurulum
1. iPhone'da Safari ile `https://muspitinyo.github.io/yks-koc/` adresini aç.
2. Paylaş düğmesi → **Ana Ekrana Ekle** → Ekle.
3. Uygulamayı bundan sonra hep ana ekrandaki **YKS Koçum** simgesinden aç (Safari'deki sekme ile ana ekrandaki uygulamanın verileri ayrıdır).

## Bildirimler (07.00 ve 20.00)
Gönderici, bu depodaki GitHub Actions işi (`.github/workflows/bildirim.yml`). Ücretsizdir.
1. Uygulamayı ana ekrandan aç, **Ayarlar → Bildirimleri aç** → izin ver.
2. **Kurulum kodunu kopyala** (gizli bir koddur, kimseyle paylaşma).
3. GitHub'da depo → Settings → Secrets and variables → Actions → **New repository secret**: adı `PUSH_CONFIG`, değeri kopyaladığın kod → Add secret.
4. Actions sekmesi → Bildirim → Run workflow ile dene.

Bildirim anahtarı telefonda üretilir; yalnız senin GitHub gizli değerinde durur. GitHub zamanlanmış işleri bazen 5–30 dakika geç çalıştırır. Telefon değişirse ya da bildirim kesilirse 1–3. adımları tekrarla.

## Yedek
Ayarlar → **Yedek al** bir `.json` dosyası verir (fotoğraflar dahil). Dosyalar ya da iCloud Drive'a kaydet. **Yedeği geri yükle** ile geri alınır.
