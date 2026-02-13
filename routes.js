const express = require('express');
const router = express.Router();
const { queries, logActivity, uuidv4 } = require('./database');

// ── Helpers ─────────────────────────────────────────────────
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STATUSES = [
  'NORMAL', 'AGGRESSION', 'OFFERED_SPOT', 'DO_NOT_REFILL',
  'ALTERNATING_WEEKS', 'PRICE_60', 'PRICE_70', 'SCHEDULING',
  'CLUB', 'GROUP'
];

// ── Auth Middleware ──────────────────────────────────────────
function authMiddleware(req, res, next) {
  // Simple token-based auth
  const token = req.headers['x-auth-token'] || req.query.token;
  if (token === process.env.APP_PASSWORD) {
    return next();
  }
  // Allow unauthenticated in dev
  if (process.env.NODE_ENV !== 'production') {
    return next();
  }
  res.status(401).json({ error: 'Unauthorized' });
}

router.use(authMiddleware);

// ── Trainers ────────────────────────────────────────────────
router.get('/trainers', (req, res) => {
  res.json(queries.getAllTrainers.all());
});

// ── Bookings ────────────────────────────────────────────────
router.get('/bookings', (req, res) => {
  const { trainer_id } = req.query;
  if (trainer_id) {
    res.json(queries.getBookingsByTrainer.all(trainer_id));
  } else {
    res.json(queries.getAllBookings.all());
  }
});

router.post('/bookings', (req, res) => {
  const { trainer_id, client_name, day_of_week, time_slot, status, notes } = req.body;

  if (!trainer_id || !client_name || day_of_week === undefined || time_slot === undefined) {
    return res.status(400).json({ error: 'Missing required fields: trainer_id, client_name, day_of_week, time_slot' });
  }

  // Check for conflicts
  const existing = queries.getBooking.get(trainer_id, day_of_week, time_slot);
  if (existing) {
    return res.status(409).json({
      error: `Slot already booked by ${existing.client_name}`,
      existing
    });
  }

  const id = uuidv4();
  try {
    queries.insertBooking.run(id, trainer_id, client_name, day_of_week, time_slot, status || 'NORMAL', notes || null);
    const trainer = queries.getTrainerById.get(trainer_id);
    logActivity('BOOKING_CREATED', `${client_name} booked with ${trainer?.name} on ${DAYS[day_of_week]} at ${time_slot}:00`, 'web');
    res.status(201).json({ id, trainer_id, client_name, day_of_week, time_slot, status: status || 'NORMAL', notes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/bookings/:id', (req, res) => {
  const { status } = req.body;
  if (!STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Invalid status', valid: STATUSES });
  }
  try {
    queries.updateBookingStatus.run(status, req.params.id);
    logActivity('BOOKING_UPDATED', `Booking ${req.params.id} status changed to ${status}`, 'web');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/bookings/:id', (req, res) => {
  try {
    const booking = require('./database').db.prepare('SELECT b.*, t.name as trainer_name FROM bookings b JOIN trainers t ON b.trainer_id = t.id WHERE b.id = ?').get(req.params.id);
    queries.deleteBooking.run(req.params.id);
    if (booking) {
      logActivity('BOOKING_CANCELLED', `${booking.client_name} removed from ${booking.trainer_name} ${DAYS[booking.day_of_week]} at ${booking.time_slot}:00`, 'web');
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reschedule: delete old, create new
router.post('/bookings/reschedule', (req, res) => {
  const { booking_id, new_trainer_id, new_day_of_week, new_time_slot } = req.body;

  const oldBooking = require('./database').db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking_id);
  if (!oldBooking) {
    return res.status(404).json({ error: 'Original booking not found' });
  }

  const trainerId = new_trainer_id || oldBooking.trainer_id;
  const existing = queries.getBooking.get(trainerId, new_day_of_week, new_time_slot);
  if (existing) {
    return res.status(409).json({ error: `New slot already booked by ${existing.client_name}` });
  }

  const newId = uuidv4();
  try {
    queries.insertBooking.run(newId, trainerId, oldBooking.client_name, new_day_of_week, new_time_slot, oldBooking.status, oldBooking.notes);
    queries.deleteBooking.run(booking_id);
    logActivity('BOOKING_RESCHEDULED', `${oldBooking.client_name} moved to ${DAYS[new_day_of_week]} at ${new_time_slot}:00`, 'web');
    res.json({ success: true, new_booking_id: newId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Clients ─────────────────────────────────────────────────
router.get('/clients', (req, res) => {
  const { search } = req.query;
  if (search) {
    res.json(queries.searchClients.all(search));
  } else {
    res.json(queries.getAllClients.all());
  }
});

router.post('/clients', (req, res) => {
  const { name, contact_method, preferred_trainer, dog_breed, dog_age, phone, contact_date, training_type, quoted_amount, scheduled_day, scheduled_time, date_started, notes } = req.body;
  if (!name) return res.status(400).json({ error: 'Client name is required' });

  const id = uuidv4();
  try {
    queries.insertClient.run(id, name, contact_method || null, preferred_trainer || null, dog_breed || null, dog_age || null, phone || null, contact_date || null, training_type || null, quoted_amount || null, scheduled_day || null, scheduled_time || null, date_started || null, notes || null);
    logActivity('CLIENT_ADDED', `New client: ${name}`, 'web');
    res.status(201).json({ id, name });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/clients/:id', (req, res) => {
  const { name, contact_method, preferred_trainer, dog_breed, dog_age, phone, contact_date, training_type, quoted_amount, scheduled_day, scheduled_time, date_started, notes } = req.body;
  try {
    queries.updateClient.run(name, contact_method || null, preferred_trainer || null, dog_breed || null, dog_age || null, phone || null, contact_date || null, training_type || null, quoted_amount || null, scheduled_day || null, scheduled_time || null, date_started || null, notes || null, req.params.id);
    logActivity('CLIENT_UPDATED', `Client updated: ${name}`, 'web');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/clients/:id', (req, res) => {
  try {
    const client = queries.getClientById.get(req.params.id);
    queries.deleteClient.run(req.params.id);
    logActivity('CLIENT_DELETED', `Client removed: ${client?.name}`, 'web');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Waiting List ────────────────────────────────────────────
router.get('/waiting', (req, res) => {
  const { search } = req.query;
  if (search) {
    res.json(queries.searchWaiting.all(search));
  } else {
    res.json(queries.getAllWaiting.all());
  }
});

router.post('/waiting', (req, res) => {
  const { client_name, contact_method, preferred_trainer, dog_breed, dog_age, phone, contact_date, training_type, quoted_amount, preferred_day, preferred_time, notes } = req.body;
  if (!client_name) return res.status(400).json({ error: 'Client name is required' });

  const id = uuidv4();
  try {
    queries.insertWaiting.run(id, client_name, contact_method || null, preferred_trainer || null, dog_breed || null, dog_age || null, phone || null, contact_date || null, training_type || null, quoted_amount || null, preferred_day || null, preferred_time || null, notes || null);
    logActivity('WAITING_ADDED', `${client_name} added to waiting list`, 'web');
    res.status(201).json({ id, client_name });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/waiting/:id', (req, res) => {
  const { client_name, contact_method, preferred_trainer, dog_breed, dog_age, phone, contact_date, training_type, quoted_amount, preferred_day, preferred_time, notes } = req.body;
  try {
    queries.updateWaiting.run(client_name, contact_method || null, preferred_trainer || null, dog_breed || null, dog_age || null, phone || null, contact_date || null, training_type || null, quoted_amount || null, preferred_day || null, preferred_time || null, notes || null, req.params.id);
    logActivity('WAITING_UPDATED', `Waiting list entry updated: ${client_name}`, 'web');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/waiting/:id', (req, res) => {
  try {
    const entry = queries.getWaitingById.get(req.params.id);
    queries.deleteWaiting.run(req.params.id);
    logActivity('WAITING_REMOVED', `${entry?.client_name} removed from waiting list`, 'web');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Move from waiting list to client + booking
router.post('/waiting/:id/schedule', (req, res) => {
  const { trainer_id, day_of_week, time_slot } = req.body;
  const entry = queries.getWaitingById.get(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Waiting list entry not found' });

  // Check for conflicts
  const existing = queries.getBooking.get(trainer_id, day_of_week, time_slot);
  if (existing) {
    return res.status(409).json({ error: `Slot already booked by ${existing.client_name}` });
  }

  try {
    // Create client
    const clientId = uuidv4();
    const trainer = queries.getTrainerById.get(trainer_id);
    queries.insertClient.run(clientId, entry.client_name, entry.contact_method, trainer?.name || entry.preferred_trainer, entry.dog_breed, entry.dog_age, entry.phone, entry.contact_date, entry.training_type, entry.quoted_amount, DAYS[day_of_week], `${time_slot}:00`, new Date().toISOString().split('T')[0], entry.notes);

    // Create booking
    const bookingId = uuidv4();
    queries.insertBooking.run(bookingId, trainer_id, entry.client_name, day_of_week, time_slot, 'NORMAL', null);

    // Remove from waiting list
    queries.deleteWaiting.run(req.params.id);

    logActivity('WAITING_SCHEDULED', `${entry.client_name} moved from waiting list to ${trainer?.name} ${DAYS[day_of_week]} at ${time_slot}:00`, 'web');
    res.json({ success: true, client_id: clientId, booking_id: bookingId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Dashboard ───────────────────────────────────────────────
router.get('/dashboard', (req, res) => {
  const bookingCounts = queries.getBookingCountByTrainer.all();
  const availability = queries.getAvailableSlots.all();
  const recentLogs = queries.getRecentLogs.all();
  const totalClients = queries.getAllClients.all().length;
  const totalWaiting = queries.getAllWaiting.all().length;

  res.json({
    bookingCounts,
    availability,
    recentLogs: recentLogs.slice(0, 10),
    totalClients,
    totalWaiting,
    totalBookings: bookingCounts.reduce((sum, t) => sum + t.count, 0)
  });
});

// ── Activity Log ────────────────────────────────────────────
router.get('/logs', (req, res) => {
  res.json(queries.getRecentLogs.all());
});

// ── CSV Import ──────────────────────────────────────────────
router.post('/import/clients', (req, res) => {
  const { clients } = req.body; // array of client objects
  if (!Array.isArray(clients)) return res.status(400).json({ error: 'Expected array of clients' });

  let imported = 0;
  for (const c of clients) {
    try {
      const id = uuidv4();
      queries.insertClient.run(id, c.name || c.client_name || 'Unknown', c.contact_method || null, c.preferred_trainer || null, c.dog_breed || null, c.dog_age || null, c.phone || null, c.contact_date || null, c.training_type || null, c.quoted_amount || null, c.scheduled_day || null, c.scheduled_time || null, c.date_started || null, c.notes || null);
      imported++;
    } catch (e) { /* skip duplicates */ }
  }
  logActivity('IMPORT', `Imported ${imported} clients`, 'web');
  res.json({ success: true, imported });
});

router.post('/import/waiting', (req, res) => {
  const { entries } = req.body;
  if (!Array.isArray(entries)) return res.status(400).json({ error: 'Expected array of entries' });

  let imported = 0;
  for (const e of entries) {
    try {
      const id = uuidv4();
      queries.insertWaiting.run(id, e.client_name || e.name || 'Unknown', e.contact_method || null, e.preferred_trainer || null, e.dog_breed || null, e.dog_age || null, e.phone || null, e.contact_date || null, e.training_type || null, e.quoted_amount || null, e.preferred_day || null, e.preferred_time || null, e.notes || null);
      imported++;
    } catch (err) { /* skip */ }
  }
  logActivity('IMPORT', `Imported ${imported} waiting list entries`, 'web');
  res.json({ success: true, imported });
});

module.exports = router;
