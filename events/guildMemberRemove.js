const { EmbedBuilder } = require('discord.js');
const { loadDocument } = require('../utils/mongodb');
const { sendLog } = require('../utils/logger');
const generateWelcomeImage = require('../utils/imageGenerator');

module.exports = {
  name: 'guildMemberRemove',
  async execute(member) {
    let config;
    try {
      const doc = await loadDocument('system_configs', 'leave');
      if (!doc) return;
      config = doc[member.guild.id];
    } catch (e) {
      console.error('讀取離開訊息設定時發生錯誤:', e);
      return;
    }

    if (!config || !config.enabled || !config.channel) return;

    const channel = member.guild.channels.cache.get(config.channel);
    if (!channel) return;

    const leaveText = config.message
      .replaceAll("{user}", `<@${member.id}>`)
      .replaceAll("{userID}", member.id)
      .replaceAll("{time}", new Date().toLocaleString("zh-TW"))
      .replaceAll("{server}", member.guild.name);

    try {
      const type = 'leave'; 
      const avatarURL = member.user.displayAvatarURL({ extension: 'png', size: 256 });
      const backgroundURL = null; 
      
      const imageBuffer = await generateWelcomeImage(type, member.user.username, avatarURL, backgroundURL, 0, member.guild.name);
      
      const title = (config.title || '👋 成員離開了')
        .replaceAll("{user}", member.user.tag) 
        .replaceAll("{userID}", member.id)
        .replaceAll("{time}", new Date().toLocaleString("zh-TW"))
        .replaceAll("{server}", member.guild.name);
      const color = 0xED4245; 

      const embed = new EmbedBuilder()
        .setTitle(title)
        .setDescription(leaveText)
        .setColor(color) 
        .setTimestamp()
        .setFooter({ text: `成員 ID: ${member.id}` });

      let files = [];
      if (imageBuffer) {
        const attachment = { attachment: imageBuffer, name: 'leave.png' };
        embed.setImage('attachment://leave.png');
        files.push(attachment);
      } else {
        embed.setThumbnail(avatarURL); 
      }

      await channel.send({ embeds: [embed], files });

      // Log member leave
      const logEmbed = new EmbedBuilder()
        .setColor(0xC70039)
        .setAuthor({ name: member.user.tag, iconURL: member.user.displayAvatarURL() })
        .setDescription(`❌ <@${member.id}> **離開了伺服器**`)
        .setFooter({ text: `成員總數: ${member.guild.memberCount}` })
        .setTimestamp();
      await sendLog(member.guild, 'member', logEmbed);
    } catch (err) {
      console.error('發送離開訊息失敗:', err);
    }
  }
};
