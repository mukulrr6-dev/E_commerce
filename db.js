const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'smartshop.db'));
db.pragma('foreign_keys = ON');

// Create tables
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    phone TEXT DEFAULT '',
    address TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL,
    original_price REAL NOT NULL,
    rating REAL DEFAULT 4.5,
    reviews_count INTEGER DEFAULT 0,
    stock INTEGER DEFAULT 10,
    is_deal INTEGER DEFAULT 0,
    image TEXT NOT NULL,
    description TEXT NOT NULL,
    variants_json TEXT DEFAULT '[]',
    specs_json TEXT DEFAULT '{}'
  );

  CREATE TABLE IF NOT EXISTS cart_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    variant TEXT DEFAULT 'Standard',
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    UNIQUE(user_id, product_id, variant),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS wishlist_items (
    user_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, product_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_number TEXT UNIQUE NOT NULL,
    user_id INTEGER NOT NULL,
    subtotal REAL NOT NULL,
    discount REAL DEFAULT 0,
    shipping REAL DEFAULT 0,
    total REAL NOT NULL,
    promo_code TEXT DEFAULT '',
    status TEXT DEFAULT 'Confirmed',
    shipping_json TEXT NOT NULL,
    payment_method TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    variant TEXT DEFAULT 'Standard',
    price REAL NOT NULL,
    quantity INTEGER NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
  );
`);

// Seed sample products if empty
const count = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
if (count === 0) {
  const insert = db.prepare(`
    INSERT INTO products
      (name, category, price, original_price, rating, reviews_count, stock, is_deal, image, description, variants_json, specs_json)
    VALUES
      (@name, @category, @price, @original_price, @rating, @reviews_count, @stock, @is_deal, @image, @description, @variants_json, @specs_json)
  `);

  const seedProducts = [
    {
      name: 'AeroPulse Wireless ANC Headphones',
      category: 'Electronics',
      price: 149.99,
      original_price: 219.99,
      rating: 4.8,
      reviews_count: 342,
      stock: 25,
      is_deal: 1,
      image: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=600',
      description: 'Active noise-cancelling over-ear headphones with 40-hour battery life and spatial audio.',
      variants_json: JSON.stringify(['Midnight Black', 'Silver Mist', 'Deep Navy']),
      specs_json: JSON.stringify({ Battery: '40 hrs', Connectivity: 'Bluetooth 5.3', Weight: '250g' })
    },
    {
      name: 'ChronoFit Pro Smartwatch',
      category: 'Electronics',
      price: 199.00,
      original_price: 249.00,
      rating: 4.6,
      reviews_count: 198,
      stock: 18,
      is_deal: 1,
      image: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600',
      description: 'AMOLED fitness watch with GPS tracking, heart-rate monitoring, and 5ATM water resistance.',
      variants_json: JSON.stringify(['42mm Graphite', '46mm Titanium']),
      specs_json: JSON.stringify({ Display: '1.43" AMOLED', WaterResistance: '5ATM', Battery: '10 days' })
    },
    {
      name: 'UrbanStride Running Sneakers',
      category: 'Fashion',
      price: 89.50,
      original_price: 120.00,
      rating: 4.7,
      reviews_count: 276,
      stock: 40,
      is_deal: 0,
      image: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=600',
      description: 'Breathable knit upper with responsive foam cushioning built for daily road running.',
      variants_json: JSON.stringify(['US 8', 'US 9', 'US 10', 'US 11']),
      specs_json: JSON.stringify({ Upper: 'Engineered Mesh', Sole: 'EVA Foam', Drop: '8mm' })
    },
    {
      name: 'NordicBrew Pour-Over Coffee Maker',
      category: 'Home & Living',
      price: 54.99,
      original_price: 69.99,
      rating: 4.9,
      reviews_count: 154,
      stock: 30,
      is_deal: 0,
      image: 'https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?w=600',
      description: 'Borosilicate glass carafe with reusable stainless-steel micro-filter for clean extraction.',
      variants_json: JSON.stringify(['600ml', '1000ml']),
      specs_json: JSON.stringify({ Material: 'Borosilicate Glass', Filter: '304 Stainless Steel' })
    },
    {
      name: 'Lumina Desk Lamp with Wireless Charger',
      category: 'Home & Living',
      price: 45.00,
      original_price: 65.00,
      rating: 4.5,
      reviews_count: 112,
      stock: 22,
      is_deal: 1,
      image: 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=600',
      description: 'Adjustable LED desk lamp featuring 5 color temperatures and a 15W Qi charging pad.',
      variants_json: JSON.stringify(['Matte Black', 'Warm White']),
      specs_json: JSON.stringify({ Output: '15W Qi', Dimming: 'Stepless Touch' })
    },
    {
      name: 'TerraPack 28L Commuter Backpack',
      category: 'Accessories',
      price: 74.00,
      original_price: 95.00,
      rating: 4.8,
      reviews_count: 205,
      stock: 35,
      is_deal: 0,
      image: 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=600',
      description: 'Water-resistant recycled nylon backpack with padded 16" laptop sleeve and luggage strap.',
      variants_json: JSON.stringify(['Charcoal', 'Olive Green']),
      specs_json: JSON.stringify({ Capacity: '28L', LaptopFit: 'Up to 16"' })
    }
  ];

  const insertMany = db.transaction((items) => {
    for (const item of items) insert.run(item);
  });
  insertMany(seedProducts);
}

module.exports = db;