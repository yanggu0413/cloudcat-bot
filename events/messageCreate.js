const { PermissionFlagsBits } = require('discord.js');
const { getMemoryContext, extractMemoryTriplets, saveTripletsToLocalDB } = require('../modules/localMemory');
const { getUserQuota, saveUserQuota, aiChat, analyzeAttachment } = require('../modules/aiAgent');
const { splitMessagePreserveCodeBlocks, sendChunksSequentially } = require('../utils/discordUtils');
const { loadDocument, saveDocument } = require('../utils/mongodb');
const { checkBanned } = require('../modules/GlobalBlacklist');
const banModule = require('../modules/GlobalBlacklist');
const gameData = require('../utils/gameData');
const { summarizeError } = require('../utils/errorHandler');
const { logSystemEventToChannel } = require('../utils/logger');
const moment = require('moment-timezone');

const inFlightMessages = new Set();
const spamTracker = new Map();

// 定時清理洗頻追蹤器
setInterval(() => {
  const now = Date.now();
  for (const [key, data] of spamTracker.entries()) {
    if (data.msgs.length === 0 || now - data.msgs[data.msgs.length - 1].time > 300000) {
      spamTracker.delete(key);
    }
  }
}, 3600000);

// 指令使用次數統計
async function incrementCommandUsage() {
  try {
    const usageDoc = await loadDocument('system_configs', 'command_usage') || { count: 0 };
    const commandUsageCount = (usageDoc.count || 0) + 1;
    await saveDocument('system_configs', 'command_usage', { count: commandUsageCount });
  } catch (e) {
    console.error('更新指令使用次數失敗:', e);
  }
}

// 輔助簽到函數移到這裡或從 gameData 調用
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function reward() {
  return Math.floor(Math.random() * 5) + 1;
}

async function autoSign(userId) {
  const data = await loadDocument('system_configs', 'daily_sign') || { users: {} };
  if (!data.users) data.users = {};

  if (!data.users[userId]) {
    data.users[userId] = {
      last: null,
      streak: 0,
      total: 0,
      shards: 0
    };
  }

  const u = data.users[userId];
  
  if (u.lastSign) { u.last = u.lastSign; delete u.lastSign; }
  if (u.balance !== undefined) { u.shards = (u.shards || 0) + u.balance; delete u.balance; }
  u.shards = u.shards || 0;
  u.total = u.total || 0;
  u.streak = u.streak || 0;

  const t = today();

  if (u.last === t) {
    return null;
  }

  const y = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  })();

  if (u.last === y) {
    u.streak += 1;
  } else {
    u.streak = 1;
  }

  u.last = t;
  u.total += 1;
  const r = reward();
  u.shards = (u.shards || 0) + r;

  await saveDocument('system_configs', 'daily_sign', data);

  return r;
}

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    try {
      if (message.author?.bot) return;

      // 1. 提取並存入長期記憶 (異步)
      const userMessage = message.content;
      const userId = message.author.id;
      const guildId = message.guild ? message.guild.id : null;

      (async () => {
        try {
          const context = await getMemoryContext(userId, userMessage);
          const triplets = await extractMemoryTriplets(`${userMessage} \n\n 參考背景記憶: ${context}`);
          if (triplets && triplets.length > 0) {
            saveTripletsToLocalDB(userId, guildId, triplets);
          }
        } catch (err) {
          console.error("記憶系統處理失敗:", err);
        }
      })();

      // 🚀 聊天增加額度 (每句話隨機加 0.5~2 點)
      if (message.guild && !message.content.startsWith(process.env.PREFIX || '>')) {
        try {
          let quota = await getUserQuota(message.author.id);
          const gain = Number((Math.random() * 1.5 + 0.5).toFixed(1));
          quota.points += gain;
          await saveUserQuota(message.author.id, quota);
        } catch (e) {
          console.warn('額度增加失敗:', e.message);
        }
      }

      // --- 自動簽到 ---
      if (message.guild) {
        const r = await autoSign(message.author.id);
        if (r !== null) {
          message.channel.send({ content: `✔ <@${message.author.id}>，成功簽到! 獲得 ${r} 個白雲碎片!` })
            .then(msg => setTimeout(() => msg.delete().catch(() => {}), 5000))
            .catch(e => console.log("自動簽到訊息發送失敗:", e.message));
        }
      }

      const isDM = !message.guild;

      // --- 防洗頻 ---
      if (!isDM) {
        try {
          const antiSpamDoc = await loadDocument('system_configs', 'antispam');
          if (antiSpamDoc && antiSpamDoc[message.guild.id]?.enabled) {
            const key = `${message.guild.id}-${message.author.id}`;
            const now = Date.now();
            const userData = spamTracker.get(key) || { msgs: [], warned: false };
            
            userData.msgs = userData.msgs.filter(m => now - m.time < 5000);
            userData.msgs.push({ time: now, id: message.id });
            spamTracker.set(key, userData);

            if (userData.msgs.length >= 6) {
              if (!userData.warned) {
                message.channel.send(`⚠️ <@${message.author.id}> 請不要洗頻！`);
                logSystemEventToChannel(client, ':warning: 惡意洗頻', 
                  `**攔截頻道**：\n<#${message.channel.id}>\n\n**使用者名稱**：\n\`${message.author.username}\``, 
                  0xED4245);
                userData.warned = true;
              }
              await message.delete().catch(()=>{});
              return;
            } else {
              userData.warned = false;
            }
          }
        } catch(e) {}
      }

      if (inFlightMessages.has(message.id)) return;
      inFlightMessages.add(message.id);
      const cleanup = () => { inFlightMessages.delete(message.id); };

      // --- 連結過濾系統 ---
      if (!isDM) {
        try {
          const filterDoc = await loadDocument('system_configs', 'link_filter');
          const guildFilter = filterDoc?.[message.guild.id];
          if (guildFilter?.enabled && guildFilter?.channels?.includes(message.channel.id)) {
            const urlRegex = /(https?:\/\/[^\s]+)/gi;
            if (urlRegex.test(message.content)) {
              if (!message.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
                await message.delete().catch(() => {});
                const warn = await message.channel.send(`⚠️ <@${message.author.id}> 此頻道禁止發送外部連結！`).catch(() => {});
                setTimeout(() => warn?.delete().catch(() => {}), 5000);
                logSystemEventToChannel(client, ':link: 連結攔截', 
                  `**攔截頻道**：\n<#${message.channel.id}>\n\n**訊息內容**：\n\`${message.content.slice(0, 500)}\`\n\n**使用者名稱**：\n\`${message.author.username}\`\n\n**使用者ID**：\n\`${message.author.id}\``, 
                  0xED4245);
                cleanup(); return;
              }
            }
          }
        } catch (e) { console.warn('連結過濾失敗:', e); }
      }
      
      // --- 指令前綴與音樂 ---
      let PREFIX = process.env.PREFIX || '>';
      let musicEnabled = true;

      if (!isDM) {
        try {
          const guildDoc = await loadDocument('guilds', message.guild.id);
          if (guildDoc && guildDoc.settings) {
            if (guildDoc.settings.prefix) PREFIX = guildDoc.settings.prefix;
            if (guildDoc.settings.musicEnabled === false) musicEnabled = false;
          }
        } catch (e) {}
      }

      const isQuote = message.content.startsWith('> ') || message.content.startsWith('>\n');
      
      if (PREFIX && message.content.startsWith(PREFIX) && !isQuote && !isDM) {
        const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
        const cmdName = args.shift().toLowerCase();
        
        if (cmdName.length > 0) {
          if (await checkBanned(message)) { cleanup(); return; }
          
          if (['play', 'skip', 'stop', 'queue', 'np', '音樂', 'music'].includes(cmdName)) {
              if (!musicEnabled) {
                  await message.reply('❌ **本伺服器的管理員已透過網頁控制台關閉了「音樂系統」功能！**\n如需使用，請聯繫管理員至後台重新開啟。').catch(() => {});
                  cleanup(); return;
              }
          }

          if (['ban', 'unban'].includes(cmdName)) {
            try { await banModule.execute(message, args, client, cmdName); } catch (err) {}
            cleanup(); return;
          }
          
          const cmd = client.textCommands.get(cmdName);
          if (cmd) {
            try {
              await cmd.execute(message, args, client, null, cmdName);
              await incrementCommandUsage();
            } catch (err) {
              console.error(`執行文字指令失敗 (${cmdName}):`, err);
            }
          } else {
            await message.reply({ content: `❌ 不存在的指令，試試 \`${PREFIX}help\`` }).catch(() => {});
          }
          cleanup(); return;
        }
      }

      // --- 數字接龍 ---
      try {
        if (!isDM) {
          const countingData = await loadDocument('system_configs', 'counting') || {};
          const guildData = countingData[message.guild.id];

          if (guildData && guildData.enabled && message.channel.id === guildData.channelId) {
            const contentTrimmed = message.content.trim();
            if (/^\d+$/.test(contentTrimmed)) {
              const inputNumber = parseInt(contentTrimmed, 10);
              const nextNumber = guildData.currentNumber + 1;

              if (guildData.lastUserId === message.author.id) {
                await message.react("❌").catch(() => {});
                await message.reply({ content: `⚠️ <@${message.author.id}> 不能連續數兩次喔！目前數字依然是 **${guildData.currentNumber}**，接下來請換其他人數 **${nextNumber}**。`, allowedMentions: { repliedUser: false } });
                cleanup(); return; 
              }

              if (inputNumber === nextNumber) {
                guildData.currentNumber = nextNumber;
                guildData.lastUserId = message.author.id;
                if (nextNumber > (guildData.highestRecord || 0)) guildData.highestRecord = nextNumber;
                countingData[message.guild.id] = guildData;
                await saveDocument('system_configs', 'counting', countingData);
                await message.react("✅").catch(() => {});
                await message.reply({ content: `✅ 數字正確！目前進度：**${nextNumber}**，下一個數字是 **${nextNumber + 1}**！`, allowedMentions: { repliedUser: false } });
                cleanup(); return; 
              } else {
                await message.react("🤔").catch(() => {});
                await message.reply({ content: `⚠️ <@${message.author.id}> 數字數錯囉！目前進度依然是 **${guildData.currentNumber}**，下一個正確數字應該是 **${nextNumber}**。`, allowedMentions: { repliedUser: false } });
                cleanup(); return; 
              }
            }
          }
        }
      } catch (countingErr) {
        console.error("數字接龍運行錯誤：", countingErr);
      }

      let isReplyToBot = false;
      if (message.reference?.messageId) {
        try {
          const repliedMsg = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
          if (repliedMsg) {
            const repliedAuthorId = repliedMsg.author?.id || repliedMsg.interaction?.user?.id;
            if (repliedAuthorId === client.user.id) isReplyToBot = true;
            if (!isReplyToBot && repliedMsg.webhookId && repliedMsg.content?.includes(`<@${client.user.id}>`)) isReplyToBot = true;
          }
        } catch (err) {
          console.warn('獲取回覆訊息失敗:', summarizeError(err));
        }
      }

      let isDirectTrigger = false;
      if (isDM) {
        isDirectTrigger = true;
      } else {
        const mentioned = message.mentions?.has?.(client.user) || false;
        isDirectTrigger = mentioned || isReplyToBot;
      }

      if (!isDM && (!isDirectTrigger || message.mentions?.everyone)) { cleanup(); return; }

      const rawContent = message.content.replace(/<@!?(\d+)>/g, '').trim();
      const hasText = rawContent.length > 0;
      const hasAttachment = message.attachments && message.attachments.size > 0;

      if (!hasText && !hasAttachment) { cleanup(); return; }
      if (rawContent === '@everyone' || rawContent === '@here') { cleanup(); return; }

      const user = {
        id: message.author.id,
        username: message.author.username,
        globalName: message.author.globalName,
        displayName: message.member?.displayName
      };

      if (client.cooldown.has(user.id)) {
        await message.react('⏳').catch(()=>{});
        cleanup(); return;
      }
      client.cooldown.set(user.id, true);

      let thinkingMsg = null;
      let typingInterval = null;

      try {
        thinkingMsg = await message.reply('## 💭 思考中..').catch(()=>null);
        if (!thinkingMsg) throw new Error('無法發送思考訊息');

        // 啟動打字狀態
        await message.channel.sendTyping().catch(() => {});
        typingInterval = setInterval(() => {
          message.channel.sendTyping().catch(() => {});
        }, 8000);

        let finalExtra = '';
        let fileContent = '';
        let hasImage = false;

        if (hasAttachment) {
          const filesArray = Array.from(message.attachments.values());
          const attachmentsContent = [];
          for (const file of filesArray) {
            const result = await analyzeAttachment(file);
            attachmentsContent.push(result);
            if (result.includes('[DEBUG] 是否判斷為圖片: true') || result.includes('分析圖片') || file.contentType?.startsWith('image/')) {
              hasImage = true;
            }
          }
          fileContent = attachmentsContent.join('\n\n');
        }

        if (fileContent) {
          finalExtra = `\n\n【使用者傳送了檔案內容】\n${fileContent}`;
        }

        // 調用 AI 對話
        const replyText = await aiChat(user, rawContent, finalExtra, [], true, { hasImage });
        
        if (typingInterval) clearInterval(typingInterval);
        
        // 刪除思考中訊息
        await thinkingMsg.delete().catch(() => {});

        // 切割長訊息並回傳
        const chunks = splitMessagePreserveCodeBlocks(replyText);
        await sendChunksSequentially(message, chunks);

      } catch (err) {
        console.error('AI 聊天執行失敗:', err);
        if (typingInterval) clearInterval(typingInterval);
        if (thinkingMsg) await thinkingMsg.delete().catch(() => {});
        await message.reply('❌ 貓貓的腦袋剛剛短路了，請再試一次喵～').catch(() => {});
      } finally {
        setTimeout(() => client.cooldown.del(user.id), 2000);
        cleanup();
      }

    } catch (err) {
      console.error('messageCreate 事件處理重大錯誤:', err);
    }
  }
};
