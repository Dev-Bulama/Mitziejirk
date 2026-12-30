/* The admin works without this file. It adds the phone menu, printing, instant date pickers and new-order checks. */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  document.documentElement.classList.add('js');
  document.querySelectorAll('[data-nojs]').forEach((b) => { b.hidden = true; });

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-print]')) print();
    const b = e.target.closest('[data-nav]');
    if (b) { const open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', open); $('#nav').classList.toggle('show', open); }
  });
  /* Tracking link and cost only matter for delivery partners, whose values are words. Drivers are numbers. */
  const partner = (f) => { f.querySelector('[data-partner]').hidden = !/^[a-z]/.test(f.elements.driver.value); };
  document.querySelectorAll('[data-who]').forEach((f) => { partner(f); f.elements.driver.addEventListener('change', () => partner(f)); });
  document.addEventListener('change', (e) => { if (e.target.matches('[data-go]') && e.target.value) e.target.form.requestSubmit(); });
  document.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-once]')) return;
    const b = e.submitter; if (!b) return;
    setTimeout(() => { b.disabled = true; }, 0); setTimeout(() => { b.disabled = false; }, 8000);
  });

  /* New orders: ask every 20 seconds while the page is open. */
  const bar = $('[data-new]');
  if (!bar || !document.querySelector('a[href="/admin/cook-sheet"]')) return;
  let since = null; let sound = null; let rung = 0;
  const btn = $('[data-sound]');
  const beep = () => { if (!sound) return; [0, 0.25, 0.5].forEach((t) => { const o = sound.createOscillator(); const g = sound.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.25, sound.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, sound.currentTime + t + 0.2); o.connect(g).connect(sound.destination); o.start(sound.currentTime + t); o.stop(sound.currentTime + t + 0.2); }); };
  // Browsers only allow sound after a tap, so it is switched on by hand each time the page is opened.
  if (btn) btn.addEventListener('click', () => { if (sound) { sound.close(); sound = null; } else { sound = new AudioContext(); beep(); } btn.setAttribute('aria-pressed', Boolean(sound)); btn.textContent = sound ? 'New-order sound is on' : 'Turn on new-order sound'; });
  const title = document.title;
  async function check() {
    try {
      const res = await fetch(`/admin/poll?since=${since ?? 0}`);
      if (res.redirected || !res.ok) return;
      const r = await res.json();
      if (since === null) { since = r.latest; return; }
      if (r.fresh > rung) {
        rung = r.fresh;
        const text = `${r.fresh} new ${r.fresh === 1 ? 'order' : 'orders'}. Tap to see.`;
        $('[data-new-text]').textContent = text; bar.hidden = false; document.title = `(${r.fresh}) ${title}`;
        $('#announce').textContent = text; beep();
      }
    } catch { /* offline: try again next time */ }
  }
  check(); setInterval(check, 20000);
})();
