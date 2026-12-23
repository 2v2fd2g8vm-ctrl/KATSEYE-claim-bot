require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require("discord.js");

const fs = require("fs");
const path = require("path");

// ==================================================
// CONFIGURATION
// ==================================================

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;

const HOST_ROLE_NAME = "eyekonsworld official host";
const BACKUP_LIMIT = 5;

const MAIN_IMAGE_URL =
  process.env.MAIN_IMAGE_URL ||
  "https://i.ibb.co/8n0WcGdf/IMG-4463.jpg";

const BACKUP_IMAGE_URL =
  process.env.BACKUP_IMAGE_URL ||
  "https://i.ibb.co/zhyC59Sz/IMG-4462.jpg";

const DATA_FOLDER = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_FOLDER, "claims.json");

if (!fs.existsSync(DATA_FOLDER)) {
  fs.mkdirSync(DATA_FOLDER, { recursive: true });
}

// ==================================================
// MEMBERS
// ==================================================

const PANELS = {
  ot5: {
    title: "OT5",
    members: ["Daniela", "Lara", "Megan", "Sophia", "Yoonchae"],
    emojis: {
      Daniela: "<:daniela:1486650430766448781>",
      Lara: "<:lara:1486650462760341546>",
      Megan: "<:megan:1486650531131818097>",
      Sophia: "<:sophia:1486650564162093117>",
      Yoonchae: "<:yoonchae:1486650602368008313>",
    },
  },

  ot6: {
    title: "OT6",
    members: ["Daniela", "Lara", "Megan", "Sophia", "Yoonchae", "Manon"],
    emojis: {
      Daniela: "<:daniela:1486650430766448781>",
      Lara: "<:lara:1486650462760341546>",
      Megan: "<:megan:1486650531131818097>",
      Sophia: "<:sophia:1486650564162093117>",
      Yoonchae: "<:yoonchae:1486650602368008313>",
      // Change Manon's emoji here whenever you want.
      Manon: "⭐",
    },
  },
};

// ==================================================
// DATABASE
// ==================================================

let db = { guilds: {} };

if (fs.existsSync(DATA_FILE)) {
  try {
    db = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch (error) {
    console.error("Could not read claims.json:", error);
  }
}

if (!db.guilds) db.guilds = {};

function saveDB() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

function getState(guildId, mode) {
  if (!db.guilds[guildId]) db.guilds[guildId] = {};
  if (!db.guilds[guildId][mode]) db.guilds[guildId][mode] = {};

  const state = db.guilds[guildId][mode];

  if (!state.claims || typeof state.claims !== "object") {
    state.claims = {};
  }

  if (!Array.isArray(state.backups)) state.backups = [];

  state.backups = Array.from(
    { length: BACKUP_LIMIT },
    (_, index) => state.backups[index] || null
  );

  state.rolesOpen ??= false;
  state.backupOpen ??= false;

  state.rolesMessageId ??= null;
  state.backupMessageId ??= null;

  state.rolesChannelId ??= null;
  state.backupChannelId ??= null;

  state.hostId ??= null;
  state.backupHostId ??= null;

  state.memberFinalMessageId ??= null;
  state.memberFinalChannelId ??= null;

  state.backupFinalMessageId ??= null;
  state.backupFinalChannelId ??= null;

  state.scheduledRolesOpenAt ??= null;

  return state;
}

// ==================================================
// DISCORD CLIENT
// ==================================================

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

const openingTimers = new Map();

// ==================================================
// HOST PERMISSIONS
// ==================================================

function isHost(interaction) {
  const roles = interaction.member?.roles;
  if (!roles) return false;

  const roleList = roles.cache ? roles.cache : roles;

  return roleList.some(
    role =>
      role.name.toLowerCase() === HOST_ROLE_NAME.toLowerCase()
  );
}

// ==================================================
// EMBEDS
// ==================================================

function rolesEmbed(mode) {
  return new EmbedBuilder()
    .setTitle(`${PANELS[mode].title} MEMBER CLAIMS`)
    .setDescription("Choose a member below to claim!")
    .setImage(MAIN_IMAGE_URL)
    .setColor(0x2b2d31);
}

function backupEmbed(mode, state) {
  const lines = state.backups.map((userId, index) =>
    userId
      ? `**BACKUP ${index + 1} ✓** — <@${userId}>`
      : `**BACKUP ${index + 1}** — Available`
  );

  return new EmbedBuilder()
    .setTitle(`${PANELS[mode].title} BACKUP CLAIMS`)
    .setDescription(
      `Choose a backup spot below!\n\n` +
      `${lines.join("\n")}\n\n` +
      `Backup claiming is ${state.backupOpen ? "**OPEN**" : "**CLOSED**"}.`
    )
    .setImage(BACKUP_IMAGE_URL)
    .setColor(0x2b2d31);
}

// ==================================================
// BUTTONS
// ==================================================

function roleButtons(mode, state) {
  const members = PANELS[mode].members;
  const rows = [];

  for (let i = 0; i < members.length; i += 5) {
    const row = new ActionRowBuilder();

    for (const member of members.slice(i, i + 5)) {
      const claimed = Boolean(state.claims[member]);

      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`member:${mode}:${member}`)
          .setLabel(claimed ? `${member} ✓` : member)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(!state.rolesOpen || claimed)
      );
    }

    rows.push(row);
  }

  return rows;
}

function backupButtons(mode, state) {
  const row = new ActionRowBuilder();

  for (let i = 0; i < BACKUP_LIMIT; i++) {
    const userId = state.backups[i];

    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`backup:${mode}:${i}`)
        .setLabel(userId ? `BACKUP ${i + 1} ✓` : `BACKUP ${i + 1}`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!state.backupOpen || Boolean(userId))
    );
  }

  return [row];
}

// ==================================================
// REFRESH PANELS
// ==================================================

async function refreshRoles(guild, mode) {
  const state = getState(guild.id, mode);
  if (!state.rolesMessageId || !state.rolesChannelId) return;

  try {
    const channel = await guild.channels.fetch(state.rolesChannelId);
    if (!channel || !channel.isTextBased()) return;

    const message = await channel.messages.fetch(state.rolesMessageId);

    await message.edit({
      embeds: [rolesEmbed(mode)],
      components: roleButtons(mode, state),
    });
  } catch (error) {
    console.error("Member panel refresh error:", error.message);
  }
}

async function refreshBackups(guild, mode) {
  const state = getState(guild.id, mode);
  if (!state.backupMessageId || !state.backupChannelId) return;

  try {
    const channel = await guild.channels.fetch(state.backupChannelId);
    if (!channel || !channel.isTextBased()) return;

    const message = await channel.messages.fetch(state.backupMessageId);

    await message.edit({
      embeds: [backupEmbed(mode, state)],
      components: backupButtons(mode, state),
    });
  } catch (error) {
    console.error("Backup panel refresh error:", error.message);
  }
}

// ==================================================
// DELETE OLD MESSAGES
// ==================================================

async function deleteSavedMessage(guild, channelId, messageId) {
  if (!channelId || !messageId) return;

  try {
    const channel = await guild.channels.fetch(channelId);
    if (!channel || !channel.isTextBased()) return;

    const message = await channel.messages.fetch(messageId);
    await message.delete();
  } catch {
    // The old message may already have been deleted.
  }
}

// ==================================================
// SEND MEMBER PANEL
// ==================================================

async function sendRoles(channel, guild, mode, hostId) {
  const state = getState(guild.id, mode);

  cancelOpeningTimer(guild.id, mode);

  await deleteSavedMessage(
    guild,
    state.rolesChannelId,
    state.rolesMessageId
  );

  await deleteSavedMessage(
    guild,
    state.memberFinalChannelId,
    state.memberFinalMessageId
  );

  state.claims = {};
  state.rolesOpen = false;
  state.hostId = hostId;

  state.rolesChannelId = channel.id;
  state.rolesMessageId = null;
  state.scheduledRolesOpenAt = null;

  state.memberFinalMessageId = null;
  state.memberFinalChannelId = null;

  saveDB();

  const message = await channel.send({
    embeds: [rolesEmbed(mode)],
    components: roleButtons(mode, state),
  });

  state.rolesMessageId = message.id;
  saveDB();

  return message;
}

// ==================================================
// SEND BACKUP PANEL
// ==================================================

async function sendBackup(channel, guild, mode, hostId) {
  const state = getState(guild.id, mode);

  await deleteSavedMessage(
    guild,
    state.backupChannelId,
    state.backupMessageId
  );

  await deleteSavedMessage(
    guild,
    state.backupFinalChannelId,
    state.backupFinalMessageId
  );

  state.backups = Array(BACKUP_LIMIT).fill(null);
  state.backupOpen = false;
  state.backupHostId = hostId;

  state.backupChannelId = channel.id;
  state.backupMessageId = null;

  state.backupFinalMessageId = null;
  state.backupFinalChannelId = null;

  saveDB();

  const message = await channel.send({
    embeds: [backupEmbed(mode, state)],
    components: backupButtons(mode, state),
  });

  state.backupMessageId = message.id;
  saveDB();

  return message;
}

// ==================================================
// FINAL MEMBER LINEUP
// ==================================================

function memberLineupContent(mode, state) {
  const lines = PANELS[mode].members.map(member =>
    `${PANELS[mode].emojis[member]} **${member}** — <@${state.claims[member]}>`
  );

  return [
    state.hostId ? `<@${state.hostId}>` : "",
    "**LINE UP**",
    ...lines,
  ].filter(Boolean).join("\n");
}

async function sendMemberFinal(guild, mode) {
  const state = getState(guild.id, mode);

  const allClaimed = PANELS[mode].members.every(
    member => Boolean(state.claims[member])
  );

  if (!allClaimed) return;

  const channel = await guild.channels.fetch(state.rolesChannelId);
  if (!channel || !channel.isTextBased()) return;

  const content = memberLineupContent(mode, state);

  if (state.memberFinalMessageId) {
    try {
      const oldMessage = await channel.messages.fetch(
        state.memberFinalMessageId
      );
      await oldMessage.edit({ content });
      return;
    } catch {
      state.memberFinalMessageId = null;
    }
  }

  const message = await channel.send({ content });

  state.memberFinalMessageId = message.id;
  state.memberFinalChannelId = channel.id;
  saveDB();
}

// ==================================================
// FINAL BACKUP LINEUP
// ==================================================

function backupLineupContent(mode, state) {
  const lines = state.backups.map(
    (userId, index) => `**BACKUP ${index + 1}** — <@${userId}>`
  );

  return [
    state.backupHostId ? `<@${state.backupHostId}>` : "",
    "**BACKUP LINE UP**",
    ...lines,
  ].filter(Boolean).join("\n");
}

async function sendBackupFinal(guild, mode) {
  const state = getState(guild.id, mode);

  if (!state.backups.every(Boolean)) return;

  const channel = await guild.channels.fetch(state.backupChannelId);
  if (!channel || !channel.isTextBased()) return;

  const content = backupLineupContent(mode, state);

  if (state.backupFinalMessageId) {
    try {
      const oldMessage = await channel.messages.fetch(
        state.backupFinalMessageId
      );
      await oldMessage.edit({ content });
      return;
    } catch {
      state.backupFinalMessageId = null;
    }
  }

  const message = await channel.send({ content });

  state.backupFinalMessageId = message.id;
  state.backupFinalChannelId = channel.id;
  saveDB();
}

// ==================================================
// EDIT FINAL LINEUPS
// ==================================================

async function editSavedMessage(guild, mode, type, newContent) {
  const state = getState(guild.id, mode);
  const backup = type === "backup";

  const messageId = backup
    ? state.backupFinalMessageId
    : state.memberFinalMessageId;

  const channelId = backup
    ? state.backupFinalChannelId
    : state.memberFinalChannelId;

  if (!messageId || !channelId) {
    return {
      ok: false,
      reason: "There isn't a saved final lineup message to edit yet.",
    };
  }

  try {
    const channel = await guild.channels.fetch(channelId);
    if (!channel || !channel.isTextBased()) {
      return { ok: false, reason: "The lineup channel could not be found." };
    }

    const message = await channel.messages.fetch(messageId);
    await message.edit({ content: newContent });

    return { ok: true };
  } catch (error) {
    console.error("Lineup edit error:", error);
    return { ok: false, reason: "I couldn't find or edit that lineup." };
  }
}

// ==================================================
// RESET
// ==================================================

async function resetMode(guild, mode) {
  const state = getState(guild.id, mode);

  cancelOpeningTimer(guild.id, mode);

  await deleteSavedMessage(
    guild,
    state.memberFinalChannelId,
    state.memberFinalMessageId
  );

  await deleteSavedMessage(
    guild,
    state.backupFinalChannelId,
    state.backupFinalMessageId
  );

  state.claims = {};
  state.backups = Array(BACKUP_LIMIT).fill(null);

  state.rolesOpen = false;
  state.backupOpen = false;
  state.scheduledRolesOpenAt = null;

  state.memberFinalMessageId = null;
  state.memberFinalChannelId = null;
  state.backupFinalMessageId = null;
  state.backupFinalChannelId = null;

  saveDB();

  await refreshRoles(guild, mode);
  await refreshBackups(guild, mode);
}

// ==================================================
// CUSTOM TIME SCHEDULING
// ==================================================

function parseOpeningTime(input) {
  const value = input.trim().toUpperCase();

  // 24-hour format: 20:51
  const military = value.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);

  if (military) {
    return {
      hour: Number(military[1]),
      minute: Number(military[2]),
    };
  }

  // 12-hour format: 8:51 PM
  const standard = value.match(
    /^(1[0-2]|0?[1-9]):([0-5]\d)\s*(AM|PM)$/
  );

  if (standard) {
    let hour = Number(standard[1]);
    const minute = Number(standard[2]);

    if (standard[3] === "AM" && hour === 12) hour = 0;
    if (standard[3] === "PM" && hour !== 12) hour += 12;

    return { hour, minute };
  }

  return null;
}

function getNextOccurrence(hour, minute) {
  const now = new Date();
  const target = new Date(now);

  target.setHours(hour, minute, 0, 0);

  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }

  return target.getTime();
}

function cancelOpeningTimer(guildId, mode) {
  const key = `${guildId}:${mode}`;
  const timer = openingTimers.get(key);

  if (timer) {
    clearTimeout(timer);
    openingTimers.delete(key);
  }
}

function scheduleOpening(guildId, mode, timestamp) {
  cancelOpeningTimer(guildId, mode);

  const key = `${guildId}:${mode}`;
  const delay = Math.max(0, timestamp - Date.now());

  const timer = setTimeout(async () => {
    openingTimers.delete(key);

    const state = getState(guildId, mode);

    if (!state.rolesMessageId) {
      state.scheduledRolesOpenAt = null;
      saveDB();
      return;
    }

    state.rolesOpen = true;
    state.scheduledRolesOpenAt = null;
    saveDB();

    try {
      const guild = await client.guilds.fetch(guildId);
      await refreshRoles(guild, mode);
      console.log(`${mode.toUpperCase()} opened automatically.`);
    } catch (error) {
      console.error("Scheduled opening error:", error);
    }
  }, delay);

  openingTimers.set(key, timer);
}

async function scheduleModeOpening(guild, mode, timeInput) {
  const state = getState(guild.id, mode);

  if (!state.rolesMessageId) {
    return { ok: false, reason: "Send the member panel first!" };
  }

  const parsed = parseOpeningTime(timeInput);

  if (!parsed) {
    return {
      ok: false,
      reason: "Invalid time! Use 20:51 or 8:51 PM.",
    };
  }

  const timestamp = getNextOccurrence(parsed.hour, parsed.minute);

  state.rolesOpen = false;
  state.scheduledRolesOpenAt = timestamp;
  saveDB();

  scheduleOpening(guild.id, mode, timestamp);
  await refreshRoles(guild, mode);

  const formatted = new Date(timestamp).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

  return { ok: true, time: formatted };
}

async function cancelModeOpening(guild, mode) {
  const state = getState(guild.id, mode);

  if (!state.scheduledRolesOpenAt) return false;

  cancelOpeningTimer(guild.id, mode);

  state.scheduledRolesOpenAt = null;
  state.rolesOpen = false;
  saveDB();

  await refreshRoles(guild, mode);
  return true;
}

// ==================================================
// CLOSE OLD PANELS ON FIRST UPDATED START
// ==================================================

async function migratePanelsToClosed() {
  if (db.closedPanelMigrationV3) return;

  for (const guildId of Object.keys(db.guilds)) {
    for (const mode of ["ot5", "ot6"]) {
      const state = getState(guildId, mode);
      state.rolesOpen = false;
      state.backupOpen = false;
    }
  }

  db.closedPanelMigrationV3 = true;
  saveDB();

  for (const guildId of Object.keys(db.guilds)) {
    try {
      const guild = await client.guilds.fetch(guildId);

      await refreshRoles(guild, "ot5");
      await refreshRoles(guild, "ot6");
      await refreshBackups(guild, "ot5");
      await refreshBackups(guild, "ot6");
    } catch (error) {
      console.error("Panel migration error:", error.message);
    }
  }
}
