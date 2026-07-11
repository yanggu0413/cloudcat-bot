const { EmbedBuilder } = require('discord.js');
const { loadDocument } = require('../utils/mongodb');
const { sendLog } = require('../utils/logger');
const { logSystemEventToChannel } = require('../utils/logger');

module.exports = {
  name: 'messageDelete',
  async execute(message, client) {
    if (!message.guild || message.author?.bot) return;

    // 1. 抓鬼系統 (Ghost Ping Detection)
    try {
      const config = await loadDocument('system_configs', 'ghost_ping_config');
      if (config?.[message.guild.id]?.enabled) {
        const mentions = message.mentions.users.filter(u => u.id !== message.author.id);
        if (mentions.size > 0) {
          const embed = new EmbedBuilder()
            .setTitle('👻 抓鬼偵測 (Ghost Ping)')
            .setDescription(`有人標註後秒刪訊息！不要躲了喵！`)
            .setColor(0xED4245)
            .addFields(
              { name: '抓到你了', value: `<@${message.author.id}>`, inline: true },
              { name: '被標註的人', value: mentions.map(u => `<@${u.id}>`).join(', '), inline: true },
              { name: '訊息內容', value: message.content || '(無文字內容)' }
            )
            .setTimestamp();
          
          await message.channel.send({ embeds: [embed] }).catch(() => {});

          // Log ghost ping to mod log
          const logEmbed = new EmbedBuilder()
            .setColor(0xED4245)
            .setAuthor({ name: message.author.tag, iconURL: message.author.displayAvatarURL() })
            .setDescription(`👻 **抓到鬼！ (Ghost Ping)**`)
            .addFields(
              { name: '發送者', value: `<@${message.author.id}>`, inline: true },
              { name: '頻道', value: `<#${message.channel.id}>`, inline: true },
              { name: '訊息內容', value: (message.content || '(無文字內容)').slice(0, 1000) }
            );
          await sendLog(message.guild, 'mod', logEmbed);
          logSystemEventToChannel(client, ':ghost: 抓鬼偵測', 
            `**攔截頻道**：\n<#${message.channel.id}>\n\n**發送者**：\n\`${message.author.username}\`\n\n**被標註者**：\n\`${mentions.map(u => u.username).join(', ')}\``, 
            0xED4245);
          
          return; // 已經作為 Ghost Ping 處理了，就不需要再發一般的刪除日誌
        }
      }
    } catch (e) { 
      console.error('抓鬼偵測發生錯誤:', e); 
    }

    // 2. 一般訊息刪除記錄
    if (message.content?.includes('成功簽到')) return;

    const embed = new EmbedBuilder()
      .setColor(0xFF470F)
      .setAuthor({ name: message.author.tag, iconURL: message.author.displayAvatarURL() })
      .setDescription(`🗑️ **訊息在 <#${message.channel.id}> 中被刪除**\n${message.content || '*(訊息無文字內容)*'}`)
      .setFooter({ text: `使用者 ID: ${message.author.id}` })
      .setTimestamp();
    if (message.attachments.size > 0) {
      embed.addFields({ name: '附件', value: message.attachments.map(a => a.name).join('\n') });
    }
    await sendLog(message.guild, 'message', embed);
  }
};
