

require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");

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
  ActivityType,
} = require("discord.js");

// CONFIGURATION
const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID || "";

if (!TOKEN || !CLIENT_ID) {
  console.error("Missing DISCORD_TOKEN or CLIENT_ID.");
  process.exit(1);
}

const MAIN_IMAGE_URL =
  process.env.MAIN_IMAGE_URL ||
  "https://i.ibb.co/8n0WcGdf/IMG-4463.jpg";

const BACKUP_IMAGE_URL =
  process.env.BACKUP_IMAGE_URL ||
  "https://i.ibb.co/zhyC59Sz/IMG-4462.jpg";

const MEMBERS = [
  { name: "Daniela" },
  { name: "Lara" },
  { name: "Megan" },
  { name: "Sophia" },
  { name: "Yoonchae" },
];

const BACKUP_LIMIT = 5;

// DATA STORAGE
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "claims.json");

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    }
  } catch (error) {
    console.error("Data loading error:", error);
  }

  return { guilds: {} };
}

let data = loadData();

function saveData() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function guildState(guildId) {
  if (!data.guilds[guildId]) {
    data.guilds[guildId] = {
      isOpen: false,
      channelId: null,
      panelMessageId: null,
      backupMessageId: null,
      claims: {},
      backups: [],
      finalSent: false,
    };
  }

  // Support existing saved data
  const state = data.guilds[guildId];

  if (!state.backups) state.backups = [];
  if (!state.claims) state.claims = {};
  if (state.backupMessageId === undefined) {
    state.backupMessageId = null;
  }

  return state;
}

function userHasMember(state, userId) {
  return Object.values(state.claims).some(
    claim => claim.userId === userId
  );
}

function userHasBackup(state, userId) {
  return state.backups.some(
    backup => backup.userId === userId
  );
}

function allMembersClaimed(state) {
  return MEMBERS.every(
    member => Boolean(state.claims[member.name])
  );
}

// MAIN MEMBER BUTTONS
function memberRows(state) {
  const memberRow = new ActionRowBuilder();

  MEMBERS.forEach(member => {
    const claim = state.claims[member.name];

    memberRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`member:${member.name}`)
        .setLabel(
          claim
            ? `${member.name} — TAKEN`
            : member.name
        )
        .setStyle(
          claim
            ? ButtonStyle.Success
            : ButtonStyle.Secondary
        )
        .setDisabled(
          !state.isOpen || Boolean(claim)
        )
    );
  });

  return [memberRow];
}

// BACKUP BUTTON
function backupRows(state) {
  const backupRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("backup:claim")
      .setLabel(
        `CLAIM BACKUP SPOT (${state.backups.length}/${BACKUP_LIMIT})`
      )
      .setStyle(ButtonStyle.Primary)
      .setDisabled(
        !state.isOpen ||
        state.backups.length >= BACKUP_LIMIT
      )
  );

  return [backupRow];
}

// MAIN MEMBER EMBED
function mainEmbed(state) {
  return new EmbedBuilder()
    .setColor(0xB9A1E8)
    .setTitle("CLAIM YOUR ROLE BELOW")
    .setDescription(
      "Click a button below to claim a member. " +
      "Each person may claim only one spot. Choose wisely!"
    )
    .setImage(MAIN_IMAGE_URL)
    .setFooter({
      text: state.isOpen
        ? "Claiming is OPEN."
        : "Claiming is currently closed. The host will open it soon."
    });
}

// BACKUP EMBED
function backupEmbed(state) {
  const backupLines = state.backups.length
    ? state.backups.map(
        (backup, index) =>
          `**Backup ${index + 1}:** <@${backup.userId}>`
      ).join("\n")
    : "No backup spots have been claimed yet.";

  return new EmbedBuilder()
    .setColor(0xB9A1E8)
    .setTitle("CLAIM BACKUPS HERE")
    .setDescription(
      "Didn't get a member? Try for a backup spot! " +
      "People who claimed a main member cannot claim a backup.\n\n" +
      backupLines
    )
    .setImage(BACKUP_IMAGE_URL);
}

// UPDATE BOTH PANELS
async function updatePanel(client, guildId) {
  const state = guildState(guildId);

  if (
    !state.channelId ||
    !state.panelMessageId ||
    !state.backupMessageId
  ) {
    throw new Error("One or both panel message IDs are missing. Use /sendroles again.");
  }

  const channel = await client.channels.fetch(
    state.channelId
  );

  if (!channel || !channel.isTextBased()) {
    throw new Error("Claim panel channel could not be found.");
  }

  const mainMessage = await channel.messages.fetch(
    state.panelMessageId
  );

  const backupMessage = await channel.messages.fetch(
    state.backupMessageId
  );

  await mainMessage.edit({
    embeds: [mainEmbed(state)],
    components: memberRows(state),
  });

  await backupMessage.edit({
    embeds: [backupEmbed(state)],
    components: backupRows(state),
  });
}

// FINAL LINEUP
function finalLineupText(state) {
  const members = MEMBERS.map(
    member =>
      `**${member.name}:** <@${state.claims[member.name].userId}>`
  );

  const backups = state.backups.length
    ? state.backups.map(
        (backup, index) =>
          `**Backup ${index + 1}:** <@${backup.userId}>`
      )
    : ["No backups claimed."];

  return (
    "**EYEKONSWORLD — FINAL LINEUP**\n\n" +
    members.join("\n") +
    `\n\n**BACKUPS (${state.backups.length}/${BACKUP_LIMIT})**\n` +
    backups.join("\n")
  );
}

// SLASH COMMANDS
const commands = [
  new SlashCommandBuilder()
    .setName("sendroles")
    .setDescription("Send the closed claiming panels")
    .setDefaultMemberPermissions(
      PermissionFlagsBits.ManageGuild
    ),

  new SlashCommandBuilder()
    .setName("openroles")
    .setDescription("Open member and backup claiming")
    .setDefaultMemberPermissions(
      PermissionFlagsBits.ManageGuild
    ),

  new SlashCommandBuilder()
    .setName("closeroles")
    .setDescription("Close claiming")
    .setDefaultMemberPermissions(
      PermissionFlagsBits.ManageGuild
    ),

  new SlashCommandBuilder()
    .setName("claimstatus")
    .setDescription("View current claims")
    .setDefaultMemberPermissions(
      PermissionFlagsBits.ManageGuild
    ),

  new SlashCommandBuilder()
    .setName("resetroles")
    .setDescription("Reset all claims and close the panels")
    .setDefaultMemberPermissions(
      PermissionFlagsBits.ManageGuild
    ),
].map(command => command.toJSON());

// DISCORD CLIENT
const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

// REGISTER COMMANDS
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

// BOT PRESENCE
client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);

  client.user.setPresence({
    activities: [{
      name: "Custom Status",
      state: "eyekonsworld",
      type: ActivityType.Custom,
    }],
    status: "online",
  });

  console.log("Presence configured: eyekonsworld");
});

// INTERACTIONS
client.on("interactionCreate", async interaction => {
  try {
    // SLASH COMMANDS
    if (interaction.isChatInputCommand()) {
      const state = guildState(interaction.guildId);

      // SEND ROLES
      if (interaction.commandName === "sendroles") {
        const channel = interaction.channel;

        if (!channel || !channel.isTextBased()) {
          await interaction.reply({
            content: "This is not a valid text channel.",
            ephemeral: true,
          });
          return;
        }

        const permissions = channel.permissionsFor(
          client.user
        );

        const requiredPermissions = [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
        ];

        if (
          !permissions ||
          !permissions.has(requiredPermissions)
        ) {
          await interaction.reply({
            content:
              "I don't have the required permissions in this channel. " +
              "Please allow View Channel, Send Messages, Embed Links, " +
              "and Read Message History.",
            ephemeral: true,
          });
          return;
        }

        const freshState = {
          ...state,
          isOpen: false,
          claims: {},
          backups: [],
        };

        // SEND MAIN MEMBER PANEL
        const mainMessage = await channel.send({
          embeds: [mainEmbed(freshState)],
          components: memberRows(freshState),
        });

        // SEND SEPARATE BACKUP PANEL
        const backupMessage = await channel.send({
          embeds: [backupEmbed(freshState)],
          components: backupRows(freshState),
        });

        // SAVE PANEL INFORMATION
        state.isOpen = false;
        state.channelId = interaction.channelId;
        state.panelMessageId = mainMessage.id;
        state.backupMessageId = backupMessage.id;
        state.claims = {};
        state.backups = [];
        state.finalSent = false;

        saveData();

        await interaction.reply({
          content:
            "Both claiming panels have been sent! " +
            "Use /openroles when you're ready.",
          ephemeral: true,
        });

        return;
      }

      // REQUIRE PANELS FIRST
      if (!state.panelMessageId || !state.backupMessageId) {
        await interaction.reply({
          content: "Use /sendroles first to create both panels.",
          ephemeral: true,
        });
        return;
      }

      // OPEN ROLES
      if (interaction.commandName === "openroles") {
        state.isOpen = true;

        saveData();

        await updatePanel(client, interaction.guildId);

        await interaction.reply({
          content: "Claiming is now OPEN!",
          ephemeral: true,
        });

        return;
      }

      // CLOSE ROLES
      if (interaction.commandName === "closeroles") {
        state.isOpen = false;

        saveData();

        await updatePanel(client, interaction.guildId);

        await interaction.reply({
          content:
            "Claiming is now CLOSED. Existing claims were kept.",
          ephemeral: true,
        });

        return;
      }

      // RESET ROLES
      if (interaction.commandName === "resetroles") {
        state.isOpen = false;
        state.claims = {};
        state.backups = [];
        state.finalSent = false;

        saveData();

        await updatePanel(client, interaction.guildId);

        await interaction.reply({
          content: "Claims reset. Both panels are closed.",
          ephemeral: true,
        });

        return;
      }

      // CLAIM STATUS
      if (interaction.commandName === "claimstatus") {
        const claimed = MEMBERS.filter(
          member => state.claims[member.name]
        ).length;

        const memberList = MEMBERS.map(
          member =>
            `**${member.name}:** ${
              state.claims[member.name]
                ? `<@${state.claims[member.name].userId}>`
                : "Available"
            }`
        ).join("\n");

        const backupList = state.backups.length
          ? state.backups.map(
              (backup, index) =>
                `${index + 1}. <@${backup.userId}>`
            ).join("\n")
          : "None";

        await interaction.reply({
          content:
            `**Panel:** ${state.isOpen ? "OPEN" : "CLOSED"}\n` +
            `**Main members:** ${claimed}/${MEMBERS.length}\n` +
            memberList +
            `\n\n**Backups:** ${state.backups.length}/${BACKUP_LIMIT}\n` +
            backupList,
          ephemeral: true,
        });

        return;
      }
    }

    // BUTTON INTERACTIONS
    if (interaction.isButton()) {
      const state = guildState(interaction.guildId);

      if (!state.isOpen) {
        await interaction.reply({
          content: "Claiming is currently closed.",
          ephemeral: true,
        });
        return;
      }

      // MEMBER CLAIMS
      if (interaction.customId.startsWith("member:")) {
        const memberName = interaction.customId.slice(7);

        const member = MEMBERS.find(
          item => item.name === memberName
        );

        if (!member) {
          await interaction.reply({
            content: "Member not found.",
            ephemeral: true,
          });
          return;
        }

        if (state.claims[memberName]) {
          await interaction.reply({
            content: `${memberName} is already taken.`,
            ephemeral: true,
          });
          return;
        }

        if (userHasMember(state, interaction.user.id)) {
          await interaction.reply({
            content: "You already claimed a member.",
            ephemeral: true,
          });
          return;
        }

        if (userHasBackup(state, interaction.user.id)) {
          await interaction.reply({
            content: "You already claimed a backup spot.",
            ephemeral: true,
          });
          return;
        }

        state.claims[memberName] = {
          userId: interaction.user.id,
          username: interaction.user.username,
          claimedAt: Date.now(),
        };

        saveData();

        await interaction.deferReply({
          ephemeral: true,
        });

        await updatePanel(client, interaction.guildId);

        await interaction.editReply(
          `Claim successful! You claimed **${memberName}**.`
        );

        // AUTOMATIC FINAL LINEUP
        if (allMembersClaimed(state) && !state.finalSent) {
          state.finalSent = true;
          saveData();

          const channel = await client.channels.fetch(
            state.channelId
          );

          if (channel && channel.isTextBased()) {
            const userIds = [
              ...Object.values(state.claims).map(
                claim => claim.userId
              ),
              ...state.backups.map(
                backup => backup.userId
              ),
            ];

            await channel.send({
              content: finalLineupText(state),
              allowedMentions: {
                parse: [],
                users: userIds,
              },
            });
          }
        }

        return;
      }

      // BACKUP CLAIMS
      if (interaction.customId === "backup:claim") {
        if (state.backups.length >= BACKUP_LIMIT) {
          await interaction.reply({
            content: "All backup spots are taken.",
            ephemeral: true,
          });
          return;
        }

        if (userHasMember(state, interaction.user.id)) {
          await interaction.reply({
            content: "You already claimed a main member.",
            ephemeral: true,
          });
          return;
        }

        if (userHasBackup(state, interaction.user.id)) {
          await interaction.reply({
            content: "You already claimed a backup spot.",
            ephemeral: true,
          });
          return;
        }

        state.backups.push({
          userId: interaction.user.id,
          username: interaction.user.username,
          claimedAt: Date.now(),
        });

        saveData();

        await interaction.deferReply({
          ephemeral: true,
        });

        await updatePanel(client, interaction.guildId);

        await interaction.editReply(
          `Backup spot claimed! ${state.backups.length}/${BACKUP_LIMIT}.`
        );

        return;
      }
    }
  } catch (error) {
    console.error("INTERACTION ERROR:", error);

    const message =
      "Something went wrong. Please ask an admin to check the bot logs.";

    try {
      if (interaction.deferred || interaction.replied) {
        await interaction.followUp({
          content: message,
          ephemeral: true,
        });
      } else {
        await interaction.reply({
          content: message,
          ephemeral: true,
        });
      }
    } catch (replyError) {
      console.error(
        "Could not send error reply:",
        replyError
      );
    }
  }
});

// START BOT
(async () => {
  try {
    await registerCommands();
    await client.login(TOKEN);
  } catch (error) {
    console.error("STARTUP ERROR:", error);
    process.exit(1);
  }
})();
