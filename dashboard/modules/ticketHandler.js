const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags } = require('discord.js');
const { loadDocument } = require('../../utils/mongodb.js');
const fs = require('fs');
const path = require('path');

module.exports = function(client) {
    client.on('interactionCreate', async interaction => {
        if (!interaction.guildId) return;

        // --- 處理所有客服單按鈕 ---
        if (interaction.isButton()) {
            if (!interaction.customId.startsWith('ticket_')) return;

            let doc = await loadDocument('system_configs', 'ticket_config') || {};
            let config = doc[interaction.guildId] || (doc.data && doc.data[interaction.guildId]) || {};

            // 1. 建立客服單
            if (interaction.customId === 'ticket_create') {
                // 💡 修正 Deprecation Warning：改用 MessageFlags.Ephemeral
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                
                if (!config.enabled) return interaction.editReply('❌ 客服系統目前已關閉，無法建立新單。');

                const maxTickets = config.maxTickets || 1;
                const userTickets = interaction.guild.channels.cache.filter(c => 
                    c.name.startsWith('ticket-') && c.permissionOverwrites.cache.has(interaction.user.id)
                );

                if (userTickets.size >= maxTickets) {
                    return interaction.editReply(`❌ 你已經開啟了 ${userTickets.size} 個客服單，達到了上限！`);
                }

                const cleanUsername = interaction.user.username.toLowerCase().replace(/[\s#@!]/g, '-');
                const ticketName = `ticket-${cleanUsername}`;
                
                const permissionOverwrites = [
                    { id: interaction.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }
                ];

                if (config.supportRoleId) {
                    permissionOverwrites.push({ id: config.supportRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
                }

                try {
                    const channel = await interaction.guild.channels.create({
                        name: ticketName,
                        type: 0,
                        parent: config.categoryId || null,
                        permissionOverwrites
                    });

                    const embedTitle = config.ticketTitle ? config.ticketTitle.replace('{user}', interaction.user.username) : '🎫 客服單已建立';
                    const embedDesc = config.ticketDesc ? config.ticketDesc.replace('{user}', `<@${interaction.user.id}>`) : `哈囉 <@${interaction.user.id}>，請描述你的問題！`;

                    const embed = new EmbedBuilder().setTitle(embedTitle).setDescription(embedDesc).setColor(0x2ECC71);

                    const row = new ActionRowBuilder();
                    if (config.showCloseBtn !== false) row.addComponents(new ButtonBuilder().setCustomId('ticket_close').setLabel('🔒 關閉').setStyle(ButtonStyle.Danger));
                    if (config.showClaimBtn) row.addComponents(new ButtonBuilder().setCustomId('ticket_claim').setLabel('✋ 接待').setStyle(ButtonStyle.Success));
                    if (config.showAddUserBtn) row.addComponents(new ButtonBuilder().setCustomId('ticket_adduser').setLabel('➕ 加入成員').setStyle(ButtonStyle.Secondary));

                    // 如果網頁上全沒勾，至少給一個關閉按鈕防呆
                    if (row.components.length === 0) row.addComponents(new ButtonBuilder().setCustomId('ticket_close').setLabel('🔒 關閉').setStyle(ButtonStyle.Danger));

                    await channel.send({ content: `<@${interaction.user.id}> ${config.supportRoleId ? `<@&${config.supportRoleId}>` : ''}`, embeds: [embed], components: [row] });
                    await interaction.editReply(`✅ 你的客服單已建立：<#${channel.id}>`);
                } catch (err) {
                    await interaction.editReply('❌ 創建失敗，請確認機器人是否擁有「管理頻道」與「管理身分組」的權限！');
                }
            }

            // 2. 詢問是否關閉
            if (interaction.customId === 'ticket_close') {
                const embed = new EmbedBuilder().setTitle('⚠️ 確認關閉').setDescription('確定要關閉並刪除這個客服單嗎？').setColor(0xE74C3C);
                const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ticket_delete').setLabel('🗑️ 確認刪除').setStyle(ButtonStyle.Danger));
                await interaction.reply({ embeds: [embed], components: [row] });
            }

            // 3. 刪除與結單紀錄
            if (interaction.customId === 'ticket_delete') {
                await interaction.reply('🗑️ 客服單將在 3 秒後關閉並刪除...');

                if (config.logChannelId) {
                    const logChannel = interaction.guild.channels.cache.get(config.logChannelId);
                    if (logChannel) {
                        const msgs = await interaction.channel.messages.fetch({ limit: 100 }).catch(() => null);
                        if (msgs) {
                            const transcriptText = msgs.reverse().map(m => `[${m.createdAt.toLocaleString('zh-TW')}] ${m.author.tag}: ${m.content}`).join('\n');
                            
                            // 💡 修正 ENOENT：回到正確的根目錄資料夾，並確保資料夾存在
                            const systemDir = path.join(__dirname, '../../data/system');
                            if (!fs.existsSync(systemDir)) {
                                fs.mkdirSync(systemDir, { recursive: true });
                            }
                            
                            const filePath = path.join(systemDir, `${interaction.channel.name}-transcript.txt`);
                            fs.writeFileSync(filePath, transcriptText);
                            
                            await logChannel.send({ content: `🎫 客服單關閉紀錄：\`${interaction.channel.name}\`\n執行者：<@${interaction.user.id}>`, files: [filePath] }).catch(()=>{});
                            try { fs.unlinkSync(filePath); } catch(e){}
                        }
                    }
                }
                setTimeout(() => interaction.channel.delete().catch(()=>{}), 3000);
            }

            // 4. 接待客服單
            if (interaction.customId === 'ticket_claim') {
                try {
                    // 把原本允許的管理員身分組關掉發言權限，只留下點擊的這位客服
                    if (config.supportRoleId) await interaction.channel.permissionOverwrites.edit(config.supportRoleId, { SendMessages: false });
                    await interaction.channel.permissionOverwrites.edit(interaction.user.id, { SendMessages: true, ViewChannel: true });
                    await interaction.reply(`✋ 此客服單已由 <@${interaction.user.id}> 接待！`);
                } catch (e) {
                    await interaction.reply({ content: '❌ 權限更新失敗。', flags: MessageFlags.Ephemeral });
                }
            }

            // 5. 呼叫加入使用者的表單 (Modal)
            if (interaction.customId === 'ticket_adduser') {
                const modal = new ModalBuilder().setCustomId('modal_ticket_adduser').setTitle('加入使用者');
                const idInput = new TextInputBuilder().setCustomId('userId').setLabel('請輸入使用者的 Discord ID').setStyle(TextInputStyle.Short).setRequired(true);
                modal.addComponents(new ActionRowBuilder().addComponents(idInput));
                await interaction.showModal(modal);
            }
        }

        // --- 處理加入使用者的表單提交 ---
        if (interaction.isModalSubmit() && interaction.customId === 'modal_ticket_adduser') {
            const userId = interaction.fields.getTextInputValue('userId');
            try {
                const member = await interaction.guild.members.fetch(userId);
                await interaction.channel.permissionOverwrites.edit(userId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
                await interaction.reply(`✅ 已將 <@${userId}> 加入此客服單！`);
            } catch(e) {
                await interaction.reply({ content: '❌ 找不到該使用者，請確認 ID 是否輸入正確。', flags: MessageFlags.Ephemeral });
            }
        }
    });
};