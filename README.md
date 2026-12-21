# RP Claim Bot — setup guide

## Commands
- `/sendroles` posts a visible panel with disabled buttons.
- `/openroles` enables the buttons.
- `/closeroles` disables claiming and keeps existing claims.
- `/claimstatus` privately shows the latest panel status.
- `/resetroles` clears the latest panel's claims and returns it to the unopened state.

The six member slots are configured in `index.js` in the `MEMBERS` array.

## Environment variables
Set these in your bot host's environment/settings:
- `DISCORD_TOKEN` — bot token from the Discord Developer Portal.
- `CLIENT_ID` — Application ID from General Information.
- `GUILD_ID` — optional, but recommended while testing; use your Discord server ID. If omitted, commands are registered globally and may take longer to appear.

Do not put the bot token in GitHub or share it.

## Run
Use Node.js 20 or newer and run `npm install`, then `npm start`.

The bot needs permission to view the channel, send messages, embed links, and read message history. Invite it with the `bot` and `applications.commands` OAuth scopes.
