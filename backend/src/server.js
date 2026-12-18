const express = require("express");
const { Pool } = require("pg");

const app = express();
app.use(express.json());

const pool = new Pool({
  host: process.env.DB_HOST || "db",
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.POSTGRES_DB || "shipfast",
  user: process.env.POSTGRES_USER || "shipfast",
  password: process.env.POSTGRES_PASSWORD
});

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ok", database: "connected" });
  } catch (_error) {
    res.status(503).json({ status: "unhealthy", database: "unavailable" });
  }
});

app.get("/api/status", async (_req, res) => {
  try {
    const result = await pool.query("SELECT NOW() AS database_time");
    res.json({
      service: "ShipFast API",
      status: "running",
      database: "connected",
      databaseTime: result.rows[0].database_time
    });
  } catch (_error) {
    res.status(503).json({ error: "Database unavailable" });
  }
});

app.get("/api/shipments", async (_req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, tracking_code, destination, status, created_at FROM shipments ORDER BY id DESC"
    );
    res.json(result.rows);
  } catch (_error) {
    res.status(500).json({ error: "Could not load shipments" });
  }
});

app.post("/api/shipments", async (req, res) => {
  const { destination } = req.body || {};
  if (typeof destination !== "string" || destination.trim().length < 2) {
    return res.status(400).json({ error: "Destination must contain at least 2 characters" });
  }

  try {
    const trackingCode = `SF-${Date.now().toString(36).toUpperCase()}`;
    const result = await pool.query(
      "INSERT INTO shipments (tracking_code, destination) VALUES ($1, $2) RETURNING id, tracking_code, destination, status, created_at",
      [trackingCode, destination.trim()]
    );
    res.status(201).json(result.rows[0]);
  } catch (_error) {
    res.status(500).json({ error: "Could not create shipment" });
  }
});

const port = Number(process.env.PORT || 3000);

async function initializeDatabase() {
  // Compose also gates startup on db's health. This retry protects against
  // a short network/database restart race after the container starts.
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS shipments (
          id SERIAL PRIMARY KEY,
          tracking_code VARCHAR(40) UNIQUE NOT NULL,
          destination VARCHAR(160) NOT NULL,
          status VARCHAR(30) NOT NULL DEFAULT 'Preparing',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      return;
    } catch (error) {
      if (attempt === 30) throw error;
      console.log(`Database not ready (attempt ${attempt}/30); retrying...`);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
}

initializeDatabase()
  .then(() => {
    app.listen(port, "0.0.0.0", () => console.log(`ShipFast API listening on ${port}`));
  })
  .catch(error => {
    console.error("Database initialization failed:", error.message);
    process.exit(1);
  });

process.on("SIGTERM", async () => {
  await pool.end();
  process.exit(0);
});