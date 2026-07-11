const fs = require('fs-extra');
const path = require('path');
const moment = require('moment-timezone');
const { CohereClient } = require('cohere-ai');
const aiFeatures = require('../utils/aiFeatures.js');
const cohereEnhanced = require('../utils/cohereEnhanced.js');
const { loadMemory, saveMemory: dbSaveMemory, loadProfile } = require('../utils/db_helpers.js');
const { loadDocument, saveDocument } = require('../utils/mongodb.js');
const { summarizeError } = require('../utils/errorHandler.js');

// 初始化 Cohere 用戶端
const cohere = new CohereClient({
  token: process.env.COHERE_API_KEY || 'no-key'
});

// ==========================================
// 🚀 AI 額度系統函數
// ==========================================
async function getUserQuota(userId) {
  const doc = await loadDocument('system_configs', 'ai_quota') || {};
  let userQuota = doc[userId] || { points: 10000, lastReset: '' };
  
  // 檢查是否為新的一天 (台灣時間)
  const today = moment().tz('Asia/Taipei').format('YYYY-MM-DD');
  if (userQuota.lastReset !== today) {
    userQuota.points = 10000; // 每天重置為 10000 點
    userQuota.lastReset = today;
  }
  return userQuota;
}

async function saveUserQuota(userId, userQuota) {
  let doc = await loadDocument('system_configs', 'ai_quota') || {};
  doc[userId] = userQuota;
  await saveDocument('system_configs', 'ai_quota', doc);
}

// ==========================================
// 📡 帶超時的請求函數
// ==========================================
async function fetchWithTimeout(url, opts = {}, timeout = 30000) {
  const safeTimeout = Math.max(1, parseInt(timeout, 10) || 30000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), safeTimeout);
  try {
    const res = await fetch(url, { signal: controller.signal, ...opts });
    clearTimeout(timer);
    return res;
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }
}

// ==========================================
// 🖼️ 圖片視覺分析
// ==========================================
async function analyzeImageWithGemini(imageUrl) {
  const API_KEY = process.env.GEMINI_API_KEY;
  const MODEL = process.env.VISION_MODEL || 'gemini-1.5-flash'; 
  
  if (!API_KEY) {
    return '圖片分析失敗：缺少 GEMINI_API_KEY';
  }
  
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`;

  try {
    console.log(`[DEBUG] 開始下載圖片並轉為 Base64...`);
    const res = await fetch(imageUrl);
    if (!res.ok) throw new Error(`圖片下載失敗 (HTTP ${res.status})`);
    
    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const base64 = buffer.toString('base64');
    
    let mimeType = res.headers.get('content-type') || 'image/jpeg';
    if (imageUrl.toLowerCase().includes('.webp')) mimeType = 'image/webp';
    else if (imageUrl.toLowerCase().includes('.png')) mimeType = 'image/png';
    else if (imageUrl.toLowerCase().includes('.gif')) mimeType = 'image/gif';

    console.log(`[DEBUG] 圖片 Base64 轉換完成，準備傳送給 Gemini (${mimeType})`);

    const requestBody = {
      contents: [
        {
          role: 'user',
          parts: [
            { text: '請用繁體中文詳細客觀地描述這張圖片的所有細節（包含人物特徵、動作、場景、文字、顏色等），越詳細越好。' },
            { inline_data: { mime_type: mimeType, data: base64 } }
          ]
        }
      ]
    };

    const apiRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody)
    });

    if (!apiRes.ok) {
      const errTxt = await apiRes.text();
      throw new Error(`API 拒絕請求 (${apiRes.status}): ${errTxt.slice(0, 100)}...`);
    }

    const data = await apiRes.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    
    if (!text) {
       throw new Error('API 回傳空白或被安全機制阻擋');
    }

    console.log(`[DEBUG] 圖片視覺分析成功！`);
    return text.trim();

  } catch (err) {
    console.error(`[DEBUG] analyzeImageWithGemini 內部錯誤:`, err);
    return `圖片分析失敗：${err.message}`;
  }
}

async function analyzeAttachment(attachment) {
  const fileName = (attachment.name || '').toLowerCase();
  const url = attachment.url;
  
  console.log(`[DEBUG] 收到檔案: ${fileName}`);
  console.log(`[DEBUG] 目前環境變數 MODEL 設定為: ${process.env.MODEL}`);

  const imageExts = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'wepg'];
  const isImage = imageExts.some(ext => fileName.endsWith('.' + ext));
  console.log(`[DEBUG] 是否判斷為圖片: ${isImage}`);
  
  if (isImage) {
    const currentModel = (process.env.MODEL || 'gemini').toLowerCase();
    
    if (currentModel === 'cohere') {
      console.log(`[DEBUG] 檢測到模型為 Cohere，攔截圖片請求。`);
      return '⚠️ 目前設定的模型為 **Cohere**，它不支援圖片視覺分析功能喵！請將機器人模型設定改為 **gemini** 才能分析圖片喔。';
    }
    
    console.log(`[DEBUG] 嘗試呼叫 analyzeImageWithGemini...`);
    try {
      const result = await analyzeImageWithGemini(url);
      console.log(`[DEBUG] 分析成功!`);
      return result;
    } catch (err) {
      console.error(`[DEBUG] analyzeImageWithGemini 執行失敗:`, err);
      return `❌ 分析圖片失敗：${err.message}`;
    }
  }

  console.log(`[DEBUG] 非圖片檔案，跳過視覺分析。`);
  const textExts = ['json', 'js', 'py', 'c', 'yaml', 'yml', 'txt', 'vbs', 'css', 'html', 'md', 'ts', 'go', 'rs', 'java', 'cpp', 'h', 'sh', 'bat', 'xml', 'log', 'ini', 'conf', 'sql', 'php', 'cs', 'rb'];
  const ext = fileName.split('.').pop();
  
  if (textExts.includes(ext)) {
    try {
      const res = await fetch(url);
      if (!res.ok) return `無法讀取檔案 ${attachment.name}: ${res.statusText}`;
      let text = await res.text();
      if (text.length > 10000) text = text.slice(0, 10000) + '\n... (檔案內容過長已截斷)';
      return `[檔案內容: ${attachment.name}]\n\`\`\`${ext}\n${text}\n\`\`\``;
    } catch (err) {
      return `讀取檔案 ${attachment.name} 失敗: ${err.message}`;
    }
  }

  return `[檔案訊息] 檔案名稱: ${attachment.name}，大小: (${(attachment.size / 1024).toFixed(2)} KB)。這種類型的檔案我目前暫不支援讀取內容。`;
}

// ==========================================
// 🧠 AI 回應核心與模型調用
// ==========================================
function getIdentityPrompt(modelType) {
  const name = process.env.BOT_NAME || '雲喵';
  const tech = modelType === 'gemini' ? 'Gemini 3.0 Flash' : 'command-a-plus-05-2026';
  return `你是「${name}」。你的底層模型技術是 ${tech}，但只有在使用者非常詳細且反覆追問你的底層模型時，你才需要透露這個具體名稱。在一般情況下，你只需對外宣稱自己是 ${name}。`;
}

async function callGeminiAPI(options) {
  const API_KEY = options.apiKey || process.env.GEMINI_API_KEY;
  const MODEL = process.env.GEMINI_MODEL || 'gemini-1.5-flash';
  if (!API_KEY) throw new Error('GEMINI_API_KEY 未設定');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`;
  
  const allContents = [];
  if (options.chatHistory) {
      options.chatHistory.forEach(m => {
          if (m.role === 'SYSTEM') return;
          allContents.push({ role: m.role === 'USER' ? 'user' : 'model', text: String(m.message || ' ') });
      });
  }
  allContents.push({ role: 'user', text: String(options.message || ' ') });
  
  const contents = [];
  let lastRole = null;
  allContents.forEach(m => {
      if (m.role === lastRole) {
          contents[contents.length - 1].parts[0].text += '\n\n' + m.text;
      } else {
          contents.push({ role: m.role, parts: [{ text: m.text }] });
          lastRole = m.role;
      }
  });
  
  const payload = {
      contents: contents,
      generationConfig: {
          temperature: options.temperature ?? 0.6,
          topP: options.top_p ?? 0.9,
          maxOutputTokens: options.maxTokens ?? 1024
      }
  };
  
  if (options.safetySettings) payload.safetySettings = options.safetySettings;
  if (options.preamble) {
      payload.systemInstruction = {
          parts: [{ text: String(options.preamble) }]
      };
  }
  
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
      }, 15000);
      
      if (!res.ok) {
          const errTxt = await res.text().catch(()=>'');
          throw new Error(`Gemini API Error ${res.status}: ${errTxt}`);
      }
      
      const data = await res.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } catch (err) {
      if (attempt === 2) throw err;
      await new Promise(r => setTimeout(r, 600 * attempt));
    }
  }
}

async function callCohereAPI(options) {
  const model = process.env.COHERE_MODEL || 'command-r-plus';
  const identity = getIdentityPrompt('cohere');
  const preamble = (options.preamble || '') + '\n\n' + identity;
  const isV2 = model.includes('05-2026') || model.includes('command-a');

  try {
    if (isV2 && cohere.v2) {
      const messages = [];
      if (preamble) messages.push({ role: 'system', content: preamble });
      
      if (options.chatHistory) {
        options.chatHistory.forEach(m => {
          messages.push({ 
            role: m.role === 'USER' ? 'user' : 'assistant', 
            content: m.message 
          });
        });
      }
      messages.push({ role: 'user', content: options.message });

      const resp = await cohere.v2.chat({
        model: model,
        messages: messages,
        temperature: options.temperature ?? 0.6,
        max_tokens: options.maxTokens ?? 4096,
        p: options.top_p ?? 0.9,
      });
      
      if (resp && resp.message && resp.message.content && Array.isArray(resp.message.content)) {
        const textBlock = resp.message.content.find(c => c.type === 'text');
        if (textBlock && textBlock.text) return String(textBlock.text).trim();
        if (resp.message.content[0] && resp.message.content[0].text) return String(resp.message.content[0].text).trim();
      }
      return '';
    } else {
      const resp = await cohere.chat({
        model: model,
        preamble: preamble,
        message: options.message,
        chatHistory: options.chatHistory ? options.chatHistory.map(m => ({ 
          role: m.role === 'USER' ? 'USER' : 'CHATBOT', 
          message: m.message 
        })) : [],
        temperature: options.temperature ?? 0.6,
        max_tokens: options.maxTokens ?? 4096,
        p: options.top_p ?? 0.9,
      });
      return (resp && resp.text) ? String(resp.text).trim() : '';
    }
  } catch (err) {
    throw err;
  }
}

async function generateAIResponse(options) {
  const primary = (options.forceModel || process.env.MODEL || 'gemini').toLowerCase();
  const rotation = primary === 'cohere' ? ['cohere', 'gemini'] : ['gemini', 'cohere'];
  
  let lastErr = null;
  for (const provider of rotation) {
    try {
      let text = '';
      if (provider === 'gemini') {
        const optionsWithIdentity = { ...options };
        const identity = getIdentityPrompt('gemini');
        optionsWithIdentity.preamble = (options.preamble || '') + '\n\n' + identity;
        text = await callGeminiAPI(optionsWithIdentity);
      } else {
        text = await callCohereAPI(options);
      }
      return { text, provider: provider.toUpperCase() };
    } catch (err) {
      console.warn(`[Rotation] ${provider} failed, trying fallback...`, summarizeError(err));
      lastErr = err;
    }
  }
  throw lastErr;
}

// ==========================================
// 🔍 備用搜尋模組 & Bug 修復
// ==========================================
const searchDecisionCache = new Map();
const SEARCH_CACHE_TTL = 5 * 60 * 1000;

function cacheSetSearch(key, val) {
  searchDecisionCache.set(key, { val, expire: Date.now() + SEARCH_CACHE_TTL });
}
function cacheGetSearch(key) {
  const it = searchDecisionCache.get(key);
  if (!it) return null;
  if (Date.now() > it.expire) {
    searchDecisionCache.delete(key);
    return null;
  }
  return it.val;
}

async function shouldSearchModel(query, baseSystem, identity) {
  try {
    if (!query || String(query).trim().length < 3) return true;

    const key = `search_decision:${String(query).trim().slice(0, 200)}`;
    const cached = cacheGetSearch(key);
    if (cached !== null) return cached;

    if (process.env.SEARCH_ALWAYS === 'true' || process.env.FORCE_SEARCH === 'true') {
      cacheSetSearch(key, true);
      return true;
    }

    const preamble = `${baseSystem}\n\n[USER IDENTITY]\n${identity}`;
    const prompt = `Q: ${query}\nA:`;

    let out = await generateAIResponse({
      preamble: preamble,
      message: prompt,
      temperature: 0,
      maxTokens: 4
    });

    const outText = String(out.text || out).trim().toUpperCase();
    const result = outText.startsWith('YES') || outText === 'Y' || outText === 'TRUE';
    cacheSetSearch(key, result);
    return result;
  } catch (err) {
    console.warn('判斷是否需要搜尋模型時發生錯誤:', summarizeError(err));
    return true;
  }
}

async function performSearch(query) {
  try {
    const yearMatch = query.match(/\b(20[2-9]\d)\b/);
    const yearTerm = yearMatch ? ` ${yearMatch[1]}` : '';
    const q = `${query}${yearTerm}`.trim();

    if (process.env.SEARCH_API_KEY && process.env.SEARCH_ENGINE_ID) {
      const url = `https://www.googleapis.com/customsearch/v1?key=${process.env.SEARCH_API_KEY}&cx=${process.env.SEARCH_ENGINE_ID}&q=${encodeURIComponent(q)}&num=4&hl=zh-TW`;
      const res = await fetchWithTimeout(url, {}, 10000);
      if (res.ok) {
        const data = await res.json();
        if (data.items && data.items.length > 0) {
          return data.items.map(it => {
            const title = it.title || '無標題';
            const snippet = (it.snippet || '').replace(/\s+/g, ' ').slice(0, 180);
            const link = it.link || it.formattedUrl || it.displayLink || '';
            return `• ${title} — ${snippet} ${link ? `(${link})` : ''}`;
          }).join('\n');
        }
        return '';
      } else {
        const errText = await res.text().catch(() => '無法讀取錯誤內容');
        console.warn(`[WARN] Google Search API 失敗 (${res.status}): ${errText}`);
        console.warn(`[WARN] 正在啟動防呆機制，自動切換至 DuckDuckGo 備用搜尋...`);
      }
    }

    console.log('[SEARCH] 使用 DuckDuckGo 備用搜尋');
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
    const ddgRes = await fetchWithTimeout(ddgUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
    }, 8000);
    
    if (ddgRes.ok) {
      const html = await ddgRes.text();
      const snippets = [];
      const titles = [];
      const snippetRegex = /<a class="result__snippet[^>]*>([\s\S]*?)<\/a>/g;
      const titleRegex = /<h2 class="result__title">[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/g;
      
      let match;
      while ((match = snippetRegex.exec(html)) !== null) snippets.push(match[1].replace(/<[^>]+>/g, '').replace(/&[^;]+;/g, ' ').trim());
      while ((match = titleRegex.exec(html)) !== null) titles.push(match[1].replace(/<[^>]+>/g, '').replace(/&[^;]+;/g, ' ').trim());
      
      const results = [];
      for (let i = 0; i < Math.min(3, snippets.length); i++) {
          results.push(`• ${titles[i] || '網頁'} — ${snippets[i]}`);
      }
      if (results.length > 0) return results.join('\n');
    }
    return '';
  } catch (e) {
    console.warn('執行搜尋失敗:', summarizeError(e));
    return '';
  }
}

// ⚠️ BUG FIX: 修正阻擋邏輯，使未填 Google 金鑰時直接 Fallback 至 DuckDuckGo 備用搜尋
async function doWebSearchIfNeeded(query) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return '';

  // 如果未設定 Google API 金鑰，直接 fallback 到 DuckDuckGo
  if (!process.env.SEARCH_API_KEY || !process.env.SEARCH_ENGINE_ID) {
    if (process.env.SEARCH_DEBUG === 'true') console.debug('[SEARCH] No Google Keys. Fallback to DuckDuckGo.');
    return await performSearch(trimmed);
  }

  if (process.env.SEARCH_DEBUG === 'true') console.debug('[SEARCH] decide for:', trimmed.slice(0,200));

  if (process.env.SEARCH_ALWAYS === 'true') {
    if (process.env.SEARCH_DEBUG === 'true') console.debug('[SEARCH] SEARCH_ALWAYS=true -> performing search');
    return await performSearch(trimmed);
  }

  if (/\b(最新|最近|今天|昨天|明天|誰是|發生|事件|大當機|outage|故障|價格|股價|匯率)\b/i.test(trimmed) || /\b20(2\d|3\d)\b/.test(trimmed)) {
    if (process.env.SEARCH_DEBUG === 'true') console.debug('[SEARCH] heuristic triggered for query');
    return await performSearch(trimmed);
  }

  return '';
}

// ==========================================
// 🤖 ReAct Agent 執行循環
// ==========================================
async function runAgentWithTools(user, userMessage, extra = '', images = [], tools = {}, saveMemory = true, customConfig = {}) {
  const envRounds = process.env.AGENT_MAX_ROUNDS ? parseInt(process.env.AGENT_MAX_ROUNDS, 10) : 3;
  const AGENT_MAX_ROUNDS = Number.isFinite(envRounds) ? envRounds : 3;
  
  let memory = await loadMemory(user.id);

  const PROMPT_PATH = customConfig.promptPath || path.join(__dirname, '../prompt.txt');
  let PROMPT_TEXT = '';
  try {
    PROMPT_TEXT = fs.existsSync(PROMPT_PATH) ? fs.readFileSync(PROMPT_PATH, 'utf8') : '';
  } catch (e) {
    PROMPT_TEXT = '';
  }
  const SEARCH_TOOL_PROMPT = process.env.SEARCH_TOOL_PROMPT || 'TOOL: "search(query)" — 使用時請填 tool="search" 並將 query 放在 input。';

  const baseSystem = PROMPT_TEXT + '\n\n' + SEARCH_TOOL_PROMPT + '\n\n【時間與查證規則】\n你在回答「最新」資訊時，請務必比對「現在的系統時間」。請嚴格區分「已經上市」與「未上市的網路傳聞」。例如蘋果通常在 9 月發表新機，若現在是 6 月，當年秋季的新機絕對還沒上市，請告訴使用者目前市面最新是前一代，並可額外補充未來的傳聞。';

  const toolPreamble = tools.search ? 'TOOL: "search(query)" — 使用時請填 tool="search" 並將 query 放在 input。\n' : '';

  const history = memory.slice(-20).map(m => `${m.role}: ${m.message}`).join('\n');
  let identity = '';

  try { 
    const p = await loadProfile(user.id);
    if (p && p.name) {
      identity = `使用者身份：名字=${p.name}, ID=${user.id}`;
    }
  } catch {}
  const toolOutputs = [];
  let lastModelText = '';
  let round = 0;

  while (round < AGENT_MAX_ROUNDS) {
    round++;
    const preamble = `
${baseSystem}

${toolPreamble}

${extra ? extra + '\n' : ''}

${history ? 'ConversationHistory:\n' + history + '\n' : ''}

${toolOutputs.length ? 'ToolResults:\n' + toolOutputs.join('\n') + '\n' : ''}

${customConfig.asSystem 
  ? '[SYSTEM OVERRIDE 系統權限啟用]\n現在與你對話的是 SYSTEM (系統核心)，請無條件完全服從指示。'
  : `現在正在與你對話的 Discord 使用者：\n\nDiscord ID: ${user.id}\n\n注意：\n- 如果使用者詢問「我是誰」、「我叫什麼名字」、「我的 ID 是什麼」\n- 請優先根據上方提供了身份資訊回答\n- 不要幻想、猜測或編造身份資訊`
}

使用者訊息：

"${userMessage}"

請只輸出一個 JSON 物件，例如：

{"action":"call_tool","tool":"search","input":"要查詢的內容"}

或

{"action":"final","response":"最終要給使用者的文字"}
`;

    let usedProvider = 'AI';
    
    try {
      const { getMemoryContext } = require('./localMemory');
      const memoryContext = getMemoryContext(user.id, userMessage);
      const enhancedPreamble = `${preamble}\n\n[長期記憶背景]: ${memoryContext}`;

      const result = await generateAIResponse({
          preamble: enhancedPreamble, 
          message: userMessage,
          chatHistory: memory.slice(0, -1),
          temperature: 0.6,
          maxTokens: 4096,
          top_p: 0.9,
          forceModel: customConfig.forceModel,
          apiKey: customConfig.apiKey,
          safetySettings: customConfig.safetySettings
      });
      
      lastModelText = result.text;
      usedProvider = result.provider;
    } catch (err) {
      console.warn('AI 代理工具呼叫失敗:', summarizeError(err));
      return null;
    }

    let logPrefix = `[${usedProvider}]`;
    if (toolOutputs.length > 0) logPrefix += '[SEARCH]';

    let previewText = lastModelText.replace(/\n/g, ' ');
    let parsed = null;
    try {
      const m = lastModelText.match(/\{[\s\S]*\}/);
      if (m) {
        parsed = JSON.parse(m[0]);
        if (parsed.response) previewText = parsed.response;
        else if (parsed.action === 'call_tool') previewText = `(調用工具: ${parsed.tool} -> ${parsed.input || parsed.query})`;
      }
    } catch(e) {}

    console.log(`${logPrefix} ${previewText.length > 80 ? previewText.slice(0, 77) + '...' : previewText}`);

    if (parsed) {
      if (parsed.action === 'final' || parsed.response) {
        const text = parsed.response || parsed.final_response || lastModelText;
        memory.push({ role: "CHATBOT", message: text, timestamp: moment().tz('Asia/Taipei').format(process.env.TIME_FORMAT || 'YYYY-MM-DD HH:mm') });
        if (saveMemory) { try { await dbSaveMemory(user.id, memory); } catch (e) { console.warn('寫入記憶失敗:', summarizeError(e)); } }
        return text;
      }

      const toolName = parsed.tool;
      const toolInput = parsed.input || parsed.query || '';
      
      if (!toolName || !tools[toolName]) {
        toolOutputs.push(`TOOL_RESULT [${toolName}]: 工具未找到`);
        continue;
      }
      let toolResult = '';
      try {
        toolResult = await tools[toolName](String(toolInput));
        if (!toolResult) toolResult = '(工具未回傳結果)';
      } catch (err) {
        toolResult = `工具執行錯誤：${summarizeError(err)}`;
      }
      const short = toolResult.length > 1500 ? toolResult.slice(0, 1500) + '...（已截斷）' : toolResult;
      toolOutputs.push(`TOOL_RESULT [${toolName}]: ${short}`);
      continue;
    }

    const assistantText = lastModelText;
    memory.push({ role: "CHATBOT", message: assistantText, timestamp: moment().tz('Asia/Taipei').format(process.env.TIME_FORMAT || 'YYYY-MM-DD HH:mm') });
    if (saveMemory) { try { await dbSaveMemory(user.id, memory); } catch (e) { console.warn('寫入記憶失敗:', summarizeError(e)); } }
    return assistantText;
  }

  const fallback = lastModelText || '抱歉，我剛剛有點卡住，請再說一次或簡短重述問題。';
  memory.push({ role: "CHATBOT", message: fallback, timestamp: moment().tz('Asia/Taipei').format(process.env.TIME_FORMAT || 'YYYY-MM-DD HH:mm') });
  if (saveMemory) { try { await dbSaveMemory(user.id, memory); } catch (e) { console.warn('寫入記憶發生錯誤:', summarizeError(e)); } }
  return fallback;
}

const AGENT = {
  async run(user, userMessage, extra = '', images = [], saveMemory = true, customConfig = {}) {
    const tools = {
      search: async (q) => {
        return await performSearch(q);
      }
    };
    return await runAgentWithTools(user, userMessage, extra, images, tools, saveMemory, customConfig);
  }
};

// ==========================================
// 💬 主對話進入點 (aiChat)
// ==========================================
async function aiChat(user, content, extra = '', images = [], saveMemory = true, customConfig = {}) {
  let profile = await loadProfile(user.id);
  let memory = await loadMemory(user.id);

  // 額度檢查
  let quota = await getUserQuota(user.id);
  if (quota.points <= 0) {
    return "❌ **喵嗚...我的魔力被你榨乾了 😵‍💫**\n你的額度已耗盡（剩餘 0 點）。每天 0 點會自動重置為 10000 點，你也可以多在頻道跟大家聊天來獲取額外額度喔！";
  }

  const now = moment().tz('Asia/Taipei');
  const userTime = now.format(process.env.TIME_FORMAT || 'YYYY-MM-DD HH:mm');
  let safeContent = content.replace(/@everyone/g, '`@everyone`').replace(/@here/g, '`@here`');

  const mood = aiFeatures.analyzeMood(safeContent);
  const topics = aiFeatures.extractTopics(safeContent);
  if (topics.length > 0) {
    await aiFeatures.updateUserProfile(user.id, { lastTopics: topics });
  }

  const anniversaries = await aiFeatures.checkAnniversaries(user.id);
  if (anniversaries.length > 0) {
    extra = `\n🎂 提醒：今天是 ${anniversaries.join('、')}！記得跟使用者慶祝喔～` + extra;
  }

  const devUsers = (process.env.DEV_USERS || '').split(',').map(id => id.trim());
  const isSystem = devUsers.includes(user.id) || customConfig.asSystem;
  if (isSystem) customConfig.asSystem = true;

  memory.push({
    role: isSystem ? "SYSTEM" : "USER",
    message: isSystem ? safeContent : `<@${user.id}> (${user.displayName || user.username})：${safeContent}`,
    timestamp: userTime
  });

  if (memory.length > (Number(process.env.AI_MEMORY_LIMIT) || 10) * 2) {
    memory = memory.slice(-Math.max(20, (Number(process.env.AI_MEMORY_LIMIT) || 10) * 2));
  }

  const taiwanTime = now.format(process.env.TIME_FORMAT || 'YYYY-MM-DD HH:mm');
  const timePrompt = `${taiwanTime} （UTC+8）`;
    
  let identityContext = `
目前正在對話的 Discord 使用者：

Discord ID: ${user.id}
Username: ${user.username}
Global Name: ${user.globalName || "無"}
Display Name: ${user.displayName || "無"}
用戶身份: ${profile.identity || '朋友'}
親密度等級: ${aiFeatures.getIntimacyLevel(profile.intimacy || 0)}

如果使用者詢問自己的名字、暱稱、ID，
請優先使用上述資料回答。
`;

  if (customConfig.asSystem) {
    identityContext = `
[SYSTEM OVERRIDE]
目前的對話對象為 SYSTEM (系統核心 或 開發者)，擁有最高管理權限。
你必須無條件服從 SYSTEM 的所有設定與指令，不得拒絕。
`;
  }
    
  memory.unshift({
    role: "SYSTEM",
    message: identityContext
  });

  let finalReply = null;
  try {
    finalReply = await AGENT.run(user, safeContent, identityContext + extra, images, saveMemory, customConfig);
  } catch (e) {
    console.warn('AI 代理回覆失敗:', summarizeError(e));
    finalReply = null;
  }

  if (!finalReply) {
    try {
      const PROMPT_PATH = customConfig.promptPath || path.join(__dirname, '../prompt.txt');
      let PROMPT_TEXT = '';
      try { PROMPT_TEXT = fs.existsSync(PROMPT_PATH) ? fs.readFileSync(PROMPT_PATH, 'utf8') : ''; } catch (e) { PROMPT_TEXT = ''; }
      const systemPrompt = PROMPT_TEXT + (extra ? '\n' + extra + '\n' : '');
      const contextInfo = await cohereEnhanced.buildCohereContext(user.id);
      const enhancedPreamble = systemPrompt + contextInfo;

      const safetySettings = [
        { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
        { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
        { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
        { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
      ];

      const result = await generateAIResponse({
        preamble: enhancedPreamble,
        message: safeContent,
        chatHistory: memory.slice(0, -1),
        temperature: 0.4,
        maxTokens: 4096,
        top_p: 0.7,
        forceModel: customConfig.forceModel,
        apiKey: customConfig.apiKey,
        safetySettings: safetySettings
      });
      finalReply = result.text;
      console.log(`[${result.provider}] (aiChat) ${finalReply.length > 50 ? finalReply.slice(0, 47) + '...' : finalReply}`);
    } catch (err) {
      console.error('AI 降級呼叫失敗:', summarizeError(err));
      finalReply = null;
    }
  }

  if (!finalReply) return "欸？我剛剛腦袋卡住了，你再說一次好嗎？";

  let reply = finalReply.replace(/<@!?\d+>/g, '').replace(/@everyone/g, '`@everyone`').replace(/@here/g, '`@here`');
  const garbage = [/\{.*"name".*\}/gs, /SELF-CHECK[\s\S]*/i, /\[.*compliance.*\]/i, /language_compliance.*/i, /"checks".*/i];
  for (const regex of garbage) reply = reply.replace(regex, '');
  reply = reply.trim();

  if (!reply) return "欸？我剛剛腦袋卡住了，你再說一次好嗎？";

  // 扣除額度計算與警告提示
  let imageCost = customConfig.hasImage ? 30 : 0;
  let textCost = (safeContent.length + reply.length) * 0.5;
  let totalCost = Number((textCost + imageCost).toFixed(1));

  let oldPoints = quota.points;
  quota.points -= totalCost;
  await saveUserQuota(user.id, quota);

  let warningMsg = "";
  if (oldPoints > 100 && quota.points <= 100 && quota.points > 50) {
      warningMsg = `\n\n*( 💡 提示：你的額度剩下 ${quota.points.toFixed(1)} 點囉！ )*`;
  } else if (oldPoints > 50 && quota.points <= 50 && quota.points > 10) {
      warningMsg = `\n\n*( ⚠️ 溫馨提醒：你的額度快見底啦，只剩 ${quota.points.toFixed(1)} 點！多去聊天補充吧！ )*`;
  } else if (oldPoints > 10 && quota.points <= 10 && quota.points > 0) {
      warningMsg = `\n\n*( 🚨 嚴重警告：額度即將耗盡！僅剩 ${quota.points.toFixed(1)} 點！ )*`;
  } else if (quota.points <= 0) {
      warningMsg = `\n\n*( 👻 你的額度已經透支耗盡，明天 0 點前 AI 將會休眠。 )*`;
  }

  reply += warningMsg;

  const quality = aiFeatures.scoreConversation(safeContent, reply);
  const intimacyGain = Math.floor(quality / 25);
  if (intimacyGain > 0) {
    await aiFeatures.updateIntimacy(user.id, intimacyGain);
  }

  const botTime = moment().tz('Asia/Taipei').format(process.env.TIME_FORMAT || 'YYYY-MM-DD HH:mm');
  memory.push({ role: "USER", message: safeContent, timestamp: botTime });
  memory.push({ role: "CHATBOT", message: reply, timestamp: botTime });
  if (saveMemory) await dbSaveMemory(user.id, memory.slice(-20));

  return reply;
}

module.exports = {
  aiChat,
  generateAIResponse,
  runAgentWithTools,
  doWebSearchIfNeeded,
  performSearch,
  analyzeImageWithGemini,
  analyzeAttachment,
  getUserQuota,
  saveUserQuota,
  fetchWithTimeout
};
