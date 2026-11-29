# Panduan Deploy TuturSuara di VM / VPS Online

Panduan ini menyiapkan **TuturSuara** agar berjalan stabil di Cloud VM / VPS (Ubuntu/Debian) sehingga bisa diakses dari sistem mana pun melalui REST API.

---

## 1. Persiapan di VM (Ubuntu/Debian)

Jika Docker belum terpasang di VM, jalankan:
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker
```

Clone repositori ke VM:
```bash
git clone https://github.com/CemaraIT/TTS.git tutursuara
cd tutursuara
```

---

## 2. Konfigurasi `.env` (Wajib untuk VM Publik)

Salin contoh file `.env`:
```bash
cp .env.example .env
nano .env
```

Isi variabel berikut:
```env
# Port akses jika tanpa domain (bisa 80 atau 3005)
APP_PORT=3005

# SANGAT DISARANKAN: Isi password kuat agar panel web & pengaturan API Anda tidak dibuka orang lain
ADMIN_PASSWORD=ganti_dengan_password_kuat_anda

# Opsional: Bisa diisi langsung di sini atau dibuat dari UI setelah jalan
TUTURSUARA_API_KEY=
GEMINI_API_KEY=
```

---

## 3. Jalankan Container

### Opsi A: Akses Langsung via IP & Port (Tanpa Domain)
```bash
docker compose -f docker-compose.vm.yml up -d --build
```
*(Pastikan port `3005` atau `APP_PORT` diizinkan pada firewall VM: `sudo ufw allow 3005/tcp`).*

* Panel Web: `http://IP_VM_ANDA:3005`
* Endpoint API: `POST http://IP_VM_ANDA:3005/api/v1/tts`

### Opsi B: Pakai Domain + HTTPS Otomatis (Caddy SSL)
Jika Anda punya domain (misal `tts.domainanda.com`) yang DNS A-record-nya sudah diarahkan ke IP VM:
1. Isi `TTS_DOMAIN=tts.domainanda.com` di `.env`.
2. Buka port `80` dan `443` di firewall (`sudo ufw allow 80,443/tcp`).
3. Jalankan:
```bash
docker compose -f docker-compose.https.yml up -d --build
```
Caddy otomatis mengurus sertifikat SSL Let's Encrypt gratis!
* Panel Web: `https://tts.domainanda.com`
* Endpoint API: `POST https://tts.domainanda.com/api/v1/tts`

---

## 4. Pengaturan Awal Setelah Jalan
1. Buka Panel Web di browser dan masukkan `ADMIN_PASSWORD` Anda.
2. Klik **Pengaturan API**:
   - Di tab **Gemini Key (1–5)**: masukkan 1–5 Gemini API Key Anda lalu klik **Simpan & Uji** (otomatis tersimpan ke volume `./data/server-config.json` di VM).
   - Di tab **API Eksternal**: klik **Buat Key Otomatis** untuk mendapatkan `x-api-key` yang akan dipakai sistem lain Anda.

---

## 5. Perintah Pemeliharaan di VM
* **Cek status & health:** `docker ps` dan `curl http://localhost:3005/api/health`
* **Lihat log:** `docker logs -f tutursuara-app`
* **Update ke versi terbaru dari GitHub:**
  ```bash
  git pull
  docker compose -f docker-compose.vm.yml up -d --build
  ```
  *(Konfigurasi API key Anda aman karena tersimpan di folder `./data` yang ter-mount sebagai volume).*
