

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

// ================= CONFIG =================

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;

const HOST_ROLE_NAME = "eyekonsworld official host";
const BACKUP_LIMIT = 5;

const MAIN_IMAGE_URL = process.env.MAIN_IMAGE_URL || "";
const BACKUP_IMAGE_URL = process.env.BACKUP_IMAGE_URL || "";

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
      Manon: "",
    },
  },
};

// ================= DATABASE =================

const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "claims.json");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

let db = { guilds: {} };

if (fs.existsSync(DATA_FILE)) {
  try {
    db = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    if (!db.guilds) db.guilds = {};
  } catch {
    console.error("Could not read claims.json. Starting a new database.");
    db = { guilds: {} };
  }
}

function saveDB() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

function getState(guildId, mode) {
  if (!db.guilds[guildId]) {
    db.guilds[guildId] = {};
  }

  if (!db.guilds[guildId][mode]) {
    db.guilds[guildId][mode] = {
      rolesOpen: false,
      backupOpen: false,

      rolesChannelId: null,
      rolesMessageId: null,
      backupChannelId: null,
      backupMessageId: null,

      roleHostId: null,
      backupHostId: null,

      claims: {},
      backups: [],

      finalChannelId: null,
      finalMessageId: null,
      backupFinalChannelId: null,
      backupFinalMessageId: null,

      scheduledRolesOpenAt: null,
    };
  }

  const state = db.guilds[guildId][mode];

  if (!state.claims) state.claims = {};
  if (!Array.isArray(state.backups)) state.backups = [];

  // Compatibility with older saved databases.
  if (state.scheduledRolesOpenAt === undefined) {
    state.scheduledRolesOpenAt = null;
  }

  return state;
}

// ================= CLIENT =================

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

const openingTimers = new Map();

// ================= COMMANDS =================

const commandDefinitions = [
  ["send5roles", "Send the OT5 member claiming panel."],
  ["send6roles", "Send the OT6 member claiming panel."],

  ["send5backup", "Send the OT5 backup claiming panel."],
  ["send6backup", "Send the OT6 backup claiming panel."],

  ["send5membersandbackups", "Send both OT5 panels."],
  ["send6membersandbackups", "Send both OT6 panels."],

  ["open5roles", "Open OT5 member claiming."],
  ["open6roles", "Open OT6 member claiming."],

  ["openot5roles", "Open OT5 member claiming."],
  ["openot6roles", "Open OT6 member claiming."],

  ["openbackuproles", "Open the sent backup claiming panels."],

  ["scheduleot5open", "Open OT5 automatically at the next :52."],
  ["scheduleot6open", "Open OT6 automatically at the next :52."],

  ["cancelot5open", "Cancel the scheduled OT5 opening."],
  ["cancelot6open", "Cancel the scheduled OT6 opening."],

  ["reset5", "Reset OT5 member and backup claims."],
  ["reset6", "Reset OT6 member and backup claims."],
];

const editDefinitions = [
  ["edit5lineup", "Edit the OT5 final lineup message."],
  ["edit6lineup", "Edit the OT6 final lineup message."],
  ["edit5backuplineup", "Edit the OT5 backup final lineup message."],
  ["edit6backuplineup", "Edit the OT6 backup final lineup message."],
];

const commands = [
  ...commandDefinitions.map(([name, description]) =>
    new SlashCommandBuilder()
      .setName(name)
      .setDescription(description)
      .toJSON()
  ),

  ...editDefinitions.map(([name, description]) =>
    new SlashCommandBuilder()
      .setName(name)
      .setDescription(description)
      .addStringOption((option) =>
        option
          .setName("message")
          .setDescription("Enter the complete new message.")
          .setRequired(true)
          .setMaxLength(2000)
      )
      .toJSON()
  ),
];

// ================= HOST PERMISSION =================

function isHost(interaction) {
  const roles = interaction.member?.roles?.cache;

  if (!roles) return false;

  return roles.some(
    (role) =>
      role.name.toLowerCase() === HOST_ROLE_NAME.toLowerCase()
  );
}

// ================= EMBEDS =================

function rolesEmbed(mode, state) {
  const embed = new EmbedBuilder()
    .setColor(0x2b2d31)
    .setTitle(`${PANELS[mode].title} MEMBER CLAIMS`)
    .setDescription(
      state.rolesOpen
        ? "Choose a member below to claim!"
        : "Member claiming is currently closed."
    );

  if (MAIN_IMAGE_URL) {
    embed.setImage(MAIN_IMAGE_URL);
  }

  return embed;
}

function backupEmbed(mode, state) {
  const list =
    state.backups.length > 0
      ? state.backups
          .map((id, index) => `${index + 1}. <@${id}>`)
          .join("\n")
      : "No backups claimed yet.";

  const embed = new EmbedBuilder()
    .setColor(0x2b2d31)
    .setTitle(`${PANELS[mode].title} BACKUPS`)
    .setDescription(
      state.backupOpen
        ? `Claim a backup spot below!\n\n**Backups (${state.backups.length}/${BACKUP_LIMIT}):**\n${list}`
        : `Backup claiming is currently closed.\n\n**Backups (${state.backups.length}/${BACKUP_LIMIT}):**\n${list}`
    );

  if (BACKUP_IMAGE_URL) {
    embed.setImage(BACKUP_IMAGE_URL);
  }

  return embed;
}

// ================= BUTTONS =================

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
          .setDisabled(claimed || !state.rolesOpen)
      );
    }

    rows.push(row);
  }

  return rows;
}

function backupButtons(mode, state) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`backup:${mode}`)
        .setLabel(`Claim Backup (${state.backups.length}/${BACKUP_LIMIT})`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(
          !state.backupOpen || state.backups.length >= BACKUP_LIMIT
        )
    ),
  ];
}

// ================= PANEL REFRESH =================

async function refreshRoles(guild, mode) {
  const state = getState(guild.id, mode);

  if (!state.rolesChannelId || !state.rolesMessageId) return;

  try {
    const channel = await guild.channels.fetch(state.rolesChannelId);
    if (!channel || !channel.messages) return;

    const message = await channel.messages.fetch(state.rolesMessageId);

    await message.edit({
      embeds: [rolesEmbed(mode, state)],
      components: roleButtons(mode, state),
    });
  } catch (error) {
    console.error("Member panel refresh failed:", error.message);
  }
}

async function refreshBackups(guild, mode) {
  const state = getState(guild.id, mode);

  if (!state.backupChannelId || !state.backupMessageId) return;

  try {
    const channel = await guild.channels.fetch(state.backupChannelId);
    if (!channel || !channel.messages) return;

    const message = await channel.messages.fetch(state.backupMessageId);

    await message.edit({
      embeds: [backupEmbed(mode, state)],
      components: backupButtons(mode, state),
    });
  } catch (error) {
    console.error("Backup panel refresh failed:", error.message);
  }
}

// ================= SEND PANELS =================

async function sendRoles(channel, guildId, mode, hostId) {
  const state = getState(guildId, mode);

  state.claims = {};

  // IMPORTANT: New member panels ALWAYS start CLOSED.
  state.rolesOpen = false;

  // A new panel replaces any previous scheduled opening.
  cancelOpeningTimer(guildId, mode);
  state.scheduledRolesOpenAt = null;

  state.roleHostId = hostId;
  state.finalChannelId = null;
  state.finalMessageId = null;

  const message = await channel.send({
    embeds: [rolesEmbed(mode, state)],
    components: roleButtons(mode, state),
  });

  state.rolesChannelId = channel.id;
  state.rolesMessageId = message.id;

  saveDB();

  return message;
}

async function sendBackup(channel, guildId, mode, hostId) {
  const state = getState(guildId, mode);

  state.backups = [];

  // IMPORTANT: New backup panels ALWAYS start CLOSED.
  state.backupOpen = false;

  state.backupHostId = hostId;
  state.backupFinalChannelId = null;
  state.backupFinalMessageId = null;

  const message = await channel.send({
    embeds: [backupEmbed(mode, state)],
    components: backupButtons(mode, state),
  });

  state.backupChannelId = channel.id;
  state.backupMessageId = message.id;

  saveDB();

  return message;
}

// ================= SCHEDULED OPENING =================

// Find the next local clock time ending in :52.
function getNext52() {
  const now = new Date();

  const target = new Date(now);
  target.setSeconds(0, 0);
  target.setMinutes(52);

  if (target.getTime() <= now.getTime()) {
    target.setHours(target.getHours() + 1);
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

  const runOpening = async () => {
    const state = getState(guildId, mode);

    if (!state.scheduledRolesOpenAt) {
      openingTimers.delete(key);
      return;
    }

    const remaining = state.scheduledRolesOpenAt - Date.now();

    // If the bot restarted or the timer fired early, wait again.
    if (remaining > 0) {
      const timer = setTimeout(
        runOpening,
        Math.min(remaining, 2147483647)
      );

      openingTimers.set(key, timer);
      return;
    }

    try {
      const guild = await client.guilds.fetch(guildId);

      state.rolesOpen = true;
      state.scheduledRolesOpenAt = null;

      saveDB();

      await refreshRoles(guild, mode);

      console.log(`${mode.toUpperCase()} member claiming opened automatically.`);
    } catch (error) {
      console.error("Scheduled opening failed:", error);
    } finally {
      openingTimers.delete(key);
    }
  };

  const delay = Math.max(0, timestamp - Date.now());

  const timer = setTimeout(
    runOpening,
    Math.min(delay, 2147483647)
  );

  openingTimers.set(key, timer);
}

async function scheduleModeOpening(guild, mode) {
  const state = getState(guild.id, mode);

  if (!state.rolesMessageId) {
    return {
      ok: false,
      reason: `Send the ${PANELS[mode].title} member panel first!`,
    };
  }

  if (state.rolesOpen) {
    return {
      ok: false,
      reason: `${PANELS[mode].title} claiming is already open.`,
    };
  }

  const timestamp = getNext52();

  state.scheduledRolesOpenAt = timestamp;

  saveDB();

  scheduleOpening(guild.id, mode, timestamp);

  const openingTime = new Date(timestamp).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

  return {
    ok: true,
    time: openingTime,
  };
}

async function cancelModeOpening(guild, mode) {
  const state = getState(guild.id, mode);

  if (!state.scheduledRolesOpenAt) {
    return false;
  }

  cancelOpeningTimer(guild.id, mode);

  state.scheduledRolesOpenAt = null;

  saveDB();

  return true;
}

// ================= FINAL MEMBER LINEUP =================

function makeMemberLineup(mode, state) {
  const config = PANELS[mode];

  const lines = config.members.map((member) => {
    const emoji = config.emojis[member] || "";
    const userId = state.claims[member];

    return `${emoji ? `${emoji} ` : ""}${member.toLowerCase()}: ${
      userId ? `<@${userId}>` : "Unclaimed"
    }`;
  });

  return [
    state.roleHostId ? `<@${state.roleHostId}>` : "",
    "**LINE UP**",
    ...lines,
  ]
    .filter(Boolean)
    .join("\n");
}

async function sendMemberFinal(guild, mode) {
  const state = getState(guild.id, mode);

  if (state.finalMessageId) return;

  const complete = PANELS[mode].members.every(
    (member) => Boolean(state.claims[member])
  );

  if (!complete || !state.rolesChannelId) return;

  const channel = await guild.channels.fetch(state.rolesChannelId);
  const content = makeMemberLineup(mode, state);

  const allowedUsers = [
    state.roleHostId,
    ...Object.values(state.claims),
  ].filter(Boolean);

  const message = await channel.send({
    content,
    allowedMentions: {
      users: [...new Set(allowedUsers)],
      parse: [],
    },
  });

  state.finalChannelId = channel.id;
  state.finalMessageId = message.id;
  state.rolesOpen = false;

  saveDB();

  await refreshRoles(guild, mode);
}

// ================= FINAL BACKUP LINEUP =================

function makeBackupLineup(mode, state) {
  const lines = state.backups.map(
    (userId, index) => `${index + 1}. <@${userId}>`
  );

  return [
    state.backupHostId ? `<@${state.backupHostId}>` : "",
    `**${PANELS[mode].title} BACKUP LINE UP**`,
    ...lines,
  ]
    .filter(Boolean)
    .join("\n");
}

async function sendBackupFinal(guild, mode) {
  const state = getState(guild.id, mode);

  if (state.backupFinalMessageId) return;
  if (state.backups.length < BACKUP_LIMIT) return;
  if (!state.backupChannelId) return;

  const channel = await guild.channels.fetch(state.backupChannelId);

  const message = await channel.send({
    content: makeBackupLineup(mode, state),
    allowedMentions: {
      users: [
        state.backupHostId,
        ...state.backups,
      ].filter(Boolean),
      parse: [],
    },
  });

  state.backupFinalChannelId = channel.id;
  state.backupFinalMessageId = message.id;
  state.backupOpen = false;

  saveDB();

  await refreshBackups(guild, mode);
}

// ================= EDIT FINAL MESSAGES =================

async function editSavedMessage(guild, mode, type, newContent) {
  const state = getState(guild.id, mode);

  const channelId =
    type === "member"
      ? state.finalChannelId
      : state.backupFinalChannelId;

  const messageId =
    type === "member"
      ? state.finalMessageId
      : state.backupFinalMessageId;

  if (!channelId || !messageId) {
    return {
      ok: false,
      reason: "There is no saved final message yet. Complete the claims first.",
    };
  }

  try {
    const channel = await guild.channels.fetch(channelId);
    const message = await channel.messages.fetch(messageId);

    await message.edit({
      content: newContent,
      allowedMentions: {
        parse: ["users"],
      },
    });

    return { ok: true };
  } catch (error) {
    console.error("Could not edit final message:", error);

    return {
      ok: false,
      reason: "I couldn't find or edit the final message. Check my channel permissions.",
    };
  }
}

// ================= RESET =================

async function resetMode(guild, mode) {
  const state = getState(guild.id, mode);

  cancelOpeningTimer(guild.id, mode);

  state.claims = {};
  state.backups = [];

  // IMPORTANT: Reset panels stay CLOSED.
  state.rolesOpen = false;
  state.backupOpen = false;

  state.scheduledRolesOpenAt = null;

  state.finalChannelId = null;
  state.finalMessageId = null;
  state.backupFinalChannelId = null;
  state.backupFinalMessageId = null;

  saveDB();

  await refreshRoles(guild, mode);
  await refreshBackups(guild, mode);
}

// ================= BUTTON CLAIMS =================

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isButton()) {
      if (!interaction.guild) return;

      // MEMBER CLAIM BUTTONS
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

        await sendMemberFinal(interaction.guild, mode);

        return;
      }

      // BACKUP CLAIM BUTTONS
      if (interaction.customId.startsWith("backup:")) {
        const [, mode] = interaction.customId.split(":");
        const state = getState(interaction.guild.id, mode);

        if (!PANELS[mode]) {
          return interaction.reply({
            content: "This backup panel is not valid.",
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

        if (state.backups.length >= BACKUP_LIMIT) {
          return interaction.reply({
            content: "All backup spots have been claimed!",
            ephemeral: true,
          });
        }

        state.backups.push(interaction.user.id);

        saveDB();

        await interaction.update({
          embeds: [backupEmbed(mode, state)],
          components: backupButtons(mode, state),
        });

        await sendBackupFinal(interaction.guild, mode);

        return;
      }
    }

    // ================= SLASH COMMANDS =================

    if (!interaction.isChatInputCommand()) return;

    if (!interaction.guild) {
      return interaction.reply({
        content: "Use this command inside your Discord server.",
        ephemeral: true,
      });
    }

    if (!isHost(interaction)) {
      return interaction.reply({
        content: `Only members with the **${HOST_ROLE_NAME}** role can control this bot.`,
        ephemeral: true,
      });
    }

    const command = interaction.commandName;
    const mode = command.includes("6") ? "ot6" : "ot5";
    const channel = interaction.channel;

    // EDIT COMMANDS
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

    // SEND MEMBER PANELS — ALWAYS CLOSED
    if (command === "send5roles" || command === "send6roles") {
      await sendRoles(
        channel,
        interaction.guild.id,
        mode,
        interaction.user.id
      );

      return interaction.editReply(
        `${PANELS[mode].title} member panel sent! Claiming is CLOSED.`
      );
    }

    // SEND BACKUP PANELS — ALWAYS CLOSED
    if (command === "send5backup" || command === "send6backup") {
      await sendBackup(
        channel,
        interaction.guild.id,
        mode,
        interaction.user.id
      );

      return interaction.editReply(
        `${PANELS[mode].title} backup panel sent! Claiming is CLOSED.`
      );
    }

    // SEND BOTH PANELS — BOTH CLOSED
    if (
      command === "send5membersandbackups" ||
      command === "send6membersandbackups"
    ) {
      await sendRoles(
        channel,
        interaction.guild.id,
        mode,
        interaction.user.id
      );

      await sendBackup(
        channel,
        interaction.guild.id,
        mode,
        interaction.user.id
      );

      return interaction.editReply(
        `Both ${PANELS[mode].title} panels sent! Member and backup claiming are CLOSED.`
      );
    }

    // OPEN MEMBER PANEL IMMEDIATELY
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

    // OPEN BOTH BACKUP PANELS
    if (command === "openbackuproles") {
      const results = [];

      for (const backupMode of ["ot5", "ot6"]) {
        const state = getState(interaction.guild.id, backupMode);

        if (!state.backupMessageId) continue;

        state.backupOpen = true;

        saveDB();

        await refreshBackups(interaction.guild, backupMode);

        results.push(PANELS[backupMode].title);
      }

      return interaction.editReply(
        results.length
          ? `${results.join(" and ")} backup claiming is now OPEN!`
          : "Send a backup panel first!"
      );
    }

    // SCHEDULE OT5 OR OT6 FOR THE NEXT :52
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
        `${PANELS[mode].title} is scheduled to open automatically at **${result.time}** (the next :52)!`
      );
    }

    // CANCEL SCHEDULED OPENING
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

    // RESET
    if (command === "reset5" || command === "reset6") {
      await resetMode(interaction.guild, mode);

      return interaction.editReply(
        `${PANELS[mode].title} member and backup claims have been reset. Both panels are CLOSED.`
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

// ================= REGISTER COMMANDS =================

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

// ================= RESTORE SCHEDULES =================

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

// ================= START =================

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log("EYEKONSWORLD OT5 / OT6 bot is online!");

  await restoreScheduledOpenings();
});

async function start() {
  if (!TOKEN || !CLIENT_ID) {
    console.error("Set DISCORD_TOKEN and CLIENT_ID in .env first.");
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
