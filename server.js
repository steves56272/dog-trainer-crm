require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
const apiRoutes = require('./routes');
app.use('/api', apiRoutes);

// Telegram Webhook
const { handleTelegramMessage } = require('./telegram-bot');

app.post('/api/telegram/webhook', async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || !message.text) {
      return res.sendStatus(200);
    }

    const chatId = message.chat.id;
    const text = message.text;
    const userId = message.from?.id?.toString();

    // Optional: restrict to allowed users
    const allowed = process.env.ALLOWED_TELEGRAM_USERS;
    if (allowed && allowed.length > 0) {
      const allowedIds = allowed.split(',').map(s => s.trim());
      if (!allowedIds.includes(userId)) {
        await sendTelegramMessage(chatId, "⛔ You're not authorized to use this bot.");
        return res.sendStatus(200);
      }
    }

    console.log(`📩 Telegram from ${message.from?.first_name}: ${text}`);
    const reply = await handleTelegramMessage(text);
    await sendTelegramMessage(chatId, reply);

    res.sendStatus(200);
  } catch (err) {
    console.error('Telegram webhook error:', err);
    res.sendStatus(200); // Always return 200 to Telegram
  }
});

// Send message via Telegram API
async function sendTelegramMessage(chatId, text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || token === 'your_telegram_bot_token_here') {
    console.log('⚠️ Telegram not configured. Would send:', text);
    return;
  }

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text,
        parse_mode: 'Markdown',
      }),
    });
    if (!response.ok) {
      const err = await response.text();
      console.error('Telegram send error:', err);
    }
  } catch (err) {
    console.error('Telegram send error:', err);
  }
}

// Endpoint to set webhook
app.get('/api/telegram/set-webhook', async (req, res) => {
  const webhookUrl = req.query.url || process.env.WEBHOOK_URL;
  if (!webhookUrl) {
    return res.status(400).json({ error: 'Provide ?url=https://your-domain.com/api/telegram/webhook' });
  }
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || token === 'your_telegram_bot_token_here') {
    return res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN not configured' });
  }

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: webhookUrl }),
    });
    const data = await response.json();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve frontend for all non-API routes
app.get('*', (req, res) => {
  if (!req.path.startsWith('/api')) {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`
╔═══════════════════════════════════════════════════╗
║  🐕 Dog Trainer CRM — Running on port ${PORT}        ║
║  📱 Web: http://localhost:${PORT}                    ║
║  🤖 Telegram Webhook: /api/telegram/webhook       ║
╚═══════════════════════════════════════════════════╝
  `);
});
