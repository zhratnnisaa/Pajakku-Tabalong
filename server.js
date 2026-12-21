const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

fs.mkdirSync('uploads', { recursive: true });

const storage = multer.diskStorage({
  destination: 'uploads/',
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, Date.now() + '-' + Math.round(Math.random() * 1e9) + ext);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // maksimal 5 MB
  fileFilter: (req, file, cb) => {
    const boleh = ['image/jpeg', 'image/png', 'image/webp'];
    if (boleh.includes(file.mimetype)) cb(null, true);
    else cb(new Error('File harus berupa gambar (JPG, PNG, atau WEBP)'));
  }
});

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: 'ganti-dengan-rahasia-anda',
  resave: false,
  saveUninitialized: false
}));
app.use(express.static('public'));

// Penjaga: hanya boleh lewat kalau sudah login
const wajibLogin = (req, res, next) => {
  if (req.session.user) return next();
  res.status(401).json({ error: 'Belum login' });
};

app.get('/api/tes', (req, res) => {
  res.json({ pesan: 'Server pajak Tabalong berjalan!' });
});

// DAFTAR
app.post('/api/daftar', (req, res) => {
  const { nama, email, password } = req.body;

  if (!nama || !email || !password) {
    return res.status(400).json({ error: 'Data belum lengkap' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password minimal 6 karakter' });
  }

  try {
    const hash = bcrypt.hashSync(password, 10);
    db.prepare('INSERT INTO users (nama, email, password) VALUES (?, ?, ?)')
      .run(nama, email, hash);
    res.json({ ok: true, pesan: 'Pendaftaran berhasil' });
  } catch (err) {
    res.status(400).json({ error: 'Email sudah terdaftar' });
  }
});

// LOGIN
app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);

  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Email atau password salah' });
  }

  req.session.user = { id: user.id, nama: user.nama, role: user.role };
  res.json(req.session.user);
});

// LOGOUT
app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// CEK SIAPA YANG LOGIN
app.get('/api/saya', wajibLogin, (req, res) => {
  res.json(req.session.user);
});

// ---------- PESANAN ----------

// Pelanggan membuat pesanan baru
app.post('/api/pesanan', wajibLogin, upload.single('foto_stnk'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Foto STNK wajib diunggah' });
  }

  const noWa = String(req.body.no_wa || '').replace(/[\s-]/g, '');
  if (!/^(\+?62|0)8\d{7,12}$/.test(noWa)) {
    fs.unlink(req.file.path, () => {}); // hapus file yang sudah terlanjur terunggah
    return res.status(400).json({ error: 'Nomor WhatsApp tidak valid (contoh: 081234567890)' });
  }

  const hasil = db.prepare('INSERT INTO orders (user_id, no_wa, foto_stnk) VALUES (?, ?, ?)')
    .run(req.session.user.id, noWa, req.file.filename);

  res.status(201).json({ ok: true, id: hasil.lastInsertRowid });
});

// Daftar pesanan: pelanggan melihat miliknya, admin melihat semua
app.get('/api/pesanan', wajibLogin, (req, res) => {
  const { id, role } = req.session.user;
  const rows = role === 'admin'
    ? db.prepare(`SELECT o.*, u.nama FROM orders o
                  JOIN users u ON u.id = o.user_id ORDER BY o.id DESC`).all()
    : db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(id);
  res.json(rows);
});

// Foto STNK: hanya pemilik pesanan dan admin yang boleh melihat
app.get('/api/pesanan/:id/foto-stnk', wajibLogin, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  const { id, role } = req.session.user;
  if (!o || (role !== 'admin' && o.user_id !== id)) return res.status(404).end();
  res.sendFile(path.join(__dirname, 'uploads', o.foto_stnk));
});

// Penjaga: hanya admin
const wajibAdmin = (req, res, next) => {
  if (req.session.user?.role === 'admin') return next();
  res.status(403).json({ error: 'Khusus admin' });
};

// Admin mengisi data kendaraan dan rincian biaya
app.put('/api/pesanan/:id/rincian', wajibAdmin, (req, res) => {
  const { plat, jenis, tahun } = req.body;
  const pkb = Number(req.body.pkb);
  const swdkllj = Number(req.body.swdkllj);
  const biayaJasa = Number(req.body.biaya_jasa);
  const thn = Number(tahun);

  if (!plat || !jenis) {
    return res.status(400).json({ error: 'Plat dan jenis kendaraan wajib diisi' });
  }
  if (!Number.isInteger(thn) || thn < 1980 || thn > new Date().getFullYear() + 1) {
    return res.status(400).json({ error: 'Tahun kendaraan tidak valid' });
  }
  if ([pkb, swdkllj, biayaJasa].some(n => !Number.isFinite(n) || n < 0)) {
    return res.status(400).json({ error: 'Biaya harus berupa angka 0 atau lebih' });
  }

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Pesanan tidak ditemukan' });
  if (order.persetujuan === 'disetujui') {
    return res.status(400).json({ error: 'Rincian tidak bisa diubah, pelanggan sudah menyetujui' });
  }

  const total = pkb + swdkllj + biayaJasa;
  db.prepare(`UPDATE orders SET plat=?, jenis=?, tahun=?, pkb=?, swdkllj=?,
              biaya_jasa=?, total=?, persetujuan='menunggu' WHERE id=?`)
    .run(plat.trim().toUpperCase(), jenis.trim(), thn, pkb, swdkllj, biayaJasa, total, order.id);

  res.json({ ok: true, total });
});

// Pelanggan menyetujui rincian biaya
app.put('/api/pesanan/:id/setuju', wajibLogin, (req, res) => {
  const hasil = db.prepare(`UPDATE orders SET persetujuan='disetujui'
    WHERE id=? AND user_id=? AND persetujuan='menunggu'`)
    .run(req.params.id, req.session.user.id);
  if (hasil.changes === 0) {
    return res.status(400).json({ error: 'Pesanan tidak bisa disetujui saat ini' });
  }
  res.json({ ok: true });
});

// Pembayaran sandbox (simulasi, tidak ada uang sungguhan)
app.post('/api/pesanan/:id/bayar-sandbox', wajibLogin, (req, res) => {
  const hasil = db.prepare(`UPDATE orders SET bayar_status='lunas'
    WHERE id=? AND user_id=? AND persetujuan='disetujui' AND bayar_status != 'lunas'`)
    .run(req.params.id, req.session.user.id);
  if (hasil.changes === 0) {
    return res.status(400).json({ error: 'Pembayaran tidak bisa diproses (belum disetujui atau sudah lunas)' });
  }
  res.json({ ok: true, pesan: 'Pembayaran sandbox berhasil (simulasi)' });
});

// Unggah bukti transfer, menunggu konfirmasi admin
app.post('/api/pesanan/:id/bukti', wajibLogin, upload.single('bukti'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Bukti transfer wajib diunggah' });
  const hasil = db.prepare(`UPDATE orders SET bukti_transfer=?, bayar_status='menunggu_konfirmasi'
    WHERE id=? AND user_id=? AND persetujuan='disetujui' AND bayar_status != 'lunas'`)
    .run(req.file.filename, req.params.id, req.session.user.id);
  if (hasil.changes === 0) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Bukti tidak bisa diunggah (belum disetujui atau sudah lunas)' });
  }
  res.json({ ok: true });
});

// Lihat bukti transfer (pemilik dan admin)
app.get('/api/pesanan/:id/bukti', wajibLogin, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  const { id, role } = req.session.user;
  if (!o || !o.bukti_transfer || (role !== 'admin' && o.user_id !== id)) return res.status(404).end();
  res.sendFile(path.join(__dirname, 'uploads', o.bukti_transfer));
});

// Admin mengonfirmasi pembayaran
app.put('/api/pesanan/:id/konfirmasi-bayar', wajibAdmin, (req, res) => {
  const hasil = db.prepare(`UPDATE orders SET bayar_status='lunas'
    WHERE id=? AND bayar_status='menunggu_konfirmasi'`).run(req.params.id);
  if (hasil.changes === 0) {
    return res.status(400).json({ error: 'Tidak ada pembayaran yang menunggu konfirmasi' });
  }
  res.json({ ok: true });
});

// Admin memperbarui status pengurusan
const URUTAN = ['Diterima', 'Diverifikasi', 'Diproses', 'Selesai'];
app.put('/api/pesanan/:id/status', wajibAdmin, (req, res) => {
  const { status } = req.body;
  if (!URUTAN.includes(status)) return res.status(400).json({ error: 'Status tidak valid' });

  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Pesanan tidak ditemukan' });

  // Dari "Diproses" ke atas, pembayaran harus sudah lunas
  if (URUTAN.indexOf(status) >= 2 && o.bayar_status !== 'lunas') {
    return res.status(400).json({ error: 'Status Diproses/Selesai butuh pembayaran lunas' });
  }

  db.prepare('UPDATE orders SET status=? WHERE id=?').run(status, o.id);
  res.json({ ok: true });
});

// ---------- PROFIL ----------
const KECAMATAN = ['Banua Lawas', 'Bintang Ara', 'Haruai', 'Jaro', 'Kelua', 'Muara Harus',
  'Muara Uya', 'Murung Pudak', 'Pugaan', 'Tanta', 'Tanjung', 'Upau'];

app.get('/api/profil', wajibLogin, (req, res) => {
  const u = db.prepare('SELECT nama, email, no_hp, alamat, kecamatan FROM users WHERE id = ?')
    .get(req.session.user.id);
  res.json({ ...u, daftar_kecamatan: KECAMATAN });
});

app.put('/api/profil', wajibLogin, (req, res) => {
  const nama = String(req.body.nama || '').trim();
  const alamat = String(req.body.alamat || '').trim();
  const kecamatan = String(req.body.kecamatan || '').trim();
  const noHp = String(req.body.no_hp || '').replace(/[\s-]/g, '');

  if (nama.length < 2) return res.status(400).json({ error: 'Nama minimal 2 karakter' });
  if (noHp && !/^(\+?62|0)8\d{7,12}$/.test(noHp)) {
    return res.status(400).json({ error: 'Nomor HP tidak valid (contoh: 081234567890)' });
  }
  if (kecamatan && !KECAMATAN.includes(kecamatan)) {
    return res.status(400).json({ error: 'Kecamatan tidak valid' });
  }
  if (alamat.length > 300) return res.status(400).json({ error: 'Alamat maksimal 300 karakter' });

  db.prepare('UPDATE users SET nama=?, no_hp=?, kecamatan=?, alamat=? WHERE id=?')
    .run(nama, noHp, kecamatan, alamat, req.session.user.id);

  req.session.user.nama = nama; // sapaan ikut berubah
  res.json({ ok: true, nama });
});

// Penangkap error (misalnya file terlalu besar atau bukan gambar)
app.use((err, req, res, next) => {
  const pesan = err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran file maksimal 5 MB' : err.message;
  res.status(400).json({ error: pesan });
});

app.listen(3000, () => {
  console.log('Server jalan di http://localhost:3000');
});