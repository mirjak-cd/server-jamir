JAXYCAPIE - server + aplikasi
=============================
Satu layanan Node.js yang melayani aplikasi (folder public/) dan datacenter (akun, data pengguna, AI).
Tanpa dependensi npm. Butuh Node 18 atau lebih baru.

JALANKAN DI KOMPUTER
  node server.js            -> buka http://localhost:3000
Data pengguna tersimpan di data/db.json. Kata sandi disimpan sebagai hash scrypt (bukan teks asli).
Rahasia token dibuat otomatis di data/secret.key. Jangan dibagikan; cadangkan folder data/.

AKTIFKAN AI (opsional, isi salah satu atau lebih)
  ANTHROPIC_API_KEY=...   (Claude, model: CLAUDE_MODEL)
  OPENAI_API_KEY=...      (GPT, model: OPENAI_MODEL)
  GEMINI_API_KEY=...      (Gemini, model: GEMINI_MODEL)
  DEEPSEEK_API_KEY=...    (DeepSeek, model: DEEPSEEK_MODEL)
Contoh: ANTHROPIC_API_KEY=sk-... node server.js
Tanpa kunci apa pun, aplikasi tetap menyusun rencana berbeda tiap pekan secara otomatis di perangkat.
Kunci API hanya ada di server, tidak pernah dikirim ke aplikasi. Nama model bisa berubah; sesuaikan lewat variabel *_MODEL.

DEPLOY (supaya bisa dipakai dari HP)
  Render / Railway / Fly.io / VPS: buat layanan Node dari folder ini, start command: node server.js
  Pakai HTTPS (otomatis di Render/Railway). Atur variabel di atas di dashboard layanan.
  PENTING: simpan data di disk permanen (Render: Disk, Railway: Volume) lalu set DATA_DIR ke lokasinya.
  Tanpa disk permanen, akun dan data hilang saat layanan restart.

FRONTEND TERPISAH (mis. GitHub Pages)
  Isi public/config.js:  window.JX_API='https://alamat-servermu.example';
  Di server, set ALLOW_ORIGIN ke alamat frontend, mis. https://usernamekamu.github.io

BATASAN YANG PERLU DIKETAHUI
  - Belum ada "lupa kata sandi" (butuh layanan email). Reset manual: hapus akun di data/db.json.
  - Batas percobaan: 10 login per 10 menit per IP, 12 rencana AI per jam per akun.
  - Kalori adalah perkiraan (rumus MET x berat x durasi), bukan pengukuran.
