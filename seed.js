const bcrypt = require('bcryptjs');
const db = require('./db');

db.prepare('INSERT OR IGNORE INTO users (nama, email, password, role) VALUES (?, ?, ?, ?)')
  .run('Admin', 'admin@pajak.local', bcrypt.hashSync('admin123', 10), 'admin');

console.log('Admin dibuat: admin@pajak.local / admin123');