const { EmbedBuilder } = require('discord.js');
const { sendLog } = require('../utils/logger');

module.exports = {
  name: 'messageUpdate',
  async execute(oldMessage, newMessage) {
    if (!newMessage.guild || newMessage.author?.bot || oldMessage.content === newMessage.content) return;
    const embed = new EmbedBuilder()
      .setColor(0x3498DB)
      .setAuthor({ name: newMessage.author.tag, iconURL: newMessage.author.displayAvatarURL() })
      .setDescription(`✏️ **訊息在 <#${newMessage.channel.id}> 中被編輯**`)
      .addFields(
        { name: '編輯前', value: `\`\`\`${(oldMessage.content || ' ').slice(0, 1000)}\`\`\`` },
        { name: '編輯後', value: `\`\`\`${(newMessage.content || ' ').slice(0, 1000)}\`\`\`` }
      )
      .setFooter({ text: `使用者 ID: ${newMessage.author.id}` })
      .setTimestamp();
    await sendLog(newMessage.guild, 'message', embed);
  }
};
