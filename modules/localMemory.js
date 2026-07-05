const Database = require('better-sqlite3');
const { GoogleGenAI, Type } = require('@google/genai');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const db = new Database(path.join(__dirname, '../data/memory.db'));

// 初始化資料表：加入了 metadata 以利於後續的「遺忘機制」管理
db.exec(`
    CREATE TABLE IF NOT EXISTS Entities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT,
        name TEXT,
        type TEXT,
        last_accessed DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, name)
    );
    CREATE TABLE IF NOT EXISTS Relations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT,
        guild_id TEXT,
        source_id INTEGER,
        relation_type TEXT,
        target_id INTEGER,
        weight INTEGER DEFAULT 1,
        last_updated DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(source_id) REFERENCES Entities(id),
        FOREIGN KEY(target_id) REFERENCES Entities(id)
    );
`);

// 準備 SQL
const insertEntity = db.prepare(`INSERT OR IGNORE INTO Entities (user_id, name, type) VALUES (?, ?, ?) RETURNING id;`);
const getEntity = db.prepare(`SELECT id FROM Entities WHERE user_id = ? AND name = ?`);
const insertRelation = db.prepare(`INSERT INTO Relations (user_id, guild_id, source_id, target_id, relation_type, weight) VALUES (?, ?, ?, ?, ?, 1)`);

// --- 核心功能 ---

// 1. 智慧關鍵詞提取器 (AI 生成關鍵字)
async function getRelevantKeywords(input) {
    try {
        const response = await ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: `從這句話中提取 3 個核心關鍵詞 (Entities)，只回傳 JSON 陣列："${input}"`,
            config: { responseMimeType: 'application/json' }
        });
        return JSON.parse(response.text);
    } catch { return []; }
}

// 2. 聯想式擷取 (結合關鍵字與核心記憶)
async function getMemoryContext(userId, input) {
    const keywords = await getRelevantKeywords(input);
    if (keywords.length === 0) return getGlobalImportantMemories(userId);

    let sql = `SELECT DISTINCT e1.name as s, r.relation_type as r, e2.name as t FROM Relations r 
               JOIN Entities e1 ON r.source_id = e1.id JOIN Entities e2 ON r.target_id = e2.id 
               WHERE r.user_id = ? AND (`;
    sql += keywords.map(() => 'e1.name LIKE ? OR e2.name LIKE ?').join(' OR ');
    sql += ') ORDER BY r.weight DESC, r.last_updated DESC LIMIT 10';

    const params = [userId, ...keywords.flatMap(k => [`%${k}%`, `%${k}%`])];
    const memories = db.prepare(sql).all(...params);
    
    return memories.length > 0 ? "相關記憶: " + memories.map(m => `${m.s} ${m.r} ${m.t}`).join("; ") : getGlobalImportantMemories(userId);
}

function getGlobalImportantMemories(userId) {
    const memories = db.prepare(`SELECT e1.name as s, r.relation_type as r, e2.name as t FROM Relations r 
        JOIN Entities e1 ON r.source_id = e1.id JOIN Entities e2 ON r.target_id = e2.id 
        WHERE r.user_id = ? ORDER BY r.weight DESC LIMIT 5`).all(userId);
    return memories.length > 0 ? "核心記憶: " + memories.map(m => `${m.s} ${m.r} ${m.t}`).join("; ") : "";
}

// 3. 記憶提取與衝突檢測 (System Instruction)
async function extractMemoryTriplets(text) {
    const prompt = `你是一個記憶管理員。分析輸入，若有新事實則標記 action 為 "INSERT"，若與背景矛盾則標記 "UPDATE" 或 "DELETE"。回傳 JSON 陣列。`;
    const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: text,
        config: { systemInstruction: prompt, responseMimeType: 'application/json' }
    });
    return JSON.parse(response.text);
}

// 4. 記憶執行器 (整合所有動作)
function saveTripletsToLocalDB(userId, guildId, triplets) {
    const tx = db.transaction((userId, guildId, triplets) => {
        for (const t of triplets) {
            if (t.action === 'DELETE' || t.action === 'UPDATE') {
                db.prepare(`DELETE FROM Relations WHERE user_id = ? AND relation_type = ?`).run(userId, t.oldRelationship || t.relationship);
            }
            if (t.action === 'INSERT' || t.action === 'UPDATE') {
                let src = getEntity.get(userId, t.source) || insertEntity.run(userId, t.source, t.sourceType);
                let tgt = getEntity.get(userId, t.target) || insertEntity.run(userId, t.target, t.targetType);
                insertRelation.run(userId, guildId, src.id || src.lastInsertRowid, tgt.id || tgt.lastInsertRowid, t.relationship, 1);
            }
        }
    });
    tx(userId, guildId, triplets);
}

// 5. 第四階段：自動化代謝 (遺忘機制) - 你可以在 bot.js 啟動時定期呼叫
function runGarbageCollection() {
    // 刪除 30 天未更新且權重低的記憶
    db.prepare(`DELETE FROM Relations WHERE last_updated < date('now', '-30 days') AND weight < 2`).run();
    console.log("[記憶系統] 已自動清理過期與低權重記憶。");
}

module.exports = { extractMemoryTriplets, saveTripletsToLocalDB, getMemoryContext, runGarbageCollection };