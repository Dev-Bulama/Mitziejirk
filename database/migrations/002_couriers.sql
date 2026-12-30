-- Delivery partners. courier_cents is what the kitchen pays; NULL means not entered yet.
ALTER TABLE orders
  ADD COLUMN courier VARCHAR(20) NOT NULL DEFAULT '',
  ADD COLUMN courier_url VARCHAR(500) NOT NULL DEFAULT '',
  ADD COLUMN courier_cents INT UNSIGNED NULL;
