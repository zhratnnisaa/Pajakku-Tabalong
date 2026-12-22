// Pilihan mode siang/malam. Muat di dalam <head> supaya tidak berkedip.
(() => {
  const akar = document.documentElement;
  let tersimpan = null;
  try { tersimpan = localStorage.getItem('tema'); } catch {}
  const sistemGelap = window.matchMedia('(prefers-color-scheme: dark)').matches;
  akar.dataset.tema = tersimpan || (sistemGelap ? 'malam' : 'siang');

  document.addEventListener('DOMContentLoaded', () => {
    const tombol = document.createElement('button');
    tombol.type = 'button';
    tombol.className = 'tombol-tema';

    const tampilkan = () => {
      const malam = akar.dataset.tema === 'malam';
      tombol.textContent = malam ? '☀️' : '🌙';
      tombol.title = malam ? 'Ganti ke mode siang' : 'Ganti ke mode malam';
      tombol.setAttribute('aria-label', tombol.title);
    };

    tombol.addEventListener('click', () => {
      const ganti = () => {
        akar.dataset.tema = akar.dataset.tema === 'malam' ? 'siang' : 'malam';
        try { localStorage.setItem('tema', akar.dataset.tema); } catch {}
        tampilkan();
      };
      if (!document.startViewTransition) return ganti(); // browser lama: langsung ganti
      akar.classList.add('ganti-tema');
      document.startViewTransition(ganti).finished
        .finally(() => akar.classList.remove('ganti-tema'));
    });

    tampilkan();
    document.body.appendChild(tombol);
  });
})();