(function () {
  'use strict';

  const CONFIG = window.GIFT_CONFIG || {};
  const DEMO = !CONFIG.API_URL;

  // The letter. {message} is replaced with the personal message from the Google Sheet.
  const LETTER = [
    'Hi {firstName},',
    'As we wrap up the year, I wanted to take a moment to personally thank you for everything you brought to the team in 2026.',
    'This year asked a lot of all of us. Between difficult client meetings, shifting priorities, late nights, and various client visits with all kinds of travel challenges, you consistently showed up with energy, sharp thinking and a real commitment to delivering great work. {message} Your work has not gone unnoticed, and I am genuinely grateful to have you on the team.',
    'As a small gesture of my appreciation, I would like to send you a little something to close out the year. I hope it adds some extra cheer to your holiday season.',
    'Please take the time to rest, recharge and enjoy the break with the people who matter most to you. I am looking forward to everything we will accomplish together in 2027.',
  ];

  const $ = (id) => document.getElementById(id);
  let session = null; // { password, employee, options, previousChoice, allowChanges }

  // ---------------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------------

  async function api(payload) {
    if (DEMO) return demoApi(payload);
    // text/plain avoids a CORS preflight, which Apps Script does not support
    const res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('Network error');
    return res.json();
  }

  // ---------------------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------------------

  function show(viewId) {
    ['login', 'letter', 'done'].forEach((id) => { $(id).hidden = id !== viewId; });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderLetter() {
    const { firstName } = session.employee;
    // Make sure the personal message ends with punctuation so the next sentence reads naturally
    let message = (session.employee.message || '').trim();
    if (message && !/[.!?)"']$/.test(message)) message += '.';
    const body = $('letter-body');
    body.innerHTML = '';
    LETTER.forEach((tpl) => {
      const p = document.createElement('p');
      p.textContent = tpl
        .replace('{firstName}', firstName)
        .replace(' {message}', message ? ' ' + message : '');
      body.appendChild(p);
    });
    const sig = document.createElement('p');
    sig.className = 'signature';
    sig.textContent = 'With all my gratitude,';
    const name = document.createElement('span');
    name.textContent = CONFIG.SIGNATURE || '';
    sig.appendChild(name);
    body.appendChild(sig);
  }

  function renderOptions() {
    const wrap = $('options');
    wrap.innerHTML = '';
    session.options.forEach((opt) => {
      const label = document.createElement('label');
      label.className = 'option';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'gift';
      input.value = opt.id;
      input.addEventListener('change', onOptionChange);
      const text = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = opt.label;
      text.appendChild(strong);
      if (opt.description) {
        const small = document.createElement('small');
        small.textContent = opt.description;
        text.appendChild(small);
      }
      label.append(input, text);
      wrap.appendChild(label);
    });
    $('delivery-email').value = session.employee.email || '';
    onOptionChange();
  }

  function selectedOption() {
    const checked = document.querySelector('input[name="gift"]:checked');
    return checked ? session.options.find((o) => o.id === checked.value) : null;
  }

  function onOptionChange() {
    const opt = selectedOption();
    document.querySelectorAll('.option').forEach((el) => {
      el.classList.toggle('selected', el.querySelector('input').checked);
    });
    $('giftcard-fields').hidden = !opt || opt.type !== 'giftcard';
    $('item-fields').hidden = !opt || opt.type !== 'item';
    $('ask-fields').hidden = !opt || !opt.ask;
    $('details-label').textContent = (opt && opt.ask) || '';
    $('charity-fields').hidden = !opt || opt.type !== 'charity';
    $('note-field').hidden = !opt;
    $('gift-error').textContent = '';

    if (opt && opt.type === 'giftcard') {
      const select = $('vendor');
      if (select.dataset.for !== opt.id) {
        select.innerHTML = '';
        select.appendChild(new Option('Select a store', ''));
        opt.vendors.forEach((v) => select.appendChild(new Option(v, v)));
        select.dataset.for = opt.id;
      }
    }
    onVendorChange();
  }

  function onVendorChange() {
    $('vendor-other-wrap').hidden = $('vendor').value !== 'Other';
  }

  function summaryText(choice) {
    if (choice.shippingAddress) return 'We have noted your choice: ' + choice.optionLabel + (choice.details ? ' (' + choice.details + ')' : '') + '. We will ship it to the address you gave us.';
    if (choice.vendor && choice.vendor.indexOf('Other: ') === 0) return 'We have noted your choice: a ' + choice.vendor.slice(7) + ' gift card. It will be on its way to you soon.';
    if (choice.vendor) return 'We have noted your choice: a ' + choice.vendor + ' gift card. It will be on its way to you soon.';
    if (choice.charityName) return 'We have noted your choice: a donation to ' + choice.charityName + '. What a wonderful way to share the holiday spirit.';
    return 'We have noted your choice: ' + choice.optionLabel + '.';
  }

  function showDone(choice) {
    $('done-summary').textContent = summaryText(choice);
    $('change-btn').hidden = !session.allowChanges;
    show('done');
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = $('password').value.trim();
    const btn = e.submitter || e.target.querySelector('button');
    $('login-error').textContent = '';
    if (!password) return;

    btn.disabled = true;
    btn.textContent = 'Opening...';
    try {
      const res = await api({ action: 'login', password });
      if (!res.ok) { $('login-error').textContent = res.error; return; }
      session = Object.assign({ password }, res);
      renderLetter();
      renderOptions();
      if (res.previousChoice) showDone(res.previousChoice);
      else show('letter');
    } catch (err) {
      $('login-error').textContent = 'We could not connect. Please check your internet connection and try again.';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Open my note';
    }
  });

  $('gift-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const opt = selectedOption();
    const err = $('gift-error');
    err.textContent = '';

    if (!opt) { err.textContent = 'Please choose one of the options.'; return; }
    if (opt.ask && !$('details').value.trim()) { err.textContent = 'Please answer: ' + opt.ask; return; }
    const choice = {
      optionId: opt.id,
      vendor: $('vendor').value,
      vendorOther: $('vendor-other').value.trim(),
      shippingAddress: $('shipping-address').value.trim(),
      phone: $('phone').value.trim(),
      details: opt.ask ? $('details').value.trim() : '',
      deliveryEmail: $('delivery-email').value.trim(),
      charityName: $('charity-name').value.trim(),
      charityWebsite: $('charity-website').value.trim(),
      note: $('note').value.trim(),
    };
    if (opt.type === 'giftcard') {
      if (!choice.vendor) { err.textContent = 'Please choose a store for your gift card.'; return; }
      if (choice.vendor === 'Other' && !choice.vendorOther) { err.textContent = 'Please tell us which gift card you would like.'; return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(choice.deliveryEmail)) { err.textContent = 'Please enter a valid email address for your gift card.'; return; }
      choice.charityName = choice.charityWebsite = '';
    } else if (opt.type === 'charity') {
      if (!choice.charityName) { err.textContent = 'Please tell us which charity you would like us to support.'; return; }
      choice.vendor = choice.deliveryEmail = '';
    } else if (opt.type === 'item') {
      if (!choice.shippingAddress) { err.textContent = 'Please enter the address where we should ship your gift.'; return; }
      choice.vendor = choice.deliveryEmail = '';
    }

    const btn = $('submit-btn');
    btn.disabled = true;
    btn.textContent = 'Sending...';
    try {
      const res = await api({ action: 'submit', password: session.password, choice });
      if (!res.ok) { err.textContent = res.error; return; }
      session.previousChoice = res.choice;
      showDone(res.choice);
    } catch (ex) {
      err.textContent = 'We could not send your choice. Please try again.';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Confirm my choice';
    }
  });

  $('change-btn').addEventListener('click', () => show('letter'));
  $('vendor').addEventListener('change', onVendorChange);

  // ---------------------------------------------------------------------------
  // Snow
  // ---------------------------------------------------------------------------

  (function snow() {
    const wrap = document.querySelector('.snow');
    for (let i = 0; i < 40; i++) {
      const f = document.createElement('span');
      f.className = 'flake';
      f.textContent = '•';
      f.style.left = Math.random() * 100 + 'vw';
      f.style.fontSize = 4 + Math.random() * 8 + 'px';
      f.style.animationDuration = 8 + Math.random() * 12 + 's';
      f.style.animationDelay = -Math.random() * 20 + 's';
      wrap.appendChild(f);
    }
  })();

  // ---------------------------------------------------------------------------
  // Preview mode (used only when API_URL is empty)
  // ---------------------------------------------------------------------------

  function demoApi(payload) {
    const options = [
      { id: 'item-airpods', type: 'item', label: 'Apple AirPods Pro 3', description: 'Wireless earbuds with active noise cancellation' },
      { id: 'item-lelabo', type: 'item', label: 'Le Labo fragrance (50ml)', description: 'Your choice of scent', ask: 'Which Le Labo fragrance would you like?' },
      { id: 'giftcard', type: 'giftcard', label: 'A $200 gift card', description: 'Pick the store you would enjoy most',
        vendors: ['Amazon', 'Target', 'Nike', 'REI', 'Starbucks', 'DoorDash', 'Other'] },
      { id: 'charity', type: 'charity', label: 'Thanks, but I would rather you donate $200 to my preferred charity',
        description: 'Tell us which charity and we will take care of the rest' },
    ];
    return new Promise((resolve) => setTimeout(() => {
      if (String(payload.password).toUpperCase() !== 'DEMO') {
        return resolve({ ok: false, error: 'Preview mode: use the code DEMO' });
      }
      if (payload.action === 'login') {
        return resolve({
          ok: true,
          employee: { firstName: 'Camille', email: 'camille.martin@example.com', country: 'US',
            message: 'The way you led the pricing diagnostic in the spring set the tone for the whole engagement.' },
          options, previousChoice: null, allowChanges: true,
        });
      }
      const opt = options.find((o) => o.id === payload.choice.optionId);
      resolve({ ok: true, choice: Object.assign({ optionLabel: opt.label }, payload.choice) });
    }, 400));
  }
})();
