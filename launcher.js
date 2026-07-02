const checkAndUpdate = require('./github.js');

(async () => {
    // 1. 程式啟動時，先攔截並執行更新檢查
    await checkAndUpdate();
    
    // 2. 更新檢查結束 (或跳過更新) 後，才正式載入你的機器人主程式
    require('./bot.js');
})();
