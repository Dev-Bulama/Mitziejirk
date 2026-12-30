CREATE TABLE users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL, email VARCHAR(190) NOT NULL UNIQUE, password_hash VARCHAR(100) NOT NULL,
  role ENUM('owner','kitchen','driver') NOT NULL, is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sessions (
  sid VARCHAR(128) PRIMARY KEY, expires_at DATETIME NOT NULL, data MEDIUMTEXT NOT NULL, KEY (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE settings (
  name VARCHAR(60) PRIMARY KEY, value TEXT NOT NULL, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE customers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL, email VARCHAR(190) NOT NULL UNIQUE, phone VARCHAR(30) NOT NULL DEFAULT '',
  marketing_consent_at DATETIME NULL, unsubscribe_token CHAR(32) NOT NULL UNIQUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE login_links (
  token_hash CHAR(64) PRIMARY KEY, email VARCHAR(190) NOT NULL, expires_at DATETIME NOT NULL, used_at DATETIME NULL, KEY (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE addresses (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, customer_id INT UNSIGNED NOT NULL,
  line1 VARCHAR(190) NOT NULL, unit VARCHAR(30) NOT NULL DEFAULT '', buzzer VARCHAR(30) NOT NULL DEFAULT '',
  city VARCHAR(80) NOT NULL, postal_code CHAR(7) NOT NULL, driver_notes VARCHAR(300) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY one_each (customer_id, line1, unit, postal_code),
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE categories (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, slug VARCHAR(60) NOT NULL UNIQUE, name VARCHAR(80) NOT NULL, sort INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE products (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, category_id INT UNSIGNED NOT NULL,
  slug VARCHAR(80) NOT NULL UNIQUE, name VARCHAR(100) NOT NULL, description VARCHAR(500) NOT NULL DEFAULT '',
  price_cents INT UNSIGNED NULL, compare_at_cents INT UNSIGNED NULL,
  is_visible TINYINT(1) NOT NULL DEFAULT 0, is_featured TINYINT(1) NOT NULL DEFAULT 0, is_popular TINYINT(1) NOT NULL DEFAULT 0,
  has_spice TINYINT(1) NOT NULL DEFAULT 0, image_key VARCHAR(120) NOT NULL DEFAULT '', image_alt VARCHAR(200) NOT NULL DEFAULT '',
  daily_limit INT UNSIGNED NULL, days_cooked VARCHAR(20) NOT NULL DEFAULT '0,1,2,3,4,5,6',
  allergens VARCHAR(300) NOT NULL DEFAULT '', sort INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES categories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_sizes (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, product_id INT UNSIGNED NOT NULL,
  name VARCHAR(40) NOT NULL, add_cents INT NOT NULL DEFAULT 0, portions TINYINT UNSIGNED NOT NULL DEFAULT 1, sort INT NOT NULL DEFAULT 0,
  UNIQUE KEY (product_id, name), FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE option_groups (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL UNIQUE,
  min_select TINYINT UNSIGNED NOT NULL DEFAULT 0, max_select TINYINT UNSIGNED NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE options (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, group_id INT UNSIGNED NOT NULL, name VARCHAR(80) NOT NULL,
  add_cents INT NOT NULL DEFAULT 0, sort INT NOT NULL DEFAULT 0, UNIQUE KEY (group_id, name),
  FOREIGN KEY (group_id) REFERENCES option_groups(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_option_groups (
  product_id INT UNSIGNED NOT NULL, group_id INT UNSIGNED NOT NULL, sort INT NOT NULL DEFAULT 0, PRIMARY KEY (product_id, group_id),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE, FOREIGN KEY (group_id) REFERENCES option_groups(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE business_hours (
  weekday TINYINT UNSIGNED PRIMARY KEY, is_open TINYINT(1) NOT NULL, opens CHAR(5) NULL, closes CHAR(5) NULL,
  pickup TINYINT(1) NOT NULL DEFAULT 1, delivery TINYINT(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE date_overrides (
  date DATE PRIMARY KEY, is_closed TINYINT(1) NOT NULL DEFAULT 0, opens CHAR(5) NULL, closes CHAR(5) NULL,
  pickup TINYINT(1) NULL, delivery TINYINT(1) NULL, note VARCHAR(120) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per date and window. Holds a custom limit when set, and is the row locked while booking.
CREATE TABLE time_windows (
  date DATE NOT NULL, start CHAR(5) NOT NULL, max_orders INT UNSIGNED NULL, PRIMARY KEY (date, start)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per dish and date. Holds a custom limit when set, and is the row locked while booking.
CREATE TABLE daily_stock (
  date DATE NOT NULL, product_id INT UNSIGNED NOT NULL, limit_portions INT UNSIGNED NULL, sold_out TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (date, product_id), FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE delivery_zones (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL UNIQUE, prefixes VARCHAR(500) NOT NULL,
  fee_cents INT UNSIGNED NOT NULL, min_cents INT UNSIGNED NOT NULL, is_active TINYINT(1) NOT NULL DEFAULT 1, is_placeholder TINYINT(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE discount_codes (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, code VARCHAR(30) NOT NULL UNIQUE, type ENUM('percent','fixed') NOT NULL,
  value INT UNSIGNED NOT NULL, min_subtotal_cents INT UNSIGNED NOT NULL DEFAULT 0, starts_at DATETIME NULL, ends_at DATETIME NULL,
  max_uses INT UNSIGNED NULL, is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE orders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, number VARCHAR(12) NOT NULL UNIQUE, token CHAR(40) NOT NULL UNIQUE,
  customer_id INT UNSIGNED NULL, name VARCHAR(100) NOT NULL, email VARCHAR(190) NOT NULL DEFAULT '', phone VARCHAR(30) NOT NULL,
  source ENUM('web','phone') NOT NULL DEFAULT 'web',
  status ENUM('pending_payment','confirmed','cooking','ready','out_for_delivery','completed','cancelled','expired') NOT NULL,
  payment_method ENUM('card','etransfer','pickup') NOT NULL,
  payment_status ENUM('unpaid','awaiting_transfer','paid','refund_due','partly_refunded','refunded') NOT NULL DEFAULT 'unpaid',
  fulfilment ENUM('pickup','delivery') NOT NULL,
  slot_date DATE NOT NULL, slot_start CHAR(5) NOT NULL, slot_end CHAR(5) NOT NULL, slot_start_utc DATETIME NOT NULL, slot_end_utc DATETIME NOT NULL,
  address_line1 VARCHAR(190) NOT NULL DEFAULT '', address_unit VARCHAR(30) NOT NULL DEFAULT '', address_buzzer VARCHAR(30) NOT NULL DEFAULT '',
  address_city VARCHAR(80) NOT NULL DEFAULT '', address_postal VARCHAR(7) NOT NULL DEFAULT '', drop_off VARCHAR(20) NOT NULL DEFAULT '', driver_notes VARCHAR(300) NOT NULL DEFAULT '',
  zone_name VARCHAR(80) NOT NULL DEFAULT '', driver_id INT UNSIGNED NULL,
  subtotal_cents INT NOT NULL, delivery_cents INT NOT NULL DEFAULT 0, discount_cents INT NOT NULL DEFAULT 0, tax_cents INT NOT NULL, tip_cents INT NOT NULL DEFAULT 0,
  total_cents INT NOT NULL, refunded_cents INT NOT NULL DEFAULT 0, tax_basis_points INT NOT NULL, tax_included TINYINT(1) NOT NULL DEFAULT 0, discount_code VARCHAR(30) NOT NULL DEFAULT '',
  hold_expires_at DATETIME NULL, payment_ref VARCHAR(100) NULL, paid_at DATETIME NULL, cancel_reason VARCHAR(200) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY (slot_date, status), KEY (status, hold_expires_at), KEY (payment_ref), KEY (email),
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL, FOREIGN KEY (driver_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE order_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_id INT UNSIGNED NOT NULL, product_id INT UNSIGNED NULL, size_id INT UNSIGNED NULL,
  name VARCHAR(100) NOT NULL, size_name VARCHAR(40) NOT NULL DEFAULT '', spice VARCHAR(10) NOT NULL DEFAULT '', notes VARCHAR(200) NOT NULL DEFAULT '',
  unit_cents INT NOT NULL, qty SMALLINT UNSIGNED NOT NULL, portions SMALLINT UNSIGNED NOT NULL,
  KEY (product_id), FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE, FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE order_item_options (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_item_id INT UNSIGNED NOT NULL, option_id INT UNSIGNED NULL,
  group_name VARCHAR(80) NOT NULL, name VARCHAR(80) NOT NULL, add_cents INT NOT NULL DEFAULT 0,
  FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Portions held while a customer pays. Ignored as soon as expires_at passes, so no job is needed to free them.
CREATE TABLE stock_holds (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_id INT UNSIGNED NOT NULL, product_id INT UNSIGNED NOT NULL, date DATE NOT NULL,
  portions INT UNSIGNED NOT NULL, expires_at DATETIME NOT NULL, KEY (date, product_id, expires_at),
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE, FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE order_status_history (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_id INT UNSIGNED NOT NULL, status VARCHAR(30) NOT NULL, note VARCHAR(200) NOT NULL DEFAULT '',
  user_id INT UNSIGNED NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_id INT UNSIGNED NOT NULL, provider ENUM('stripe','etransfer','cash') NOT NULL,
  reference VARCHAR(100) NOT NULL, amount_cents INT NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (provider, reference), FOREIGN KEY (order_id) REFERENCES orders(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE refunds (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_id INT UNSIGNED NOT NULL, amount_cents INT NOT NULL, reference VARCHAR(100) NOT NULL DEFAULT '',
  status ENUM('pending','done','failed') NOT NULL DEFAULT 'pending', reason VARCHAR(200) NOT NULL DEFAULT '', user_id INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (order_id) REFERENCES orders(id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE webhook_events (
  id VARCHAR(100) PRIMARY KEY, type VARCHAR(80) NOT NULL, processed_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE catering_requests (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, token CHAR(40) NOT NULL UNIQUE, name VARCHAR(100) NOT NULL, email VARCHAR(190) NOT NULL, phone VARCHAR(30) NOT NULL,
  event_type VARCHAR(60) NOT NULL, event_date DATE NOT NULL, event_time VARCHAR(5) NOT NULL DEFAULT '', guests INT UNSIGNED NOT NULL, dishes VARCHAR(500) NOT NULL DEFAULT '',
  budget VARCHAR(40) NOT NULL DEFAULT '', fulfilment ENUM('pickup','delivery') NOT NULL, postal_code VARCHAR(7) NOT NULL DEFAULT '', notes VARCHAR(1000) NOT NULL DEFAULT '',
  status ENUM('request','quoted','deposit_paid','confirmed','done','declined') NOT NULL DEFAULT 'request',
  quote_cents INT UNSIGNED NULL, deposit_cents INT UNSIGNED NULL, quote_message VARCHAR(1000) NOT NULL DEFAULT '', deposit_ref VARCHAR(100) NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE ingredients (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL UNIQUE, unit VARCHAR(20) NOT NULL,
  on_hand DECIMAL(10,2) NULL, low_at DECIMAL(10,2) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE recipe_items (
  product_id INT UNSIGNED NOT NULL, ingredient_id INT UNSIGNED NOT NULL, per_portion DECIMAL(10,3) NOT NULL, PRIMARY KEY (product_id, ingredient_id),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE, FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reviews (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, author VARCHAR(80) NOT NULL, body VARCHAR(600) NOT NULL, source VARCHAR(80) NOT NULL DEFAULT '',
  is_approved TINYINT(1) NOT NULL DEFAULT 0, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notifications_log (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, dedupe_key VARCHAR(120) NOT NULL UNIQUE, channel ENUM('email','sms') NOT NULL, recipient VARCHAR(190) NOT NULL,
  subject VARCHAR(200) NOT NULL DEFAULT '', status ENUM('sending','sent','failed') NOT NULL, error VARCHAR(300) NOT NULL DEFAULT '', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_log (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id INT UNSIGNED NULL, action VARCHAR(80) NOT NULL, detail VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
