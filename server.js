
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });

const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'store.sqlite'));
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 category TEXT NOT NULL,
 description TEXT DEFAULT '',
 price REAL NOT NULL CHECK(price >= 0),
 image TEXT DEFAULT '',
 available INTEGER NOT NULL DEFAULT 1,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
 key TEXT PRIMARY KEY,
 value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 phone TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 customer_id INTEGER NOT NULL,
 customer_name TEXT NOT NULL,
 address TEXT NOT NULL,
 items TEXT NOT NULL,
 total REAL NOT NULL,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(customer_id) REFERENCES customers(id)
);
`);

const getSetting = db.prepare('SELECT value FROM settings WHERE key=?');
const setSetting = db.prepare(`
INSERT INTO settings(key,value) VALUES(?,?)
ON CONFLICT(key) DO UPDATE SET value=excluded.value
`);

if (!getSetting.get('whatsapp')) {
 setSetting.run('whatsapp', process.env.WHATSAPP_NUMBER || '77774620041');
}

const adminUser = process.env.ADMIN_USERNAME || 'admin';
const adminPassword = process.env.ADMIN_PASSWORD || '';
if (!adminPassword) {
 console.warn('WARNING: Set ADMIN_PASSWORD in your environment.');
}
const passwordHash = adminPassword ? bcrypt.hashSync(adminPassword, 12) : null;

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

app.use(session({
 secret: process.env.SESSION_SECRET || 'development-only-change-this-secret',
 resave: false,
 saveUninitialized: false,
 cookie: {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 8 * 60 * 60 * 1000
 }
}));

app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({
 storage: multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
   const ext = path.extname(file.originalname).toLowerCase();
   cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  }
 }),
 limits: { fileSize: 5 * 1024 * 1024 },
 fileFilter: (_req, file, cb) => {
  if (/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) cb(null, true);
  else cb(new Error('Тек JPG, PNG, WEBP немесе GIF суреттерін жүктеуге болады.'));
 }
});

const CATEGORIES = [
 'Тарелки и сервизы',
 'Ложки и вилки',
 'Бокалы и стаканы',
 'Кружки и чашки',
 'Казаны и кастрюли',
 'Сковородки и блинницы',
 'Кухонные принадлежности'
];

const clean = v => String(v ?? '').trim();

const normalizePhone = value => {
 let phone = String(value || '').replace(/\D/g, '');
 if (phone.length === 11 && phone.startsWith('8')) {
  phone = '7' + phone.slice(1);
 }
 if (phone.length === 10) {
  phone = '7' + phone;
 }
 return /^\d{10,15}$/.test(phone) ? phone : null;
};

const isAdmin = (req, res, next) =>
 req.session?.admin
  ? next()
  : res.status(401).json({ error: 'Требуется вход администратора' });

const isCustomer = (req, res, next) =>
 req.session?.customerId
  ? next()
  : res.status(401).json({ error: 'Войдите в личный кабинет' });

app.get('/api/categories', (_req, res) => res.json(CATEGORIES));

app.get('/api/products', (_req, res) => {
 const rows = db.prepare(`
  SELECT id,name,category,description,price,image,available
  FROM products WHERE available=1 ORDER BY id DESC
 `).all();
 res.json(rows);
});

app.get('/api/settings', (_req, res) => {
 res.json({
  whatsapp: getSetting.get('whatsapp')?.value || '77774620041'
 });
});

// Администратор
app.post('/api/login', (req, res) => {
 const username = clean(req.body.username);
 const password = String(req.body.password || '');

 if (!passwordHash || username !== adminUser ||
     !bcrypt.compareSync(password, passwordHash)) {
  return res.status(401).json({ error: 'Логин или пароль неверный' });
 }

 req.session.admin = true;
 res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
 req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/admin/me', (req, res) => {
 res.json({ authenticated: !!req.session?.admin });
});

app.get('/api/admin/products', isAdmin, (_req, res) => {
 res.json(db.prepare('SELECT * FROM products ORDER BY id DESC').all());
});

app.post('/api/admin/products', isAdmin, upload.single('image'), (req, res) => {
 const name = clean(req.body.name);
 const category = clean(req.body.category);
 const description = clean(req.body.description);
 const price = Number(req.body.price);

 if (!name || !CATEGORIES.includes(category) ||
     !Number.isFinite(price) || price < 0) {
  return res.status(400).json({ error: 'Атауы, санаты және дұрыс бағасы қажет' });
 }

 const image = req.file ? `/uploads/${req.file.filename}` : '';
 const result = db.prepare(`
  INSERT INTO products(name,category,description,price,image,available)
  VALUES(?,?,?,?,?,?)
 `).run(name, category, description, price, image,
        req.body.available === 'false' ? 0 : 1);

 res.json({ id: result.lastInsertRowid });
});

app.put('/api/admin/products/:id', isAdmin, upload.single('image'), (req, res) => {
 const id = Number(req.params.id);
 const old = db.prepare('SELECT * FROM products WHERE id=?').get(id);

 if (!old) return res.status(404).json({ error: 'Тауар табылмады' });

 const name = clean(req.body.name);
 const category = clean(req.body.category);
 const description = clean(req.body.description);
 const price = Number(req.body.price);

 if (!name || !CATEGORIES.includes(category) ||
     !Number.isFinite(price) || price < 0) {
  return res.status(400).json({ error: 'Атауы, санаты және дұрыс бағасы қажет' });
 }

 const image = req.file ? `/uploads/${req.file.filename}` : old.image;

 db.prepare(`
  UPDATE products SET name=?,category=?,description=?,price=?,image=?,available=?
  WHERE id=?
 `).run(name, category, description, price, image,
        req.body.available === 'false' ? 0 : 1, id);

 res.json({ ok: true });
});

app.delete('/api/admin/products/:id', isAdmin, (req, res) => {
 const id = Number(req.params.id);
 const old = db.prepare('SELECT image FROM products WHERE id=?').get(id);

 if (!old) return res.status(404).json({ error: 'Тауар табылмады' });

 db.prepare('DELETE FROM products WHERE id=?').run(id);

 if (old.image) {
  const p = path.join(DATA_DIR, old.image.replace(/^\/uploads\//, ''));
  if (p.startsWith(UPLOAD_DIR)) fs.rm(p, { force: true }, () => {});
 }

 res.json({ ok: true });
});

app.put('/api/admin/settings', isAdmin, (req, res) => {
 const whatsapp = clean(req.body.whatsapp).replace(/[^\d]/g, '');

 if (!/^\d{10,15}$/.test(whatsapp)) {
  return res.status(400).json({
   error: 'WhatsApp нөмірін халықаралық форматта цифрлармен енгізіңіз'
  });
 }

 setSetting.run('whatsapp', whatsapp);
 res.json({ ok: true });
});

// Клиентті тіркеу
app.post('/api/customer/register', async (req, res) => {
 try {
  const phone = normalizePhone(req.body.phone);
  const password = String(req.body.password || '');

  if (!phone) {
   return res.status(400).json({ error: 'Телефон нөмірін дұрыс енгізіңіз' });
  }

  if (password.length < 8 || password.length > 128) {
   return res.status(400).json({ error: 'Құпиясөз кемінде 8 таңбадан тұруы керек' });
  }

  const exists = db.prepare('SELECT id FROM customers WHERE phone=?').get(phone);
  if (exists) {
   return res.status(409).json({ error: 'Бұл телефон нөмірі тіркелген' });
  }

  const hash = await bcrypt.hash(password, 12);
  const result = db.prepare(`
   INSERT INTO customers(phone,password_hash) VALUES(?,?)
  `).run(phone, hash);

  req.session.customerId = Number(result.lastInsertRowid);
  res.json({ ok: true, phone });
 } catch (error) {
  if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
   return res.status(409).json({ error: 'Бұл телефон нөмірі тіркелген' });
  }
  res.status(500).json({ error: 'Тіркелу кезінде қате шықты' });
 }
});

// Клиенттің аккаунтына кіру
app.post('/api/customer/login', async (req, res) => {
 const phone = normalizePhone(req.body.phone);
 const password = String(req.body.password || '');

 if (!phone || !password) {
  return res.status(400).json({ error: 'Телефон мен құпиясөзді енгізіңіз' });
 }

 const customer = db.prepare('SELECT * FROM customers WHERE phone=?').get(phone);

 if (!customer || !(await bcrypt.compare(password, customer.password_hash))) {
  return res.status(401).json({ error: 'Телефон немесе құпиясөз қате' });
 }

 req.session.customerId = customer.id;
 res.json({ ok: true, phone: customer.phone });
});

// Клиенттің аккаунты туралы ақпарат
app.get('/api/customer/me', isCustomer, (req, res) => {
 const customer = db.prepare('SELECT id,phone,created_at FROM customers WHERE id=?')
  .get(req.session.customerId);

 if (!customer) return res.status(404).json({ error: 'Аккаунт табылмады' });
 res.json(customer);
});

// Клиент аккаунтынан шығу
app.post('/api/customer/logout', (req, res) => {
 delete req.session.customerId;
 req.session.save(() => res.json({ ok: true }));
});

// Тапсырысты аккаунтқа сақтау
app.post('/api/customer/orders', isCustomer, (req, res) => {
 const name = clean(req.body.name);
 const address = clean(req.body.address);
 const items = req.body.items;
 const total = Number(req.body.total);

 if (!name || !address || name.length > 80 || address.length > 250) {
  return res.status(400).json({ error: 'Атыңыз бен мекенжайыңызды дұрыс енгізіңіз' });
 }

 if (!Array.isArray(items) || items.length < 1 || items.length > 100 ||
     !Number.isFinite(total) || total < 0) {
  return res.status(400).json({ error: 'Тапсырыс деректері дұрыс емес' });
 }

 const safeItems = [];
 let calculatedTotal = 0;

 for (const item of items) {
  const id = Number(item.id);
  const quantity = Number(item.quantity);
  if (!Number.isInteger(id) || !Number.isInteger(quantity) ||
      quantity < 1 || quantity > 999) {
   return res.status(400).json({ error: 'Тауар саны дұрыс емес' });
  }

  const product = db.prepare(`
   SELECT id,name,price FROM products WHERE id=? AND available=1
  `).get(id);

  if (!product) {
   return res.status(400).json({ error: 'Тауар қазір қолжетімсіз' });
  }

  safeItems.push({
   id: product.id,
   name: product.name,
   price: product.price,
   quantity
  });
  calculatedTotal += product.price * quantity;
 }

 if (Math.abs(calculatedTotal - total) > 0.01) {
  return res.status(400).json({ error: 'Тапсырыс сомасы өзгерген. Себетті жаңартыңыз' });
 }

 const result = db.prepare(`
  INSERT INTO orders(customer_id,customer_name,address,items,total)
  VALUES(?,?,?,?,?)
 `).run(
  req.session.customerId,
  name,
  address,
  JSON.stringify(safeItems),
  calculatedTotal
 );

 res.json({ ok: true, orderId: result.lastInsertRowid });
});

// Клиент тек өз тапсырыстарын көреді
app.get('/api/customer/orders', isCustomer, (req, res) => {
 const orders = db.prepare(`
  SELECT id,customer_name,address,items,total,created_at
  FROM orders WHERE customer_id=? ORDER BY id DESC
 `).all(req.session.customerId);

 res.json(orders.map(order => ({
  ...order,
  items: JSON.parse(order.items)
 })));
});

app.use((err, _req, res, _next) => {
 console.error(err);
 res.status(400).json({ error: err.message || 'Сервер қатесі' });
});

app.listen(PORT, '0.0.0.0', () => {
 console.log(`Store running on port ${PORT}`);
});
