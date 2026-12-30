CREATE TABLE weekly_orders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, token CHAR(40) NOT NULL UNIQUE, source_order_id INT UNSIGNED NULL UNIQUE, customer_id INT UNSIGNED NULL,
  status ENUM('active','paused','stopped') NOT NULL DEFAULT 'active', weekday TINYINT UNSIGNED NOT NULL, start CHAR(5) NOT NULL, first_date DATE NOT NULL,
  method ENUM('pickup','delivery') NOT NULL, payment ENUM('etransfer','pickup') NOT NULL,
  name VARCHAR(100) NOT NULL, email VARCHAR(190) NOT NULL, phone VARCHAR(30) NOT NULL,
  line1 VARCHAR(190) NOT NULL DEFAULT '', unit VARCHAR(30) NOT NULL DEFAULT '', buzzer VARCHAR(30) NOT NULL DEFAULT '', city VARCHAR(80) NOT NULL DEFAULT '',
  postal VARCHAR(7) NOT NULL DEFAULT '', drop_off VARCHAR(20) NOT NULL DEFAULT '', notes VARCHAR(300) NOT NULL DEFAULT '',
  items TEXT NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, KEY (status, weekday),
  FOREIGN KEY (source_order_id) REFERENCES orders(id) ON DELETE SET NULL, FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What happened for each week, so a week is never handled twice.
CREATE TABLE weekly_runs (
  weekly_id INT UNSIGNED NOT NULL, date DATE NOT NULL, status ENUM('placed','skipped','failed') NOT NULL, order_id INT UNSIGNED NULL, note VARCHAR(300) NOT NULL DEFAULT '',
  PRIMARY KEY (weekly_id, date), FOREIGN KEY (weekly_id) REFERENCES weekly_orders(id) ON DELETE CASCADE, FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- weekly_key is "weekly id:date" and unique, so a job that runs twice cannot order twice.
-- courier_ref is set only when this site booked the courier itself.
ALTER TABLE orders
  ADD COLUMN weekly_key VARCHAR(40) NULL UNIQUE,
  ADD COLUMN courier_ref VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN courier_status VARCHAR(30) NOT NULL DEFAULT '',
  ADD COLUMN courier_note VARCHAR(300) NOT NULL DEFAULT '',
  ADD COLUMN courier_tries SMALLINT UNSIGNED NOT NULL DEFAULT 0;
