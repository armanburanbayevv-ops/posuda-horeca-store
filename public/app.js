
const $ = s => document.querySelector(s);

let products = [];
let categories = [];
let active = 'Все товары';
let cart = {};
let whatsapp = '77774620041';
let customer = null;

const money = n => new Intl.NumberFormat('ru-RU').format(n) + ' ₸';

async function api(url, opts = {}) {
  const r = await fetch(url, {
    credentials: 'same-origin',
    ...opts,
    headers: {
      ...(opts.body && !(opts.body instanceof FormData)
        ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {})
    }
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(d.error || 'Ошибка сервера');
  return d;
}

function message(text) {
  $('#customer-message').textContent = text;
}

async function init() {
  try {
    [products, categories] = await Promise.all([
      api('/api/products'),
      api('/api/categories')
    ]);
    whatsapp = (await api('/api/settings')).whatsapp;
    renderCats();
    renderProducts();
  } catch (e) {
    $('#products').innerHTML =
      '<div class="empty">Не удалось загрузить каталог. Обновите страницу позже.</div>';
  }

  $('#year').textContent = new Date().getFullYear();

  try {
    customer = await api('/api/customer/me');
    showCustomerAccount();
  } catch {
    customer = null;
  }
}

function renderCats() {
  const all = ['Все товары', ...categories];
  $('#categories').innerHTML = all.map(c =>
    `<button class="cat ${active === c ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`
  ).join('');

  $('#categories').querySelectorAll('button').forEach(b => {
    b.onclick = () => {
      active = b.dataset.cat;
      renderCats();
      renderProducts();
    };
  });
}

function renderProducts() {
  const q = $('#search').value.toLowerCase();
  const list = products.filter(p =>
    (active === 'Все товары' || p.category === active) &&
    (`${p.name} ${p.description} ${p.category}`).toLowerCase().includes(q)
  );

  $('#products').innerHTML = list.map(p => `
    <article class="product">
      <div class="product-image">
        ${p.image
          ? `<img src="${p.image}" alt="${esc(p.name)}">`
          : '<span class="placeholder">✦</span>'}
      </div>
      <div class="product-info">
        <div class="product-cat">${esc(p.category)}</div>
        <h3>${esc(p.name)}</h3>
        <div class="product-desc">${esc(p.description || '')}</div>
        <div class="product-foot">
          <span class="price">${money(p.price)}</span>
          <button class="add-btn" data-add="${p.id}" aria-label="Добавить в корзину">+</button>
        </div>
      </div>
    </article>
  `).join('');

  $('#empty').hidden = list.length > 0;

  $('#products').querySelectorAll('[data-add]').forEach(b => {
    b.onclick = () => {
      cart[b.dataset.add] = (cart[b.dataset.add] || 0) + 1;
      updateCart();
    };
  });
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function updateCart() {
  const count = Object.values(cart).reduce((a, b) => a + b, 0);
  const total = products.reduce((s, p) => s + p.price * (cart[p.id] || 0), 0);

  $('#cart-count').textContent = count;
  $('#cart-total').textContent = money(total);
  $('#modal-total').textContent = money(total);

  $('#cart-items').innerHTML = Object.entries(cart)
    .filter(([id, n]) => n > 0)
    .map(([id, n]) => {
      const p = products.find(x => x.id == id);
      if (!p) return '';

      return `
        <div class="cart-row">
          <div>
            <h4>${esc(p.name)}</h4>
            <small>${money(p.price)} за шт.</small>
          </div>
          <div class="qty">
            <button data-dec="${id}">−</button>
            <b>${n}</b>
            <button data-inc="${id}">+</button>
          </div>
        </div>`;
    }).join('') || '<div class="empty">Корзина пока пуста</div>';

  $('#cart-items').querySelectorAll('[data-dec]').forEach(b => {
    b.onclick = () => {
      cart[b.dataset.dec]--;
      if (cart[b.dataset.dec] <= 0) delete cart[b.dataset.dec];
      updateCart();
    };
  });

  $('#cart-items').querySelectorAll('[data-inc]').forEach(b => {
    b.onclick = () => {
      cart[b.dataset.inc]++;
      updateCart();
    };
  });
}

// Себет
$('#search').addEventListener('input', renderProducts);

$('#cart-fab').onclick = () => {
  $('#cart-modal').classList.add('open');
  $('#cart-modal').setAttribute('aria-hidden', 'false');
};

$('#close-cart').onclick = closeCart;

$('#cart-modal').addEventListener('click', e => {
  if (e.target.id === 'cart-modal') closeCart();
});

function closeCart() {
  $('#cart-modal').classList.remove('open');
  $('#cart-modal').setAttribute('aria-hidden', 'true');
}

// Жеке кабинет терезесі
$('#customer-open').onclick = async () => {
  $('#customer-modal').classList.add('open');
  $('#customer-modal').setAttribute('aria-hidden', 'false');
  message('');

  try {
    customer = await api('/api/customer/me');
    await showCustomerAccount();
  } catch {
    customer = null;
    showLoginForm();
  }
};

$('#customer-close').onclick = closeCustomer;

$('#customer-modal').addEventListener('click', e => {
  if (e.target.id === 'customer-modal') closeCustomer();
});

function closeCustomer() {
  $('#customer-modal').classList.remove('open');
  $('#customer-modal').setAttribute('aria-hidden', 'true');
}

function showLoginForm() {
  $('#customer-auth').hidden = false;
  $('#customer-account').hidden = true;
  $('#customer-login-form').hidden = false;
  $('#customer-register-form').hidden = true;
  message('');
}

function showRegisterForm() {
  $('#customer-auth').hidden = false;
  $('#customer-account').hidden = true;
  $('#customer-login-form').hidden = true;
  $('#customer-register-form').hidden = false;
  message('');
}

async function showCustomerAccount() {
  $('#customer-auth').hidden = true;
  $('#customer-account').hidden = false;

  const orders = await api('/api/customer/orders');

  $('#customer-orders').innerHTML = orders.length
    ? orders.map(order => `
      <div class="panel">
        <b>Заказ №${order.id}</b>
        <p>${esc(order.created_at)}</p>
        <p>${order.items.map(item =>
          `${esc(item.name)} — ${item.quantity} шт.`
        ).join('<br>')}</p>
        <b>${money(order.total)}</b>
      </div>
    `).join('')
    : '<p>У вас пока нет заказов.</p>';
}

$('#show-register').onclick = showRegisterForm;
$('#show-login').onclick = showLoginForm;

// Регистрация
$('#register-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);

  try {
    customer = await api('/api/customer/register', {
      method: 'POST',
      body: JSON.stringify({
        phone: f.get('phone'),
        password: f.get('password')
      })
    });

    await showCustomerAccount();
    message('Аккаунт успешно создан!');
    e.target.reset();
  } catch (err) {
    message(err.message);
  }
});

// Вход
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);

  try {
    customer = await api('/api/customer/login', {
      method: 'POST',
      body: JSON.stringify({
        phone: f.get('phone'),
        password: f.get('password')
      })
    });

    await showCustomerAccount();
    message('Вы успешно вошли!');
    e.target.reset();
  } catch (err) {
    message(err.message);
  }
});

// Выход
$('#customer-logout').onclick = async () => {
  try {
    await api('/api/customer/logout', { method: 'POST' });
    customer = null;
    showLoginForm();
    message('Вы вышли из аккаунта.');
  } catch (err) {
    message(err.message);
  }
};

// Оформление заказа
$('#checkout').addEventListener('submit', async e => {
  e.preventDefault();

  const entries = Object.entries(cart).filter(([id, n]) => n > 0);

  if (!entries.length) {
    alert('Сначала добавьте товары в корзину');
    return;
  }

  const f = new FormData(e.target);
  const name = String(f.get('name')).trim();
  const address = String(f.get('address')).trim();

  if (!name || !address) return;

  let total = 0;

  const orderItems = entries.map(([id, n]) => {
    const p = products.find(x => x.id == id);
    const sum = p.price * n;
    total += sum;

    return {
      id: p.id,
      name: p.name,
      quantity: n,
      price: p.price
    };
  });

  // Егер клиент аккаунтқа кірген болса, тапсырысты сақтаймыз
  if (customer) {
    try {
      await api('/api/customer/orders', {
        method: 'POST',
        body: JSON.stringify({
          name,
          address,
          items: orderItems.map(item => ({
            id: item.id,
            quantity: item.quantity
          })),
          total
        })
      });
    } catch (err) {
      alert(err.message);
      return;
    }
  }

  const lines = orderItems.map(item =>
    `• ${item.name} — ${item.quantity} шт. × ${money(item.price)}`
  );

  const msg = [
    'Здравствуйте! Хочу оформить заказ:',
    '',
    ...lines,
    '',
    `Итого: ${money(total)}`,
    `Имя: ${name}`,
    `Адрес: ${address}`,
    customer ? `Телефон аккаунта: ${customer.phone}` : ''
  ].filter(Boolean).join('\n');

  window.open(
    `https://wa.me/${whatsapp}?text=${encodeURIComponent(msg)}`,
    '_blank',
    'noopener'
  );
});

init();
