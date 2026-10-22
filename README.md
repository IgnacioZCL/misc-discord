# misc-discord

Miscellaneous / fun Discord bot, originally split from RaspBot.

## Commands

- `!cat` — random cat picture
- `!techstack <url>` — detect the tech stack of a website (requires `APY_TOKEN`)
- `!tictactoe [@user]` — play tic-tac-toe against another user or the bot
- `!dice [faces]` — roll a die (default 6 sides)
- `!help` — list available commands

## Running locally

```bash
cp .env.example .env
# edit .env and set DISCORD_TOKEN
npm install
npm start
```

## Running with Docker

```bash
cp .env.example .env
# edit .env and set DISCORD_TOKEN
docker compose up -d --build
```

## Environment variables

- `DISCORD_TOKEN` — required Discord bot token
- `PREFIX` — optional command prefix (default `!`)
- `DEBUG` — optional, set to `TRUE` to use `#` as prefix
- `APY_TOKEN` — optional, required for the `!techstack` command
