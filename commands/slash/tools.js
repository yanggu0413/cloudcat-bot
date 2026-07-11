const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

// 🎯 白雲伺服器目標設定 (優先自環境變數讀取，否則使用預設值)
const MC_SERVER_HOST = process.env.MC_SERVER_HOST || 'play.whitecloud.dpdns.org';
const MC_SERVER_PORT = parseInt(process.env.MC_SERVER_PORT, 10) || 30003;
const MC_SERVER_FULL = `${MC_SERVER_HOST}:${MC_SERVER_PORT}`;

// 建立一個帶有超時機制的請求函數 (用於認證伺服器)
async function checkServer(url) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000); 
    const start = Date.now();
    try {
        const response = await fetch(url, { 
            signal: controller.signal,
            headers: { 'User-Agent': 'Mozilla/5.0' }
        });
        clearTimeout(timeoutId);
        const ping = Date.now() - start;
        const isOnline = response.status >= 200 && response.status < 500;
        return { online: isOnline, status: response.status, ping };
    } catch (error) {
        clearTimeout(timeoutId);
        return { online: false, status: 'TIMEOUT', ping: -1 };
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('工具')
        .setDescription('雲喵實用工具箱')
        .addSubcommand(sub => 
            sub.setName('mc認證伺服器狀態')
            .setDescription('檢查 Minecraft 官方驗證與連線伺服器是否在線')
        )
        .addSubcommand(sub =>
            sub.setName('伺服器當前狀態')
            .setDescription('查看白雲伺服器的即時狀態、在線人數與延遲')
        ),

    async execute(interaction, client) {
        const sub = interaction.options.getSubcommand();

        // ==========================================
        // 工具 1：Minecraft 官方認證伺服器狀態
        // ==========================================
        if (sub === 'mc認證伺服器狀態') {
            await interaction.deferReply(); 

            const msLogin = await checkServer('https://login.live.com/');
            const xboxAuth = await checkServer('https://user.auth.xboxlive.com/');
            const mcServices = await checkServer('https://api.minecraftservices.com/minecraft/profile');
            const sessionServer = await checkServer('https://sessionserver.mojang.com/session/minecraft/profile/069a79f444e94726a5befca90e38aaf5');

            const formatStatus = (result) => {
                if (result.online) {
                    if (result.status === 200) return `✅ **正常運作** \`${result.ping}ms\``;
                    return `✅ **伺服器在線** (回應代碼 ${result.status}) \`${result.ping}ms\``;
                }
                if (result.status === 'TIMEOUT') return `❌ **連線超時 (Offline)**`;
                return `⚠️ **異常當機 (HTTP ${result.status})**`;
            };

            const isAllDown = !msLogin.online && !xboxAuth.online && !mcServices.online && !sessionServer.online;
            let color = 0x2ECC71; 
            if (isAllDown) color = 0xE74C3C; 
            else if (!msLogin.online || !xboxAuth.online || !mcServices.online || !sessionServer.online) color = 0xF1C40F; 

            const embed = new EmbedBuilder()
                .setTitle('🌍 Minecraft 官方伺服器狀態')
                .setColor(color)
                .addFields(
                    { name: '🔑 微軟登入服務 (login.live.com)', value: formatStatus(msLogin), inline: false },
                    { name: '🎮 Xbox Live 驗證 (xboxlive.com)', value: formatStatus(xboxAuth), inline: false },
                    { name: '🧩 MC 授權服務 (minecraftservices)', value: formatStatus(mcServices), inline: false },
                    { name: '🌐 會話伺服器 (Session)', value: formatStatus(sessionServer), inline: false }
                )
                .setTimestamp()
                .setFooter({ text: '狀態由各官方 API 伺服器即時回傳', iconURL: client.user.displayAvatarURL() });

            await interaction.editReply({ embeds: [embed] });
        }

        // ==========================================
        // 工具 2：專屬伺服器即時狀態查詢
        // ==========================================
        if (sub === '伺服器當前狀態') {
            await interaction.deferReply();

            try {
                // 1. 呼叫 mcstatus API
                const startFetch = Date.now();
                const mcStatusRes = await fetch(`https://api.mcstatus.io/v2/status/java/${MC_SERVER_FULL}`);
                const fetchLatency = Date.now() - startFetch; // 如果 API 沒給延遲，用抓取時間當備案
                const mcData = await mcStatusRes.json();

                // 若伺服器離線
                if (!mcData.online) {
                    const offlineEmbed = new EmbedBuilder()
                        .setTitle('☁️ 白雲伺服器狀態')
                        .setColor(0xE74C3C)
                        .setDescription(`❌ **伺服器目前離線或無法連線**\n請確認主機是否開啟，或檢查 \`${MC_SERVER_FULL}\` 的設定。`)
                        .setTimestamp();
                    return interaction.editReply({ embeds: [offlineEmbed] });
                }

                // 2. 獲取真實 IP 與 地理位置資訊 (ISP與國家)
                const ipAddress = mcData.ip_address || MC_SERVER_HOST;
                let country = '未知';
                let isp = '未知';
                
                if (mcData.ip_address) {
                    try {
                        const geoRes = await fetch(`http://ip-api.com/json/${mcData.ip_address}?lang=zh-TW`);
                        const geoData = await geoRes.json();
                        if (geoData.status === 'success') {
                            country = geoData.country || '未知';
                            isp = geoData.isp || '未知';
                        }
                    } catch (e) {
                        console.warn('IP Geo 查詢失敗:', e);
                    }
                }

                // 3. 處理數據與燈號
                const versionName = mcData.version?.name_clean || mcData.version?.name_raw || '未知';
                const protocol = mcData.version?.protocol || '未知';
                const online = mcData.players?.online || 0;
                const max = mcData.players?.max || 1; // 避免除以 0
                const usage = ((online / max) * 100).toFixed(2);
                
                // motd.raw 包含完整的遊戲符號與顏色代碼
                const motd = mcData.motd?.raw || mcData.motd?.clean || '（無 MOTD）';
                
                // 優先使用 API 給的延遲，沒有的話使用剛剛抓取的耗時
                const ping = mcData.latency || mcData.players?.ping || fetchLatency;

                // 🟢 🟡 🟠 🔴 ⚠️ 燈號判斷：延遲
                let pingColor = '🟢';
                if (ping >= 100) pingColor = '🟡';
                if (ping >= 200) pingColor = '🟠';
                if (ping >= 300) pingColor = '🔴';
                if (ping <= 0) pingColor = '⚠️';

                // 🟢 🟡 🟠 🔴 ⚠️ 燈號判斷：人數使用率
                let usageColor = '🟢';
                if (usage >= 50) usageColor = '🟡';
                if (usage >= 80) usageColor = '🟠';
                if (usage >= 95) usageColor = '🔴';
                if (mcData.players?.max === 0) usageColor = '⚠️';

                // Widget 圖片 (dark=true, rounded=false)
                const widgetUrl = `https://api.mcstatus.io/v2/widget/java/${MC_SERVER_FULL}?dark=true&rounded=false`;

                // 組合版面 Markdown
                const desc = `## 📊 伺服器資訊
📡 位址：\`${MC_SERVER_HOST}:${MC_SERVER_PORT}\`
🔍 IP：\`${ipAddress}\`
🌍 主機國家：\`${country}\`
📡 網路業者（ISP）：\`${isp}\`
📕 版本：\`${versionName}\`
🌐 協議版本：\`${protocol}\`
📶 延遲：\`${ping}ms\` ${pingColor}

## 👥 玩家資訊
👥 在線人數：\`${online}/${mcData.players?.max || 0}\` ${usageColor}
📈 使用率：\`${usage}%\` ${usageColor}

# ✏️ MOTD
\`\`\`
${motd}
\`\`\`
`;

                const embed = new EmbedBuilder()
                    .setColor(0x3BA9FF)
                    .setDescription(desc)
                    .setImage(widgetUrl)
                    .setTimestamp()
                    .setFooter({ text: '伺服器狀態即時抓取', iconURL: client.user.displayAvatarURL() });

                await interaction.editReply({ embeds: [embed] });

            } catch (error) {
                console.error('抓取伺服器狀態失敗:', error);
                const errorEmbed = new EmbedBuilder()
                    .setTitle('☁️ 白雲伺服器狀態')
                    .setColor(0xE74C3C)
                    .setDescription(`❌ **發生錯誤，無法抓取伺服器狀態**\n\`${error.message}\``)
                    .setTimestamp();
                return interaction.editReply({ embeds: [errorEmbed] });
            }
        }
    }
};
