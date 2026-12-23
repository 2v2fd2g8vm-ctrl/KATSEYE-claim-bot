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

// =====================================================
// CONFIGURATION
// =====================================================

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

// =====================================================
// MEMBERS AND EMOJIS
// =====================================================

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

      // Change Manon's emoji yourself here.
      Manon: "⭐",
    },
  },
};

// =====================================================
// DATABASE
// =====================================================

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
  if (!db.guilds[guildId]) {
    db.guilds[guildId] = {};
  }

  if (!db.guilds[guildId][mode]) {
    db.guilds[guildId][mode] = {};
  }

  const state = db.guilds[guildId][mode];

  if (!state.claims || typeof state.claims !== "object") {
    state.claims = {};
  }

  // Keep five fixed backup positions.
  if (!Array.isArray(state.backups)) {
    state.backups = [];
  }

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

// =====================================================
// DISCORD CLIENT
// =====================================================

// No privileged intents are required.
const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

const openingTimers = new Map();

// =====================================================
// HOST PERMISSIONS
// =====================================================

function isHost(interaction) {
  const roles = interaction.member?.roles;

  if (!roles) return false;

  const roleList = roles.cache
    ? roles.cache
    : roles;

  return roleList.some(
    (role) =>
      role.name.toLowerCase() === HOST_ROLE_NAME.toLowerCase()
  );
}

// =====================================================
// MEMBER PANEL EMBED
// =====================================================

function rolesEmbed(mode, state) {
  return new EmbedBuilder()
    .setTitle(`${PANELS[mode].title} MEMBER CLAIMS`)
    .setDescription("Choose a member below to claim!")
    .setImage(MAIN_IMAGE_URL)
    .setColor(0x2b2d31);
}

// =====================================================
// BACKUP PANEL EMBED
// =====================================================

function backupEmbed(mode, state) {
  const backupLines = state.backups.map((userId, index) => {
    return userId
      ? `**BACKUP ${index + 1} ✓** — <@${userId}>`
      : `**BACKUP ${index + 1}** — Available`;
  });

  return new EmbedBuilder()
    .setTitle(`${PANELS[mode].title} BACKUP CLAIMS`)
    .setDescription(
      `Choose a backup spot below!\n\n` +
      `${backupLines.join("\n")}\n\n` +
      `Backup claiming is ${state.backupOpen ? "**OPEN**" : "**CLOSED**"}.`
    )
    .setImage(BACKUP_IMAGE_URL)
    .setColor(0x2b2d31);
}

// =====================================================
// MEMBER BUTTONS
// =====================================================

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

// =====================================================
// BACKUP BUTTONS
// =====================================================

function backupButtons(mode, state) {
  const row = new ActionRowBuilder();

  for (let i = 0; i < BACKUP_LIMIT; i++) {
    const userId = state.backups[i];

    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`backup:${mode}:${i}`)
        .setLabel(
          userId
            ? `BACKUP ${i + 1} ✓`
            : `BACKUP ${i + 1}`
        )
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!state.backupOpen || Boolean(userId))
    );
  }

  return [row];
}

// =====================================================
// REFRESH PANELS
// =====================================================

async function refreshRoles(guild, mode) {
  const state = getState(guild.id, mode);

  if (!state.rolesMessageId || !state.rolesChannelId) return;

  try {
    const channel = await guild.channels.fetch(state.rolesChannelId);

    if (!channel || !channel.isTextBased()) return;

    const message = await channel.messages.fetch(state.rolesMessageId);

    await message.edit({
      embeds: [rolesEmbed(mode, state)],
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

// =====================================================
// DELETE OLD PANEL MESSAGE
// =====================================================

async function deleteOldPanel(guild, channelId, messageId) {
  if (!channelId || !messageId) return;

  try {
    const channel = await guild.channels.fetch(channelId);

    if (!channel || !channel.isTextBased()) return;

    const message = await channel.messages.fetch(messageId);

    await message.delete();
  } catch (error) {
    console.log("Previous panel was not found; continuing.");
  }
}

async function deleteSavedFinal(guild, channelId, messageId) {
  if (!channelId || !messageId) return;

  try {
    const channel = await guild.channels.fetch(channelId);

    if (!channel || !channel.isTextBased()) return;

    const message = await channel.messages.fetch(messageId);

    await message.delete();
  } catch (error) {
    console.log("Previous final lineup was not found; continuing.");
  }
}

// =====================================================
// SEND MEMBER PANEL
// =====================================================

async function sendRoles(channel, guild, mode, hostId) {
  const state = getState(guild.id, mode);

  cancelOpeningTimer(guild.id, mode);

  await deleteOldPanel(
    guild,
    state.rolesChannelId,
    state.rolesMessageId
  );

  await deleteSavedFinal(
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
    embeds: [rolesEmbed(mode, state)],
    components: roleButtons(mode, state),
  });

  state.rolesMessageId = message.id;
  saveDB();

  return message;
}

// =====================================================
// SEND BACKUP PANEL
// =====================================================

async function sendBackup(channel, guild, mode, hostId) {
  const state = getState(guild.id, mode);

  await deleteOldPanel(
    guild,
    state.backupChannelId,
    state.backupMessageId
  );

  await deleteSavedFinal(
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

// =====================================================
// FINAL MEMBER LINEUP
// =====================================================

function memberLineupContent(mode, state) {
  const lines = PANELS[mode].members.map((member) => {
    const userId = state.claims[member];

    return `${PANELS[mode].emojis[member]} **${member}** — <@${userId}>`;
  });

  return [
    state.hostId ? `<@${state.hostId}>` : "",
    "**LINE UP**",
    ...lines,
  ].filter(Boolean).join("\n");
}

async function sendMemberFinal(guild, mode) {
  const state = getState(guild.id, mode);

  const allClaimed = PANELS[mode].members.every(
    (member) => Boolean(state.claims[member])
  );

  if (!allClaimed) return;

  const channel = await guild.channels.fetch(state.rolesChannelId);

  if (!channel || !channel.isTextBased()) return;

  const content = memberLineupContent(mode, state);

  // Edit the saved message if it already exists.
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

// =====================================================
// FINAL BACKUP LINEUP
// =====================================================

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

  const allClaimed = state.backups.every(Boolean);

  if (!allClaimed) return;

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

// =====================================================
// EDIT SAVED FINAL LINEUP
// =====================================================

async function editSavedMessage(guild, mode, type, newContent) {
  const state = getState(guild.id, mode);

  const isBackup = type === "backup";

  const messageId = isBackup
    ? state.backupFinalMessageId
    : state.memberFinalMessageId;

  const channelId = isBackup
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
      return {
        ok: false,
        reason: "The lineup channel could not be found.",
      };
    }

    const message = await channel.messages.fetch(messageId);

    await message.edit({ content: newContent });

    return { ok: true };
  } catch (error) {
    console.error("Could not edit final lineup:", error);

    return {
      ok: false,
      reason: "I couldn't find or edit the saved lineup message.",
    };
  }
}

// =====================================================
// RESET OT5 OR OT6
// =====================================================

async function resetMode(guild, mode) {
  const state = getState(guild.id, mode);

  cancelOpeningTimer(guild.id, mode);

  await deleteSavedFinal(
    guild,
    state.memberFinalChannelId,
    state.memberFinalMessageId
  );

  await deleteSavedFinal(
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

// =====================================================
// SCHEDULE OPENING AT NEXT :52
// =====================================================

function getNext52() {
  const now = new Date();
  const next = new Date(now);

  next.setSeconds(0, 0);

  if (now.getMinutes() < 52) {
    next.setMinutes(52);
  } else {
    next.setHours(next.getHours() + 1);
    next.setMinutes(52);
  }

  return next.getTime();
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

async function scheduleModeOpening(guild, mode) {
  const state = getState(guild.id, mode);

  if (!state.rolesMessageId) {
    return {
      ok: false,
      reason: "Send the member panel first!",
    };
  }

  const timestamp = getNext52();

  state.rolesOpen = false;
  state.scheduledRolesOpenAt = timestamp;

  saveDB();

  scheduleOpening(guild.id, mode, timestamp);

  const time = new Date(timestamp).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

  await refreshRoles(guild, mode);

  return { ok: true, time };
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

// =====================================================
// RESTORE OLD PANELS AS CLOSED ON FIRST UPDATED START
// =====================================================

async function migratePanelsToClosed() {
  if (db.closedPanelMigrationV2) return;

  for (const guildId of Object.keys(db.guilds)) {
    for (const mode of ["ot5", "ot6"]) {
      const state = getState(guildId, mode);

      state.rolesOpen = false;
      state.backupOpen = false;
    }
  }

  db.closedPanelMigrationV2 = true;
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

// =====================================================
// SLASH COMMAND DEFINITIONS
// =====================================================

const commands = [
  new SlashCommandBuilder()
    .setName("send5roles")
    .setDescription("Send the OT5 member panel."),

  new SlashCommandBuilder()
    .setName("send6roles")
    .setDescription("Send the OT6 member panel."),

  new SlashCommandBuilder()
    .setName("send5backup")
    .setDescription("Send the OT5 backup panel."),

  new SlashCommandBuilder()
    .setName("send6backup")
    .setDescription("Send the OT6 backup panel."),

  new SlashCommandBuilder()
    .setName("send5membersandbackups")
    .setDescription("Send both OT5 panels."),

  new SlashCommandBuilder()
    .setName("send6membersandbackups")
    .setDescription("Send both OT6 panels."),

  new SlashCommandBuilder()
    .setName("open5roles")
    .setDescription("Open OT5 member claiming."),

  new SlashCommandBuilder()
    .setName("open6roles")
    .setDescription("Open OT6 member claiming."),

  new SlashCommandBuilder()
    .setName("openot5roles")
    .setDescription("Open the OT5 member panel."),

  new SlashCommandBuilder()
    .setName("openot6roles")
    .setDescription("Open the OT6 member panel."),

  new SlashCommandBuilder()
    .setName("openbackuproles")
    .setDescription("Open both OT5 and OT6 backup panels."),

  new SlashCommandBuilder()
    .setName("scheduleot5open")
    .setDescription("Schedule OT5 to open at the next :52."),

  new SlashCommandBuilder()
    .setName("scheduleot6open")
    .setDescription("Schedule OT6 to open at the next :52."),

  new SlashCommandBuilder()
    .setName("cancelot5open")
    .setDescription("Cancel the scheduled OT5 opening."),

  new SlashCommandBuilder()
    .setName("cancelot6open")
    .setDescription("Cancel the scheduled OT6 opening."),

  new SlashCommandBuilder()
    .setName("reset5")
    .setDescription("Reset OT5 member and backup claims."),

  new SlashCommandBuilder()
    .setName("reset6")
    .setDescription("Reset OT6 member and backup claims."),

  new SlashCommandBuilder()
    .setName("edit5lineup")
    .setDescription("Edit the OT5 final member lineup.")
    .addStringOption((option) =>
      option
        .setName("message")
        .setDescription("The replacement lineup message.")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("edit6lineup")
    .setDescription("Edit the OT6 final member lineup.")
    .addStringOption((option) =>
      option
        .setName("message")
        .setDescription("The replacement lineup message.")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("edit5backuplineup")
    .setDescription("Edit the OT5 final backup lineup.")
    .addStringOption((option) =>
      option
        .setName("message")
        .setDescription("The replacement backup lineup message.")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("edit6backuplineup")
    .setDescription("Edit the OT6 final backup lineup.")
    .addStringOption((option) =>
      option
        .setName("message")
        .setDescription("The replacement backup lineup message.")
        .setRequired(true)
    ),
].map((command) => command.toJSON());

// =====================================================
// BUTTONS AND SLASH COMMAND HANDLER
// =====================================================

client.on("interactionCreate", async (interaction) => {
  try {
    // -------------------------------------------------
    // MEMBER CLAIM BUTTONS
    // -------------------------------------------------

    if (interaction.isButton()) {
      if (!interaction.guild) return;

      if (interaction.customId.startsWith("member:")) {
        const [, mode, member] = interaction.customId.split(":");
        const state = getState(interaction.guild.id, mode);

        if (!PANELS[mode] || !PANELS[mode].members.includes(member)) {
          return interaction.reply({
            content: "This member button is not valid.",
            ephemeral: true,
          });
        }

        if (interaction.message.id !== state.rolesMessageId) {
          return interaction.reply({
            content: "This is an old member panel.",
            ephemeral: true,
          });
        }

        if (!state.rolesOpen) {
          return interaction.reply({
            content: "Member claiming is currently closed.",
            ephemeral: true,
          });
        }

        // ONE MEMBER PER PERSON IN THIS PANEL.
        const alreadyClaimed = Object.entries(state.claims).find(
          ([claimedMember, userId]) => userId === interaction.user.id
        );

        if (alreadyClaimed) {
          return interaction.reply({
            content:
              `You have already claimed ${alreadyClaimed[0]}! ` +
              "You can only claim one member. 💗",
            ephemeral: true,
          });
        }

        if (state.claims[member]) {
          return interaction.reply({
            content: "That member has already been claimed!",
            ephemeral: true,
          });
        }

        state.claims[member] = interaction.user.id;
        saveDB();

        await interaction.update({
          embeds: [rolesEmbed(mode, state)],
          components: roleButtons(mode, state),
        });

        await interaction.followUp({
          content: `you have successfully claimed ${member.toUpperCase()} 💗`,
          ephemeral: true,
        });

        await sendMemberFinal(interaction.guild, mode);
        return;
      }

      // -------------------------------------------------
      // BACKUP CLAIM BUTTONS
      // -------------------------------------------------

      if (interaction.customId.startsWith("backup:")) {
        const [, mode, slot] = interaction.customId.split(":");
        const state = getState(interaction.guild.id, mode);
        const slotIndex = Number(slot);

        if (
          !PANELS[mode] ||
          !Number.isInteger(slotIndex) ||
          slotIndex < 0 ||
          slotIndex >= BACKUP_LIMIT
        ) {
          return interaction.reply({
            content: "This backup button is not valid.",
            ephemeral: true,
          });
        }

        if (interaction.message.id !== state.backupMessageId) {
          return interaction.reply({
            content: "This is an old backup panel.",
            ephemeral: true,
          });
        }

        if (!state.backupOpen) {
          return interaction.reply({
            content: "Backup claiming is currently closed.",
            ephemeral: true,
          });
        }

        if (state.backups.includes(interaction.user.id)) {
          return interaction.reply({
            content: "You already claimed a backup spot!",
            ephemeral: true,
          });
        }

        if (state.backups[slotIndex]) {
          return interaction.reply({
            content: "That backup spot has already been claimed!",
            ephemeral: true,
          });
        }

        state.backups[slotIndex] = interaction.user.id;
        saveDB();

        await interaction.update({
          embeds: [backupEmbed(mode, state)],
          components: backupButtons(mode, state),
        });

        await interaction.followUp({
          content: "you have successfully claimed a backup spot 💗",
          ephemeral: true,
        });

        await sendBackupFinal(interaction.guild, mode);
        return;
      }

      return;
    }

    // -------------------------------------------------
    // SLASH COMMANDS
    // -------------------------------------------------

    if (!interaction.isChatInputCommand()) return;

    if (!interaction.guild) {
      return interaction.reply({
        content: "Use this command inside your Discord server.",
        ephemeral: true,
      });
    }

    if (!isHost(interaction)) {
      return interaction.reply({
        content:
          `Only members with the **${HOST_ROLE_NAME}** role ` +
          "can control this bot.",
        ephemeral: true,
      });
    }

    const command = interaction.commandName;
    const mode = command.includes("6") ? "ot6" : "ot5";
    const channel = interaction.channel;

    // -------------------------------------------------
    // EDIT COMMANDS
    // -------------------------------------------------

    if (command.startsWith("edit")) {
      await interaction.deferReply({ ephemeral: true });

      const isBackup = command.includes("backup");
      const type = isBackup ? "backup" : "member";
      const newContent = interaction.options.getString("message", true);

      const result = await editSavedMessage(
        interaction.guild,
        mode,
        type,
        newContent
      );

      return interaction.editReply(
        result.ok
          ? "Final lineup message updated! 💗"
          : result.reason
      );
    }

    await interaction.deferReply({ ephemeral: true });

    // -------------------------------------------------
    // SEND MEMBER PANEL
    // -------------------------------------------------

    if (command === "send5roles" || command === "send6roles") {
      await sendRoles(
        channel,
        interaction.guild,
        mode,
        interaction.user.id
      );

      return interaction.editReply(
        `${PANELS[mode].title} member panel sent! Claiming is CLOSED.`
      );
    }

    // -------------------------------------------------
    // SEND BACKUP PANEL
    // -------------------------------------------------

    if (command === "send5backup" || command === "send6backup") {
      await sendBackup(
        channel,
        interaction.guild,
        mode,
        interaction.user.id
      );

      return interaction.editReply(
        `${PANELS[mode].title} backup panel sent! Claiming is CLOSED.`
      );
    }

    // -------------------------------------------------
    // SEND BOTH PANELS
    // -------------------------------------------------

    if (
      command === "send5membersandbackups" ||
      command === "send6membersandbackups"
    ) {
      await sendRoles(
        channel,
        interaction.guild,
        mode,
        interaction.user.id
      );

      await sendBackup(
        channel,
        interaction.guild,
        mode,
        interaction.user.id
      );

      return interaction.editReply(
        `Both ${PANELS[mode].title} panels sent! ` +
        "Member and backup claiming are CLOSED."
      );
    }

    // -------------------------------------------------
    // OPEN MEMBER PANEL
    // -------------------------------------------------

    if (
      command === "open5roles" ||
      command === "open6roles" ||
      command === "openot5roles" ||
      command === "openot6roles"
    ) {
      const state = getState(interaction.guild.id, mode);

      if (!state.rolesMessageId) {
        return interaction.editReply("Send the member panel first!");
      }

      cancelOpeningTimer(interaction.guild.id, mode);

      state.scheduledRolesOpenAt = null;
      state.rolesOpen = true;

      saveDB();

      await refreshRoles(interaction.guild, mode);

      return interaction.editReply(
        `${PANELS[mode].title} member claiming is now OPEN!`
      );
    }

    // -------------------------------------------------
    // OPEN BOTH BACKUP PANELS
    // -------------------------------------------------

    if (command === "openbackuproles") {
      const opened = [];

      for (const backupMode of ["ot5", "ot6"]) {
        const state = getState(interaction.guild.id, backupMode);

        if (!state.backupMessageId) continue;

        state.backupOpen = true;
        saveDB();

        await refreshBackups(interaction.guild, backupMode);

        opened.push(PANELS[backupMode].title);
      }

      return interaction.editReply(
        opened.length
          ? `${opened.join(" and ")} backup claiming is now OPEN!`
          : "Send a backup panel first!"
      );
    }

    // -------------------------------------------------
    // SCHEDULE NEXT :52
    // -------------------------------------------------

    if (
      command === "scheduleot5open" ||
      command === "scheduleot6open"
    ) {
      const result = await scheduleModeOpening(
        interaction.guild,
        mode
      );

      if (!result.ok) {
        return interaction.editReply(result.reason);
      }

      return interaction.editReply(
        `${PANELS[mode].title} is scheduled to open automatically ` +
        `at **${result.time}** (the next :52)!`
      );
    }

    // -------------------------------------------------
    // CANCEL SCHEDULE
    // -------------------------------------------------

    if (
      command === "cancelot5open" ||
      command === "cancelot6open"
    ) {
      const cancelled = await cancelModeOpening(
        interaction.guild,
        mode
      );

      return interaction.editReply(
        cancelled
          ? `${PANELS[mode].title} scheduled opening cancelled.`
          : `There is no scheduled ${PANELS[mode].title} opening.`
      );
    }

    // -------------------------------------------------
    // RESET
    // -------------------------------------------------

    if (command === "reset5" || command === "reset6") {
      await resetMode(interaction.guild, mode);

      return interaction.editReply(
        `${PANELS[mode].title} member and backup claims have been reset. ` +
        "Both panels are CLOSED."
      );
    }
  } catch (error) {
    console.error("Interaction error:", error);

    if (interaction.isRepliable()) {
      const message = "Something went wrong. Check the bot console.";

      if (interaction.deferred || interaction.replied) {
        await interaction.followUp({
          content: message,
          ephemeral: true,
        }).catch(() => {});
      } else {
        await interaction.reply({
          content: message,
          ephemeral: true,
        }).catch(() => {});
      }
    }
  }
});

// =====================================================
// REGISTER SLASH COMMANDS
// =====================================================

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(TOKEN);

  if (GUILD_ID) {
    await rest.put(
      Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
      { body: commands }
    );

    console.log("Server commands registered.");
  } else {
    await rest.put(
      Routes.applicationCommands(CLIENT_ID),
      { body: commands }
    );

    console.log("Global commands registered.");
  }
}

// =====================================================
// RESTORE SCHEDULED OPENINGS AFTER RESTART
// =====================================================

async function restoreScheduledOpenings() {
  for (const [guildId, modes] of Object.entries(db.guilds)) {
    for (const mode of ["ot5", "ot6"]) {
      const state = modes[mode];

      if (!state || !state.scheduledRolesOpenAt) continue;

      if (!state.rolesMessageId) {
        state.scheduledRolesOpenAt = null;
        saveDB();
        continue;
      }

      scheduleOpening(
        guildId,
        mode,
        state.scheduledRolesOpenAt
      );

      console.log(
        `Restored ${mode.toUpperCase()} scheduled opening.`
      );
    }
  }
}

// =====================================================
// BOT STARTUP
// =====================================================

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log("EYEKONSWORLD OT5 / OT6 bot is online!");

  await migratePanelsToClosed();
  await restoreScheduledOpenings();
});

async function start() {
  if (!TOKEN || !CLIENT_ID) {
    console.error("Missing DISCORD_TOKEN or CLIENT_ID in .env");
    process.exit(1);
  }

  try {
    await registerCommands();
    await client.login(TOKEN);
  } catch (error) {
    console.error("Startup failed:", error);
  }
}

start();
