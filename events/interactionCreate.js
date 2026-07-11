const { MessageFlags, EmbedBuilder, ChannelType, ButtonStyle, ActionRowBuilder, ButtonBuilder, PermissionFlagsBits } = require('discord.js');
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
    // 處理 AI 日記助手 Modal 提交
    if (interaction.isModalSubmit() && interaction.customId.startsWith('diary_')) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const topic = interaction.fields.getTextInputValue('diary_topic');
      const words = parseInt(interaction.fields.getTextInputValue('diary_words'), 10) || 300;
      const details = interaction.fields.getTextInputValue('diary_details') || '無';

      try {
        const path = require('path');
        const fs = require('fs');
        const { generateAIResponse } = require('../modules/aiAgent');
        const { getCollection } = require('../utils/mongodb');

        const PROMPT_PATH = path.join(__dirname, '../prompt.txt');
        let promptText = '';
        try {
          promptText = fs.existsSync(PROMPT_PATH) ? fs.readFileSync(PROMPT_PATH, 'utf8') : '';
        } catch (e) {}

        const preamble = promptText + "\n\n你現在是「雲喵」AI 日記助手。你的任務是幫使用者撰寫情感細膩、可愛有貓娘風格的第一人稱繁體中文日記。必須多用喵、喵嗚，語氣傲嬌溫柔且帶有台灣網路社群感，適量加入顏文字或表情符號。";

        const prompt = `請幫我將以下提供的主題與細節，寫成一篇精美、富有情感、以第一人稱「我」視角的繁體中文個人日記。
要求字數大約：${words} 字。
寫作風格請完全遵循「雲喵」的口吻與個性（傲嬌可愛、帶有台灣口語、尾綴常加喵或喵嗚、愛用表情符號）。

日記資訊：
- 日記主題：${topic}
- 日記細節：${details}

請直接輸出日記的內文，不要有任何多餘的引導文字或標題。`;

        const aiRes = await generateAIResponse({
          preamble: preamble,
          message: prompt,
          temperature: 0.8
        });

        const diaryContent = String(aiRes.text || aiRes).trim();

        // 儲存至資料庫
        const col = await getCollection('user_diaries');
        await col.insertOne({
          userId: interaction.user.id,
          topic: topic,
          content: diaryContent,
          created: Date.now()
        });

        const embed = new EmbedBuilder()
          .setTitle(`📝 AI 幫你寫的日記：${topic}`)
          .setDescription(diaryContent.slice(0, 4000))
          .setColor(0x3498db)
          .setTimestamp()
          .setFooter({ text: '日記已成功保存至您的白雲記憶館！' });

        return await interaction.editReply({ embeds: [embed] });
      } catch (err) {
        console.error('AI 日記助手失敗:', err);
        return await interaction.editReply('❌ AI 日記助手在撰寫日記時發生錯誤，請再試一次。');
      }
    }

    // 🎟️ 處理客服單建立 (Ticket Creation)
    if (interaction.isButton() && interaction.customId === 'ticket_create') {
      const guild = interaction.guild;
      if (!guild) return;

      let config = await loadDocument('system_configs', 'ticket_config') || {};
      const guildConfig = config[interaction.guildId];
      if (!guildConfig) {
        return await interaction.reply({ content: '❌ 此伺服器的客服單系統尚未配置完成，請聯絡管理員。', flags: MessageFlags.Ephemeral });
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      // 檢查使用者是否已開啟過客服單
      const usernameClean = interaction.user.username.toLowerCase().slice(0, 15);
      const existingChannel = guild.channels.cache.find(c => c.name === `ticket-${usernameClean}` || c.name.startsWith(`ticket-${interaction.user.id}`));
      if (existingChannel) {
        return await interaction.editReply({ content: `❌ 您已經開啟過客服單了：<#${existingChannel.id}>` });
      }

      try {
        const overwrites = [
          {
            id: guild.roles.everyone.id,
            deny: [PermissionFlagsBits.ViewChannel]
          },
          {
            id: interaction.user.id,
            allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
          },
          {
            id: interaction.client.user.id,
            allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels]
          }
        ];

        if (guildConfig.roleId) {
          overwrites.push({
            id: guildConfig.roleId,
            allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
          });
        }

        const ticketChannel = await guild.channels.create({
          name: `ticket-${usernameClean}`,
          type: ChannelType.GuildText,
          parent: guildConfig.categoryId,
          permissionOverwrites: overwrites
        });

        const welcomeEmbed = new EmbedBuilder()
          .setTitle(`🎟️ 客服單 - ${interaction.user.username}`)
          .setDescription('您好！請在此留下您的問題，客服團隊會盡快協助您。\n點擊下方按鈕可關閉此客服單。')
          .setColor(0x2ecc71)
          .setTimestamp();

        const closeRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('ticket_close')
            .setLabel('🔒 關閉客服單')
            .setStyle(ButtonStyle.Danger)
        );

        await ticketChannel.send({
          content: `<@${interaction.user.id}> 您的客服單已建立！`,
          embeds: [welcomeEmbed],
          components: [closeRow]
        });

        // 發送日誌到指定頻道
        if (guildConfig.logChannelId) {
          const logChannel = await guild.channels.fetch(guildConfig.logChannelId).catch(() => null);
          if (logChannel && logChannel.isTextBased()) {
            const logEmbed = new EmbedBuilder()
              .setTitle('🎟️ 客服單開啟')
              .setDescription(`**使用者**: <@${interaction.user.id}>\n**頻道**: <#${ticketChannel.id}>`)
              .setColor(0x2ecc71)
              .setTimestamp();
            await logChannel.send({ embeds: [logEmbed] }).catch(() => {});
          }
        }

        return await interaction.editReply({ content: `✅ 客服單已成功建立：<#${ticketChannel.id}>` });
      } catch (err) {
        console.error('創建客服單頻道失敗:', err);
        return await interaction.editReply({ content: '❌ 創建客服單時發生錯誤，請聯絡管理員確認權限。' });
      }
    }

    // 🔒 處理客服單關閉 (Ticket Close)
    if (interaction.isButton() && interaction.customId === 'ticket_close') {
      const channel = interaction.channel;
      if (!channel) return;

      // 檢查是否為 ticket 頻道
      if (!channel.name.startsWith('ticket-')) {
        return await interaction.reply({ content: '❌ 此指令只能在客服單頻道中使用。', flags: MessageFlags.Ephemeral });
      }

      await interaction.reply({ content: '🔒 客服單已關閉，本頻道將在 5 秒後自動刪除...' });

      // 發送日誌到指定頻道
      try {
        let config = await loadDocument('system_configs', 'ticket_config') || {};
        const guildConfig = config[interaction.guildId];
        if (guildConfig && guildConfig.logChannelId) {
          const logChannel = await guild.channels.fetch(guildConfig.logChannelId).catch(() => null);
          if (logChannel && logChannel.isTextBased()) {
            const logEmbed = new EmbedBuilder()
              .setTitle('🎟️ 客服單關閉')
              .setDescription(`**關閉操作者**: <@${interaction.user.id}>\n**頻道名稱**: \`${channel.name}\``)
              .setColor(0xe74c3c)
              .setTimestamp();
            await logChannel.send({ embeds: [logEmbed] }).catch(() => {});
          }
        }
      } catch (e) {}

      setTimeout(async () => {
        await channel.delete().catch(() => {});
      }, 5000);
      return;
    }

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
