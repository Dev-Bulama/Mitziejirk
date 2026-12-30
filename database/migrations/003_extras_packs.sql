-- Dishes offered as extras in the cart and at checkout.
ALTER TABLE products ADD COLUMN is_extra TINYINT(1) NOT NULL DEFAULT 0;

-- What a set meal is made of. Selling one pack also uses these portions of each dish.
CREATE TABLE pack_items (
  pack_id INT UNSIGNED NOT NULL, product_id INT UNSIGNED NOT NULL, portions TINYINT UNSIGNED NOT NULL, PRIMARY KEY (pack_id, product_id),
  FOREIGN KEY (pack_id) REFERENCES products(id) ON DELETE CASCADE, FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Copied onto the order, so later changes to a pack never change what was sold.
CREATE TABLE order_item_parts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_item_id INT UNSIGNED NOT NULL, product_id INT UNSIGNED NULL,
  name VARCHAR(100) NOT NULL, portions SMALLINT UNSIGNED NOT NULL, KEY (product_id),
  FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE CASCADE, FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
