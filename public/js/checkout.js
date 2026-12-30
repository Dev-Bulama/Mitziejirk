/* Checkout extras: postal code lookup, pay button wording, and Stripe's card form. */
(() => {
  'use strict';
  const form = document.getElementById('checkout-form');
  const btn = () => document.getElementById('pay-button');
  const method = () => (form.querySelector('input[name=payment]:checked') || {}).value;
  const cents = () => Number(document.getElementById('shown-total').value);
  const money = (c) => `$${(c / 100).toFixed(2)}`;
  function label() {
    const card = document.getElementById('card-box');
    if (card) card.hidden = method() !== 'card';
    btn().textContent = method() === 'card' ? `Pay ${money(cents())}` : `Place order, ${money(cents())}`;
    if (elements) elements.update({ amount: Math.max(50, cents()) });
  }

  let stripe; let elements;
  const key = form.dataset.stripe;
  if (key) {
    const s = document.createElement('script');
    s.src = 'https://js.stripe.com/v3/';
    s.onload = () => {
      stripe = window.Stripe(key);
      elements = stripe.elements({ mode: 'payment', currency: 'cad', amount: Math.max(50, cents()), fonts: [], appearance: { variables: { colorPrimary: '#CF111A', colorText: '#1F1F1F', borderRadius: '4px', fontSizeBase: '17px' } } });
      elements.create('payment').mount('#card-box');
    };
    s.onerror = () => { document.getElementById('card-box').textContent = 'The card form could not load. Check your connection, or call us to order.'; };
    document.head.append(s);
  }

  document.addEventListener('change', (e) => {
    if (e.target.name === 'payment') label();
    if (e.target.matches('[data-postal]')) { // refresh the fee without losing what was typed
      const f = document.createElement('form');
      f.method = 'post'; f.action = '/day'; f.dataset.swap = ''; f.hidden = true;
      for (const [k, v] of [['_csrf', form.elements._csrf.value], ['return', '/checkout'], ['postal', e.target.value]]) { const i = document.createElement('input'); i.name = k; i.value = v; f.append(i); }
      document.body.append(f); f.requestSubmit(); setTimeout(() => f.remove(), 5000);
    }
  });
  new MutationObserver(() => { if (btn() && !btn().dataset.set) { btn().dataset.set = '1'; label(); } }).observe(document.querySelector('main'), { childList: true, subtree: true });
  label();

  function showErrors(errors) {
    const box = document.getElementById('error-box');
    const list = document.createElement('div');
    list.className = 'notice notice-error mt-5'; list.tabIndex = -1; list.setAttribute('role', 'alert');
    const ul = document.createElement('ul');
    for (const [k, m] of Object.entries(errors)) { const li = document.createElement('li'); const input = document.getElementById(k); if (input) { const a = document.createElement('a'); a.href = `#${k}`; a.className = 'link'; a.textContent = m; li.append(a); input.setAttribute('aria-invalid', 'true'); } else li.textContent = m; ul.append(li); }
    list.append(ul); box.replaceChildren(list); list.focus();
  }

  form.addEventListener('submit', async (e) => {
    if (!key || method() !== 'card') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (btn().disabled) return;
    if (!stripe) { showErrors({ payment: 'The card form is still loading or could not load. Wait a moment and try again, or call us to order.' }); return; }
    btn().disabled = true;
    const stop = (errors) => { showErrors(errors); btn().disabled = false; label(); };
    try {
      const check = await elements.submit();
      if (check.error) { stop({ payment: check.error.message }); return; }
      const res = await fetch('/checkout', { method: 'POST', headers: { Accept: 'application/json' }, body: new URLSearchParams(new FormData(form)) });
      const data = await res.json();
      if (!res.ok) { stop(data.errors); return; }
      if (!data.clientSecret) { location.href = data.url; return; }
      const { error } = await stripe.confirmPayment({ elements, clientSecret: data.clientSecret, confirmParams: { return_url: new URL(data.url, location.href).href } });
      if (error) stop({ payment: `${error.message} You have not been charged.` });
    } catch { stop({ payment: 'We lost the connection. Check your order page or email before you try again.' }); }
  }, true);
})();
