require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder
} = require("discord.js");

for (const key of ["DISCORD_TOKEN", "CLIENT_ID"]) {
  if (!process.env[key]) {
    console.error(`Missing ${key}. Add it to your host environment variables.`);
    process.exit(1);
  }
}

const MEMBERS = [
  { name: "Daniela", emoji: "🛡️" },
  { name: "Lara", emoji: "🩰" },
  { name: "Megan", emoji: "🍒" },
  { name: "Manon", emoji: "🕊️" },
  { name: "Sophia", emoji: "⚓" },
  { name: "Yoonchae", emoji: "🪽" }
];

const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "claims.json");
fs.mkdirSync(DATA_DIR, { recursive: true });

function loadRounds() {
  try {
    return fs.existsSync(DATA_FILE)
      ? JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))
      : {};
  } catch (error) {
    console.error("Could not read claims.json:", error);
    return {};
  }
}

const rounds = loadRounds();

function saveRounds() {
  const tempFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(rounds, null, 2));
  fs.renameSync(tempFile, DATA_FILE);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

const commands = [
  new SlashCommandBuilder()
    .setName("sendroles")
    .setDescription("Send a role claim panel that is not open yet")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("openroles")
    .setDescription("Open the newest unopened role claim panel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("closeroles")
    .setDescription("Close the current role claim panel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("claimstatus")
    .setDescription("Privately view the current claim status")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName("resetroles")
    .setDescription("Clear the current claims and make the panel unopened again")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
];

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  const commandData = commands.map(command => command.toJSON());

  const route = process.env.GUILD_ID
    ? Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID)
    : Routes.applicationCommands(process.env.CLIENT_ID);

  await rest.put(route, { body: commandData });
  console.log("Slash commands registered.");
}

function getLatestRound(guildId) {
  return Object.values(rounds)
    .filter(round => round.guildId === guildId)
    .sort((a, b) => b.createdAt - a.createdAt)[0] || null;
}

function getActiveRound(guildId) {
  const round = getLatestRound(guildId);
  return round && round.status !== "closed" ? round : null;
}

function makeEmbed(round) {
  const statusText = {
    waiting: "NOT OPEN YET",
    open: "OPEN FOR CLAIMS",
    closed: "LOCKED"
  }[round.status];

  const lines = MEMBERS.map((member, index) => {
    const claimant = round.claims[index];
    return `${member.emoji} **${member.name}** — ${
      claimant ? `<@${claimant.userId}>` : "Available"
    }`;
  });

  let description;
  if (round.status === "waiting") {
    description = "The hosting claim panel is ready. The host will open claiming when it is time.";
  } else if (round.status === "open") {
    description = "Click an available member below to claim them. Each person can claim only one member.";
  } else {
    description = "Claiming is closed. This panel is locked.";
  }

  return new EmbedBuilder()
    .setColor(round.status === "open" ? 0xB56BDB : 0x777777)
    .setTitle("CLAIM YOUR ROLE BELOW")
    .setDescription(`${description}\n\n${lines.join("\n")}`)
    .addFields({ name: "STATUS", value: statusText, inline: true });
}

function makeRows(round) {
  const buttons = MEMBERS.map((member, index) => {
    const claimed = Boolean(round.claims[index]);
    const enabled = round.status === "open" && !claimed;

    return new ButtonBuilder()
      .setCustomId(`claim:${round.id}:${index}`)
      .setLabel(`${member.name}${claimed ? " ✓" : ""}`)
      .setStyle(claimed ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(!enabled);
  });

  return [
    new ActionRowBuilder().addComponents(buttons.slice(0, 5)),
    new ActionRowBuilder().addComponents(buttons.slice(5))
  ];
}

async function editPanel(round) {
  const channel = await client.channels.fetch(round.channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return;

  const message = await channel.messages.fetch(round.messageId).catch(() => null);
  if (message) {
    await message.edit({
      embeds: [makeEmbed(round)],
      components: makeRows(round)
    });
  }
}

function allMembersClaimed(round) {
  return round.claims.every(Boolean);
}

async function sendFinalLineup(round, channel) {
  if (round.lineupSent || !allMembersClaimed(round)) return;

  round.lineupSent = true;
  round.status = "closed";
  round.closedAt = Date.now();
  saveRounds();

  await editPanel(round);

  const lineup = MEMBERS.map((member, index) =>
    `${member.emoji} ${member.name.toLowerCase()}: <@${round.claims[index].userId}>`
  );

  await channel.send({
    content: `**LINE UP**\n${lineup.join("\n")}`
  });
}

async function handleClaimButton(interaction) {
  const [, roundId, rawIndex] = interaction.customId.split(":");
  const round = rounds[roundId];
  const index = Number(rawIndex);

  if (!round || round.guildId !== interaction.guildId) {
    return interaction.reply({
      content: "This claim panel could not be found.",
      ephemeral: true
    });
  }

  if (round.status !== "open") {
    return interaction.reply({
      content: "Claiming is not open right now.",
      ephemeral: true
    });
  }

  if (!Number.isInteger(index) || index < 0 || index >= MEMBERS.length) {
    return interaction.reply({
      content: "That member button is not valid.",
      ephemeral: true
    });
  }

  if (round.claims.some(claim => claim && claim.userId === interaction.user.id)) {
    return interaction.reply({
      content: "You have already claimed a member. Each person can claim only one.",
      ephemeral: true
    });
  }

  if (round.claims[index]) {
    return interaction.reply({
      content: "Someone has already claimed that member. Please choose another.",
      ephemeral: true
    });
  }

  round.claims[index] = {
    userId: interaction.user.id,
    username: interaction.user.username,
    claimedAt: Date.now()
  };
  saveRounds();

  if (allMembersClaimed(round)) {
    round.status = "closed";
    round.lineupSent = true;
    round.closedAt = Date.now();
    saveRounds();

    await interaction.update({
      embeds: [makeEmbed(round)],
      components: makeRows(round)
    });

    const lineup = MEMBERS.map((member, i) =>
      `${member.emoji} ${member.name.toLowerCase()}: <@${round.claims[i].userId}>`
    );

    await interaction.channel.send({
      content: `**LINE UP**\n${lineup.join("\n")}`
    });
  } else {
    await interaction.update({
      embeds: [makeEmbed(round)],
      components: makeRows(round)
    });

    await interaction.followUp({
      content: `You claimed **${MEMBERS[index].name}**!`,
      ephemeral: true
    });
  }
}

client.once(Events.ClientReady, async readyClient => {
  console.log(`Logged in as ${readyClient.user.tag}`);

  try {
    await registerCommands();
  } catch (error) {
    console.error("Could not register slash commands:", error);
  }

  for (const round of Object.values(rounds)) {
    if (round.status !== "closed") {
      editPanel(round).catch(console.error);
    }
  }
});

client.on(Events.InteractionCreate, async interaction => {
  try {
    if (interaction.isButton() && interaction.customId.startsWith("claim:")) {
      return await handleClaimButton(interaction);
    }

    if (!interaction.isChatInputCommand()) return;

    const guildId = interaction.guildId;

    if (interaction.commandName === "sendroles") {
      if (getActiveRound(guildId)) {
        return interaction.reply({
          content: "There is already a claim panel that has not been closed. Use /closeroles or /resetroles first.",
          ephemeral: true
        });
      }

      const roundId = `${Date.now()}`;
      const round = {
        id: roundId,
        guildId,
        channelId: interaction.channelId,
        messageId: null,
        createdBy: interaction.user.id,
        createdAt: Date.now(),
        status: "waiting",
        lineupSent: false,
        claims: MEMBERS.map(() => null)
      };

      const message = await interaction.channel.send({
        embeds: [makeEmbed(round)],
        components: makeRows(round)
      });

      round.messageId = message.id;
      rounds[roundId] = round;
      saveRounds();

      return interaction.reply({
        content: "Your claim panel has been sent. The buttons are visible but not clickable yet. Use /openroles when you're ready.",
        ephemeral: true
      });
    }

    if (interaction.commandName === "openroles") {
      const round = getActiveRound(guildId);

      if (!round) {
        return interaction.reply({
          content: "There is no unopened panel. Use /sendroles first.",
          ephemeral: true
        });
      }

      if (round.status === "open") {
        return interaction.reply({
          content: "This claim panel is already open.",
          ephemeral: true
        });
      }

      round.status = "open";
      round.openedAt = Date.now();
      saveRounds();
      await editPanel(round);

      return interaction.reply({
        content: "Claiming is now OPEN!",
        ephemeral: true
      });
    }

    if (interaction.commandName === "closeroles") {
      const round = getActiveRound(guildId);

      if (!round) {
        return interaction.reply({
          content: "There is no active claim panel to close.",
          ephemeral: true
        });
      }

      round.status = "closed";
      round.closedAt = Date.now();
      saveRounds();
      await editPanel(round);

      return interaction.reply({
        content: "Claiming is now closed. Existing claims have been kept.",
        ephemeral: true
      });
    }

    if (interaction.commandName === "claimstatus") {
      const round = getLatestRound(guildId);

      if (!round) {
        return interaction.reply({
          content: "No claim panel has been sent yet. Use /sendroles first.",
          ephemeral: true
        });
      }

      return interaction.reply({
        embeds: [makeEmbed(round)],
        ephemeral: true
      });
    }

    if (interaction.commandName === "resetroles") {
      const round = getLatestRound(guildId);

      if (!round) {
        return interaction.reply({
          content: "There is no claim panel to reset.",
          ephemeral: true
        });
      }

      round.claims = MEMBERS.map(() => null);
      round.status = "waiting";
      round.lineupSent = false;
      round.openedAt = null;
      round.closedAt = null;
      saveRounds();
      await editPanel(round);

      return interaction.reply({
        content: "All claims have been cleared. The panel is unopened again. Use /openroles when you're ready.",
        ephemeral: true
      });
    }
  } catch (error) {
    console.error("Interaction error:", error);

    const response = {
      content: "Something went wrong. Please ask an admin to check the bot logs.",
      ephemeral: true
    };

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(response).catch(() => {});
    } else {
      await interaction.reply(response).catch(() => {});
    }
  }
});

process.on("unhandledRejection", console.error);
client.login(process.env.DISCORD_TOKEN);
