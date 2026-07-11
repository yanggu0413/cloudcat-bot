const { EmbedBuilder } = require('discord.js');
const { loadDocument } = require('./mongodb');

async function sendLog(guild, type, embed) {
  if (!guild || !guild.id) return;
  try {
    const logConfigDoc = await loadDocument('system_configs', 'log_channels');
    const guildLogConfig = logConfigDoc?.[guild.id];
    if (guildLogConfig && guildLogConfig[type]) {
      const channel = await guild.client.channels.fetch(guildLogConfig[type]).catch(() => null);
      if (channel && channel.isTextBased()) {
        await channel.send({ embeds: [embed] });
      }
    }
  } catch (e) {
    console.error(`[LogSystem] Failed to send log type ${type} for guild ${guild.id}:`, e);
  }
}

function logSystemEventToChannel(client, title, description, color = 0x3498DB) {
  if (process.env.LOG_CHANNEL_ID && client.isReady()) {
    const log = client.channels.cache.get(process.env.LOG_CHANNEL_ID);
    if (log) {
      const embed = new EmbedBuilder()
        .setTitle(title)
        .setDescription(description)
        .setColor(color)
        .setTimestamp();
      log.send({ embeds: [embed] }).catch(()=>{});
    }
  }
}

module.exports = { 
  sendLog,
  logSystemEventToChannel
};