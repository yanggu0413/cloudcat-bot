const { getOwnerWelcomeEmbed } = require('../utils/welcome_owner');

module.exports = {
  name: 'guildCreate',
  async execute(guild, client) {
    try {
      const owner = await guild.fetchOwner();
      if (!owner) return;

      const embed = getOwnerWelcomeEmbed(guild, client);

      await owner.send({ embeds: [embed] }).catch(() => {
        console.warn(`無法私訊給伺服器 ${guild.name} 的擁有者 ${owner.user.tag}`);
      });
    } catch (err) {
      console.error('guildCreate 事件處理出錯:', err);
    }
  }
};
