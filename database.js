const Database = require('better-sqlite3');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const DB_PATH = path.join(__dirname, 'data', 'crm.db');

// Ensure data directory exists
const fs = require('fs');
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(DB_PATH);

// Enable WAL mode for better concurrent access
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ── Schema ──────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS trainers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    telegram_user_id TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    contact_method TEXT,
    preferred_trainer TEXT,
    dog_breed TEXT,
    dog_age TEXT,
    phone TEXT,
    contact_date TEXT,
    training_type TEXT,
    quoted_amount TEXT,
    scheduled_day TEXT,
    scheduled_time TEXT,
    date_started TEXT,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    trainer_id TEXT NOT NULL,
    client_id TEXT,
    client_name TEXT NOT NULL,
    day_of_week INTEGER NOT NULL,  -- 0=Sunday, 1=Monday ... 6=Saturday
    time_slot INTEGER NOT NULL,     -- 9=9AM, 10=10AM ... 20=8PM
    status TEXT DEFAULT 'NORMAL',
    week_offset INTEGER DEFAULT 0,  -- 0=current template, used for alternating
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (trainer_id) REFERENCES trainers(id),
    UNIQUE(trainer_id, day_of_week, time_slot)
  );

  CREATE TABLE IF NOT EXISTS waiting_list (
    id TEXT PRIMARY KEY,
    client_name TEXT NOT NULL,
    contact_method TEXT,
    preferred_trainer TEXT,
    dog_breed TEXT,
    dog_age TEXT,
    phone TEXT,
    contact_date TEXT,
    training_type TEXT,
    quoted_amount TEXT,
    preferred_day TEXT,
    preferred_time TEXT,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS activity_log (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    details TEXT,
    performed_by TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);

// Seed trainers if not present
const trainerCount = db.prepare('SELECT COUNT(*) as cnt FROM trainers').get().cnt;
if (trainerCount === 0) {
  const insert = db.prepare('INSERT INTO trainers (id, name) VALUES (?, ?)');
  insert.run(uuidv4(), 'Cody');
  insert.run(uuidv4(), 'Kate');
  insert.run(uuidv4(), 'Sarah');
  console.log('✅ Seeded 3 trainers: Cody, Kate, Sarah');
}

// ── Query Helpers ───────────────────────────────────────────

const queries = {
  // Trainers
  getAllTrainers: db.prepare('SELECT * FROM trainers ORDER BY name'),
  getTrainerByName: db.prepare('SELECT * FROM trainers WHERE LOWER(name) = LOWER(?)'),
  getTrainerById: db.prepare('SELECT * FROM trainers WHERE id = ?'),

  // Bookings
  getBookingsByTrainer: db.prepare(`
    SELECT b.*, t.name as trainer_name 
    FROM bookings b JOIN trainers t ON b.trainer_id = t.id 
    WHERE b.trainer_id = ? 
    ORDER BY b.day_of_week, b.time_slot
  `),
  getAllBookings: db.prepare(`
    SELECT b.*, t.name as trainer_name 
    FROM bookings b JOIN trainers t ON b.trainer_id = t.id 
    ORDER BY t.name, b.day_of_week, b.time_slot
  `),
  getBooking: db.prepare(`
    SELECT b.*, t.name as trainer_name 
    FROM bookings b JOIN trainers t ON b.trainer_id = t.id 
    WHERE b.trainer_id = ? AND b.day_of_week = ? AND b.time_slot = ?
  `),
  findBookingByClientAndTrainer: db.prepare(`
    SELECT b.*, t.name as trainer_name 
    FROM bookings b JOIN trainers t ON b.trainer_id = t.id 
    WHERE LOWER(b.client_name) = LOWER(?) AND b.trainer_id = ?
  `),
  findBookingByClient: db.prepare(`
    SELECT b.*, t.name as trainer_name 
    FROM bookings b JOIN trainers t ON b.trainer_id = t.id 
    WHERE LOWER(b.client_name) = LOWER(?)
  `),
  insertBooking: db.prepare(`
    INSERT INTO bookings (id, trainer_id, client_name, day_of_week, time_slot, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `),
  updateBookingStatus: db.prepare(`
    UPDATE bookings SET status = ?, updated_at = datetime('now') WHERE id = ?
  `),
  deleteBooking: db.prepare('DELETE FROM bookings WHERE id = ?'),
  deleteBookingBySlot: db.prepare('DELETE FROM bookings WHERE trainer_id = ? AND day_of_week = ? AND time_slot = ?'),

  // Clients
  getAllClients: db.prepare('SELECT * FROM clients ORDER BY name'),
  getClientById: db.prepare('SELECT * FROM clients WHERE id = ?'),
  searchClients: db.prepare("SELECT * FROM clients WHERE LOWER(name) LIKE '%' || LOWER(?) || '%'"),
  insertClient: db.prepare(`
    INSERT INTO clients (id, name, contact_method, preferred_trainer, dog_breed, dog_age, phone, contact_date, training_type, quoted_amount, scheduled_day, scheduled_time, date_started, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  updateClient: db.prepare(`
    UPDATE clients SET name=?, contact_method=?, preferred_trainer=?, dog_breed=?, dog_age=?, phone=?, contact_date=?, training_type=?, quoted_amount=?, scheduled_day=?, scheduled_time=?, date_started=?, notes=?, updated_at=datetime('now')
    WHERE id=?
  `),
  deleteClient: db.prepare('DELETE FROM clients WHERE id = ?'),

  // Waiting List
  getAllWaiting: db.prepare('SELECT * FROM waiting_list ORDER BY created_at'),
  getWaitingById: db.prepare('SELECT * FROM waiting_list WHERE id = ?'),
  searchWaiting: db.prepare("SELECT * FROM waiting_list WHERE LOWER(client_name) LIKE '%' || LOWER(?) || '%'"),
  insertWaiting: db.prepare(`
    INSERT INTO waiting_list (id, client_name, contact_method, preferred_trainer, dog_breed, dog_age, phone, contact_date, training_type, quoted_amount, preferred_day, preferred_time, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  updateWaiting: db.prepare(`
    UPDATE waiting_list SET client_name=?, contact_method=?, preferred_trainer=?, dog_breed=?, dog_age=?, phone=?, contact_date=?, training_type=?, quoted_amount=?, preferred_day=?, preferred_time=?, notes=?, updated_at=datetime('now')
    WHERE id=?
  `),
  deleteWaiting: db.prepare('DELETE FROM waiting_list WHERE id = ?'),

  // Activity Log
  insertLog: db.prepare('INSERT INTO activity_log (id, action, details, performed_by) VALUES (?, ?, ?, ?)'),
  getRecentLogs: db.prepare('SELECT * FROM activity_log ORDER BY created_at DESC LIMIT 50'),

  // Dashboard stats
  getBookingCountByTrainer: db.prepare(`
    SELECT t.name, COUNT(b.id) as count 
    FROM trainers t LEFT JOIN bookings b ON t.id = b.trainer_id 
    GROUP BY t.id ORDER BY t.name
  `),
  getAvailableSlots: db.prepare(`
    SELECT t.name as trainer_name, t.id as trainer_id,
      (7 * 12) - COUNT(b.id) as available_slots
    FROM trainers t LEFT JOIN bookings b ON t.id = b.trainer_id
    GROUP BY t.id
  `),
};

function logActivity(action, details, performedBy = 'system') {
  queries.insertLog.run(uuidv4(), action, details, performedBy);
}

module.exports = { db, queries, logActivity, uuidv4 };
