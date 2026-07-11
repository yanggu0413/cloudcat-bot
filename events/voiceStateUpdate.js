const { EmbedBuilder } = require('discord.js');
const { sendLog } = require('../utils/logger');
const tempVoiceHandler = require('../modules/tempVoice.js');

module.exports = {
  name: 'voiceStateUpdate',
  async execute(oldState, newState, client) {
    // 1. 音樂系統的語音更新
    if (client.music?.enabled && typeof client.music.handleVoiceStateUpdate === 'function') {
      await client.music.handleVoiceStateUpdate(oldState, newState).catch(() => {});
    }
    
    // 2. 臨時語音房系統
    await tempVoiceHandler(oldState, newState);

    // 3. 語音狀態日誌記錄
    const user = newState.member;
    if (!user || user.user.bot) return;

    if (!oldState.channel && newState.channel) {
      const embed = new EmbedBuilder()
        .setColor(0x2ECC71)
        .setAuthor({ name: user.user.tag, iconURL: user.user.displayAvatarURL() })
        .setDescription(`🎤 <@${user.id}> **加入了語音頻道** <#${newState.channel.id}>`);
      await sendLog(newState.guild, 'voice', embed);
    }
    else if (oldState.channel && !newState.channel) {
      const embed = new EmbedBuilder()
        .setColor(0xE74C3C)
        .setAuthor({ name: user.user.tag, iconURL: user.user.displayAvatarURL() })
        .setDescription(`🔇 <@${user.id}> **離開了語音頻道** <#${oldState.channel.id}>`);
      await sendLog(oldState.guild, 'voice', embed);
    }
    else if (oldState.channel && newState.channel && oldState.channel.id !== newState.channel.id) {
      const embed = new EmbedBuilder()
        .setColor(0x3498DB)
        .setAuthor({ name: user.user.tag, iconURL: user.user.displayAvatarURL() })
        .setDescription(`🔁 <@${user.id}> **從 <#${oldState.channel.id}> 移動至 <#${newState.channel.id}>**`);
      await sendLog(newState.guild, 'voice', embed);
    }
  }
};
