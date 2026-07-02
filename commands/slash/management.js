const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ChannelType, MessageFlags, ModalBuilder, TextInputBuilder, ActionRowBuilder, TextInputStyle } = require('discord.js');
const { loadDocument, saveDocument } = require('../../utils/mongodb');
const { Collection } = require('discord.js');
const { sendLog } = require('../../utils/logger.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('管理')
    .setDescription('伺服器綜合管理與設置中心')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    // --- 連結過濾 ---
    .addSubcommandGroup(group =>
      group.setName('連結過濾')
        .setDescription('設定特定頻道的網址攔截功能')
        .addSubcommand(sub =>
          sub.setName('設定')
            .setDescription('啟用或關閉連結過濾')
            .addBooleanOption(o => o.setName('狀態').setDescription('開啟/關閉').setRequired(true))
        )
        .addSubcommand(sub =>
          sub.setName('頻道管理')
            .setDescription('新增或移除過濾頻道')
            .addChannelOption(o => o.setName('頻道').setDescription('選擇頻道').addChannelTypes(ChannelType.GuildText).setRequired(true))
            .addStringOption(o => o.setName('操作').setDescription('新增或移除').setRequired(true).addChoices({name:'新增',value:'add'},{name:'移除',value:'remove'}))
        )
        .addSubcommand(sub => sub.setName('狀態').setDescription('查看連結過濾的當前配置'))
    )
    // --- 日誌系統 ---
    .addSubcommandGroup(group =>
      group.setName('日誌設定')
        .setDescription('設定各類事件的日誌頻道')
        .addSubcommand(sub => sub.setName('成員').setDescription('設定成員加入/離開/變更的日誌').addChannelOption(o => o.setName('頻道').setDescription('選擇日誌頻道 (留空則關閉)').setRequired(false)))
        .addSubcommand(sub => sub.setName('訊息').setDescription('設定訊息編輯/刪除的日誌').addChannelOption(o => o.setName('頻道').setDescription('選擇日誌頻道 (留空則關閉)').setRequired(false)))
        .addSubcommand(sub => sub.setName('語音').setDescription('設定語音頻道活動的日誌').addChannelOption(o => o.setName('頻道').setDescription('選擇日誌頻道 (留空則關閉)').setRequired(false)))
        .addSubcommand(sub => sub.setName('管理').setDescription('設定管理員操作 (踢出/封鎖) 的日誌').addChannelOption(o => o.setName('頻道').setDescription('選擇日誌頻道 (留空則關閉)').setRequired(false)))
    )
    // --- 警告設定 ---
    .addSubcommandGroup(group =>
      group.setName('警告設定')
        .setDescription('設定自動警告懲處規則')
        .addSubcommand(sub =>
          sub.setName('設定')
            .setDescription('設定警告達到一定次數後的自動懲處')
            .addIntegerOption(o => o.setName('觸發次數').setDescription('警告達到幾次時觸發 (0為關閉)').setRequired(true).setMinValue(0))
            .addStringOption(o => o.setName('懲罰動作').setDescription('要執行的懲罰').setRequired(true).addChoices(
              { name: '禁言 (Timeout)', value: 'timeout' }, { name: '踢出 (Kick)', value: 'kick' }, { name: '封鎖 (Ban)', value: 'ban' }
            ))
            .addIntegerOption(o => o.setName('禁言時長').setDescription('如果選擇禁言，禁言多少分鐘 (1-40320)').setRequired(false).setMinValue(1).setMaxValue(40320))
        )
        .addSubcommand(sub => sub.setName('狀態').setDescription('查看當前的自動懲處設定'))
    )
    // --- 伺服器設定 ---
    .addSubcommandGroup(group =>
      group.setName('伺服器設定')
        .setDescription('設置歡迎、離開、自動身份組、抓鬼、防洗頻、生日提醒')
        .addSubcommand(sub =>
          sub.setName('歡迎頻道')
            .setDescription('設置成員加入時的訊息')
            .addChannelOption(o => o.setName('頻道').setDescription('選擇頻道').addChannelTypes(ChannelType.GuildText).setRequired(true))
            .addBooleanOption(o => o.setName('啟用').setDescription('是否啟用').setRequired(true))
        )
        .addSubcommand(sub =>
          sub.setName('離開頻道')
            .setDescription('設置成員離開時的訊息')
            .addChannelOption(o => o.setName('頻道').setDescription('選擇頻道').addChannelTypes(ChannelType.GuildText).setRequired(true))
            .addBooleanOption(o => o.setName('啟用').setDescription('是否啟用').setRequired(true))
        )
        .addSubcommand(sub =>
          sub.setName('自動身份組')
            .setDescription('設置新成員加入時獲取的身份組')
            .addRoleOption(o => o.setName('身份組').setDescription('選擇身份組').setRequired(true))
        )
        .addSubcommand(sub =>
          sub.setName('抓鬼設定')
            .setDescription('開啟或關閉抓鬼偵測 (Ghost Ping)')
            .addBooleanOption(o => o.setName('狀態').setDescription('是否啟用').setRequired(true))
        )
        .addSubcommand(sub =>
          sub.setName('防洗頻')
            .setDescription('設定防洗頻功能開關')
            .addStringOption(o => o.setName('狀態').setDescription('開啟或關閉').setRequired(true).addChoices({name:'開啟',value:'on'},{name:'關閉',value:'off'}))
        )
        .addSubcommand(sub =>
          sub.setName('生日提醒頻道')
            .setDescription('設定生日祝福發送的頻道')
            .addChannelOption(o => o.setName('頻道').setDescription('選擇頻道').setRequired(true))
        )
        .addSubcommand(sub =>
          sub.setName('生日提醒開關')
            .setDescription('開啟或關閉生日提醒功能')
            .addStringOption(o => o.setName('狀態').setDescription('選擇狀態').setRequired(true).addChoices({name:'開啟',value:'on'},{name:'關閉',value:'off'}))
        )
    )
    // --- 頻道管理 ---
    .addSubcommandGroup(group =>
      group.setName('頻道管理')
        .setDescription('管理頻道權限與設定')
        .addSubcommand(sub => sub.setName('鎖定').setDescription('關閉當前頻道發言權限').addChannelOption(o => o.setName('頻道').setDescription('要鎖定的頻道 (預設當前頻道)').setRequired(false)))
        .addSubcommand(sub => sub.setName('解鎖').setDescription('開啟當前頻道發言權限').addChannelOption(o => o.setName('頻道').setDescription('要解鎖的頻道 (預設當前頻道)').setRequired(false)))
        .addSubcommand(sub => sub.setName('慢速模式').setDescription('設定頻道慢速模式').addIntegerOption(o => o.setName('秒數').setDescription('冷卻時間(秒)，0為關閉').setMinValue(0).setMaxValue(21600).setRequired(true)).addChannelOption(o => o.setName('頻道').setDescription('目標頻道').setRequired(false)))
    )
    // --- 成員管理 ---
    .addSubcommandGroup(group =>
      group.setName('成員管理')
        .setDescription('管理伺服器成員 (踢出、封鎖、禁言)')
        .addSubcommand(sub =>
          sub.setName('踢出')
            .setDescription('將指定成員踢出伺服器')
            .addUserOption(o => o.setName('目標').setDescription('要踢出的使用者').setRequired(true))
            .addStringOption(o => o.setName('原因').setDescription('原因').setRequired(false))
        )
        .addSubcommand(sub =>
          sub.setName('封鎖')
            .setDescription('將指定成員封鎖 (Ban)')
            .addUserOption(o => o.setName('目標').setDescription('要封鎖的使用者').setRequired(true))
            .addStringOption(o => o.setName('原因').setDescription('原因').setRequired(false))
            .addIntegerOption(o => o.setName('刪除訊息天數').setDescription('刪除該使用者幾天內的訊息 (0-7)').setRequired(false).setMinValue(0).setMaxValue(7))
        )
        .addSubcommand(sub =>
          sub.setName('禁言')
            .setDescription('將指定成員禁言 (Timeout)')
            .addUserOption(o => o.setName('目標').setDescription('要禁言的使用者').setRequired(true))
            .addIntegerOption(o => o.setName('分鐘').setDescription('禁言時間 (分鐘)').setRequired(true).setMinValue(1).setMaxValue(40320))
            .addStringOption(o => o.setName('原因').setDescription('原因').setRequired(false))
        )
        .addSubcommand(sub =>
          sub.setName('解除禁言')
            .setDescription('解除指定成員的禁言')
            .addUserOption(o => o.setName('目標').setDescription('要解除禁言的使用者').setRequired(true))
        )
    )
    // --- 工具 ---
    .addSubcommandGroup(group =>
      group.setName('工具')
        .setDescription('伺服器實用工具')
        .addSubcommand(sub => sub.setName('清理邀請').setDescription('刪除本伺服器所有邀請連結'))
        .addSubcommand(sub =>
          sub.setName('測試訊息')
            .setDescription('測試發送歡迎或離開訊息。')
            .addStringOption(option =>
              option.setName('type')
                .setDescription('要測試的訊息類型')
                .setRequired(true)
                .addChoices({ name: '歡迎 (Welcome)', value: 'welcome' }, { name: '離開 (Leave)', value: 'leave' })
            ).addStringOption(option =>
              option.setName('background')
                .setDescription('圖片背景的 URL (可選)')))
    )

    // ==========================================
    // 第一層主指令區 (最快、最方便的指令)
    // ==========================================

    // 🚀 全新強化的警告系統
    .addSubcommand(sub =>
      sub.setName('警告')
        .setDescription('發出警告，可選附加禁言時間 (如: 10m, 1h)')
        .addUserOption(o => o.setName('目標').setDescription('要警告的使用者').setRequired(true))
        .addStringOption(o => o.setName('原因').setDescription('警告原因').setRequired(true))
        .addStringOption(o => o.setName('時間').setDescription('禁言時長 (如 30s, 10m, 2h, 1d) (選填)').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('取消警告')
        .setDescription('清除成員的所有警告紀錄')
        .addUserOption(o => o.setName('目標').setDescription('要清除紀錄的使用者').setRequired(true))
    )
    .addSubcommand(sub =>
      sub.setName('警告列表')
        .setDescription('查看成員的警告紀錄列表')
        .addUserOption(o => o.setName('目標').setDescription('要查詢的使用者').setRequired(true))
    )

    .addSubcommand(sub =>
      sub.setName('清除訊息')
        .setDescription('批量刪除頻道訊息')
        .addIntegerOption(o =>
          o.setName('數量')
            .setDescription('刪除數量 (1-99999)')
            .setMinValue(1)
            .setMaxValue(99999)
            .setRequired(true))
        .addUserOption(o => o.setName('使用者').setDescription('僅刪除此使用者的訊息 (選填)').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('公告')
        .setDescription('發送精美公告')
        .addChannelOption(o => o.setName('頻道').setDescription('發送目標').addChannelTypes(ChannelType.GuildText).setRequired(true))
        .addStringOption(o => o.setName('標題').setDescription('公告標題').setRequired(true))
        .addStringOption(o => o.setName('內容').setDescription('公告詳細內容').setRequired(true))
        .addStringOption(o => o.setName('顏色').setDescription('側邊條顏色 (十六進位，如 #FF0000)').setRequired(false))
    ),

  async execute(interaction, client) {
    const group = interaction.options.getSubcommandGroup();
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

    // ----------------------------------------------------
    // 第一層無 Group 指令 (警告系列、清除訊息、公告)
    // ----------------------------------------------------
    if (!group) {
        // 🚀 核心警告功能
        if (sub === '警告') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const target = interaction.options.getUser('目標');
            const reason = interaction.options.getString('原因');
            const timeInput = interaction.options.getString('時間');
            const moderator = interaction.user;

            if (target.bot) return interaction.editReply('❌ 不能對機器人發出警告。');
            if (target.id === moderator.id) return interaction.editReply('❌ 不能警告自己。');

            // 解析禁言時間 (10s, 5m, 2h, 1d)
            let durationMs = null;
            if (timeInput) {
                const match = timeInput.match(/^(\d+)([smhd])$/i);
                if (!match) return interaction.editReply('❌ 時間格式錯誤！請使用數字加單位，例如：`30s` (秒), `10m` (分), `2h` (小時), `1d` (天)。');
                const val = parseInt(match[1]);
                const unit = match[2].toLowerCase();
                if (unit === 's') durationMs = val * 1000;
                if (unit === 'm') durationMs = val * 60 * 1000;
                if (unit === 'h') durationMs = val * 60 * 60 * 1000;
                if (unit === 'd') durationMs = val * 24 * 60 * 60 * 1000;
            }

            // 寫入資料庫
            const warningsDoc = await loadDocument('system_configs', 'warnings') || {};
            if (!warningsDoc[guildId]) warningsDoc[guildId] = [];
            
            const newWarning = {
                id: Date.now().toString(),
                userId: target.id,
                username: target.username,
                moderatorId: moderator.id,
                moderatorName: moderator.username,
                reason: reason,
                timestamp: new Date().toISOString()
            };
            warningsDoc[guildId].push(newWarning);
            await saveDocument('system_configs', 'warnings', warningsDoc);

            const userWarningCount = warningsDoc[guildId].filter(w => w.userId === target.id).length;

            // 處理附加的禁言
            let timeoutMsg = '';
            if (durationMs) {
                const member = await interaction.guild.members.fetch(target.id).catch(()=>null);
                if (member) {
                    try {
                        await member.timeout(durationMs, `警告附帶禁言：${reason}`);
                        timeoutMsg = `\n🔇 **附帶處分：** 禁言 ${timeInput}`;
                    } catch(e) {
                        timeoutMsg = `\n⚠️ (因權限不足，無法執行附帶的禁言)`;
                    }
                }
            }

            // 私訊通知
            try {
                const dmEmbed = new EmbedBuilder()
                    .setTitle(`⚠️ 您在 ${interaction.guild.name} 收到一則警告`)
                    .setColor(0xFFCC00)
                    .addFields({ name: '原因', value: reason }, { name: '執行管理員', value: moderator.tag })
                    .setTimestamp();
                if (durationMs) dmEmbed.addFields({ name: '處分', value: `禁言 ${timeInput}` });
                await target.send({ embeds: [dmEmbed] });
            } catch (e) {}

            // 頻道日誌
            const logEmbed = new EmbedBuilder()
                .setColor(0xFFCC00)
                .setAuthor({ name: moderator.tag, iconURL: moderator.displayAvatarURL() })
                .setDescription(`⚠️ **成員被警告**`)
                .addFields(
                    { name: '目標', value: `<@${target.id}> (${target.tag})`, inline: true },
                    { name: '執行者', value: `<@${moderator.id}>`, inline: true },
                    { name: '原因', value: reason },
                    { name: '累計警告次數', value: `${userWarningCount} 次` }
                ).setTimestamp();
            if (durationMs) logEmbed.addFields({ name: '附加處分', value: `禁言 ${timeInput}` });
            await sendLog(interaction.guild, 'mod', logEmbed);

            await interaction.editReply(`✅ 已對 **${target.tag}** 發出警告。原因：${reason}${timeoutMsg}`);

            // 🤖 檢查自動懲處系統 (滿 N 次踢/Ban/禁言)
            const warnConfigDoc = await loadDocument('system_configs', 'warn_config') || {};
            const guildWarnConfig = warnConfigDoc[guildId];
            
            if (guildWarnConfig && guildWarnConfig.triggerCount > 0 && userWarningCount >= guildWarnConfig.triggerCount) {
                const member = await interaction.guild.members.fetch(target.id).catch(()=>null);
                if (!member) return;
                
                let punishmentMessage = ``;
                const punishmentReason = `自動懲處系統：累計 ${userWarningCount} 次警告。`;
                
                try {
                    if (guildWarnConfig.action === 'timeout') {
                        const minutes = guildWarnConfig.duration || 10;
                        await member.timeout(minutes * 60 * 1000, punishmentReason);
                        punishmentMessage = `已自動將 <@${target.id}> **禁言 ${minutes} 分鐘**。`;
                    } else if (guildWarnConfig.action === 'kick') {
                        await member.kick(punishmentReason);
                        punishmentMessage = `已自動將 <@${target.id}> **踢出伺服器**。`;
                    } else if (guildWarnConfig.action === 'ban') {
                        await member.ban({ reason: punishmentReason });
                        punishmentMessage = `已自動將 <@${target.id}> **封鎖**。`;
                    }
                    
                    // 執行完自動懲處後，清除紀錄
                    warningsDoc[guildId] = warningsDoc[guildId].filter(w => w.userId !== target.id);
                    await saveDocument('system_configs', 'warnings', warningsDoc);
                    punishmentMessage += `\n該成員的警告紀錄已自動歸零。`;
                    
                    const punishLog = new EmbedBuilder().setColor(0xFF0000).setAuthor({ name: client.user.tag, iconURL: client.user.displayAvatarURL() }).setDescription(`🚨 **自動懲處執行**`).addFields({ name: '目標', value: `<@${target.id}>` },{ name: '原因', value: punishmentReason },{ name: '執行動作', value: guildWarnConfig.action }).setTimestamp();
                    await sendLog(interaction.guild, 'mod', punishLog);
                    await interaction.followUp({ content: punishmentMessage, ephemeral: true });
                } catch (e) {
                    await interaction.followUp({ content: `❌ 自動懲處 <@${target.id}> 失敗，請檢查我的身分組權限位置。`, ephemeral: true });
                }
            }
            return;
        }

        if (sub === '警告列表') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const target = interaction.options.getUser('目標');
            const warningsDoc = await loadDocument('system_configs', 'warnings') || {};
            const guildWarnings = warningsDoc[guildId] || [];
            const userWarnings = guildWarnings.filter(w => w.userId === target.id);
            
            if (userWarnings.length === 0) {
                return interaction.editReply({ content: `✅ **${target.tag}** 目前沒有任何警告紀錄，是個好孩子。` });
            }
            
            let description = `**${target.tag}** 的警告紀錄 (共 ${userWarnings.length} 次)：\n\n`;
            userWarnings.forEach((warn, index) => {
                description += `**[${index + 1}]** 原因：${warn.reason}\n   👮 執行者：<@${warn.moderatorId}>\n   🕒 時間：<t:${Math.floor(new Date(warn.timestamp).getTime() / 1000)}:f>\n`;
            });
            
            const embed = new EmbedBuilder().setTitle('📜 警告紀錄列表').setDescription(description).setColor(0xFFCC00);
            return interaction.editReply({ embeds: [embed] });
        }

        if (sub === '取消警告') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const target = interaction.options.getUser('目標');
            const warningsDoc = await loadDocument('system_configs', 'warnings') || {};
            const guildWarnings = warningsDoc[guildId] || [];
            const userWarnings = guildWarnings.filter(w => w.userId === target.id);

            if (userWarnings.length === 0) {
                return interaction.editReply({ content: `✅ **${target.tag}** 本來就沒有警告紀錄。` });
            }
            
            // 過濾掉該成員的警告
            warningsDoc[guildId] = guildWarnings.filter(w => w.userId !== target.id);
            await saveDocument('system_configs', 'warnings', warningsDoc);
            
            const logEmbed = new EmbedBuilder().setColor(0x2ECC71).setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() }).setDescription(`🧹 **成員警告已清除**`).addFields({ name: '目標', value: `<@${target.id}> (${target.tag})`, inline: true },{ name: '執行者', value: `<@${interaction.user.id}>`, inline: true }).setTimestamp();
            await sendLog(interaction.guild, 'mod', logEmbed);
            return interaction.editReply({ content: `✅ 已清除 **${target.tag}** 的所有警告紀錄。` });
        }

        // 清除訊息
        if (sub === '清除訊息') {
            const amount = interaction.options.getInteger('數量');
            const targetUser = interaction.options.getUser('使用者');
            let deletedCount = 0;
            let lastMessageId = null;

            const botMember = interaction.guild.members.me;
            if (!botMember.permissions.has(PermissionFlagsBits.ManageMessages)) {
                return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xff5555).setTitle('機器人權限不足').setDescription('我需要 **管理訊息** 權限才能刪除訊息。')], flags: MessageFlags.Ephemeral });
            }

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

            try {
                while (deletedCount < amount) {
                    const fetchLimit = Math.min(amount - deletedCount, 100);
                    const fetchOptions = { limit: fetchLimit };
                    if (lastMessageId) fetchOptions.before = lastMessageId;

                    const messages = await interaction.channel.messages.fetch(fetchOptions).catch(() => new Collection());
                    if (messages.size === 0) break;

                    let messagesToDelete = messages;
                    if (targetUser) messagesToDelete = messages.filter(m => m.author.id === targetUser.id);

                    const deletableMessages = messagesToDelete.filter(m => (Date.now() - m.createdTimestamp) < 1209600000);
                    const oldMessages = messagesToDelete.filter(m => (Date.now() - m.createdTimestamp) >= 1209600000);

                    if (deletableMessages.size > 0) {
                        const deleted = await interaction.channel.bulkDelete(deletableMessages, true).catch(() => new Collection());
                        deletedCount += deleted.size;
                    }

                    for (const msg of oldMessages.values()) {
                        if (deletedCount >= amount) break;
                        await msg.delete().catch(() => {});
                        deletedCount++;
                        await sleep(1000);
                    }

                    lastMessageId = messages.last()?.id;
                    if (messages.size < fetchLimit && deletedCount < amount) break;
                    if (deletedCount < amount) await sleep(1500);
                }
            } catch (error) {
                return interaction.editReply({ content: `❌ 清理訊息時發生錯誤：${error.message}` });
            }

            const successEmbed = new EmbedBuilder().setColor(0x55ff55).setTitle('訊息已清除').addFields({ name: '已刪除', value: `\`${deletedCount}\` 則`, inline: true }, { name: '目標', value: targetUser ? `<@${targetUser.id}>` : '所有使用者', inline: true }).setTimestamp();
            const logEmbed = new EmbedBuilder().setColor(0xE74C3C).setDescription(`🗑️ <@${interaction.user.id}> 在 <#${interaction.channel.id}> 刪除了 **${deletedCount}** 則訊息。`);
            if (targetUser) logEmbed.addFields({ name: '目標', value: `<@${targetUser.id}>` });
            await sendLog(interaction.guild, 'mod', logEmbed);

            return interaction.editReply({ embeds: [successEmbed] });
        }

        // 公告
        if (sub === '公告') {
            const title = interaction.options.getString('標題');
            const content = interaction.options.getString('內容');
            const colorInput = interaction.options.getString('顏色') || '#3498DB';
            const hexColor = colorInput.startsWith('#') ? colorInput.replace('#', '0x') : `0x${colorInput}`;
            const embed = new EmbedBuilder().setTitle(title).setDescription(content.replace(/\\n/g, '\n')).setColor(parseInt(hexColor) || 0x3498DB).setTimestamp();
            await interaction.options.getChannel('頻道').send({ embeds: [embed] });
            return interaction.reply({ content: `✅ 公告已發送。`, flags: MessageFlags.Ephemeral });
        }
    }

    // ----------------------------------------------------
    // 以下為含有 Group 的次分類指令
    // ----------------------------------------------------

    // 連結過濾邏輯
    if (group === '連結過濾') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      let doc = await loadDocument('system_configs', 'link_filter') || {};
      if (!doc[interaction.guildId]) doc[interaction.guildId] = { enabled: false, channels: [] };
      if (sub === '設定') {
        doc[interaction.guildId].enabled = interaction.options.getBoolean('狀態');
        await saveDocument('system_configs', 'link_filter', doc);
        return interaction.editReply({ content: `✅ 連結過濾已${doc[interaction.guildId].enabled ? '開啟' : '關閉'}。` });
      }
      if (sub === '頻道管理') {
        const channel = interaction.options.getChannel('頻道');
        const action = interaction.options.getString('操作');
        if (action === 'add') {
          if (!doc[interaction.guildId].channels.includes(channel.id)) doc[interaction.guildId].channels.push(channel.id);
        } else {
          doc[interaction.guildId].channels = doc[interaction.guildId].channels.filter(id => id !== channel.id);
        }
        await saveDocument('system_configs', 'link_filter', doc);
        return interaction.editReply({ content: `✅ 頻道 <#${channel.id}> 已${action === 'add' ? '新增至' : '從'}過濾清單${action === 'add' ? '' : '移除'}。` });
      }
      if (sub === '狀態') {
        const config = doc[guildId];
        if (!config || !config.enabled) return interaction.editReply({ content: '❌ 連結過濾功能目前已關閉。' });
        const channelList = config.channels.length > 0 ? config.channels.map(id => `<#${id}>`).join(', ') : '無';
        const embed = new EmbedBuilder().setTitle('🔗 連結過濾狀態').setDescription(`**狀態：** ${config.enabled ? '✅ 開啟' : '❌ 關閉'}\n**過濾頻道：** ${channelList}`).setColor(0x3498DB);
        return interaction.editReply({ embeds: [embed] });
      }
    }

    // 日誌設定邏輯
    if (group === '日誌設定') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const logTypeMap = { '成員': 'member', '訊息': 'message', '語音': 'voice', '管理': 'mod' };
      const typeKey = logTypeMap[sub];
      if (!typeKey) return interaction.editReply({ content: '❌ 無效的日誌類型。' });

      const channel = interaction.options.getChannel('頻道');
      let doc = await loadDocument('system_configs', 'log_channels') || {};
      if (!doc[guildId]) doc[guildId] = {};

      if (channel) {
        doc[guildId][typeKey] = channel.id;
        await saveDocument('system_configs', 'log_channels', doc);
        return interaction.editReply({ content: `✅ **${sub}** 日誌頻道已設定為 <#${channel.id}>。` });
      } else {
        delete doc[guildId][typeKey];
        await saveDocument('system_configs', 'log_channels', doc);
        return interaction.editReply({ content: `✅ 已關閉 **${sub}** 日誌。` });
      }
    }

    // 警告設定邏輯 (自動懲處)
    if (group === '警告設定') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      let doc = await loadDocument('system_configs', 'warn_config') || {};
      if (sub === '設定') {
        const triggerCount = interaction.options.getInteger('觸發次數');
        if (triggerCount === 0) {
          delete doc[guildId];
          await saveDocument('system_configs', 'warn_config', doc);
          return interaction.editReply({ content: '✅ 已關閉自動懲處功能。' });
        }
        const action = interaction.options.getString('懲罰動作');
        const duration = interaction.options.getInteger('禁言時長');
        if (action === 'timeout' && !duration) return interaction.editReply({ content: '❌ 選擇禁言作為懲罰時，必須設定禁言時長。' });
        doc[guildId] = { triggerCount, action, duration: action === 'timeout' ? duration : null };
        await saveDocument('system_configs', 'warn_config', doc);
        return interaction.editReply({ content: `✅ 自動懲處已設定：警告滿 **${triggerCount}** 次後將自動 **${action}**。` });
      }
      if (sub === '狀態') {
        const config = doc[guildId];
        if (!config || config.triggerCount === 0) return interaction.editReply({ content: 'ℹ️ 目前未設定自動懲處規則。' });
        let desc = `當成員警告次數達到 **${config.triggerCount}** 次，將會自動執行 **${config.action}**。`;
        if (config.action === 'timeout') desc += `\n禁言時長為 **${config.duration}** 分鐘。`;
        const embed = new EmbedBuilder().setTitle('⚙️ 自動警告懲處設定').setDescription(desc).setColor(0x3498DB);
        return interaction.editReply({ embeds: [embed] });
      }
    }

    // 伺服器設定邏輯
    if (group === '伺服器設定') {
      if (sub === '歡迎頻道' || sub === '離開頻道') {
        const type = sub === '歡迎頻道' ? 'welcome' : 'leave';
        const typeText = sub === '歡迎頻道' ? '歡迎' : '離開';
        const doc = await loadDocument('system_configs', type) || {};
        const currentConfig = doc[interaction.guildId] || {};

        const modal = new ModalBuilder().setCustomId(`set_${type}_message_modal_${interaction.id}`).setTitle(`設定${typeText}訊息`);
        const titleInput = new TextInputBuilder().setCustomId('title').setLabel("訊息標題 (可用變數)").setStyle(TextInputStyle.Short).setPlaceholder(`預設：${type === 'welcome' ? '✨ 歡迎新成員！' : '👋 成員離開了'}`).setValue(currentConfig.title || '').setRequired(false);
        const messageInput = new TextInputBuilder().setCustomId('message').setLabel("訊息內容").setStyle(TextInputStyle.Paragraph).setPlaceholder("請在此輸入內容，支援換行。").setValue(currentConfig.message || '').setRequired(true);

        modal.addComponents(new ActionRowBuilder().addComponents(titleInput), new ActionRowBuilder().addComponents(messageInput));
        await interaction.showModal(modal);

        const submitted = await interaction.awaitModalSubmit({ time: 300000, filter: i => i.customId === `set_${type}_message_modal_${interaction.id}` && i.user.id === interaction.user.id }).catch(() => null);
        if (submitted) {
            const channel = interaction.options.getChannel('頻道');
            const enabled = interaction.options.getBoolean('啟用');
            const cfg = { channel: channel.id, enabled, message: submitted.fields.getTextInputValue('message'), title: submitted.fields.getTextInputValue('title') || null };
            let docToSave = await loadDocument('system_configs', type) || {};
            docToSave[interaction.guildId] = cfg;
            await saveDocument('system_configs', type, docToSave);
            await submitted.reply({ content: `✅ ${typeText}訊息已設定完成。`, ephemeral: true });
        }
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (sub === '抓鬼設定') {
        const state = interaction.options.getBoolean('狀態');
        let doc = await loadDocument('system_configs', 'ghost_ping_config') || {};
        doc[interaction.guildId] = { enabled: state };
        await saveDocument('system_configs', 'ghost_ping_config', doc);
        return interaction.editReply({ content: `✅ 抓鬼系統已於本伺服器 **${state ? '開啟' : '關閉'}**。` });
      }
      if (sub === '防洗頻') {
        const state = interaction.options.getString('狀態') === 'on';
        let configs = await loadDocument('system_configs', 'antispam') || {};
        configs[guildId] = { enabled: state };
        await saveDocument('system_configs', 'antispam', configs);
        return interaction.editReply({ content: `✅ 防洗頻功能已 **${state ? '開啟' : '關閉'}**！` });
      }
      if (sub === '生日提醒頻道') {
        const channel = interaction.options.getChannel('頻道');
        let configs = await loadDocument('system_configs', 'birthday_config') || {};
        const config = configs[guildId] || { enabled: false, channelId: null };
        config.channelId = channel.id;
        configs[guildId] = config;
        await saveDocument('system_configs', 'birthday_config', configs);
        return interaction.editReply({ content: `✅ 生日祝福頻道已設定為 <#${config.channelId}>！` });
      }
      if (sub === '生日提醒開關') {
        const state = interaction.options.getString('狀態') === 'on';
        let configs = await loadDocument('system_configs', 'birthday_config') || {};
        const config = configs[guildId] || { enabled: false, channelId: null };
        config.enabled = state;
        configs[guildId] = config;
        await saveDocument('system_configs', 'birthday_config', configs);
        return interaction.editReply({ content: `✅ 伺服器生日提醒功能已 **${config.enabled ? '開啟' : '關閉'}**！` });
      }
    }

    // 頻道管理邏輯
    if (group === '頻道管理') {
      if (sub === '鎖定' || sub === '解鎖') {
        const channel = interaction.options.getChannel('頻道') || interaction.channel;
        const lock = sub === '鎖定';
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: !lock });
          const logEmbed = new EmbedBuilder().setColor(lock ? 0xE74C3C : 0x2ECC71).setDescription(`${lock ? '🔒' : '🔓'} <#${channel.id}> 已被 <@${interaction.user.id}> **${lock ? '鎖定' : '解鎖'}**。`);
          await sendLog(interaction.guild, 'mod', logEmbed);
          return interaction.editReply({ content: `✅ <#${channel.id}> 已成功**${lock ? '鎖定' : '解鎖'}**。` });
        } catch (e) {
          return interaction.editReply({ content: `❌ 操作失敗，請確認我有足夠權限管理頻道。` });
        }
      }
      if (sub === '慢速模式') {
        const seconds = interaction.options.getInteger('秒數');
        const channel = interaction.options.getChannel('頻道') || interaction.channel;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          await channel.setRateLimitPerUser(seconds);
          const logEmbed = new EmbedBuilder().setColor(0xF1C40F).setDescription(`⏱️ <#${channel.id}> 的慢速模式被 <@${interaction.user.id}> 設定為 **${seconds} 秒**。`);
          await sendLog(interaction.guild, 'mod', logEmbed);
          return interaction.editReply({ content: `✅ <#${channel.id}> 的慢速模式已設定為 **${seconds} 秒**。` });
        } catch (e) {
          return interaction.editReply({ content: `❌ 設定失敗，請確認權限。` });
        }
      }
    }

    // 成員管理邏輯
    if (group === '成員管理') {
      try {
        if (sub === '踢出') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const target = interaction.options.getUser('目標');
          const reason = interaction.options.getString('原因') || '管理員未提供原因';
          await interaction.guild.members.kick(target.id, reason);
          const logEmbed = new EmbedBuilder().setColor(0xFFA500).setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() }).setDescription(`👢 **成員被踢出**`).addFields({ name: '目標', value: `<@${target.id}> (${target.tag})`, inline: true },{ name: '執行者', value: `<@${interaction.user.id}>`, inline: true },{ name: '原因', value: reason }).setTimestamp();
          await sendLog(interaction.guild, 'mod', logEmbed);
          return interaction.editReply(`✅ 已成功將 **${target.tag}** 踢出。\n📝 原因：${reason}`);
        }
        if (sub === '封鎖') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const target = interaction.options.getUser('目標');
          const reason = interaction.options.getString('原因') || '管理員未提供原因';
          const days = interaction.options.getInteger('刪除訊息天數') || 0;
          await interaction.guild.members.ban(target.id, { deleteMessageSeconds: days * 86400, reason });
          const logEmbed = new EmbedBuilder().setColor(0xC70039).setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() }).setDescription(`🚫 **成員被封鎖**`).addFields({ name: '目標', value: `<@${target.id}> (${target.tag})`, inline: true },{ name: '執行者', value: `<@${interaction.user.id}>`, inline: true },{ name: '原因', value: reason }).setTimestamp();
          await sendLog(interaction.guild, 'mod', logEmbed);
          return interaction.editReply(`✅ 已成功封鎖 **${target.tag}**。\n📝 原因：${reason}`);
        }
        if (sub === '禁言') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const target = interaction.options.getUser('目標');
          const minutes = interaction.options.getInteger('分鐘');
          const reason = interaction.options.getString('原因') || '未提供原因';
          await interaction.guild.members.cache.get(target.id)?.timeout(minutes * 60 * 1000, reason);
          const logEmbed = new EmbedBuilder().setColor(0xE67E22).setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() }).setDescription(`🤐 **成員被禁言**`).addFields({ name: '目標', value: `<@${target.id}> (${target.tag})`, inline: true },{ name: '執行者', value: `<@${interaction.user.id}>`, inline: true }, { name: '時長', value: `${minutes} 分鐘` }, { name: '原因', value: reason }).setTimestamp();
          await sendLog(interaction.guild, 'mod', logEmbed);
          return interaction.editReply(`✅ 已將 **${target.tag}** 禁言 **${minutes}** 分鐘。\n📝 原因：${reason}`);
        }
        if (sub === '解除禁言') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const target = interaction.options.getUser('目標');
          await interaction.guild.members.cache.get(target.id)?.timeout(null);
          const logEmbed = new EmbedBuilder().setColor(0x2ECC71).setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() }).setDescription(`🙌 **成員禁言已解除**`).addFields({ name: '目標', value: `<@${target.id}> (${target.tag})`, inline: true },{ name: '執行者', value: `<@${interaction.user.id}>`, inline: true }).setTimestamp();
          await sendLog(interaction.guild, 'mod', logEmbed);
          return interaction.editReply(`✅ 已解除 **${target.tag}** 的禁言。`);
        }
      } catch (error) {
        return interaction.editReply(`❌ 執行失敗：請確認我有權限對目標執行此操作 (${error.message})`);
      }
    }

    // 工具邏輯
    if (group === '工具') {
      if (sub === '清理邀請') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          const invites = await interaction.guild.invites.fetch();
          let count = 0;
          for (const [code, invite] of invites) { await invite.delete().catch(()=>null); count++; }
          return interaction.editReply(`✅ 已成功清理 **${count}** 個邀請連結！`);
        } catch (e) {
          return interaction.editReply(`❌ 清理邀請連結失敗，請確認我有「管理伺服器」權限。`);
        }
      }
      if (sub === '測試訊息') {
        await interaction.deferReply({ content: '此功能已保留，如需測試歡迎訊息請確認頻道設定。', flags: MessageFlags.Ephemeral });
      }
    }
  }
};
