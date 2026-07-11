const { REST, Routes, EmbedBuilder, ActivityType } = require('discord.js');
const moment = require('moment-timezone');
const { loadDocument, connectToMongo } = require('../utils/mongodb');
const gameData = require('../utils/gameData');
const { summarizeError } = require('../utils/errorHandler');

// 檢查並修復原生模組 (sharp / canvas)
async function checkAndFixNativeModules() {
  let sharp;
  try {
    sharp = require('sharp');
    await sharp({ create: { width: 1, height: 1, channels: 3, background: 'red' } }).stats();
    console.log('✅ 核心圖片處理模組 sharp 載入成功。');
    return true;
  } catch (e) {
    console.error('❌ 核心圖片處理模組 (sharp/canvas) 載入失敗！這會導致圖片功能異常。');
    console.error('錯誤詳情:', e.message);
    
    if (process.platform === 'win32') {
      console.log('\n🔧 正在嘗試自動修復 (Windows)...');
      try {
        const { execSync } = require('child_process');
        console.log('正在強制重新安裝 sharp...');
        execSync('npm install sharp --force', { stdio: 'inherit' });
        console.log('正在強制重新安裝 @napi-rs/canvas...');
        execSync('npm install @napi-rs/canvas --force', { stdio: 'inherit' });
        console.log('✅ 修復程序已完成，請重新啟動機器人以套用變更！');
      } catch (rebuildError) {
        console.error('❌ 自動修復失敗，請手動執行以下指令後再試一次：');
        console.error('1. npm install sharp --force');
        console.error('2. npm install @napi-rs/canvas --force');
      }
    }
    return false;
  }
}

async function registerCommands(client) {
  const commands = [];

  for (const cmd of client.slashCommands.values()) {
    try {
      commands.push(cmd.data.toJSON());
    } catch (e) {
      console.error("炸掉的指令:", cmd.data?.name);
      console.error(e);
    }
  }

  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  
  if (!client.user?.id) {
    console.error('❌ 註冊指令失敗：找不到 client.user.id。');
    return;
  }

  try {
    console.warn('開始註冊斜線指令...');
    await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
    console.log(`成功註冊 ${commands.length} 個斜線指令`); 
  } catch (err) {
    console.error('❌ 註冊斜線指令時發生 API 錯誤:', summarizeError(err));
  }
}

module.exports = {
  name: 'ready',
  once: true, // 只執行一次
  async execute(client) {
    // 每日生日檢查邏輯
    const checkBirthdays = async () => {
      const now = moment().tz('Asia/Taipei');
      const todayStr = `${now.month() + 1}/${now.date()}`;
      const birthdayUsers = await gameData.getAllUsersWithBirthday(todayStr);
      
      if (birthdayUsers.length === 0) return;
      
      const birthdayConfigDoc = await loadDocument('system_configs', 'birthday_config') || {};
      
      for (const userDoc of birthdayUsers) {
        const userId = userDoc.userId || userDoc._id;
        
        for (const guild of client.guilds.cache.values()) {
          const config = birthdayConfigDoc[guild.id];
          if (!config || !config.enabled || !config.channelId) continue;
          
          try {
            const member = await guild.members.fetch(userId).catch(() => null);
            if (!member) continue;
            
            const channel = await guild.channels.fetch(config.channelId).catch(() => null);
            if (!channel) continue;
            
            const embed = new EmbedBuilder()
              .setTitle('🎊 生日快樂！')
              .setDescription(`今天是 <@${userId}> 的生日！✨\n讓我們一起祝他/她生日快樂，並送上最誠摯的祝福！🎂🎁`)
              .setColor(0xf39c12)
              .setThumbnail(member.user.displayAvatarURL())
              .setTimestamp();
              
            await channel.send({ content: `<@${userId}>`, embeds: [embed] });
            await gameData.addCoins(userId, 500);
          } catch (e) {
            console.warn(`[Birthday] Failed to send wish for ${userId} in ${guild.id}:`, e.message);
          }
        }
      }
    };

    // 每天凌晨 0 點執行一次檢查
    const scheduleNextBirthdayCheck = () => {
      const now = moment().tz('Asia/Taipei');
      const nextCheck = moment().tz('Asia/Taipei').add(1, 'day').startOf('day');
      const delay = nextCheck.diff(now);
      
      setTimeout(async () => {
        await checkBirthdays();
        scheduleNextBirthdayCheck();
      }, delay);
    };

    // 啟動時執行
    await connectToMongo().catch(err => {
      console.error('MongoDB 初始化失敗:', err);
      process.exit(1);
    });

    // 註冊指令
    await registerCommands(client).catch(err => {
      console.warn('註冊指令發生錯誤:', summarizeError(err));
    });

    // 生日檢查
    checkBirthdays();
    scheduleNextBirthdayCheck();

    // 音樂系統初始化
    if (client.music?.enabled && typeof client.music.init === 'function') {
      await client.music.init(client.user).catch(err => {
        console.error('[music] init failed:', err);
      });
      console.log('音樂系統初始化完成');
      if (client.lavalink?.nodeManager?.nodes) {
        console.log('當前音樂節點狀態:', client.lavalink.nodeManager.nodes.map(n => ({ id: n.id, connected: n.connected })));
      }
    }

    const primaryModel = (process.env.MODEL || 'gemini').toLowerCase();
    console.log(`\n========================================`);
    console.log(`✅ ${process.env.BOT_NAME || '白雲'} 已上線！登入為：${client.user.tag}`);
    console.log(`💬 文字模型: ${primaryModel === 'gemini' ? process.env.GEMINI_MODEL : process.env.COHERE_MODEL} (預設: ${primaryModel})`);
    console.log(`🖼️ 圖片模型: ${process.env.VISION_MODEL || ''}`);
    console.log(`========================================\n`);

    // 原生模組檢查
    const nativeModulesOk = await checkAndFixNativeModules();
    if (!nativeModulesOk) {
      console.warn('⚠️ 注意：原生模組似乎有問題，部分圖片功能可能無法使用。');
    }

    // 狀態循環更新
    const statusMessages = [
      '雲喵',
      '操作太複雜？輕鬆好用的系統在這裡！',
      '幫你解決問題，歡迎試試指令！',
      `《 ${process.env.BOT_NAME || '雲喵'} 》`
    ];

    const updateStatus = async () => {
      const count = client.guilds.cache.size;
      const randomMsg = statusMessages[Math.floor(Math.random() * statusMessages.length)];
      const activityText = randomMsg === '在線伺服器數量：' ? `${randomMsg}${count}` : randomMsg;
      try {
        await client.user.setActivity(activityText, { type: ActivityType.Playing });
      } catch (err) {
        console.error('狀態更新失敗:', summarizeError(err));
      }
    };

    setInterval(updateStatus, 10000);
    updateStatus();
  }
};
