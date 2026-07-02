const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('伺服器')
        .setDescription('遠端控制與管理 Minecraft 伺服器 (Pterodactyl)')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator) // 安全機制：限制管理員才看得到並使用
        // --- 玩家管理 ---
        .addSubcommand(sub => sub.setName('封鎖玩家').setDescription('將玩家封鎖 (Ban)').addStringOption(o => o.setName('id').setDescription('玩家 ID').setRequired(true)))
        .addSubcommand(sub => sub.setName('解除封鎖').setDescription('解除玩家封鎖 (Pardon)').addStringOption(o => o.setName('id').setDescription('玩家 ID').setRequired(true)))
        .addSubcommand(sub => sub.setName('賦予權限').setDescription('給予玩家 OP 權限').addStringOption(o => o.setName('id').setDescription('玩家 ID').setRequired(true)))
        .addSubcommand(sub => sub.setName('拔除權限').setDescription('拔除玩家 OP 權限').addStringOption(o => o.setName('id').setDescription('玩家 ID').setRequired(true)))
        // --- 伺服器電源 ---
        .addSubcommand(sub => sub.setName('啟動伺服器').setDescription('啟動 Minecraft 伺服器'))
        .addSubcommand(sub => sub.setName('關閉伺服器').setDescription('關閉 Minecraft 伺服器'))
        .addSubcommand(sub => sub.setName('重啟伺服器').setDescription('重新啟動 Minecraft 伺服器'))
        // --- 執行指令 ---
        .addSubcommand(sub => sub.setName('執行指令').setDescription('在伺服器後台執行任意指令').addStringOption(o => o.setName('指令').setDescription('要執行的指令 (不含斜線 /)').setRequired(true)))
        // --- 經濟系統 (CMI) ---
        .addSubcommand(sub => sub.setName('增加餘額').setDescription('增加玩家的 CMI 餘額').addStringOption(o => o.setName('id').setDescription('玩家 ID').setRequired(true)).addIntegerOption(o => o.setName('金額').setDescription('要增加的金額').setRequired(true).setMinValue(1)))
        .addSubcommand(sub => sub.setName('扣除餘額').setDescription('扣除玩家的 CMI 餘額').addStringOption(o => o.setName('id').setDescription('玩家 ID').setRequired(true)).addIntegerOption(o => o.setName('金額').setDescription('要扣除的金額').setRequired(true).setMinValue(1)))
        .addSubcommand(sub => sub.setName('統一餘額').setDescription('將所有玩家的 CMI 餘額設為指定金額').addIntegerOption(o => o.setName('金額').setDescription('設定的金額').setRequired(true).setMinValue(0)))
        .addSubcommand(sub => sub.setName('設定餘額').setDescription('設定特定玩家的 CMI 餘額').addStringOption(o => o.setName('id').setDescription('玩家 ID').setRequired(true)).addIntegerOption(o => o.setName('金額').setDescription('設定的金額').setRequired(true).setMinValue(0))),

    async execute(interaction, client) {
        await interaction.deferReply(); // 因為呼叫 API 需要時間，先延遲回覆

        // 讀取環境變數
        const { PTERO_URL, PTERO_API_KEY, PTERO_SERVER_ID } = process.env;

        if (!PTERO_URL || !PTERO_API_KEY || !PTERO_SERVER_ID) {
            return interaction.editReply('❌ **錯誤**：尚未在 `.env` 中設定 `PTERO_URL`、`PTERO_API_KEY` 或 `PTERO_SERVER_ID`。');
        }

        const pteroUrl = PTERO_URL.replace(/\/$/, ''); // 防呆：移除網址結尾的斜線
        const sub = interaction.options.getSubcommand();

        const headers = {
            'Authorization': `Bearer ${PTERO_API_KEY}`,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        };

        // 📝 發送指令到控制台的函數
        const sendCommand = async (cmd) => {
            const res = await fetch(`${pteroUrl}/api/client/servers/${PTERO_SERVER_ID}/command`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ command: cmd })
            });
            return res.ok || res.status === 204;
        };

        // ⚡ 改變伺服器電源狀態的函數
        const sendPower = async (signal) => {
            const res = await fetch(`${pteroUrl}/api/client/servers/${PTERO_SERVER_ID}/power`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ signal })
            });
            return res.ok || res.status === 204;
        };

        try {
            let success = false;
            let replyMsg = '';

            // 1. 電源管理邏輯
            if (['啟動伺服器', '關閉伺服器', '重啟伺服器'].includes(sub)) {
                let signal = '';
                if (sub === '啟動伺服器') { signal = 'start'; replyMsg = '✅ 伺服器已發送 **啟動** 訊號！'; }
                if (sub === '關閉伺服器') { signal = 'stop'; replyMsg = '✅ 伺服器已發送 **關閉** 訊號！'; }
                if (sub === '重啟伺服器') { signal = 'restart'; replyMsg = '✅ 伺服器已發送 **重啟** 訊號！'; }

                success = await sendPower(signal);
            } 
            // 2. 指令執行邏輯
            else {
                let rawCommand = '';
                let actionText = '';

                const targetId = interaction.options.getString('id');
                const amount = interaction.options.getInteger('金額');

                // 根據子指令組成要傳送到伺服器的原始指令
                if (sub === '封鎖玩家') { rawCommand = `ban ${targetId}`; actionText = `已封鎖玩家 **${targetId}**`; }
                else if (sub === '解除封鎖') { rawCommand = `pardon ${targetId}`; actionText = `已解除封鎖玩家 **${targetId}**`; }
                else if (sub === '賦予權限') { rawCommand = `op ${targetId}`; actionText = `已賦予玩家 **${targetId}** OP 權限`; }
                else if (sub === '拔除權限') { rawCommand = `deop ${targetId}`; actionText = `已拔除玩家 **${targetId}** OP 權限`; }
                else if (sub === '執行指令') { rawCommand = interaction.options.getString('指令'); actionText = `已在後台執行指令 \`${rawCommand}\``; }
                
                // CMI 經濟系統
                else if (sub === '增加餘額') { rawCommand = `cmi money give ${targetId} ${amount}`; actionText = `已給予玩家 **${targetId}** 💰 ${amount} 元`; }
                else if (sub === '扣除餘額') { rawCommand = `cmi money take ${targetId} ${amount}`; actionText = `已扣除玩家 **${targetId}** 💰 ${amount} 元`; }
                else if (sub === '統一餘額') { rawCommand = `cmi money set all ${amount}`; actionText = `已將 **所有玩家** 的餘額統一設為 💰 ${amount} 元`; }
                else if (sub === '設定餘額') { rawCommand = `cmi money set ${targetId} ${amount}`; actionText = `已將玩家 **${targetId}** 的餘額設定為 💰 ${amount} 元`; }

                success = await sendCommand(rawCommand);
                replyMsg = `✅ ${actionText}`;
            }

            // 根據執行結果回傳訊息
            if (success) {
                const embed = new EmbedBuilder()
                    .setColor(0x3BA9FF)
                    .setTitle('⚙️ 伺服器面板遠端操作')
                    .setDescription(replyMsg)
                    .setTimestamp()
                    .setFooter({ text: '由 Pterodactyl API 提供支持', iconURL: client.user.displayAvatarURL() });
                await interaction.editReply({ embeds: [embed] });
            } else {
                await interaction.editReply('❌ **執行失敗**：請檢查伺服器是否離線，或 `.env` 內的 API 金鑰與 ID 是否正確且具有權限。');
            }

        } catch (error) {
            console.error('面板請求錯誤:', error);
            await interaction.editReply(`❌ **發生錯誤**：\`${error.message}\``);
        }
    }
};
