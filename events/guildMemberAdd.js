const { EmbedBuilder } = require('discord.js');
const { loadDocument } = require('../utils/mongodb');
const { sendLog } = require('../utils/logger');
const generateWelcomeImage = require('../utils/imageGenerator');
const { summarizeError } = require('../utils/errorHandler');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    // 1. 自動身份組
    try {
      const autoRoleDoc = await loadDocument('system_configs', 'autorole');
      const autoRoleConfig = autoRoleDoc?.[member.guild.id];
      if (autoRoleConfig && autoRoleConfig.roleId) {
        const role = member.guild.roles.cache.get(autoRoleConfig.roleId);
        if (role) {
          await member.roles.add(role).catch((err) => console.warn(`無法給予自動身份組:`, summarizeError(err)));

          // Log auto-role
          const logEmbed = new EmbedBuilder()
            .setColor(0x9B59B6)
            .setAuthor({ name: member.user.tag, iconURL: member.user.displayAvatarURL() })
            .setDescription(`🤖 <@${member.id}> 被自動賦予了 <@&${role.id}> 身份組。`)
            .setTimestamp();
          await sendLog(member.guild, 'member', logEmbed);
        }
      }
    } catch (e) {
      console.warn('讀取自動身份組配置失敗:', e);
    }

    // 2. 歡迎訊息
    let config;
    try {
      const doc = await loadDocument('system_configs', 'welcome');
      if (!doc) return;
      config = doc[member.guild.id];
    } catch (e) {
      console.error('讀取歡迎訊息設定時發生錯誤:', e);
      return;
    }

    if (!config || !config.enabled || !config.channel) return;

    const channel = member.guild.channels.cache.get(config.channel);
    if (!channel) return;

    const welcomeText = config.message
      .replaceAll("{user}", `<@${member.id}>`)
      .replaceAll("{userID}", member.id)
      .replaceAll("{time}", new Date().toLocaleString("zh-TW"))
      .replaceAll("{server}", member.guild.name);

    try {
      const avatarURL = member.user.displayAvatarURL({ extension: 'png', size: 256 });
      const backgroundURL = null; 
      const memberCount = member.guild.memberCount;
      
      const imageBuffer = await generateWelcomeImage('welcome', member.user.username, avatarURL, backgroundURL, memberCount, member.guild.name);
      
      const title = (config.title || '✨ 歡迎新成員！')
        .replaceAll("{user}", member.user.username)
        .replaceAll("{userID}", member.id)
        .replaceAll("{time}", new Date().toLocaleString("zh-TW"))
        .replaceAll("{server}", member.guild.name);
      const embed = new EmbedBuilder()
        .setTitle(title)
        .setDescription(welcomeText)
        .setColor(0x57F287) // 綠色代表加入
        .setTimestamp()
        .setFooter({ text: `成員 ID: ${member.id}` });

      let files = [];
      if (imageBuffer) {
        const attachment = { attachment: imageBuffer, name: 'welcome.png' };
        embed.setImage('attachment://welcome.png');
        files.push(attachment);
      } else {
        embed.setThumbnail(avatarURL); // 如果圖片生成失敗，退回使用縮圖
      }

      await channel.send({ content: `<@${member.id}>`, embeds: [embed], files });

      // Log member join
      const logEmbed = new EmbedBuilder()
        .setColor(0x2ECC71)
        .setAuthor({ name: member.user.tag, iconURL: member.user.displayAvatarURL() })
        .setDescription(`✅ <@${member.id}> **加入了伺服器**`)
        .addFields({ name: '帳號創建於', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>` })
        .setFooter({ text: `成員總數: ${member.guild.memberCount}` })
        .setTimestamp();
      await sendLog(member.guild, 'member', logEmbed);
    } catch (err) {
      console.error('發送歡迎訊息失敗:', err);
    }
  }
};
