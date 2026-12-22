const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');
const db = require('./db');

const app = express();

// ---------- Upload ----------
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
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const boleh = ['image/jpeg', 'image/png', 'image/webp'];
    if (boleh.includes(file.mimetype)) cb(null, true);
    else cb(new Error('File harus berupa gambar (JPG, PNG, atau WEBP)'));
  }
});

// ---------- Middleware ----------
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: 'ganti-dengan-rahasia-anda',
  resave: false,
  saveUninitialized: false
}));
app.use(express.static('public'));

const wajibLogin = (req, res, next) => {
  if (req.session.user) return next();
  res.status(401).json({ error: 'Belum login' });
};
const wajibAdmin = (req, res, next) => {
  if (req.session.user?.role === 'admin') return next();
  res.status(403).json({ error: 'Khusus admin' });
};

// ---------- Pembantu ----------
const rp = n => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

// Mencatat kejadian ke riwayat pesanan
function catat(orderId, judul, catatan = null) {
  db.prepare('INSERT INTO riwayat (order_id, judul, catatan) VALUES (?, ?, ?)')
    .run(orderId, judul, catatan);
}

// ---------- Tes ----------
app.get('/api/tes', (req, res) => {
  res.json({ pesan: 'Server pajak Tabalong berjalan!' });
});

// ---------- Auth ----------
app.post('/api/daftar', (req, res) => {
  const { nama, email, password } = req.body;
  if (!nama || !email || !password) {
    return res.status(400).json({ error: 'Data belum lengkap' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password minimal 6 karakter' });
  }
  try {
    db.prepare('INSERT INTO users (nama, email, password) VALUES (?, ?, ?)')
      .run(nama, email, bcrypt.hashSync(password, 10));
    res.json({ ok: true, pesan: 'Pendaftaran berhasil' });
  } catch (err) {
    res.status(400).json({ error: 'Email sudah terdaftar' });
  }
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Email atau password salah' });
  }
  req.session.user = { id: user.id, nama: user.nama, role: user.role };
  res.json(req.session.user);
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/saya', wajibLogin, (req, res) => {
  res.json(req.session.user);
});

// ---------- Pesanan ----------
app.post('/api/pesanan', wajibLogin, upload.single('foto_stnk'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Foto STNK wajib diunggah' });
  }
  const noWa = String(req.body.no_wa || '').replace(/[\s-]/g, '');
  if (!/^(\+?62|0)8\d{7,12}$/.test(noWa)) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Nomor WhatsApp tidak valid (contoh: 081234567890)' });
  }
  const hasil = db.prepare('INSERT INTO orders (user_id, no_wa, foto_stnk) VALUES (?, ?, ?)')
    .run(req.session.user.id, noWa, req.file.filename);
  catat(hasil.lastInsertRowid, 'Pesanan diterima', 'Foto STNK berhasil diunggah');
  res.status(201).json({ ok: true, id: hasil.lastInsertRowid });
});

app.get('/api/pesanan', wajibLogin, (req, res) => {
  const { id, role } = req.session.user;
  const rows = role === 'admin'
    ? db.prepare(`SELECT o.*, u.nama FROM orders o
                  JOIN users u ON u.id = o.user_id ORDER BY o.id DESC`).all()
    : db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(id);
  res.json(rows);
});

app.get('/api/pesanan/:id/foto-stnk', wajibLogin, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  const { id, role } = req.session.user;
  if (!o || (role !== 'admin' && o.user_id !== id)) return res.status(404).end();
  res.sendFile(path.join(__dirname, 'uploads', o.foto_stnk));
});

// Riwayat progres (pemilik dan admin)
app.get('/api/pesanan/:id/riwayat', wajibLogin, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  const { id, role } = req.session.user;
  if (!o || (role !== 'admin' && o.user_id !== id)) return res.status(404).json({ error: 'Pesanan tidak ditemukan' });
  const rows = db.prepare('SELECT judul, catatan, created_at FROM riwayat WHERE order_id = ? ORDER BY id DESC')
    .all(o.id);
  res.json(rows);
});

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

  catat(order.id, 'Rincian biaya dikirim', 'Total ' + rp(total) + '. Menunggu persetujuan Anda.');
  res.json({ ok: true, total });
});

// Pelanggan menyetujui rincian
app.put('/api/pesanan/:id/setuju', wajibLogin, (req, res) => {
  const hasil = db.prepare(`UPDATE orders SET persetujuan='disetujui'
    WHERE id=? AND user_id=? AND persetujuan='menunggu'`)
    .run(req.params.id, req.session.user.id);
  if (hasil.changes === 0) {
    return res.status(400).json({ error: 'Pesanan tidak bisa disetujui saat ini' });
  }
  catat(req.params.id, 'Rincian biaya disetujui');
  res.json({ ok: true });
});

// Pembayaran sandbox (simulasi)
app.post('/api/pesanan/:id/bayar-sandbox', wajibLogin, (req, res) => {
  const hasil = db.prepare(`UPDATE orders SET bayar_status='lunas'
    WHERE id=? AND user_id=? AND persetujuan='disetujui' AND bayar_status != 'lunas'`)
    .run(req.params.id, req.session.user.id);
  if (hasil.changes === 0) {
    return res.status(400).json({ error: 'Pembayaran tidak bisa diproses (belum disetujui atau sudah lunas)' });
  }
  catat(req.params.id, 'Pembayaran lunas', 'Pembayaran sandbox (simulasi)');
  res.json({ ok: true, pesan: 'Pembayaran sandbox berhasil (simulasi)' });
});

// Unggah bukti transfer
app.post('/api/pesanan/:id/bukti', wajibLogin, upload.single('bukti'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Bukti transfer wajib diunggah' });
  const hasil = db.prepare(`UPDATE orders SET bukti_transfer=?, bayar_status='menunggu_konfirmasi'
    WHERE id=? AND user_id=? AND persetujuan='disetujui' AND bayar_status != 'lunas'`)
    .run(req.file.filename, req.params.id, req.session.user.id);
  if (hasil.changes === 0) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Bukti tidak bisa diunggah (belum disetujui atau sudah lunas)' });
  }
  catat(req.params.id, 'Bukti transfer diunggah', 'Menunggu konfirmasi admin');
  res.json({ ok: true });
});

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
  catat(req.params.id, 'Pembayaran lunas', 'Bukti transfer dikonfirmasi admin');
  res.json({ ok: true });
});

// Admin memperbarui status (dengan catatan opsional)
const URUTAN = ['Diterima', 'Diverifikasi', 'Diproses', 'Dikirim', 'Selesai'];
const JUDUL_STATUS = {
  Diterima: 'Pesanan diterima',
  Diverifikasi: 'Data & foto STNK diverifikasi',
  Diproses: 'Pajak sedang diproses di Samsat',
  Dikirim: 'Dokumen sedang dikirim',
  Selesai: 'Pengurusan selesai'
};

app.put('/api/pesanan/:id/status', wajibAdmin, (req, res) => {
  const { status } = req.body;
  const catatan = String(req.body.catatan || '').trim().slice(0, 200);
  if (!URUTAN.includes(status)) return res.status(400).json({ error: 'Status tidak valid' });

  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Pesanan tidak ditemukan' });

  if (URUTAN.indexOf(status) >= 2 && o.bayar_status !== 'lunas') {
    return res.status(400).json({ error: 'Status Diproses/Selesai butuh pembayaran lunas' });
  }
  if (o.status === status && !catatan) return res.json({ ok: true });

  db.prepare('UPDATE orders SET status=? WHERE id=?').run(status, o.id);
  catat(o.id, JUDUL_STATUS[status], catatan || null);
  res.json({ ok: true });
});

// ---------- Bukti PDF ----------
app.get('/api/pesanan/:id/pdf', wajibLogin, (req, res) => {
  const o = db.prepare(`SELECT o.*, u.nama FROM orders o
                        JOIN users u ON u.id = o.user_id WHERE o.id = ?`).get(req.params.id);
  const { id, role } = req.session.user;
  if (!o || (role !== 'admin' && o.user_id !== id)) return res.status(404).json({ error: 'Pesanan tidak ditemukan' });
  if (o.bayar_status !== 'lunas') {
    return res.status(400).json({ error: 'Bukti hanya tersedia setelah pembayaran lunas' });
  }

  const tanggal = new Date(o.created_at.replace(' ', 'T') + 'Z')
    .toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=bukti-pesanan-${o.id}.pdf`);

  const doc = new PDFDocument({ margin: 50 });
  doc.pipe(res);

  doc.fontSize(18).text('BUKTI PENGURUSAN PAJAK KENDARAAN', { align: 'center' });
  doc.fontSize(11).text('Layanan Jasa Pengurusan - Wilayah Tabalong', { align: 'center' });
  doc.moveDown(2);

  doc.fontSize(12);
  doc.text(`No. Pesanan   : #${o.id}`);
  doc.text(`Tanggal       : ${tanggal}`);
  doc.text(`Nama          : ${o.nama}`);
  doc.text(`No. WhatsApp  : ${o.no_wa}`);
  doc.moveDown();

  doc.text(`Plat Nomor    : ${o.plat || '-'}`);
  doc.text(`Jenis         : ${o.jenis || '-'}`);
  doc.text(`Tahun         : ${o.tahun || '-'}`);
  doc.moveDown();

  doc.text(`PKB           : ${rp(o.pkb)}`);
  doc.text(`SWDKLLJ       : ${rp(o.swdkllj)}`);
  doc.text(`Biaya Jasa    : ${rp(o.biaya_jasa)}`);
  doc.fontSize(14).text(`TOTAL         : ${rp(o.total)}`);
  doc.moveDown();

  doc.fontSize(12);
  doc.text('Pembayaran    : LUNAS');
  doc.text(`Status        : ${o.status}`);
  doc.moveDown(2);

  doc.fontSize(9).fillColor('gray')
    .text('Dokumen ini dibuat otomatis oleh aplikasi dan merupakan bukti layanan jasa pengurusan, bukan dokumen resmi Samsat.');

  doc.end();
});

// ---------- Profil ----------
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

  req.session.user.nama = nama;
  res.json({ ok: true, nama });
});

// ---------- Penangkap error ----------
app.use((err, req, res, next) => {
  const pesan = err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran file maksimal 5 MB' : err.message;
  res.status(400).json({ error: pesan });
});

app.listen(3000, () => {
  console.log('Server jalan di http://localhost:3000');
});