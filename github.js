const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// 版本號比對函數 (例如判斷 1.0.2 是否大於 1.0.1)
function isNewer(local, remote) {
    const l = local.replace(/[^0-9.]/g, '').split('.').map(Number);
    const r = remote.replace(/[^0-9.]/g, '').split('.').map(Number);
    for (let i = 0; i < Math.max(l.length, r.length); i++) {
        const lVal = l[i] || 0;
        const rVal = r[i] || 0;
        if (rVal > lVal) return true;
        if (rVal < lVal) return false;
    }
    return false;
}

async function checkAndUpdate() {
    console.log('🔄 正在檢查更新 請稍後...');
    try {
        // 1. 檢查環境是否支援 Git
        try {
            execSync('git --version', { stdio: 'ignore' });
        } catch (e) {
            console.log('⚠️ 伺服器未安裝 Git，跳過自動更新。');
            return;
        }

        // 2. 讀取本地版本號 (version.txt)
        const versionPath = path.join(__dirname, 'version.txt');
        let localVersion = '0.0.0';
        if (fs.existsSync(versionPath)) {
            localVersion = fs.readFileSync(versionPath, 'utf8').trim();
        }

        // 3. 獲取遠端 GitHub 版本號
        // 替換為你的 raw GitHub version.txt 網址
        const response = await fetch('https://raw.githubusercontent.com/kairo0916/cloudcat-bot/main/version.txt');
        if (!response.ok) throw new Error('無法連接到 GitHub 獲取版本資訊');
        const remoteVersion = (await response.text()).trim();

        // 4. 判斷是否需要更新
        if (isNewer(localVersion, remoteVersion)) {
            console.log(`\n✨ 有新的版本更新！(v${remoteVersion})`);
            
            // 獲取遠端最新資訊 (不馬上合併)
            execSync('git fetch origin main', { stdio: 'ignore' });

            // 取得被更改的檔案列表
            const diffOutput = execSync('git diff --name-only HEAD origin/main').toString().trim();
            const changedFiles = diffOutput ? diffOutput.split('\n') : [];
            
            console.log('📦 正在下載並覆蓋：');
            if (changedFiles.length > 0) {
                changedFiles.forEach(file => {
                    console.log(`✔ ${file}`);
                });
            } else {
                console.log('✔ (僅版本號變更)');
            }

            // 執行 Git Pull (精準只下載有變更的檔案)
            execSync('git pull origin main', { stdio: 'ignore' });
            
            // 智慧判斷：如果 package.json 有改動，自動幫你安裝新的依賴模組！
            if (changedFiles.includes('package.json')) {
                console.log('\n📦 發現 package.json 有更新，正在自動安裝新模組...');
                execSync('npm install', { stdio: 'inherit' });
            }

            console.log('\n✅ 更新完成！正在自動重啟...\n');
            
            // 退出進程。由於你使用的是 Pterodactyl 面板 / PM2，面板偵測到程式關閉會立刻「自動將其重啟」
            process.exit(0);
        } else {
            console.log(`✅ 目前已是最新版本 (v${localVersion})，跳過更新。\n`);
        }
    } catch (error) {
        console.error('❌ 檢查更新時發生錯誤：', error.message);
        console.log('⚠️ 放棄更新，繼續啟動機器人...\n');
    }
}

module.exports = checkAndUpdate;
