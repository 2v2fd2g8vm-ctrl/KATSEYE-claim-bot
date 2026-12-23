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
} = require("discord.js");

const REQUIRED = ["DISCORD_TOKEN", "CLIENT_ID"];
for (const key of REQUIRED) {
  if (!process.env[key]) {
    console.error(`Missing ${key}. Add it to your host environment variables.`);
    process.exit(1);
  }
}

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID || "";
const MAIN_IMAGE_URL = "https://i.ibb.co/8n0WcGdf/IMG-4463.jpg" ;
const BACKUP_IMAGE_URL = "https://i.ibb.co/zhyC59Sz/IMG-4462.jpg" ;

const MEMBERS = [
  { name: "Daniela" },
  { name: "Lara" },
  { name: "Megan" },
  { name: "Sophia" },
  { name: "Yoonchae" },
];
const BACKUP_LIMIT = 5;

const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "claims.json");
fs.mkdirSync(DATA_DIR, { recursive: true });

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch (err) {
    console.error("Could not read claims data:", err);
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
  const state = data.guilds[guildId];
  if (!state.claims) state.claims = {};
  if (!state.backups) state.backups = [];
  return state;
}
function userHasMember(state, userId) {
  return Object.values(state.claims).some((claim) => claim?.userId === userId);
}
function userHasBackup(state, userId) {
  return state.backups.some((claim) => claim.userId === userId);
}
function allMembersClaimed(state) {
  return MEMBERS.every((m) => Boolean(state.claims[m.name]));
}
function memberRows(state) {
  const first = new ActionRowBuilder();
  const second = new ActionRowBuilder();
  MEMBERS.forEach((member, index) => {
    const claim = state.claims[member.name];
    const button = new ButtonBuilder()
      .setCustomId(`member:${member.name}`)
      .setStyle(claim ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setLabel(claim ? `${member.name} — TAKEN` : member.name)
      .setDisabled(!state.isOpen || Boolean(claim));
    if (member.emoji) button.setEmoji(member.emoji);
    (index < 5 ? first : second).addComponents(button);
  });
  const rows = [first, second];
  const backupFull = state.backups.length >= BACKUP_LIMIT;
  const backupRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("backup:claim")
      .setStyle(ButtonStyle.Primary)
      .setLabel(`CLAIM BACKUP SPOT (${state.backups.length}/${BACKUP_LIMIT})`)
      .setDisabled(!state.isOpen || backupFull)
  );
  rows.push(backupRow);
  return rows;
}
function panelEmbeds(state) {
  const mainLines = MEMBERS.map((m) => {
    const claim = state.claims[m.name];
    return claim ? `${m.emoji} **${m.name}** — <@${claim.userId}>` : `${m.emoji} **${m.name}** — Available`;
  });
  const backupLines = state.backups.length
    ? state.backups.map((b, i) => `**Backup ${i + 1}:** <@${b.userId}>`).join("\n")
    : "No backup spots have been claimed yet.";
  const main = new EmbedBuilder()
    .setColor(0xB9A1E8)
    .setTitle("CLAIM YOUR ROLE BELOW")
    .setDescription("Click a button below to claim a member. Each person may claim only one spot. Choose wisely!\n\n" + mainLines.join("\n"));
  if (MAIN_IMAGE_URL) main.setImage(MAIN_IMAGE_URL);
  const backup = new EmbedBuilder()
    .setColor(0xB9A1E8)
    .setTitle("CLAIM BACKUPS HERE")
    .setDescription("Didn't get a member? Try for a backup spot! People who claimed a main member cannot claim a backup.\n\n" + backupLines);
  if (BACKUP_IMAGE_URL) backup.setImage(BACKUP_IMAGE_URL);
  if (!state.isOpen) {
    main.setFooter({ text: "Claiming is currently closed. The host will open it soon." });
  } else if (allMembersClaimed(state)) {
    main.setFooter({ text: "All main members have been claimed. Backup spots may still be available." });
  } else {
    main.setFooter({ text: "Claiming is OPEN." });
  }
  return [main, backup];
}
async function updatePanel(client, guildId) {
  const state = guildState(guildId);
  if (!state.channelId || !state.panelMessageId) return;
  try {
    const channel = await client.channels.fetch(state.channelId);
    if (!channel || !channel.isTextBased()) return;
    const message = await channel.messages.fetch(state.panelMessageId);
    await message.edit({ embeds: panelEmbeds(state), components: memberRows(state) });
  } catch (err) {
    console.error("Could not update claim panel:", err);
  }
}
function finalLineupText(state) {
  const lines = MEMBERS.map((m) => `${m.emoji} **${m.name}:** <@${state.claims[m.name].userId}>`);
  const backupLines = state.backups.length
    ? state.backups.map((b, i) => `**Backup ${i + 1}:** <@${b.userId}>`)
    : ["No backups claimed."];
  return `@ FINAL LINEUP\n\n${lines.join("\n")}\n\n**BACKUPS (${state.backups.length}/${BACKUP_LIMIT})**\n${backupLines.join("\n")}`;
}
const commands = [
  new SlashCommandBuilder().setName("sendroles").setDescription("Send a closed member and backup claiming panel").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("openroles").setDescription("Open the member and backup claiming buttons").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("closeroles").setDescription("Close all claiming buttons").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("claimstatus").setDescription("Show the current member and backup claims").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("resetroles").setDescription("Reset the current panel and close claiming").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
].map((c) => c.toJSON());

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  if (GUILD_ID) {
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
    console.log(`Registered slash commands in guild ${GUILD_ID}.`);
  } else {
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
    console.log("Registered global slash commands (may take time to appear).");
  }
}

client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const state = guildState(interaction.guildId);

      if (interaction.commandName === "sendroles") {
        const message = await interaction.channel.send({
          embeds: panelEmbeds({ ...state, isOpen: false, claims: {}, backups: [] }),
          components: memberRows({ ...state, isOpen: false, claims: {}, backups: [] }),
        });
        state.isOpen = false;
        state.channelId = interaction.channelId;
        state.panelMessageId = message.id;
        state.claims = {};
        state.backups = [];
        state.finalSent = false;
        saveData();
        await interaction.reply({ content: "Claim panel sent! It is closed until you use `/openroles`.", ephemeral: true });
        return;
      }

      if (!state.panelMessageId) {
        await interaction.reply({ content: "There isn't a claim panel yet. Use `/sendroles` first.", ephemeral: true });
        return;
      }

      if (interaction.commandName === "openroles") {
        state.isOpen = true;
        saveData();
        await updatePanel(client, interaction.guildId);
        await interaction.reply({ content: "Claiming is now OPEN!", ephemeral: true });
        return;
      }

      if (interaction.commandName === "closeroles") {
        state.isOpen = false;
        saveData();
        await updatePanel(client, interaction.guildId);
        await interaction.reply({ content: "Claiming is now CLOSED. Existing claims were kept.", ephemeral: true });
        return;
      }

      if (interaction.commandName === "resetroles") {
        state.isOpen = false;
        state.claims = {};
        state.backups = [];
        state.finalSent = false;
        saveData();
        await updatePanel(client, interaction.guildId);
        await interaction.reply({ content: "Claims have been reset. The panel is closed again.", ephemeral: true });
        return;
      }

      if (interaction.commandName === "claimstatus") {
        const claimed = MEMBERS.filter((m) => state.claims[m.name]).length;
        const backupList = state.backups.length
          ? state.backups.map((b, i) => `${i + 1}. <@${b.userId}>`).join("\n")
          : "None";
        await interaction.reply({
          content: `**Panel:** ${state.isOpen ? "OPEN" : "CLOSED"}\n**Main members:** ${claimed}/6\n${MEMBERS.map((m) => `${m.emoji} ${m.name}: ${state.claims[m.name] ? `<@${state.claims[m.name].userId}>` : "Available"}`).join("\n")}\n\n**Backups:** ${state.backups.length}/${BACKUP_LIMIT}\n${backupList}`,
          ephemeral: true,
        });
        return;
      }
    }

    if (interaction.isButton()) {
      const state = guildState(interaction.guildId);
      if (!state.isOpen) {
        await interaction.reply({ content: "Claiming is currently closed. Please wait for the host to open it.", ephemeral: true });
        return;
      }

      if (interaction.customId.startsWith("member:")) {
        const memberName = interaction.customId.slice("member:".length);
        const member = MEMBERS.find((m) => m.name === memberName);
        if (!member) {
          await interaction.reply({ content: "That member option could not be found.", ephemeral: true });
          return;
        }
        if (state.claims[memberName]) {
          await interaction.reply({ content: `${memberName} is already taken.`, ephemeral: true });
          return;
        }
        if (userHasMember(state, interaction.user.id)) {
          await interaction.reply({ content: "You have already claimed a main member. You can only claim one spot.", ephemeral: true });
          return;
        }
        if (userHasBackup(state, interaction.user.id)) {
          await interaction.reply({ content: "You already claimed a backup spot, so you cannot claim a main member too.", ephemeral: true });
          return;
        }

        await interaction.deferReply({ ephemeral: true });
        await interaction.editReply("Claim processing...");
        state.claims[memberName] = { userId: interaction.user.id, username: interaction.user.username, claimedAt: Date.now() };
        saveData();
        await updatePanel(client, interaction.guildId);
        await interaction.editReply(`Success! You claimed **${memberName}** ${member.emoji}`);
        if (allMembersClaimed(state) && !state.finalSent) {
          state.finalSent = true;
          saveData();
          const channel = await client.channels.fetch(state.channelId);
          if (channel && channel.isTextBased()) {
            await channel.send({ content: finalLineupText(state), allowedMentions: { parse: [], users: [...Object.values(state.claims).map((c) => c.userId), ...state.backups.map((b) => b.userId)] } });
          }
        }
        return;
      }

      if (interaction.customId === "backup:claim") {
        if (state.backups.length >= BACKUP_LIMIT) {
          await interaction.reply({ content: "All five backup spots are already taken.", ephemeral: true });
          return;
        }
        if (userHasMember(state, interaction.user.id)) {
          await interaction.reply({ content: "You already claimed a main member, so you cannot claim a backup spot.", ephemeral: true });
          return;
        }
        if (userHasBackup(state, interaction.user.id)) {
          await interaction.reply({ content: "You already claimed a backup spot. Each person can claim only one.", ephemeral: true });
          return;
        }
        await interaction.deferReply({ ephemeral: true });
        await interaction.editReply("Claim processing...");
        state.backups.push({ userId: interaction.user.id, username: interaction.user.username, claimedAt: Date.now() });
        saveData();
        await updatePanel(client, interaction.guildId);
        await interaction.editReply(`Success! You claimed backup spot ${state.backups.length}/${BACKUP_LIMIT}.`);
        return;
      }
    }
  } catch (err) {
    console.error("Interaction error:", err);
    if (interaction.isRepliable()) {
      const message = "Something went wrong. Please ask an admin to check the bot logs.";
      try {
        if (interaction.deferred || interaction.replied) await interaction.followUp({ content: message, ephemeral: true });
        else await interaction.reply({ content: message, ephemeral: true });
      } catch {}
    }
  }
});

(async () => {
  try {
    await registerCommands();
    await client.login(TOKEN);
  } catch (err) {
    console.error("Startup error:", err);
    process.exit(1);
  }
})();
