require("dotenv").config();

// global.setTimeout interceptor to prevent negative delay warning
const originalSetTimeout = setTimeout;
global.setTimeout = (callback, delay, ...args) => {
    let safeDelay = delay;
    if (typeof safeDelay === 'number' && safeDelay < 0) {
        safeDelay = 1;
    }
    return originalSetTimeout(callback, safeDelay, ...args);
};

const startTime = process.hrtime.bigint();
const fs = require('fs-extra');
const path = require('path');
const { 
  Client, 
  GatewayIntentBits, 
  Partials, 
  Collection
} = require('discord.js');
const PQueue = require('p-queue').default;
const NodeCache = require('node-cache');
const musicConfig = require('./config/music');
const { aiChat, analyzeImageWithGemini } = require('./modules/aiAgent');
const { splitMessagePreserveCodeBlocks, sendChunksSequentially } = require('./utils/discordUtils');

const requiredEnvs = ['DISCORD_TOKEN']; 
const missingEnvs = requiredEnvs.filter(k => !process.env[k]);
if (missingEnvs.length > 0) {
  console.error(`❌ 啟動失敗: 缺少必要的環境變數 -> ${missingEnvs.join(', ')}`);
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates
  ],
  partials: [
    Partials.Channel,
    Partials.Message,
    Partials.Reaction
  ]
});

client.ws.shards.forEach(shard => shard.setMaxListeners(20));

// 初始化音樂系統
let musicBootstrap = { enabled: false };
if (musicConfig.enabled) {
  try {
    musicBootstrap = require('./lavalink')(client);
  } catch (err) {
    console.error('[music] bootstrap failed:', err);
    musicBootstrap = { enabled: false, error: err };
  }
}
client.music = musicBootstrap;

// 掛載全域屬性與快取
client.slashCommands = new Collection();
client.textCommands = new Collection();
client.aiQueue = new PQueue({ interval: 3000, intervalCap: 1 });
client.cooldown = new NodeCache({ stdTTL: 3 });
client.dailyQuote = new NodeCache({ stdTTL: 86400 });
client.ttsChannels = new Map();

// 綁定工具函數供指令或事件調用
client.aiChat = aiChat;
client.analyzeImageWithGemini = analyzeImageWithGemini;
client.splitMessagePreserveCodeBlocks = splitMessagePreserveCodeBlocks;
client.sendChunksSequentially = sendChunksSequentially;

// --- 動態載入指令 ---
const loadCommands = (dir, collection, type) => {
  const fullPath = path.join(__dirname, dir);
  if (!fs.existsSync(fullPath)) return console.warn(`目錄不存在: ${dir}`);
  fs.readdirSync(fullPath, { withFileTypes: true }).forEach(entry => {
    if (entry.isDirectory()) {
      if (type === 'slash' && entry.name.toLowerCase() === 'music' && !client.music?.enabled) return;
      loadCommands(path.join(dir, entry.name), collection, type);
      return;
    }
    if (!entry.isFile() || !entry.name.endsWith('.js')) return;
    const file = entry.name;
    try {
      const cmd = require(path.join(fullPath, file));
      if (type === 'slash' && cmd.data?.name) {
        collection.set(cmd.data.name, cmd);
      } else if (type === 'text' && cmd.name) {
        collection.set(cmd.name, cmd);
        if (cmd.aliases && Array.isArray(cmd.aliases)) {
          cmd.aliases.forEach(alias => collection.set(alias, cmd));
        }
      }
    } catch (err) {
      console.error(`${type} 指令載入失敗 ${file}:`, err);
    }
  });
};
loadCommands('commands/slash', client.slashCommands, 'slash');
loadCommands('commands/text', client.textCommands, 'text');

// --- 動態載入事件監聽器 (Event Loader) ---
const eventsDir = path.join(__dirname, 'events');
if (fs.existsSync(eventsDir)) {
  const eventFiles = fs.readdirSync(eventsDir).filter(file => file.endsWith('.js'));
  for (const file of eventFiles) {
    try {
      const event = require(`./events/${file}`);
      // 確保將 startTime 傳給 ready 事件
      if (event.name === 'ready') {
        global.startTime = startTime;
      }
      if (event.once) {
        client.once(event.name, (...args) => event.execute(...args, client));
      } else {
        client.on(event.name, (...args) => event.execute(...args, client));
      }
    } catch (err) {
      console.error(`事件載入失敗 ${file}:`, err);
    }
  }
}

// 系統全域異常攔截與日誌發送
const { logSystemEventToChannel } = require('./utils/logger');
process.on('unhandledRejection', (err) => {
  console.error('⚠️ [重大錯誤] Unhandled Rejection:');
  console.error(err?.stack || err);
  logSystemEventToChannel(client, '⚠️ 系統錯誤 (Unhandled Rejection)', `\`\`\`js\n${String(err?.stack || err).slice(0, 1000)}\n\`\`\``, 0xED4245);
});

process.on('uncaughtException', (err) => {
  console.error('⚠️ [重大錯誤] Uncaught Exception:');
  console.error(err?.stack || err);
  logSystemEventToChannel(client, '⚠️ 系統錯誤 (Uncaught Exception)', `\`\`\`js\n${String(err?.stack || err).slice(0, 1000)}\n\`\`\``, 0xED4245);
});

client.on('error', (err) => {
  console.error('機器人錯誤：', err?.message || err);
});

process.on('SIGINT', () => {
  console.warn('正在關閉...');
  client.destroy();
  process.exit(0);
});

client.login(process.env.DISCORD_TOKEN).catch(err => {
  console.error('登入失敗:', err);
  process.exit(1);
});