require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const db = require('./db');
const requireAuth = require('./middleware/auth');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const PROMO_CODES = {
  SMART10: { type: 'percent', value: 10, description: '10% off your order' },
  FREESHIP: { type: 'shipping', value: 0, description: 'Free standard shipping' }
};

function formatProduct(row) {
  if (!row) return null;
  return {
    ...row,
    is_deal: Boolean(row.is_deal),
    variants: JSON.parse(row.variants_json || '[]'),
    specs: JSON.parse(row.specs_json || '{}')
  };
}

// ==================== AUTH & ACCOUNT ====================

app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 6) {
    return res.status(400).json({ error: 'Name, valid email, and password (6+ chars) are required' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
  if (existing) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const result = db
    .prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
    .run(name.trim(), email.toLowerCase(), passwordHash);

  const token = jwt.sign(
    { userId: result.lastInsertRowid, email: email.toLowerCase() },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );

  res.status(201).json({
    token,
    user: { id: result.lastInsertRowid, name: name.trim(), email: email.toLowerCase(), phone: '', address: '' }
  });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const token = jwt.sign(
    { userId: user.id, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );

  res.json({
    token,
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, address: user.address }
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = db
    .prepare('SELECT id, name, email, phone, address, created_at FROM users WHERE id = ?')
    .get(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json(user);
});

app.put('/api/auth/me', requireAuth, (req, res) => {
  const { name, phone = '', address = '' } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });

  db.prepare('UPDATE users SET name = ?, phone = ?, address = ? WHERE id = ?')
    .run(name.trim(), phone.trim(), address.trim(), req.user.id);

  const updated = db
    .prepare('SELECT id, name, email, phone, address FROM users WHERE id = ?')
    .get(req.user.id);
  res.json(updated);
});

// ==================== PRODUCTS ====================

app.get('/api/products', (req, res) => {
  const { search, category, minPrice, maxPrice, minRating, dealsOnly, sort } = req.query;

  const clauses = [];
  const params = [];

  if (search) {
    clauses.push('(name LIKE ? OR description LIKE ? OR category LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (category && category !== 'All') {
    clauses.push('category = ?');
    params.push(category);
  }
  if (minPrice) {
    clauses.push('price >= ?');
    params.push(Number(minPrice));
  }
  if (maxPrice) {
    clauses.push('price <= ?');
    params.push(Number(maxPrice));
  }
  if (minRating) {
    clauses.push('rating >= ?');
    params.push(Number(minRating));
  }
  if (dealsOnly === 'true') {
    clauses.push('is_deal = 1');
  }

  const sortMap = {
    price_asc: 'price ASC',
    price_desc: 'price DESC',
    rating: 'rating DESC',
    discount: '(original_price - price) / original_price DESC',
    featured: 'id ASC'
  };
  const orderBy = sortMap[sort] || 'id ASC';
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const rows = db.prepare(`SELECT * FROM products ${where} ORDER BY ${orderBy}`).all(...params);
  res.json(rows.map(formatProduct));
});

app.get('/api/products/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Product not found' });
  res.json(formatProduct(row));
});

// ==================== CART ====================

app.get('/api/cart', requireAuth, (req, res) => {
  const items = db.prepare(`
    SELECT c.id, c.product_id, c.variant, c.quantity, p.name, p.price, p.image, p.stock
    FROM cart_items c
    JOIN products p ON p.id = c.product_id
    WHERE c.user_id = ?
  `).all(req.user.id);
  res.json(items);
});

app.post('/api/cart', requireAuth, (req, res) => {
  const { productId, variant = 'Standard', quantity = 1 } = req.body;
  const product = db.prepare('SELECT id, stock FROM products WHERE id = ?').get(productId);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  if (product.stock < quantity) return res.status(400).json({ error: 'Insufficient stock' });

  db.prepare(`
    INSERT INTO cart_items (user_id, product_id, variant, quantity)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, product_id, variant)
    DO UPDATE SET quantity = quantity + excluded.quantity
  `).run(req.user.id, productId, variant, Number(quantity));

  res.status(201).json({ message: 'Added to cart' });
});

app.put('/api/cart/:itemId', requireAuth, (req, res) => {
  const { quantity } = req.body;
  if (!quantity || quantity < 1) {
    db.prepare('DELETE FROM cart_items WHERE id = ? AND user_id = ?').run(req.params.itemId, req.user.id);
    return res.json({ message: 'Item removed' });
  }
  db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ? AND user_id = ?')
    .run(Number(quantity), req.params.itemId, req.user.id);
  res.json({ message: 'Cart updated' });
});

app.delete('/api/cart/:itemId', requireAuth, (req, res) => {
  db.prepare('DELETE FROM cart_items WHERE id = ? AND user_id = ?').run(req.params.itemId, req.user.id);
  res.json({ message: 'Item removed' });
});

// ==================== WISHLIST ====================

app.get('/api/wishlist', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT p.* FROM wishlist_items w
    JOIN products p ON p.id = w.product_id
    WHERE w.user_id = ?
  `).all(req.user.id);
  res.json(rows.map(formatProduct));
});

app.post('/api/wishlist/toggle', requireAuth, (req, res) => {
  const { productId } = req.body;
  const exists = db
    .prepare('SELECT 1 FROM wishlist_items WHERE user_id = ? AND product_id = ?')
    .get(req.user.id, productId);

  if (exists) {
    db.prepare('DELETE FROM wishlist_items WHERE user_id = ? AND product_id = ?')
      .run(req.user.id, productId);
    return res.json({ wishlisted: false });
  }
  db.prepare('INSERT INTO wishlist_items (user_id, product_id) VALUES (?, ?)')
    .run(req.user.id, productId);
  res.json({ wishlisted: true });
});

// ==================== PROMO CODES ====================

app.post('/api/promo/validate', (req, res) => {
  const code = (req.body.code || '').trim().toUpperCase();
  const promo = PROMO_CODES[code];
  if (!promo) return res.status(404).json({ error: 'Invalid promo code' });
  res.json({ code, ...promo });
});

// ==================== ORDERS & CHECKOUT ====================

app.post('/api/orders', requireAuth, (req, res) => {
  const { shippingAddress, paymentMethod, promoCode = '' } = req.body;
  if (!shippingAddress || !paymentMethod) {
    return res.status(400).json({ error: 'Shipping address and payment method are required' });
  }

  const cartItems = db.prepare(`
    SELECT c.product_id, c.variant, c.quantity, p.name, p.price, p.stock
    FROM cart_items c
    JOIN products p ON p.id = c.product_id
    WHERE c.user_id = ?
  `).all(req.user.id);

  if (cartItems.length === 0) {
    return res.status(400).json({ error: 'Cart is empty' });
  }

  for (const item of cartItems) {
    if (item.stock < item.quantity) {
      return res.status(400).json({ error: `Not enough stock for ${item.name}` });
    }
  }

  const subtotal = cartItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const code = promoCode.trim().toUpperCase();
  const promo = PROMO_CODES[code];

  let discount = 0;
  let shipping = subtotal >= 100 ? 0 : 9.99;

  if (promo?.type === 'percent') {
    discount = +(subtotal * (promo.value / 100)).toFixed(2);
  } else if (promo?.type === 'shipping') {
    shipping = 0;
  }

  const total = +(subtotal - discount + shipping).toFixed(2);
  const orderNumber = `SS-${Date.now().toString().slice(-6)}`;

  const createOrderTx = db.transaction(() => {
    const orderResult = db.prepare(`
      INSERT INTO orders
        (order_number, user_id, subtotal, discount, shipping, total, promo_code, status, shipping_json, payment_method)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Confirmed', ?, ?)
    `).run(
      orderNumber,
      req.user.id,
      +subtotal.toFixed(2),
      discount,
      shipping,
      total,
      promo ? code : '',
      JSON.stringify(shippingAddress),
      paymentMethod
    );

    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, product_id, name, variant, price, quantity)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const deductStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');

    for (const item of cartItems) {
      insertItem.run(orderResult.lastInsertRowid, item.product_id, item.name, item.variant, item.price, item.quantity);
      deductStock.run(item.quantity, item.product_id);
    }

    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);
    return orderResult.lastInsertRowid;
  });

  const orderId = createOrderTx();
  res.status(201).json({ id: orderId, orderNumber, subtotal, discount, shipping, total, status: 'Confirmed' });
});

app.get('/api/orders', requireAuth, (req, res) => {
  const orders = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.id);

  const getItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  const enriched = orders.map((order) => ({
    ...order,
    shippingAddress: JSON.parse(order.shipping_json),
    items: getItems.all(order.id)
  }));

  res.json(enriched);
});

app.patch('/api/orders/:id/status', requireAuth, (req, res) => {
  const allowed = ['Confirmed', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered'];
  const { status } = req.body;
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: `Status must be one of: ${allowed.join(', ')}` });
  }

  db.prepare('UPDATE orders SET status = ? WHERE id = ? AND user_id = ?')
    .run(status, req.params.id, req.user.id);
  res.json({ message: 'Order status updated', status });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`SmartShop running at http://localhost:${PORT}`));