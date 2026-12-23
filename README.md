 KATSEYE RP Claim Bot — Updated Setup

## What this version does
- `/sendroles` sends a closed panel with member and backup sections.
- `/openroles` opens both claim buttons.
- `/closeroles` closes all claiming and keeps existing claims.
- `/claimstatus` privately shows the host current claims.
- `/resetroles` clears all claims and closes the panel.
- Six main members: Daniela, Lara, Megan, Manon, Sophia, Yoonchae.
- Five backup spots, shown as `CLAIM BACKUP SPOT (0/5)`.
- A person can claim only one total spot (main OR backup).
- Main member buttons lock after a successful claim.
- Backup button locks after all five backup spots are taken.
- Once all six main members are claimed, the bot posts `@ FINAL LINEUP` with member mentions and backup list.

## Important Discord layout note
Discord's normal embed layout stacks embeds vertically; it does not reliably place two embeds side-by-side. This bot sends two coordinated embeds in one message, each with its own image, text, and buttons underneath. If you need the exact side-by-side look from the screenshot, make one combined image containing both panels and use it as the main image.

## 1. Upload files
Upload `index.js` and `package.json` directly into the server's main `/home/container` folder. Do not put them inside another folder. The file name must be exactly `index.js` (lowercase i).

## 2. CogitHost Startup
- Main file: `index.js`
- Node version: 20 or newer
- Node args: leave empty
- User Uploaded Files: ON (because you are manually uploading files)
- Auto Update: OFF (unless you intentionally deploy from GitHub)

The host's startup script runs `npm install` automatically when `package.json` exists, then runs the Main File. You do not need to type `npm start` into the shell script.

## 3. Environment variables
In CogitHost's environment/configuration variables, add:
- `DISCORD_TOKEN` = bot token from Discord Developer Portal
- `CLIENT_ID` = Application ID from Discord Developer Portal
- `GUILD_ID` = your Discord server ID (recommended; makes slash commands appear faster)
- `MAIN_IMAGE_URL` = direct HTTPS image URL for the main panel image
- `BACKUP_IMAGE_URL` = direct HTTPS image URL for the backup panel image

The two image URL variables are optional, but add them if you want images. Use direct image URLs that end in an image format or are hosted by a service that serves the image directly. Never put your bot token in GitHub or share it in screenshots.

## 4. Discord bot invite permissions
Invite with `bot` and `applications.commands` scopes. Give it:
- View Channels
- Send Messages
- Embed Links
- Read Message History

Slash commands are restricted to members with Manage Server permission by default.

## 5. Start and test
1. Save environment variables.
2. Start/restart the server.
3. In your Discord server, run `/sendroles`.
4. The panel should appear closed.
5. Run `/openroles`.
6. Test one main member and one backup with separate test accounts if possible.
7. Run `/claimstatus` to inspect claims.
8. Run `/closeroles` to close, or `/resetroles` to clear everything.

## Data persistence
The bot stores claims in `data/claims.json`. Make sure CogitHost keeps the server's files between restarts. Do not delete the `data` folder if you want to keep current claims.

## If something fails
Check the CogitHost Console for the first actual error. Do not post your bot token. If slash commands do not appear, check `CLIENT_ID` and `GUILD_ID`, then restart the bot.
