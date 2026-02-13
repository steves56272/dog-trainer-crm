# 🐕 PawSchedule — Dog Training CRM

A scheduling and CRM web application for dog training businesses, with Telegram bot integration for on-the-go management.

## Features

- **Schedule Grid** — Weekly view per trainer (Cody, Kate, Sarah) with color-coded status chips. Click to book, right-click to edit/cancel.
- **Client List** — Searchable table of all clients with full details. Add, edit, delete.
- **Waiting List** — Track prospective clients. One-click scheduling moves them to clients + books a slot.
- **Dashboard** — Overview of bookings, availability, and recent activity.
- **Telegram Bot** — Natural language scheduling via Telegram with OpenAI-powered parsing.
- **Data Import** — JSON import for migrating from Google Sheets.

## Status Colors

| Status | Color | Meaning |
|--------|-------|---------|
| AGGRESSION | Red | Dog has aggression issues |
| OFFERED_SPOT | Yellow | Spot was offered to client |
| DO_NOT_REFILL | Teal | When done, do not refill this slot |
| ALTERNATING_WEEKS | Green | Client comes every other week |
| PRICE_60 | Gray | $60 rate |
| PRICE_70 | Pink | $70 rate |
| SCHEDULING | Light Green | In process of scheduling |
| CLUB | Purple | Club member |
| GROUP | Muted Red | Group session |

---

## Quick Start (Local)

### 1. Install Dependencies

```bash
cd dog-trainer-crm
npm install
```

### 2. Configure Environment

Copy `.env` and fill in your values:

```bash
cp .env .env.local
```

Edit `.env`:
- `TELEGRAM_BOT_TOKEN` — Get from [@BotFather](https://t.me/BotFather) on Telegram
- `OPENAI_API_KEY` — Your OpenAI API key (for natural language Telegram parsing)
- `APP_PASSWORD` — Simple auth token for the web interface

### 3. Start the Server

```bash
node server.js
```

Open `http://localhost:3000` in your browser.

---

## Deploy to Railway (Recommended)

### Step 1: Create a Railway Account
Go to [railway.app](https://railway.app) and sign up.

### Step 2: Push Your Code to GitHub
```bash
git init
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR_USERNAME/dog-trainer-crm.git
git push -u origin main
```

### Step 3: Deploy on Railway
1. Click **New Project** → **Deploy from GitHub**
2. Select your repository
3. Railway will auto-detect the Dockerfile
4. Go to **Variables** tab and add:
   - `TELEGRAM_BOT_TOKEN` = your bot token
   - `OPENAI_API_KEY` = your OpenAI key
   - `APP_PASSWORD` = your chosen password
   - `NODE_ENV` = production
5. Railway will give you a URL like `https://your-app.up.railway.app`

### Step 4: Set Telegram Webhook
Visit this URL in your browser (replace with your actual app URL):
```
https://your-app.up.railway.app/api/telegram/set-webhook?url=https://your-app.up.railway.app/api/telegram/webhook
```

You should see `{"ok":true}`.

---

## Deploy to Replit

1. Create a new Repl → Import from GitHub
2. Set Secrets (environment variables) in the Secrets panel
3. Click Run
4. Set the Telegram webhook using the Replit URL

---

## Telegram Bot Commands

The bot understands natural language. Examples:

| What you type | What happens |
|---|---|
| `Schedule John Friday at 6 for Cody` | Books John with Cody on Friday at 6 PM |
| `Schedule Jane Monday at 9 for Kate, aggression` | Books with aggression status (red) |
| `Cancel John for Cody` | Removes John's booking with Cody |
| `Move John from Friday 6 to Saturday 9 for Cody` | Reschedules |
| `Who's booked for Cody on Friday?` | Lists all Friday bookings |
| `Show Kate's schedule` | Shows Kate's full weekly schedule |
| `Add John to waiting list for Cody, lab mix, 2 years, 301-555-1234, obedience, $70` | Adds to waiting list |
| `New client John, phone 301-555-1234, lab mix, 2 years, $70, obedience, for Cody` | Creates new client |
| `help` | Shows all commands |

---

## Importing Data from Google Sheets

### Step 1: Export your Google Sheet data

For each sheet (Clients, Waiting List), use a Google Apps Script or manually convert to JSON.

**Quick method with Google Sheets:**
1. Open your sheet
2. Go to Extensions → Apps Script
3. Paste this and run it:

```javascript
function exportToJSON() {
  const sheet = SpreadsheetApp.getActiveSheet();
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  const rows = data.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => {
      const key = h.toLowerCase().replace(/\s+/g, '_');
      obj[key] = row[i];
    });
    return obj;
  });
  Logger.log(JSON.stringify(rows, null, 2));
}
```

4. Copy the output from the Execution Log

### Step 2: Import via the Web UI

1. Go to the **Import Data** page in the app
2. Select "Clients" or "Waiting List"
3. Paste your JSON array
4. Click Import

### Step 3: Import Schedule Data

For existing bookings, use the API directly:

```bash
curl -X POST https://your-app.com/api/bookings \
  -H "Content-Type: application/json" \
  -H "X-Auth-Token: your_password" \
  -d '{
    "trainer_id": "TRAINER_UUID",
    "client_name": "John",
    "day_of_week": 5,
    "time_slot": 18,
    "status": "NORMAL"
  }'
```

Day numbers: Sun=0, Mon=1, Tue=2, Wed=3, Thu=4, Fri=5, Sat=6
Time slots: 9=9AM, 10=10AM ... 18=6PM, 19=7PM, 20=8PM

---

## API Reference

All endpoints are under `/api`. Set `X-Auth-Token` header in production.

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/trainers` | List all trainers |
| GET | `/api/bookings?trainer_id=X` | Get bookings (optionally by trainer) |
| POST | `/api/bookings` | Create booking |
| PUT | `/api/bookings/:id` | Update booking status |
| DELETE | `/api/bookings/:id` | Cancel booking |
| POST | `/api/bookings/reschedule` | Reschedule booking |
| GET | `/api/clients?search=X` | List/search clients |
| POST | `/api/clients` | Add client |
| PUT | `/api/clients/:id` | Update client |
| DELETE | `/api/clients/:id` | Delete client |
| GET | `/api/waiting?search=X` | List/search waiting list |
| POST | `/api/waiting` | Add to waiting list |
| PUT | `/api/waiting/:id` | Update waiting list entry |
| DELETE | `/api/waiting/:id` | Remove from waiting list |
| POST | `/api/waiting/:id/schedule` | Move from waiting list to schedule |
| GET | `/api/dashboard` | Dashboard stats |
| POST | `/api/import/clients` | Bulk import clients |
| POST | `/api/import/waiting` | Bulk import waiting list |

---

## SaaS Considerations

To sell this as SaaS to other dog training businesses:

1. **Multi-tenancy**: Add an `organization_id` column to all tables
2. **User Auth**: Replace simple token with JWT + user accounts
3. **Stripe Integration**: Add subscription billing
4. **Custom Trainers**: Make trainer list configurable per org
5. **Custom Statuses**: Allow each business to define their own color codes
6. **Domain**: Deploy to a custom domain with SSL

---

## Tech Stack

- **Backend**: Node.js + Express
- **Database**: SQLite (via better-sqlite3) — zero setup, portable
- **Frontend**: React 18 (CDN, no build step needed)
- **Telegram**: Webhook integration with OpenAI NLP parsing
- **Deployment**: Docker-ready, Railway/Replit/Vercel compatible
