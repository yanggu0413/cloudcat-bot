const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { joinVoiceChannel } = require('@discordjs/voice');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('語音聊天')
    .setDescription('讓雲喵加入語音頻道唸出 AI 回覆 (半語音模式)')
    .addSubcommand(sub => 
        sub.setName('加入')
           .setDescription('加入你所在的語音頻道，並將目前的文字頻道設為收音區')
    )
    .addSubcommand(sub => 
        sub.setName('離開')
           .setDescription('退出語音頻道，結束語音聊天模式')
    ),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

    if (sub === '加入') {
        const memberVoice = interaction.member.voice.channel;
        if (!memberVoice) {
            return interaction.reply({ content: '❌ 你必須先加入一個語音頻道喵！', flags: MessageFlags.Ephemeral });
        }

        // 🚨 終極防呆：檢查 Lavalink 音樂系統是不是正在用
        const player = client.music?.playerManager?.getPlayer(guildId);
        if (player) {
            return interaction.reply({ 
                content: '❌ 雲喵現在正在播放音樂！Discord 規定我不能同時去兩個語音頻道，請先停止音樂喵！', 
                flags: MessageFlags.Ephemeral 
            });
        }

        try {
            const connection = joinVoiceChannel({
                channelId: memberVoice.id,
                guildId: guildId,
                adapterCreator: interaction.guild.voiceAdapterCreator,
                selfDeaf: true,  // 機器人拒聽，保護隱私不偷聽
                selfMute: false
            });

            // 紀錄綁定的語音頻道跟文字頻道
            client.ttsChannels.set(guildId, {
                connection: connection,
                textChannelId: interaction.channelId
            });

            return interaction.reply({ content: `✅ 雲喵已帶著麥克風加入 **${memberVoice.name}**！\n現在只要在 **這個文字頻道** 跟我聊天，我就會用語音回答你喵～` });
        } catch (err) {
            return interaction.reply({ content: `❌ 加入失敗: ${err.message}`, flags: MessageFlags.Ephemeral });
        }
    }

    if (sub === '離開') {
        if (client.ttsChannels.has(guildId)) {
            const vcData = client.ttsChannels.get(guildId);
            vcData.connection.destroy();
            client.ttsChannels.delete(guildId);
            return interaction.reply({ content: '👋 雲喵已離開語音頻道，麥克風關閉喵～' });
        } else {
            return interaction.reply({ content: '❌ 雲喵目前沒有在用語音聊天喵。', flags: MessageFlags.Ephemeral });
        }
    }
  }
};
