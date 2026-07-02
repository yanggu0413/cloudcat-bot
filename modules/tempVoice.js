const { loadDocument } = require('../utils/mongodb.js');

module.exports = async (oldState, newState) => {
    const member = newState.member;
    if (!member || member.user.bot) return;

    const guild = newState.guild;

    try {
        // 從資料庫讀取網頁上設定的臨時語音資料
        const doc = await loadDocument('system_configs', 'temp_voice');
        if (!doc) return;
        const config = doc[guild.id];

        // 如果功能沒開，或沒設定頻道，直接跳過
        if (!config || !config.enabled || !config.setupChannelId) return;

        const setupChannelId = config.setupChannelId;
        const categoryId = config.categoryId;

        // [觸發條件] 進入了「創建語音」頻道
        if (newState.channelId === setupChannelId) {
            // 創建一個新的專屬語音頻道
            const channelName = `🔊 ${member.user.username} 的頻道`;
            
            const newChannel = await guild.channels.create({
                name: channelName,
                type: 2, // 2 代表 GuildVoice
                parent: categoryId || null,
                permissionOverwrites: [
                    // 預設大家都能進來，但創建者擁有管理權限
                    { id: guild.id, allow: ['Connect'] },
                    { id: member.id, allow: ['ManageChannels', 'ManageRoles', 'MuteMembers', 'DeafenMembers', 'MoveMembers'] }
                ]
            });

            // 將使用者移入新創建的頻道
            await member.voice.setChannel(newChannel).catch(async () => {
                // 如果移動失敗（例如他秒退），就刪掉剛建好的空頻道
                await newChannel.delete().catch(() => {});
            });
        }

        // [刪除條件] 離開了一個頻道，我們檢查這個頻道是不是該被刪除的臨時頻道
        if (oldState.channelId && oldState.channelId !== setupChannelId) {
            const oldChannel = oldState.channel;
            
            // 判斷方式：如果這個頻道在這個「分類 (Category)」底下，且裡面已經沒有任何人了，就刪除它
            if (oldChannel && oldChannel.parentId === categoryId && oldChannel.members.size === 0) {
                await oldChannel.delete('臨時語音頻道為空，自動刪除').catch(() => {});
            }
        }
    } catch (error) {
        console.error('臨時語音系統發生錯誤:', error);
    }
};
