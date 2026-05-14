CREATE TABLE IF NOT EXISTS inventory (
  id UUID PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  photo VARCHAR(255),
  created_at TIMESTAMP DEFAULT NOW()
);