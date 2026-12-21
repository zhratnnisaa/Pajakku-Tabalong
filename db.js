const Database = require('better-sqlite3');
const db = new Database('pajak.db');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT DEFAULT 'pelanggan'
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  no_wa TEXT NOT NULL,
  foto_stnk TEXT NOT NULL,
  plat TEXT,
  jenis TEXT,
  tahun INTEGER,
  pkb INTEGER DEFAULT 0,
  swdkllj INTEGER DEFAULT 0,
  biaya_jasa INTEGER DEFAULT 0,
  total INTEGER DEFAULT 0,
  persetujuan TEXT DEFAULT 'belum_diisi',
  bayar_status TEXT DEFAULT 'belum_bayar',
  bukti_transfer TEXT,
  status TEXT DEFAULT 'Diterima',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
`);

// Migrasi: tambah kolom profil jika belum ada
const kolomAda = db.prepare('PRAGMA table_info(users)').all().map(k => k.name);
for (const [nama, tipe] of [['no_hp', 'TEXT'], ['alamat', 'TEXT'], ['kecamatan', 'TEXT']]) {
  if (!kolomAda.includes(nama)) db.exec(`ALTER TABLE users ADD COLUMN ${nama} ${tipe}`);
}

module.exports = db;