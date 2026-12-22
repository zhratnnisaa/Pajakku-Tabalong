// Membungkus setiap perpindahan menu dengan View Transition.
// Kode pindah menu yang lama tidak perlu diubah.
(() => {
  if (!document.startViewTransition) return; // browser lama: pindah biasa

  let ulang = false;
  let asal = null; // posisi kartu pesanan yang terakhir dibuka

  const beriNama = (el) => { if (el) el.style.viewTransitionName = 'kartu'; };
  const hapusNama = () =>
    document.querySelectorAll('[style*="view-transition-name"]')
      .forEach((el) => { el.style.viewTransitionName = ''; });

  document.addEventListener('click', (e) => {
    if (ulang) return;
    const el = e.target.closest('.nav button, .kartu-p:not(.statis), .kembali');
    if (!el) return;
    // tombol/tautan di dalam kartu dibiarkan bekerja seperti biasa
    const dalam = e.target.closest('a, button, input, select, textarea');
    if (dalam && dalam !== el) return;

    e.preventDefault();
    e.stopImmediatePropagation();

    const bukaKartu = el.matches('.kartu-p') && el.closest('#berjalan, #semua');
    const kembali = el.matches('.kembali');

    if (bukaKartu) {
      asal = { daftar: el.parentElement.id, ke: [...el.parentElement.children].indexOf(el) };
      beriNama(el);
    } else if (kembali) {
      beriNama(document.querySelector('.view.aktif #detail > :first-child'));
    }

    const transisi = document.startViewTransition(() => {
      hapusNama();
      ulang = true;
      try { el.click(); } finally { ulang = false; }

      if (bukaKartu) {
        beriNama(document.querySelector('.view.aktif #detail > :first-child'));
      } else if (kembali && asal) {
        beriNama(document.getElementById(asal.daftar)?.children[asal.ke]);
      }
    });
    transisi.finished.finally(hapusNama);
  }, true);
})();