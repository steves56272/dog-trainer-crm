const { OpenAI } = require('openai');
const { queries, logActivity, uuidv4 } = require('./database');

const DAYS_MAP = {
  'sun': 0, 'sunday': 0,
  'mon': 1, 'monday': 1,
  'tue': 2, 'tues': 2, 'tuesday': 2,
  'wed': 3, 'weds': 3, 'wednesday': 3,
  'thu': 4, 'thur': 4, 'thurs': 4, 'thursday': 4,
  'fri': 5, 'friday': 5,
  'sat': 6, 'saturday': 6,
};
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STATUS_MAP = {
  'aggression': 'AGGRESSION',
  'aggressive': 'AGGRESSION',
  'offered': 'OFFERED_SPOT',
  'offered spot': 'OFFERED_SPOT',
  'do not refill': 'DO_NOT_REFILL',
  'dnr': 'DO_NOT_REFILL',
  'alternating': 'ALTERNATING_WEEKS',
  'every other week': 'ALTERNATING_WEEKS',
  'alternating weeks': 'ALTERNATING_WEEKS',
  '$60': 'PRICE_60',
  '60': 'PRICE_60',
  'price 60': 'PRICE_60',
  '$70': 'PRICE_70',
  '70': 'PRICE_70',
  'price 70': 'PRICE_70',
  'scheduling': 'SCHEDULING',
  'club': 'CLUB',
  'group': 'GROUP',
};

let openai = null;
if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY !== 'your_openai_api_key_here') {
  openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
}

// ── Parse message with OpenAI ───────────────────────────────
async function parseWithAI(message) {
  if (!openai) return null;

  try {
    const trainers = queries.getAllTrainers.all().map(t => t.name);
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: `You are a scheduling assistant parser for a dog training business. 
Trainers: ${trainers.join(', ')}.
Days: Sunday=0, Monday=1, Tuesday=2, Wednesday=3, Thursday=4, Friday=5, Saturday=6.
Time slots: 9-20 (9AM to 8PM). Convert "6pm" to 18, "9am" to 9, "6" to 18 (assume PM for 1-8), etc.
Statuses: AGGRESSION, OFFERED_SPOT, DO_NOT_REFILL, ALTERNATING_WEEKS, PRICE_60, PRICE_70, SCHEDULING, CLUB, GROUP.

Parse the user message into a JSON action. Return ONLY valid JSON, no explanation.

Possible actions:
{"action":"schedule","client_name":"...","trainer":"...","day":0-6,"time":9-20,"status":"NORMAL","notes":"..."}
{"action":"cancel","client_name":"...","trainer":"..."}
{"action":"reschedule","client_name":"...","trainer":"...","from_day":0-6,"from_time":9-20,"to_day":0-6,"to_time":9-20}
{"action":"query","trainer":"...","day":0-6}
{"action":"query_all","trainer":"..."}
{"action":"add_waiting","client_name":"...","trainer":"...","dog_breed":"...","dog_age":"...","phone":"...","training_type":"...","quoted_amount":"...","notes":"..."}
{"action":"add_client","client_name":"...","phone":"...","dog_breed":"...","dog_age":"...","quoted_amount":"...","training_type":"...","trainer":"..."}
{"action":"help"}
{"action":"unknown","message":"..."}

If trainer is not specified, set it to null.
If you can't parse, use action "unknown".`
        },
        { role: 'user', content: message }
      ]
    });

    const text = response.choices[0].message.content.trim();
    // Strip markdown code fences if present
    const clean = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    return JSON.parse(clean);
  } catch (err) {
    console.error('AI parse error:', err.message);
    return null;
  }
}

// ── Fallback regex parser ───────────────────────────────────
function parseManual(message) {
  const msg = message.toLowerCase().trim();

  // Help
  if (msg === 'help' || msg === '/help' || msg === '/start') {
    return { action: 'help' };
  }

  // Schedule: "schedule John Friday at 6 for Cody"
  const scheduleMatch = msg.match(/schedule\s+(.+?)\s+(?:on\s+)?(\w+)\s+(?:at\s+)?(\d{1,2})(?::?\d{2})?\s*(?:am|pm)?\s+(?:for|with)\s+(\w+)(?:\s*,?\s*(.+))?/i);
  if (scheduleMatch) {
    const [, client, day, time, trainer, extra] = scheduleMatch;
    let timeNum = parseInt(time);
    if (timeNum >= 1 && timeNum <= 8) timeNum += 12;
    const status = extra ? (STATUS_MAP[extra.trim()] || 'NORMAL') : 'NORMAL';
    return {
      action: 'schedule',
      client_name: client.trim(),
      day: DAYS_MAP[day],
      time: timeNum,
      trainer: trainer.trim(),
      status,
    };
  }

  // Cancel: "cancel John for Cody"
  const cancelMatch = msg.match(/cancel\s+(.+?)\s+(?:for|with)\s+(\w+)/i);
  if (cancelMatch) {
    return { action: 'cancel', client_name: cancelMatch[1].trim(), trainer: cancelMatch[2].trim() };
  }

  // Query: "who's booked for Cody on Friday"
  const queryMatch = msg.match(/(?:who'?s?\s+booked|what'?s?\s+(?:the\s+)?schedule|show)\s+(?:for\s+)?(\w+)\s+(?:on\s+)?(\w+)/i);
  if (queryMatch) {
    return { action: 'query', trainer: queryMatch[1].trim(), day: DAYS_MAP[queryMatch[2]] };
  }

  // Query all: "show Cody's schedule"
  const queryAllMatch = msg.match(/(?:show|what'?s?)\s+(\w+)'?s?\s+(?:full\s+)?schedule/i);
  if (queryAllMatch) {
    return { action: 'query_all', trainer: queryAllMatch[1].trim() };
  }

  return null;
}

// ── Execute parsed action ───────────────────────────────────
async function executeAction(parsed) {
  if (!parsed) return "I couldn't understand that. Type **help** for available commands.";

  switch (parsed.action) {
    case 'help':
      return `🐕 **Dog Trainer Scheduling Bot**

**Commands:**
• \`Schedule [name] [day] at [time] for [trainer]\`
• \`Cancel [name] for [trainer]\`
• \`Move [name] from [day] [time] to [day] [time] for [trainer]\`
• \`Who's booked for [trainer] on [day]?\`
• \`Show [trainer]'s schedule\`
• \`Add [name] to waiting list for [trainer], [breed], [age], [phone], [training], [price]\`
• \`New client [name], phone [number], [breed], [age], [price], [training], for [trainer]\`

**Statuses:** aggression, offered spot, do not refill, alternating weeks, $60, $70, scheduling, club, group

Example: \`Schedule John Friday at 6 for Cody, aggression\``;

    case 'schedule': {
      if (!parsed.trainer) return "Which trainer? (Cody, Kate, or Sarah)";
      const trainer = queries.getTrainerByName.get(parsed.trainer);
      if (!trainer) return `Trainer "${parsed.trainer}" not found. Available: Cody, Kate, Sarah`;
      if (parsed.day === undefined || parsed.day === null) return "What day?";
      if (!parsed.time) return "What time?";

      const existing = queries.getBooking.get(trainer.id, parsed.day, parsed.time);
      if (existing) {
        return `⚠️ That slot is already booked by **${existing.client_name}**. Cancel it first to rebook.`;
      }

      const id = uuidv4();
      queries.insertBooking.run(id, trainer.id, parsed.client_name, parsed.day, parsed.time, parsed.status || 'NORMAL', parsed.notes || null);
      logActivity('BOOKING_CREATED', `${parsed.client_name} booked with ${trainer.name} on ${DAYS[parsed.day]} at ${parsed.time}:00`, 'telegram');

      const statusLabel = parsed.status && parsed.status !== 'NORMAL' ? ` (${parsed.status})` : '';
      return `✅ **Booked!** ${parsed.client_name} with ${trainer.name} on ${DAYS[parsed.day]} at ${parsed.time > 12 ? (parsed.time - 12) + 'PM' : parsed.time + 'AM'}${statusLabel}`;
    }

    case 'cancel': {
      if (!parsed.trainer) return "Which trainer? (Cody, Kate, or Sarah)";
      const trainer = queries.getTrainerByName.get(parsed.trainer);
      if (!trainer) return `Trainer "${parsed.trainer}" not found.`;

      const bookings = queries.findBookingByClientAndTrainer.all(parsed.client_name, trainer.id);
      if (bookings.length === 0) {
        return `No booking found for **${parsed.client_name}** with ${trainer.name}.`;
      }
      if (bookings.length > 1) {
        const list = bookings.map(b => `• ${DAYS[b.day_of_week]} at ${b.time_slot}:00`).join('\n');
        return `Multiple bookings found for ${parsed.client_name}:\n${list}\nPlease specify which one to cancel.`;
      }

      const booking = bookings[0];
      queries.deleteBooking.run(booking.id);
      logActivity('BOOKING_CANCELLED', `${parsed.client_name} removed from ${trainer.name} ${DAYS[booking.day_of_week]} at ${booking.time_slot}:00`, 'telegram');
      return `❌ **Cancelled** ${parsed.client_name}'s booking with ${trainer.name} on ${DAYS[booking.day_of_week]} at ${booking.time_slot > 12 ? (booking.time_slot - 12) + 'PM' : booking.time_slot + 'AM'}`;
    }

    case 'reschedule': {
      if (!parsed.trainer) return "Which trainer? (Cody, Kate, or Sarah)";
      const trainer = queries.getTrainerByName.get(parsed.trainer);
      if (!trainer) return `Trainer "${parsed.trainer}" not found.`;

      // Find the old booking
      let oldBooking;
      if (parsed.from_day !== undefined && parsed.from_time) {
        oldBooking = queries.getBooking.get(trainer.id, parsed.from_day, parsed.from_time);
      } else {
        const bookings = queries.findBookingByClientAndTrainer.all(parsed.client_name, trainer.id);
        if (bookings.length === 1) oldBooking = bookings[0];
      }

      if (!oldBooking) return `Couldn't find the original booking for ${parsed.client_name}.`;

      const conflict = queries.getBooking.get(trainer.id, parsed.to_day, parsed.to_time);
      if (conflict) return `⚠️ New slot already booked by **${conflict.client_name}**.`;

      const newId = uuidv4();
      queries.insertBooking.run(newId, trainer.id, oldBooking.client_name, parsed.to_day, parsed.to_time, oldBooking.status, oldBooking.notes);
      queries.deleteBooking.run(oldBooking.id);
      logActivity('BOOKING_RESCHEDULED', `${oldBooking.client_name} moved to ${DAYS[parsed.to_day]} at ${parsed.to_time}:00 with ${trainer.name}`, 'telegram');
      return `🔄 **Rescheduled** ${oldBooking.client_name}: ${DAYS[oldBooking.day_of_week]} ${oldBooking.time_slot}:00 → ${DAYS[parsed.to_day]} ${parsed.to_time}:00 with ${trainer.name}`;
    }

    case 'query': {
      if (!parsed.trainer) return "Which trainer?";
      const trainer = queries.getTrainerByName.get(parsed.trainer);
      if (!trainer) return `Trainer "${parsed.trainer}" not found.`;

      if (parsed.day === undefined || parsed.day === null) {
        return "Which day?";
      }

      const bookings = queries.getBookingsByTrainer.all(trainer.id).filter(b => b.day_of_week === parsed.day);
      if (bookings.length === 0) {
        return `📋 **${trainer.name} on ${DAYS[parsed.day]}:** No bookings.`;
      }

      const list = bookings
        .sort((a, b) => a.time_slot - b.time_slot)
        .map(b => {
          const t = b.time_slot > 12 ? `${b.time_slot - 12}PM` : `${b.time_slot}AM`;
          const s = b.status !== 'NORMAL' ? ` [${b.status}]` : '';
          return `  ${t} — ${b.client_name}${s}`;
        })
        .join('\n');
      return `📋 **${trainer.name} — ${DAYS[parsed.day]}:**\n${list}`;
    }

    case 'query_all': {
      if (!parsed.trainer) return "Which trainer?";
      const trainer = queries.getTrainerByName.get(parsed.trainer);
      if (!trainer) return `Trainer "${parsed.trainer}" not found.`;

      const bookings = queries.getBookingsByTrainer.all(trainer.id);
      if (bookings.length === 0) return `${trainer.name} has no bookings.`;

      let result = `📋 **${trainer.name}'s Full Schedule:**\n`;
      for (let d = 0; d < 7; d++) {
        const dayBookings = bookings.filter(b => b.day_of_week === d);
        if (dayBookings.length > 0) {
          result += `\n**${DAYS[d]}:**\n`;
          for (const b of dayBookings.sort((a, bb) => a.time_slot - bb.time_slot)) {
            const t = b.time_slot > 12 ? `${b.time_slot - 12}PM` : `${b.time_slot}AM`;
            const s = b.status !== 'NORMAL' ? ` [${b.status}]` : '';
            result += `  ${t} — ${b.client_name}${s}\n`;
          }
        }
      }
      return result;
    }

    case 'add_waiting': {
      const id = uuidv4();
      queries.insertWaiting.run(
        id,
        parsed.client_name,
        null,
        parsed.trainer || null,
        parsed.dog_breed || null,
        parsed.dog_age || null,
        parsed.phone || null,
        new Date().toISOString().split('T')[0],
        parsed.training_type || null,
        parsed.quoted_amount || null,
        parsed.preferred_day || null,
        parsed.preferred_time || null,
        parsed.notes || null
      );
      logActivity('WAITING_ADDED', `${parsed.client_name} added to waiting list via Telegram`, 'telegram');
      return `📝 **Added to waiting list:** ${parsed.client_name}${parsed.trainer ? ` (for ${parsed.trainer})` : ''}`;
    }

    case 'add_client': {
      const id = uuidv4();
      queries.insertClient.run(
        id,
        parsed.client_name,
        null,
        parsed.trainer || null,
        parsed.dog_breed || null,
        parsed.dog_age || null,
        parsed.phone || null,
        new Date().toISOString().split('T')[0],
        parsed.training_type || null,
        parsed.quoted_amount || null,
        null, null, null,
        parsed.notes || null
      );
      logActivity('CLIENT_ADDED', `New client ${parsed.client_name} added via Telegram`, 'telegram');
      return `👤 **New client added:** ${parsed.client_name}${parsed.phone ? ` (${parsed.phone})` : ''}`;
    }

    case 'unknown':
      return parsed.message || "I couldn't understand that. Type **help** for available commands.";

    default:
      return "I don't know how to do that yet. Type **help** for available commands.";
  }
}

// ── Main handler ────────────────────────────────────────────
async function handleTelegramMessage(text) {
  // Try manual parse first (faster, no API call)
  const manual = parseManual(text);
  if (manual) {
    return await executeAction(manual);
  }

  // Try AI parse
  const aiParsed = await parseWithAI(text);
  if (aiParsed) {
    return await executeAction(aiParsed);
  }

  return "I couldn't understand that. Type **help** for available commands.";
}

module.exports = { handleTelegramMessage };
