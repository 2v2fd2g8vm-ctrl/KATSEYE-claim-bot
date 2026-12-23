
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
      claims: {},
      backups: [],
      finalSent: false,
    };
  }

  return data.guilds[guildId];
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

// BUTTONS
function memberRows(state) {
  const memberRow = new ActionRowBuilder();

  MEMBERS.forEach(member => {
    const claim = state.claims[member.name];

    memberRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`member:${member.name}`)
        .setLabel(
          claim ? `${member.name} — TAKEN` : member.name
        )
        .setStyle(
          claim ? ButtonStyle.Success : ButtonStyle.Secondary
        )
        .setDisabled(!state.isOpen || Boolean(claim))
    );
  });

  const backupRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("backup:claim")
      .setLabel(
        `CLAIM BACKUP SPOT (${state.backups.length}/${BACKUP_LIMIT})`
      )
      .setStyle(ButtonStyle.Primary)
      .setDisabled(
        !state.isOpen || state.backups.length >= BACKUP_LIMIT
      )
  );

  return [memberRow, backupRow];
}

// EMBEDS
function panelEmbeds(state) {
  const mainLines = MEMBERS.map(member => {
    const claim = state.claims[member.name];

    return claim
      ? `**${member.name}** — <@${claim.userId}>`
      : `**${member.name}** — Available`;
  });

  const backupLines = state.backups.length
    ? state.backups.map(
        (backup, index) =>
          `**Backup ${index + 1}:** <@${backup.userId}>`
      ).join("\n")
    : "No backup spots have been claimed yet.";

  const main = new EmbedBuilder()
    .setColor(0xB9A1E8)
    .setTitle("CLAIM YOUR ROLE BELOW")
    .setDescription(
      "Choose one member below. Each person can claim only one spot.\n\n" +
      mainLines.join("\n")
    )
    .setImage(MAIN_IMAGE_URL)
    .setFooter({
      text: state.isOpen
        ? "Claiming is OPEN."
        : "Claiming is currently closed. The host will open it soon."
    });

  const backup = new EmbedBuilder()
    .setColor(0xB9A1E8)
    .setTitle("CLAIM BACKUPS HERE")
    .setDescription(
      "Didn't get a member? Claim a backup spot instead. Main-member claimants cannot claim backups.\n\n" +
      backupLines
    )
    .setImage(BACKUP_IMAGE_URL);

  return [main, backup];
}

// UPDATE PANEL
async function updatePanel(client, guildId) {
  const state = guildState(guildId);

  if (!state.channelId || !state.panelMessageId) return;

  const channel = await client.channels.fetch(state.channelId);

  if (!channel || !channel.isTextBased()) {
    throw new Error("Claim panel channel could not be found.");
  }

  const message = await channel.messages.fetch(state.panelMessageId);

  await message.edit({
    embeds: panelEmbeds(state),
    components: memberRows(state),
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

// COMMANDS
const commands = [
  new SlashCommandBuilder()
    .setName("sendroles")
    .setDescription("Send the closed claiming panel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("openroles")
    .setDescription("Open member and backup claiming")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("closeroles")
    .setDescription("Close claiming")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("claimstatus")
    .setDescription("View current claims")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("resetroles")
    .setDescription("Reset all claims and close the panel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
].map(command => command.toJSON());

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
    if (interaction.isChatInputCommand()) {
      const state = guildState(interaction.guildId);

      if (interaction.commandName === "sendroles") {
        const freshState = {
          ...state,
          isOpen: false,
          claims: {},
          backups: [],
        };

        const message = await interaction.channel.send({
          embeds: panelEmbeds(freshState),
          components: memberRows(freshState),
        });

        state.isOpen = false;
        state.channelId = interaction.channelId;
        state.panelMessageId = message.id;
        state.claims = {};
        state.backups = [];
        state.finalSent = false;

        saveData();

        await interaction.reply({
          content: "Claim panel sent! Use /openroles when ready.",
          ephemeral: true,
        });
        return;
      }

      if (!state.panelMessageId) {
        await interaction.reply({
          content: "Use /sendroles first.",
          ephemeral: true,
        });
        return;
      }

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

      if (interaction.commandName === "closeroles") {
        state.isOpen = false;
        saveData();
        await updatePanel(client, interaction.guildId);

        await interaction.reply({
          content: "Claiming is now CLOSED. Existing claims were kept.",
          ephemeral: true,
        });
        return;
      }

      if (interaction.commandName === "resetroles") {
        state.isOpen = false;
        state.claims = {};
        state.backups = [];
        state.finalSent = false;

        saveData();
        await updatePanel(client, interaction.guildId);

        await interaction.reply({
          content: "Claims reset. The panel is closed.",
          ephemeral: true,
        });
        return;
      }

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

    if (interaction.isButton()) {
      const state = guildState(interaction.guildId);

      if (!state.isOpen) {
        await interaction.reply({
          content: "Claiming is currently closed.",
          ephemeral: true,
        });
        return;
      }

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

        await interaction.deferReply({ ephemeral: true });
        await updatePanel(client, interaction.guildId);

        await interaction.editReply(
          `Claim successful! You claimed **${memberName}**.`
        );

        if (allMembersClaimed(state) && !state.finalSent) {
          state.finalSent = true;
          saveData();

          const channel = await client.channels.fetch(state.channelId);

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

        await interaction.deferReply({ ephemeral: true });
        await updatePanel(client, interaction.guildId);

        await interaction.editReply(
          `Backup spot claimed! ${state.backups.length}/${BACKUP_LIMIT}.`
        );
      }
    }
  } catch (error) {
    console.error("INTERACTION ERROR:", error);

    const message = "Something went wrong. Please ask an admin to check the bot logs.";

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
      console.error("Could not send error reply:", replyError);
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
