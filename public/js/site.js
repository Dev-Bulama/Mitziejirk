/* Every form works without this file. It only swaps in the new parts of the page instead of reloading. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const announce = (t) => { const a = $('#announce'); a.textContent = ''; setTimeout(() => { a.textContent = t; }, 60); };
  document.documentElement.classList.add('js');

  /* ----- swapping ----- */
  const parse = (html) => new DOMParser().parseFromString(html, 'text/html');
  function swap(doc) {
    const focus = document.activeElement;
    const key = focus && (focus.id ? `#${CSS.escape(focus.id)}` : focus.href ? `a[href="${CSS.escape(focus.getAttribute('href'))}"]` : focus.name && focus.value ? `[name="${focus.name}"][value="${CSS.escape(focus.value)}"]` : null);
    const strips = $$('[data-strip]').map((s) => s.scrollLeft);
    for (const old of $$('[data-live]')) {
      const fresh = doc.getElementById(old.id);
      if (!fresh) continue;
      const kept = new Map($$('[data-keep]', old).map((i) => [i.id, i.type === 'checkbox' ? i.checked : i.value]));
      old.replaceWith(document.adoptNode(fresh));
      for (const [id, v] of kept) { const i = document.getElementById(id); if (i) { if (i.type === 'checkbox') i.checked = v; else i.value = v; } }
    }
    $$('[data-strip]').forEach((s, i) => { s.scrollLeft = strips[i] || 0; });
    ready();
    if (key && !document.contains(focus)) { const scope = $('dialog[open]') || document; const f = $(key, scope) || $(key); if (f) f.focus({ preventScroll: true }); }
    const errors = $$('.notice-error', $('dialog[open]') || $('main')).map((n) => n.textContent.trim());
    const toast = $('[data-toast]');
    announce([toast && toast.textContent, ...errors].filter(Boolean).join(' ') || 'Updated.');
  }

  // The server may have saved the change before the signal dropped, so never send it again by ourselves.
  function lostConnection() {
    const open = $('dialog[open]'); if (open) open.close();
    const p = document.createElement('p'); p.className = 'toast toast-stay'; p.dataset.toast = '';
    const a = document.createElement('a'); a.href = location.href; a.className = 'underline font-bold'; a.textContent = 'Reload the page';
    p.append('We lost the connection. ', a, ' and check your order before you try again.');
    $('#live-flash').replaceChildren(p); a.focus({ preventScroll: true }); announce(p.textContent);
  }

  async function send(form, submitter) {
    const data = new URLSearchParams(new FormData(form, submitter));
    const areas = $$('[data-live]');
    let answered = false;
    areas.forEach((el) => el.classList.add('busy'));
    try {
      const get = form.method === 'get';
      const url = form.action + (get ? `?${data}` : '');
      const res = await fetch(url, get ? {} : { method: 'POST', body: data });
      answered = true;
      const doc = parse(await res.text());
      if (res.status >= 400 && res.status !== 422) throw new Error('bad');
      if (get) history.replaceState(null, '', url);
      return { res, doc };
    } catch {
      if (answered || form.method === 'get') form.submit(); // the server refused it: a normal page load shows why
      else lostConnection();
      return null;
    } finally { areas.forEach((el) => el.classList.remove('busy')); }
  }

  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (form.matches('[data-swap]')) {
      e.preventDefault();
      const r = await send(form, e.submitter);
      if (r) swap(r.doc);
    } else if (form.matches('[data-add]')) {
      e.preventDefault();
      const r = await send(form, e.submitter);
      if (!r) return;
      if (r.res.status === 422) {
        const fresh = r.doc.getElementById('dish-form');
        $('#dish-form').replaceWith(document.adoptNode(fresh)); ready();
        const err = $('#dish-error'); if (err) { err.focus(); announce(err.textContent.trim()); }
        return;
      }
      if (!form.closest('dialog')) { location.href = '/cart'; return; }
      closeDialog($('#dish-sheet'));
      swap(r.doc);
      $('#live-count').classList.add('bump');
    } else if (form.matches('[data-once]')) {
      const b = e.submitter || $('button', form);
      setTimeout(() => { b.disabled = true; }, 0);
      setTimeout(() => { b.disabled = false; }, 8000);
    }
  });

  let timer;
  document.addEventListener('input', (e) => {
    const f = e.target.form;
    if (f && f.matches('[data-search]') && e.target.type === 'search') { clearTimeout(timer); timer = setTimeout(() => f.requestSubmit(), 300); }
    if (f && f.id === 'dish-form') total(f);
  });
  document.addEventListener('change', (e) => {
    const f = e.target.form;
    if (!f) return;
    if (f.matches('[data-auto]') || e.target.matches('[data-submits]')) (e.target.dataset.submits ? document.getElementById(e.target.dataset.submits) : f).requestSubmit();
  });

  /* ----- dialogs ----- */
  let opener;
  const openDialog = (d) => { opener = document.activeElement; const other = $('dialog[open]'); if (other) other.close(); d.showModal(); document.body.style.overflow = 'hidden'; showDay(d); };
  const closeDialog = (d) => d.close();
  $$('dialog').forEach((d) => {
    d.addEventListener('close', () => { if (!$('dialog[open]')) { document.body.style.overflow = ''; if (opener && document.contains(opener)) opener.focus({ preventScroll: true }); } });
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  });
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('a,button');
    if (!t) { const m = $('[data-menu][open]'); if (m && !m.contains(e.target)) m.open = false; return; }
    if (t.matches('[data-close]')) { closeDialog(t.closest('dialog')); return; }
    if (t.matches('[data-print]')) { print(); return; }
    if (t.dataset.step) {
      const f = t.closest('form'); const q = f.elements.qty;
      q.value = Math.min(Number(q.max), Math.max(1, (Number(q.value) || 1) + Number(t.dataset.step)));
      total(f); announce(`Quantity ${q.value}`); return;
    }
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (t.dataset.open) {
      const d = document.getElementById(t.dataset.open);
      if (!d || (d.id === 'cart-drawer' && location.pathname === '/cart')) return;
      e.preventDefault(); openDialog(d);
    } else if (t.matches('[data-sheet]')) {
      e.preventDefault();
      try {
        const res = await fetch(t.href);
        const box = parse(await res.text()).getElementById('dish-box');
        if (!box) throw new Error('missing');
        const form = $('#dish-form', box);
        if (form) form.elements.return.value = location.pathname + location.search;
        $('#dish-sheet-body').replaceChildren(document.adoptNode(box));
        $('#dish-sheet').setAttribute('aria-label', $('h1', box).textContent);
        ready(); openDialog($('#dish-sheet'));
      } catch { location.href = t.href; }
    }
  });

  /* ----- dish total, shown only. The server works out the real price. ----- */
  const money = (c) => `$${(c / 100).toFixed(2)}`;
  function total(f) {
    const out = $('[data-total]', f);
    if (!out) return;
    let c = Number(f.dataset.price);
    $$('input:checked[data-add-cents]', f).forEach((i) => { c += Number(i.dataset.addCents); });
    out.textContent = money(c * Math.max(1, Number(f.elements.qty.value) || 1));
  }

  /* ----- small things ----- */
  function showDay(root = document) {
    $$('[data-strip]', root).forEach((s) => { const d = $('[aria-current]', s); if (d && s.offsetWidth) { const x = d.offsetLeft - s.offsetLeft; if (x < s.scrollLeft || x + d.offsetWidth > s.scrollLeft + s.offsetWidth) s.scrollLeft = Math.max(0, x - 100); } });
  }
  function ready() {
    $$('[data-nojs]').forEach((b) => { b.hidden = true; });
    $$('#dish-form').forEach(total);
    $$('[data-toast]').forEach((t) => setTimeout(() => t.remove(), 4000));
  }
  ready(); showDay();
  const first = $('[data-toast]'); if (first) announce(first.textContent);
  const err = $('[data-error-summary]'); if (err) err.focus();
})();
