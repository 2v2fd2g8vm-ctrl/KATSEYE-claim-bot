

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
  PermissionFlagsBits,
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
      // You can add Manon's custom emoji here later.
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
  if (!db.guilds[guildId]) db.guilds[guildId] = {};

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
    };
  }

  const s = db.guilds[guildId][mode];

  if (!s.claims) s.claims = {};
  if (!Array.isArray(s.backups)) s.backups = [];

  return s;
}

// ================= CLIENT =================

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

// ================= COMMANDS =================

const commandDefinitions = [
  ["send5roles", "Send the OT5 member claiming panel."],
  ["send6roles", "Send the OT6 member claiming panel."],
  ["send5backup", "Send the OT5 backup claiming panel."],
  ["send6backup", "Send the OT6 backup claiming panel."],
  ["send5membersandbackups", "Send both OT5 member and backup panels."],
  ["send6membersandbackups", "Send both OT6 member and backup panels."],
  ["open5roles", "Open OT5 member claiming."],
  ["open6roles", "Open OT6 member claiming."],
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
  return new EmbedBuilder()
    .setColor(0x2b2d31)
    .setTitle(`${PANELS[mode].title} MEMBER CLAIMS`)
    .setDescription(
      state.rolesOpen
        ? "Choose a member below to claim!"
        : "Member claiming is currently closed."
    )
    .setImage(MAIN_IMAGE_URL || null);
}

function backupEmbed(mode, state) {
  const list =
    state.backups.length > 0
      ? state.backups
          .map((id, index) => `${index + 1}. <@${id}>`)
          .join("\n")
      : "No backups claimed yet.";

  return new EmbedBuilder()
    .setColor(0x2b2d31)
    .setTitle(`${PANELS[mode].title} BACKUPS`)
    .setDescription(
      `Claim a backup spot below!\n\n**Backups (${state.backups.length}/${BACKUP_LIMIT}):**\n${list}`
    )
    .setImage(BACKUP_IMAGE_URL || null);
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
        .setDisabled(!state.backupOpen || state.backups.length >= BACKUP_LIMIT)
    ),
  ];
}

// ================= PANEL REFRESH =================

async function refreshRoles(guild, mode) {
  const state = getState(guild.id, mode);
  if (!state.rolesChannelId || !state.rolesMessageId) return;

  try {
    const channel = await guild.channels.fetch(state.rolesChannelId);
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
  state.rolesOpen = true;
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
  state.backupOpen = true;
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

  state.claims = {};
  state.backups = [];

  state.rolesOpen = Boolean(state.rolesMessageId);
  state.backupOpen = Boolean(state.backupMessageId);

  state.finalChannelId = null;
  state.finalMessageId = null;
  state.backupFinalChannelId = null;
  state.backupFinalMessageId = null;

  saveDB();

  await refreshRoles(guild, mode);
  await refreshBackups(guild, mode);
}

// ================= INTERACTIONS =================

client.on("interactionCreate", async (interaction) => {
  try {
    // BUTTONS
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
            content: "Member claiming is closed.",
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
            content: "Backup claiming is closed.",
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

    // SLASH COMMANDS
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
        result.ok ? "Final lineup message updated! 💗" : result.reason
      );
    }

    // PANEL COMMANDS
    await interaction.deferReply({ ephemeral: true });

    if (command === "send5roles" || command === "send6roles") {
      await sendRoles(channel, interaction.guild.id, mode, interaction.user.id);
      return interaction.editReply(`${PANELS[mode].title} member panel sent!`);
    }

    if (command === "send5backup" || command === "send6backup") {
      await sendBackup(channel, interaction.guild.id, mode, interaction.user.id);
      return interaction.editReply(`${PANELS[mode].title} backup panel sent!`);
    }

    if (
      command === "send5membersandbackups" ||
      command === "send6membersandbackups"
    ) {
      await sendRoles(channel, interaction.guild.id, mode, interaction.user.id);
      await sendBackup(channel, interaction.guild.id, mode, interaction.user.id);

      return interaction.editReply(
        `Both ${PANELS[mode].title} member and backup panels sent!`
      );
    }

    if (command === "open5roles" || command === "open6roles") {
      const state = getState(interaction.guild.id, mode);

      if (!state.rolesMessageId) {
        return interaction.editReply("Send the member panel first!");
      }

      state.rolesOpen = true;
      saveDB();

      await refreshRoles(interaction.guild, mode);

      return interaction.editReply(
        `${PANELS[mode].title} member claiming is now open!`
      );
    }

    if (command === "reset5" || command === "reset6") {
      await resetMode(interaction.guild, mode);

      return interaction.editReply(
        `${PANELS[mode].title} claims have been reset!`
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

// ================= REGISTER =================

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

// ================= START =================

client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log("EYEKONSWORLD OT5 / OT6 bot is online!");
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
