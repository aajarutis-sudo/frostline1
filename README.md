Expedition Bot

Setup

1. Copy `.env.example` to `.env` and fill in tokens and channel IDs. A `.env` file has already been added with the required fields.
2. Install dependencies:

```bash
cd "c:/Users/Arman/OneDrive/Frostline/expedition-bot"
npm install
```

3. Register commands (use a test guild during development):

```bash
npm run register-commands
```

4. Start the bot:

```bash
npm start
```

Notes
- Staff restrictions are basic: members with `Manage Guild` or a role named with 'staff' are allowed.
- Configure `ANNOUNCE_CHANNEL_ID`, `STAFF_CHANNEL_ID`, and `STAFF_LOG_CHANNEL_ID` in `.env`.
- Use ISO date/time strings for `/expedition` date_time, for example `2026-06-10T20:00:00Z`.
- The bot stores expedition data in `data/expeditions.json` (created automatically).
