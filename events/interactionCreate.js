const { MessageFlags } = require('discord.js');
const { loadDocument, saveDocument } = require('../utils/mongodb');
const { checkBanned } = require('../modules/GlobalBlacklist');
const { sendError } = require('../utils/errorHandler');
const { logSystemEventToChannel } = require('../utils/logger');

async function incrementCommandUsage() {
  try {
    const usageDoc = await loadDocument('system_configs', 'command_usage') || { count: 0 };
    const commandUsageCount = (usageDoc.count || 0) + 1;
    await saveDocument('system_configs', 'command_usage', { count: commandUsageCount });
  } catch (e) {
    console.error('更新指令使用次數失敗:', e);
  }
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    const guildId = interaction.guildId;
    let musicEnabled = true;

    if (guildId) {
      try {
        const guildDoc = await loadDocument('guilds', guildId);
        if (guildDoc && guildDoc.settings && guildDoc.settings.musicEnabled === false) {
          musicEnabled = false;
        }
      } catch (e) {}
    }

    // 檢查是否為音樂相關指令或按鈕
    const isMusicCommand = interaction.commandName === '音樂' || interaction.commandName === 'play';
    const isMusicComponent = interaction.customId && interaction.customId.startsWith('music:');

    if ((isMusicCommand || isMusicComponent) && !musicEnabled) {
      const replyPayload = { 
        content: '❌ **本伺服器的管理員已透過網頁控制台關閉了「音樂系統」功能！**\n如需使用，請聯繫管理員至後台重新開啟。', 
        flags: MessageFlags.Ephemeral
      };
      if (interaction.deferred || interaction.replied) {
        return await interaction.followUp(replyPayload).catch(() => {});
      } else {
        return await interaction.reply(replyPayload).catch(() => {});
      }
    }

    if (client.music?.enabled && typeof client.music.handleInteraction === 'function') {
      const handled = await client.music.handleInteraction(interaction).catch(() => false);
      if (handled) return;
    }

    if (!interaction.isChatInputCommand()) return;
    const commandName = interaction.commandName.toLowerCase();
    if (await checkBanned(interaction)) return;

    if (['ban', 'unban'].includes(commandName)) {
      const banModuleCmd = require('../modules/ban.js');
      const Message = {
        author: interaction.user,
        member: interaction.member,
        reply: async (options) => await interaction.reply({ ...options, flags: MessageFlags.Ephemeral }),
        client: interaction.client
      };
      const userId = interaction.options.getString('使用者')?.replace(/[<@!>]/g, '');
      const reason = interaction.options.getString('原因') || '未提供原因';
      const args = commandName === 'ban' ? [userId, reason] : [userId];
      try { 
        await banModuleCmd.execute(Message, args, interaction.client, commandName); 
      } catch (err) { 
        console.error('互動封鎖指令失敗:', err); 
        sendError(interaction, err, 'Ban'); 
      }
      return;
    }

    const cmd = client.slashCommands.get(interaction.commandName);
    if (!cmd) return;

    try {
      await cmd.execute(interaction, client);
      await incrementCommandUsage();
      
      const argsStr = interaction.options.data.map(opt => `${opt.name}:${opt.value}`).join(' ') || '無參數';
      logSystemEventToChannel(client, ':keyboard: 指令使用', 
        `**指令**：\n\`/${interaction.commandName} ${argsStr}\`\n\n**使用者名稱**：\n\`${interaction.user.username}\`\n\n**使用者ID**：\n\`${interaction.user.id}\``, 
        0x3498DB);
    } catch (err) {
      console.error(`指令錯誤 ${interaction.commandName}:`, err);
      sendError(interaction, err, '指令失敗');
    }
  }
};
