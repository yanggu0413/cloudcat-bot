const { EmbedBuilder } = require('discord.js');
const { sendLog } = require('../utils/logger');

module.exports = {
  name: 'guildMemberUpdate',
  async execute(oldMember, newMember) {
    // 1. 暱稱變更
    if (oldMember.nickname !== newMember.nickname) {
      const embed = new EmbedBuilder()
        .setColor(0xE67E22)
        .setAuthor({ name: newMember.user.tag, iconURL: newMember.user.displayAvatarURL() })
        .setDescription(`👤 **成員暱稱變更**`)
        .addFields(
          { name: '成員', value: `<@${newMember.id}>`, inline: true },
          { name: '變更前', value: oldMember.nickname || '無', inline: true },
          { name: '變更後', value: newMember.nickname || '無', inline: true }
        )
        .setFooter({ text: `成員 ID: ${newMember.id}` })
        .setTimestamp();
      await sendLog(newMember.guild, 'member', embed);
    }

    // 2. 身分組變更
    const oldRoles = oldMember.roles.cache;
    const newRoles = newMember.roles.cache;
    if (oldRoles.size !== newRoles.size) {
      const addedRoles = newRoles.filter(role => !oldRoles.has(role.id));
      const removedRoles = oldRoles.filter(role => !newRoles.has(role.id));
      if (addedRoles.size > 0 || removedRoles.size > 0) {
        const embed = new EmbedBuilder()
          .setColor(0x9B59B6)
          .setAuthor({ name: newMember.user.tag, iconURL: newMember.user.displayAvatarURL() })
          .setDescription(`🎭 **成員身份組變更**`)
          .addFields({ name: '成員', value: `<@${newMember.id}>` })
          .setFooter({ text: `成員 ID: ${newMember.id}` })
          .setTimestamp();
        if (addedRoles.size > 0) embed.addFields({ name: '新增的身份組', value: addedRoles.map(r => `<@&${r.id}>`).join(' ') });
        if (removedRoles.size > 0) embed.addFields({ name: '移除的身份組', value: removedRoles.map(r => `<@&${r.id}>`).join(' ') });
        await sendLog(newMember.guild, 'member', embed);
      }
    }
  }
};
