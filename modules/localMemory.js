// 檔案路徑：modules/localMemory.js
const Database = require('better-sqlite3');
const { GoogleGenAI, Type } = require('@google/genai');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// 確保資料夾存在
const dataDir = path.join(__dirname, '../data');
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

// 初始化 SQLite 資料庫
const db = new Database(path.join(dataDir, 'memory.db'));

// 建立圖形記憶所需的兩張表：Entities (實體) 與 Relations (關係)
db.exec(`
    CREATE TABLE IF NOT EXISTS Entities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, name) -- 確保同一個使用者的同一個實體不會重複建立
    );

    CREATE TABLE IF NOT EXISTS Relations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        source_id INTEGER NOT NULL,
        target_id INTEGER NOT NULL,
        relation_type TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, source_id, target_id, relation_type),
        FOREIGN KEY(source_id) REFERENCES Entities(id),
        FOREIGN KEY(target_id) REFERENCES Entities(id)
    );
`);

// 預備的 SQL 語句 (Prepared Statements，提升效能並防範 SQL Injection)
const insertEntity = db.prepare(`
    INSERT INTO Entities (user_id, name, type) 
    VALUES (?, ?, ?) 
    ON CONFLICT(user_id, name) 
    DO UPDATE SET last_seen = CURRENT_TIMESTAMP
    RETURNING id;
`);

const insertRelation = db.prepare(`
    INSERT INTO Relations (user_id, source_id, target_id, relation_type) 
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, source_id, target_id, relation_type) DO NOTHING;
`);

// 核心功能一：使用 Gemini 提取三元組記憶 (跟之前一樣)
async function extractMemoryTriplets(userMessage) {
    const prompt = `
    你是一個記憶提取系統。請分析使用者的輸入，提取出其中的關鍵實體（Entities）以及它們之間的關係（Relations）。
    只提取明確的事實，忽略無意義的發語詞。
    
    範例輸入："我明天要跟女朋友小美去吃拉麵"
    你應該提取出：
    1. (使用者) -[擁有女朋友]-> (小美)
    2. (使用者) -[計畫行程]-> (吃拉麵)
    3. (吃拉麵) -[時間]-> (明天)
    `;

    try {
        const response = await ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: `使用者說："${userMessage}"`,
            config: {
                systemInstruction: prompt,
                responseMimeType: 'application/json',
                responseSchema: {
                    type: Type.ARRAY,
                    description: '提取出的三元組記憶列表',
                    items: {
                        type: Type.OBJECT,
                        properties: {
                            source: { type: Type.STRING },
                            sourceType: { type: Type.STRING },
                            relationship: { type: Type.STRING },
                            target: { type: Type.STRING },
                            targetType: { type: Type.STRING }
                        },
                        required: ['source', 'sourceType', 'relationship', 'target', 'targetType'],
                    },
                },
            },
        });
        return JSON.parse(response.text);
    } catch (error) {
        console.error('提取記憶失敗:', error);
        return [];
    }
}

// 核心功能二：將提取出的三元組存入 SQLite
function saveTripletsToLocalDB(userId, triplets) {
    // 使用 Transaction 確保資料一致性
    const insertTransaction = db.transaction((userId, triplets) => {
        let addedCount = 0;
        for (const t of triplets) {
            // 1. 寫入或更新 Source 實體，取得 ID
            const sourceInfo = insertEntity.get(userId, t.source, t.sourceType);
            
            // 2. 寫入或更新 Target 實體，取得 ID
            const targetInfo = insertEntity.get(userId, t.target, t.targetType);
            
            // 3. 建立兩者之間的關係
            const relInfo = insertRelation.run(userId, sourceInfo.id, targetInfo.id, t.relationship);
            
            if (relInfo.changes > 0) addedCount++;
        }
        return addedCount;
    });

    try {
        const count = insertTransaction(userId, triplets);
        console.log(`[記憶系統] 成功為使用者 ${userId} 寫入了 ${count} 條新關係。`);
    } catch (error) {
        console.error('[記憶系統] 寫入資料庫時發生錯誤:', error);
    }
}

// 新增在 localMemory.js 中
function getRelevantMemories(userId, keywords) {
    // 這裡會撈出所有跟關鍵字有關聯的記憶節點
    const query = `
        SELECT DISTINCT e2.name, r.relation_type, e1.name as source_name
        FROM Relations r
        JOIN Entities e1 ON r.source_id = e1.id
        JOIN Entities e2 ON r.target_id = e2.id
        WHERE r.user_id = ? AND (e1.name IN (${keywords.map(() => '?').join(',')}) OR e2.name IN (${keywords.map(() => '?').join(',')}))
    `;
    const stmt = db.prepare(query);
    return stmt.all(userId, ...keywords, ...keywords);
}

// 加入到 modules/localMemory.js
function getMemoryContext(userId, input) {
    // 這裡我們簡單一點：先撈出該使用者所有的記憶 (未來可以加 AI 關鍵字比對)
    const stmt = db.prepare(`
        SELECT e1.name as s, r.relation_type as r, e2.name as t 
        FROM Relations r
        JOIN Entities e1 ON r.source_id = e1.id
        JOIN Entities e2 ON r.target_id = e2.id
        WHERE r.user_id = ?
        LIMIT 10
    `);
    const memories = stmt.all(userId);
    if (memories.length === 0) return "";
    
    return "背景記憶知識點: " + memories.map(m => `${m.s} ${m.r} ${m.t}`).join("; ") + "。請根據這些事實回答。";
}

module.exports = {
    extractMemoryTriplets,
    saveTripletsToLocalDB,  
    getMemoryContext
};