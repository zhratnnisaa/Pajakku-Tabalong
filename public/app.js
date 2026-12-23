// Memanggil API dengan lebih ringkas
async function api(url, method = 'GET', data = null) {
  const opsi = { method, headers: {} };
  if (data) {
    opsi.headers['Content-Type'] = 'application/json';
    opsi.body = JSON.stringify(data);
  }
  let res;
  try {
    res = await fetch(url, opsi);
  } catch {
    throw new Error('Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
  }
  const hasil = await res.json();
  if (!res.ok) throw new Error(hasil.error || 'Terjadi kesalahan');
  return hasil;
}

// Mengirim form yang berisi file (FormData)
async function kirimForm(url, formData) {
  let res;
  try {
    res = await fetch(url, { method: 'POST', body: formData });
  } catch {
    throw new Error('Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
  }
  const hasil = await res.json();
  if (!res.ok) throw new Error(hasil.error || 'Terjadi kesalahan');
  return hasil;
}

// Arahkan ke halaman sesuai peran
function keHalamanUtama(user) {
  location.href = user.role === 'admin' ? '/admin.html' : '/pelanggan.html';
}

// Dipakai di halaman yang wajib login.
// peran: 'admin' atau 'pelanggan'
async function wajibMasuk(peran) {
  try {
    const user = await api('/api/saya');
    if (peran && user.role !== peran) {
      keHalamanUtama(user);
      return null;
    }
    return user;
  } catch {
    location.href = '/login.html';
    return null;
  }
}

async function keluar() {
  await api('/api/logout', 'POST');
  location.href = '/login.html';
}

// Mengirim form yang berisi file (FormData)
async function kirimForm(url, formData) {
  const res = await fetch(url, { method: 'POST', body: formData });
  const hasil = await res.json();
  if (!res.ok) throw new Error(hasil.error || 'Terjadi kesalahan');
  return hasil;
}

// Mencegah teks berbahaya tampil sebagai HTML
function esc(teks) {
  return String(teks ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Format tanggal dari database (UTC) ke waktu setempat
function tgl(teks) {
  return new Date(teks.replace(' ', 'T') + 'Z').toLocaleString('id-ID', {
    dateStyle: 'medium', timeStyle: 'short'
  });
}

// Format angka ke rupiah: 150000 -> Rp 150.000
function rupiah(n) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
}

// Panggil API dengan metode PUT
function kirimPut(url, data) {
  return api(url, 'PUT', data);
}

const NOMOR_ADMIN_WA = '6281521518474';

function linkWA(noWa, teks) {
  const nomor = String(noWa).replace(/\D/g, '').replace(/^0/, '62');
  return 'https://wa.me/' + nomor + '?text=' + encodeURIComponent(teks);
}

// Mendaftarkan service worker (PWA)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}