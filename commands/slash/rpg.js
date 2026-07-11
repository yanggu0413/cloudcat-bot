const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');

const rpg = require('../../utils/rpgSystem.js');
const gameData = require('../../utils/gameData.js');
const { generateAIResponse } = require('../../modules/aiAgent.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('rpg')
    .setDescription('雲喵奇幻 RPG 冒險世界')
    // 1. 創建角色
    .addSubcommand(sub =>
      sub.setName('創建')
        .setDescription('簽訂契約，開啟你的勇者冒險生涯')
        .addStringOption(o =>
          o.setName('職業')
            .setDescription('選擇你的初始職業')
            .setRequired(true)
            .addChoices(
              { name: '戰士 (高生命，擅長狩獵)', value: '戰士' },
              { name: '法師 (高攻擊，冥想恢復)', value: '法師' },
              { name: '盜賊 (速度快，劫富濟己)', value: '盜賊' },
              { name: '獵人 (精準追蹤，收集獸皮)', value: '獵人' },
              { name: '德魯伊 (自然化身，採集藥草)', value: '德魯伊' },
              { name: '礦工 (挖掘寶藏，開採礦石)', value: '礦工' },
              { name: '伐木工 (伐木好手，砍伐木材)', value: '伐木工' },
              { name: '農夫 (勤勞耕作，收割小麥)', value: '農夫' },
              { name: '鐵匠 (神兵鍛造，提煉鐵錠)', value: '鐵匠' },
              { name: '廚師 (美食專家，製作便當)', value: '廚師' },
              { name: '吟遊詩人 (傳唱故事，賺取小費)', value: '吟遊詩人' },
              { name: '牧師 (神聖治癒，凝聚精華)', value: '牧師' }
            )
        )
    )
    // 2. 查詢狀態
    .addSubcommand(sub => sub.setName('狀態').setDescription('查看你當前的勇者屬性、裝備與背包'))
    // 3. 商店
    .addSubcommand(sub => sub.setName('商店').setDescription('瀏覽冒險者商店的武器與藥水'))
    // 4. 購買
    .addSubcommand(sub =>
      sub.setName('購買')
        .setDescription('在商店購買武器或消耗品')
        .addStringOption(o =>
          o.setName('類型')
            .setDescription('要購買的品項類型')
            .setRequired(true)
            .addChoices({ name: '武器 (增加攻擊力)', value: 'weapon' }, { name: '消耗品/藥水', value: 'consumable' })
        )
        .addIntegerOption(o =>
          o.setName('品項id')
            .setDescription('輸入品項 ID (可在商店中查詢)')
            .setRequired(true)
        )
    )
    // 5. 出售
    .addSubcommand(sub =>
      sub.setName('出售')
        .setDescription('出售背包中的材料或藥水換取金幣')
        .addStringOption(o =>
          o.setName('物品名稱')
            .setDescription('要出售的物品名稱')
            .setRequired(true)
        )
    )
    // 6. 轉職
    .addSubcommand(sub =>
      sub.setName('轉職')
        .setDescription('更換職業 (需要花費 1000 金幣)')
        .addStringOption(o =>
          o.setName('職業')
            .setDescription('選擇要轉入的新職業')
            .setRequired(true)
            .addChoices(
              { name: '戰士', value: '戰士' },
              { name: '法師', value: '法師' },
              { name: '盜賊', value: '盜賊' },
              { name: '獵人', value: '獵人' },
              { name: '德魯伊', value: '德魯伊' },
              { name: '礦工', value: '礦工' },
              { name: '伐木工', value: '伐木工' },
              { name: '農夫', value: '農夫' },
              { name: '鐵匠', value: '鐵匠' },
              { name: '廚師', value: '廚師' },
              { name: '吟遊詩人', value: '吟遊詩人' },
              { name: '牧師', value: '牧師' }
            )
        )
    )
    // 7. 治療
    .addSubcommand(sub =>
      sub.setName('治療')
        .setDescription('在溫泉休息，恢復生命值與體力 (花費 20 金幣，恢復 50 血量)')
    )
    // 8. 強化武器
    .addSubcommand(sub => sub.setName('強化').setDescription('在鐵匠鋪強化你的武器'))
    // 9. 贈送
    .addSubcommand(sub =>
      sub.setName('贈送')
        .setDescription('交易物品或金幣給其他勇者')
        .addUserOption(o => o.setName('對象').setDescription('接收的玩家').setRequired(true))
        .addStringOption(o => o.setName('項目').setDescription('輸入「金幣」或要贈送的物品名稱').setRequired(true))
        .addIntegerOption(o => o.setName('數量').setDescription('要贈送的數量').setRequired(true).setMinValue(1))
    )
    // 10. 職業行動
    .addSubcommand(sub => sub.setName('行動').setDescription('執行你目前職業的專屬工作，賺取金金與材料'))
    // 11. AI 冒險
    .addSubcommand(sub => sub.setName('冒險').setDescription('🧭 開始一場隨機的 AI 奇遇冒險！(消耗 20 體力)'))
    // 12. 教學
    .addSubcommand(sub => sub.setName('教學').setDescription('📖 顯示新手指引與職業玩法說明')),

  async execute(interaction, client) {
    // 這裡我們只回覆 ephemeral 避免洗屏
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const sub = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    let p = await rpg.getPlayer(userId);

    // === 教學指引 (或是玩家尚未創建角色) ===
    if (sub === '教學' || !p) {
      // 只有在不是主動查詢教學，且沒有角色的情況下，給予提示
      const tipMsg = (!p && sub !== '教學') ? '你目前還沒有創建任何勇者角色喔！請先使用 `/rpg 創建` 選擇你的初始職業。' : '歡迎來到白雲奇幻世界！以下是新手指引。';
      
      const guideEmbed = new EmbedBuilder()
        .setTitle('🧭 歡迎加入白雲 RPG 冒險！')
        .setDescription(tipMsg)
        .addFields(
          { name: '📜 新手指引與玩法說明', value: `1. **選擇職業**：使用 \`/rpg 創建 [職業]\`。共有戰士、法師、礦工等 12 種不同職業！\n2. **賺取資源**：使用 \`/rpg 行動\` 可以消耗體力工作，獲得金幣或該職業的專屬材料（如礦石、木材）。\n3. **變賣材料**：使用 \`/rpg 出售 [物品]\` 可以將採集到的資源以合理的價位賣給白雲商會換取金幣。\n4. **購買裝備**：金幣可透過 \`/rpg 商店\` 購買更強大的武器或藥水，並使用 \`/rpg 強化\` 永久提升武器攻擊力！\n5. **AI 奇遇冒險**：使用 \`/rpg 冒險\` 可進入動態 AI 劇本冒險。AI 會根據你的狀態現場寫出奇幻故事，你需要透過按鈕進行抉擇，決定你的獎懲！` },
          { name: '🧪 基礎屬性說明', value: `💚 **生命值 (HP)**：打怪或觸發陷阱會受傷，若為 0 則無法冒險。可透過 \`/rpg 治療\` 恢復。\n⚡ **體力值 (Stamina)**：所有行動與冒險皆需要消耗體力。體力隨時間或治療恢復。\n⚔️ **攻擊力 (ATK)**：影響你狩獵怪物時造成的傷害與勝負判定。` }
        )
        .setColor(0x3498db);
      return interaction.editReply({ embeds: [guideEmbed] });
    }

    // === 創建角色 ===
    if (sub === '創建') {
      const jobName = interaction.options.getString('職業');
      if (p) return interaction.editReply(`❌ 你已經有角色了！職業為 **${p.job}**，請使用 \`/rpg 狀態\` 查看。`);
      
      p = await rpg.createPlayer(userId, jobName);
      const embed = new EmbedBuilder()
        .setTitle('⚔️ 冒險契約簽訂')
        .setDescription(`歡迎來到白雲奇幻世界，**${jobName}**！你的冒險旅程正式啟航。`)
        .addFields(
          { name: '初始生命值', value: `\`${p.hp}/${p.maxHp}\` 💚`, inline: true },
          { name: '初始攻擊力', value: `\`${p.atk}\` ⚔️`, inline: true },
          { name: '初始體力值', value: `\`${p.stamina}/${p.maxStamina}\` ⚡`, inline: true },
          { name: '初始資金', value: `\`${p.gold}\` 💰`, inline: true }
        )
        .setColor(0x2ecc71);
      return interaction.editReply({ embeds: [embed] });
    }

    // 教學指引 (如果沒有角色，或是使用者主動輸入)
    if (!p) {
      const guideEmbed = new EmbedBuilder()
        .setTitle('🧭 歡迎加入白雲 RPG 冒險！')
        .setDescription('你目前還沒有創建任何勇者角色喔！請先使用 `/rpg 創建` 選擇你的初始職業吧。')
        .addFields(
          { name: '📜 新手指引與玩法說明', value: `1. **選擇職業**：使用 \`/rpg 創建 [職業]\`。共有戰士、法師、礦工等 12 種不同職業！\n2. **賺取資源**：使用 \`/rpg 行動\` 可以消耗體力工作，獲得金幣或該職業的專屬材料（如礦石、木材）。\n3. **變賣材料**：使用 \`/rpg 出售 [物品]\` 可以將採集到的資源以合理的價位賣給白雲商會換取金幣。\n4. **購買裝備**：金幣可透過 \`/rpg 商店\` 購買更強大的武器或藥水，並使用 \`/rpg 強化\` 永久提升武器攻擊力！\n5. **AI 奇遇冒險**：使用 \`/rpg 冒險\` 可進入動態 AI 劇本冒險。AI 會根據你的狀態現場寫出奇幻故事，你需要透過按鈕進行抉擇，決定你的獎懲！` },
          { name: '🧪 基礎屬性說明', value: `💚 **生命值 (HP)**：打怪或觸發陷阱會受傷，若為 0 則無法冒險。可透過 \`/rpg 治療\` 恢復。\n⚡ **體力值 (Stamina)**：所有行動與冒險皆需要消耗體力。體力隨時間或治療恢復。\n⚔️ **攻擊力 (ATK)**：影響你狩獵怪物時造成的傷害與勝負判定。` }
        )
        .setColor(0x3498db);
      return interaction.editReply({ embeds: [guideEmbed] });
    }

    // === 查詢狀態 ===
    if (sub === '狀態') {
      const inv = Object.entries(p.inventory || {})
        .filter(([_, v]) => v > 0)
        .map(([k, v]) => `📦 **${k}**: x${v}`)
        .join('\n') || '（背包目前是空的）';

      const embed = new EmbedBuilder()
        .setTitle(`勇者 ${interaction.user.username} 的狀態`)
        .setColor(0x3498db)
        .addFields(
          { name: '職業', value: `\`${p.job}\``, inline: true },
          { name: '等級', value: `\`Lv. ${p.level}\``, inline: true },
          { name: '金幣餘額', value: `\`${p.gold}\` 💰`, inline: true },
          { name: '生命值', value: `\`${p.hp}/${p.maxHp}\` 💚`, inline: true },
          { name: '體力值', value: `\`${p.stamina}/${p.maxStamina}\` ⚡`, inline: true },
          { name: '攻擊力', value: `\`${p.atk}\` ⚔️ (+${p.forgeLevel * 3} 強化)`, inline: true },
          { name: '🎴 裝備', value: `⚔️ 武器: \`${p.weapon}\` (強化 +${p.forgeLevel})\n🛡️ 防具: \`${p.armor || '平民布衣'}\``, inline: false },
          { name: '🎒 背包空間', value: inv, inline: false }
        )
        .setThumbnail(interaction.user.displayAvatarURL());
      return interaction.editReply({ embeds: [embed] });
    }

    // === 商店 ===
    if (sub === '商店') {
      const weaponsList = rpg.weapons.map(w => `**[ID: ${w.id}]** \`${w.name}\` — ⚔️ 攻擊力 +${w.atk} (售價：\`${w.price}\` 💰)`).join('\n');
      const itemsList = rpg.CONSUMABLES.map(c => `**[ID: ${c.id}]** \`${c.name}\` — 💚 回復 ${c.amount} 屬性 (售價：\`${c.price}\` 💰)`).join('\n');
      
      const embed = new EmbedBuilder()
        .setTitle('🏪 雲喵冒險者商店')
        .setDescription('使用 `/rpg 購買 [類型] [品項ID]` 進行購買。')
        .setColor(0xf1c40f)
        .addFields(
          { name: '⚔️ 武器專區 (僅能裝備一把，購買後會直接覆蓋與增加屬性)', value: weaponsList },
          { name: '🧪 藥水與消耗品 (購買後放入背包，可出售或作冒險準備)', value: itemsList }
        );
      return interaction.editReply({ embeds: [embed] });
    }

    // === 購買 ===
    if (sub === '購買') {
      const type = interaction.options.getString('類型');
      const itemId = interaction.options.getInteger('品項id');

      const res = await rpg.buyItem(userId, itemId, type);
      if (res.error) return interaction.editReply(`❌ 購買失敗：${res.error}`);

      const embed = new EmbedBuilder()
        .setTitle('🛒 購買成功！')
        .setDescription(`成功購入 **${res.item.name}**！已扣除 \`${res.item.price}\` 金幣。`)
        .setColor(0x2ecc71);
      return interaction.editReply({ embeds: [embed] });
    }

    // === 出售 ===
    if (sub === '出售') {
      const itemName = interaction.options.getString('物品名稱');
      const price = await rpg.sellItem(userId, itemName);
      if (!price) return interaction.editReply(`❌ 出售失敗：你背包中沒有 **${itemName}** 或是該物品無法出售！`);

      return interaction.editReply(`✅ 出售成功！成功售出 1 個 **${itemName}**，獲得了 \`${price}\` 💰 金幣！`);
    }

    // === 轉職 ===
    if (sub === '轉職') {
      const newJob = interaction.options.getString('職業');
      if (p.job === newJob) return interaction.editReply(`❌ 你已經是 **${newJob}** 了！`);
      if (p.gold < 1000) return interaction.editReply(`❌ 金幣不足！轉職需要花費 \`1000\` 💰 金幣。`);

      p.gold -= 1000;
      await rpg.savePlayer(userId, p);
      await rpg.changeJob(userId, newJob);
      
      const newP = await rpg.getPlayer(userId);
      const embed = new EmbedBuilder()
        .setTitle('🎊 轉職契約簽訂成功！')
        .setDescription(`你已成功轉職為 **${newJob}**！屬性已重新調整。`)
        .addFields(
          { name: '新生命值', value: `\`${newP.hp}/${newP.maxHp}\` 💚`, inline: true },
          { name: '新攻擊力', value: `\`${newP.atk}\` ⚔️`, inline: true },
          { name: '剩餘金幣', value: `\`${newP.gold}\` 💰`, inline: true }
        )
        .setColor(0x9b59b6);
      return interaction.editReply({ embeds: [embed] });
    }

    // === 治療 ===
    if (sub === '治療') {
      if (p.gold < 20) return interaction.editReply('❌ 金幣不足！在溫泉休息需要 \`20\` 💰。');
      if (p.hp >= p.maxHp && p.stamina >= p.maxStamina) return interaction.editReply('❌ 你目前狀態極佳，不需要治療喔！');

      await rpg.heal(userId, 20, 50);
      const newP = await rpg.getPlayer(userId);
      return interaction.editReply(`🛀 你在溫泉舒服地泡了一陣子...\n生命值恢復了 50 點，體力恢復了 25 點！(花費 \`20\` 💰，剩餘生命：\`${newP.hp}/${newP.maxHp}\`)`);
    }

    // === 強化 ===
    if (sub === '強化') {
      const res = await rpg.forgeWeapon(userId);
      if (res.error) return interaction.editReply(`❌ 強化失敗：${res.error}`);

      const embed = new EmbedBuilder()
        .setTitle('🔨 鐵匠鋪強化成功！')
        .setDescription(`你的武器 **${res.player.weapon}** 成功強化至 **+${res.player.forgeLevel}**！\n攻擊力額外提升 \`3\` 點！(花費 \`${res.cost}\` 💰)`)
        .setColor(0x2ecc71)
        .addFields({ name: '目前總攻擊力', value: `\`${res.player.atk}\` ⚔️` });
      return interaction.editReply({ embeds: [embed] });
    }

    // === 贈送 ===
    if (sub === '贈送') {
      const target = interaction.options.getUser('對象');
      const item = interaction.options.getString('項目');
      const amount = interaction.options.getInteger('數量');

      const res = await rpg.give(userId, target.id, item, amount);
      if (res.error) return interaction.editReply(`❌ 贈送失敗：${res.error}`);

      return interaction.editReply(`✅ 贈送成功：${res.message}`);
    }

    // === 職業行動 ===
    if (sub === '行動') {
      const res = await rpg.work(userId);
      if (res.error) return interaction.editReply(`❌ 行動失敗：${res.error}`);

      const embed = new EmbedBuilder()
        .setTitle(`💼 職業行動：${p.job}`)
        .setDescription(res.message)
        .setColor(0x2ecc71)
        .addFields(
          { name: '當前體力值', value: `\`${res.player.stamina}/${res.player.maxStamina}\` ⚡`, inline: true },
          { name: '金幣餘額', value: `\`${res.player.gold}\` 💰`, inline: true }
        );
      return interaction.editReply({ embeds: [embed] });
    }

    // === AI 奇遇冒險 ===
    if (sub === '冒險') {
      if (p.stamina < 20) return interaction.editReply('❌ 體力不足！開始 AI 冒險需要消耗 \`20\` 體力。');
      if (p.hp <= 0) return interaction.editReply('❌ 你目前已經奄奄一息 (HP=0)，請先使用 \`/rpg 治療\` 恢復健康。');

      p.stamina -= 20;
      await rpg.savePlayer(userId, p);

      const aiPrompt = `你是一個奇幻 RPG 遊戲主持人 (Game Master)。
請為以下冒險者生成一段非常簡短、幽默有趣、且符合貓貓奇幻背景的隨機冒險奇遇場景 (字數約 80-120 字)，並提供三個選項按鈕讓玩家進行抉擇。

冒險者狀態：
- 職業：${p.job}
- 目前生命值：${p.hp}/${p.maxHp}
- 目前武器：${p.weapon} (強化值：+${p.forgeLevel})

請以 JSON 物件輸出，嚴格符合以下格式（不要有任何 markdown 標記包裝，直接輸出 JSON 即可）：
{
  "story": "你在一片古老迷霧森林中，突然遇到...",
  "optionA": "選項A的文字 (例：揮舞木棒正面迎擊)",
  "optionB": "選項B的文字 (例：悄悄繞到後面偷襲)",
  "optionC": "選項C的文字 (例：大喊『救命』掉頭就跑)"
}`;

      let storyData;
      try {
        const aiRes = await generateAIResponse({
          preamble: "你是一個 RPG 遊戲主持人，請只輸出包含 story, optionA, optionB, optionC 四個欄位的 JSON 物件。",
          message: aiPrompt,
          temperature: 0.8,
          maxTokens: 500
        });

        const jsonText = String(aiRes.text || aiRes).replace(/```json/g, '').replace(/```/g, '').trim();
        storyData = JSON.parse(jsonText);
      } catch (err) {
        console.error('AI 冒險故事生成失敗:', err);
        p.stamina += 20; // 退回體力
        await rpg.savePlayer(userId, p);
        return interaction.editReply('❌ AI 腦袋在寫劇本時打結了，體力已退還，請再試一次！');
      }

      const embed = new EmbedBuilder()
        .setTitle(`🧭 冒險奇遇：${p.job}`)
        .setDescription(storyData.story)
        .setColor(0x8B7AFF)
        .setFooter({ text: '請在下方點擊按鈕，選擇你的下一步行動！' });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("adv_A").setLabel(storyData.optionA.slice(0, 80)).setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("adv_B").setLabel(storyData.optionB.slice(0, 80)).setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("adv_C").setLabel(storyData.optionC.slice(0, 80)).setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("adv_quit").setLabel("撤退").setStyle(ButtonStyle.Danger)
      );

      const msg = await interaction.editReply({ embeds: [embed], components: [row] });
      const collector = msg.createMessageComponentCollector({ filter: i => i.user.id === userId, time: 120000 });

      collector.on("collect", async i => {
        await i.deferUpdate();
        collector.stop(i.customId);
      });

      collector.on("end", async (collected, reason) => {
        if (reason === "adv_quit" || reason === "time") {
          const exitEmbed = new EmbedBuilder()
            .setTitle('🧭 冒險中止')
            .setDescription('你選擇了安全撤退，冒險到此為止！安全第一喵～')
            .setColor(0x7f8c8d);
          return interaction.editReply({ embeds: [exitEmbed], components: [] });
        }

        let optionText = '';
        if (reason === "adv_A") optionText = storyData.optionA;
        if (reason === "adv_B") optionText = storyData.optionB;
        if (reason === "adv_C") optionText = storyData.optionC;

        const resolutionPrompt = `你是一個奇幻 RPG 遊戲主持人 (Game Master)。
請針對以下冒險者的選擇，判定最終的結局與影響。

冒險者狀態：
- 職業：${p.job}
- 武器：${p.weapon}
- 選擇了：${optionText} (對應當初的冒險故事：${storyData.story})

請以 JSON 物件輸出，判定這次抉擇對冒險者屬性的改變與發生的故事。影響可以是：獲得金幣 (20-150)、獲得某個道具 (木材/礦石/藥草/獸皮/鐵錠/便當/藥水)、失去生命值 (10-40)。
請以 JSON 物件輸出，嚴格符合以下格式（直接輸出 JSON 即可）：
{
  "resolution": "你揮舞武器大獲全勝，但是不小心被擦傷了...",
  "hpChange": -15, // 負數代表扣血，正數加血，0代表不變
  "goldChange": 80, // 正數代表獲得金幣，負數代表失去，0代表不變
  "itemReward": "鐵錠", // 獲得的道具名稱，若無則填 null
  "itemAmount": 1 // 獲得道具的數量，若無則填 0
}`;

        let resData;
        try {
          const aiRes = await generateAIResponse({
            preamble: "你是一個 RPG 遊戲判定器，請只輸出包含 resolution, hpChange, goldChange, itemReward, itemAmount 欄位的 JSON 物件。",
            message: resolutionPrompt,
            temperature: 0.7,
            maxTokens: 500
          });
          const jsonText = String(aiRes.text || aiRes).replace(/```json/g, '').replace(/```/g, '').trim();
          resData = JSON.parse(jsonText);
        } catch (err) {
          console.error('AI 冒險結局判定失敗:', err);
          return interaction.editReply({ content: '❌ 結局判定失敗，AI 連線中斷！', components: [] });
        }

        // 載入玩家最新狀態並應用改變
        const activeP = await rpg.getPlayer(userId);
        if (activeP) {
          if (resData.hpChange) activeP.hp = Math.max(0, Math.min(activeP.maxHp, activeP.hp + resData.hpChange));
          if (resData.goldChange) activeP.gold = Math.max(0, activeP.gold + resData.goldChange);
          if (resData.itemReward && resData.itemAmount > 0) {
            if (!activeP.inventory) activeP.inventory = {};
            activeP.inventory[resData.itemReward] = (activeP.inventory[resData.itemReward] || 0) + resData.itemAmount;
          }
          await rpg.savePlayer(userId, activeP);
        }

        let rewardSummary = `**冒險結算影響：**\n`;
        if (resData.hpChange !== 0) rewardSummary += `${resData.hpChange > 0 ? '💚 生命恢復' : '💔 生命扣除'} \`${Math.abs(resData.hpChange)}\` 點\n`;
        if (resData.goldChange !== 0) rewardSummary += `${resData.goldChange > 0 ? '💰 獲得金幣' : '💸 損失金幣'} \`${Math.abs(resData.goldChange)}\` 💰\n`;
        if (resData.itemReward && resData.itemAmount > 0) rewardSummary += `📦 獲得材料 \`${resData.itemReward}\` x${resData.itemAmount}\n`;
        if (resData.hpChange === 0 && resData.goldChange === 0 && (!resData.itemReward || resData.itemAmount === 0)) rewardSummary += `無任何屬性變化。`;

        const resEmbed = new EmbedBuilder()
          .setTitle(`🧭 冒險結局：${optionText}`)
          .setDescription(`${resData.resolution}\n\n${rewardSummary}`)
          .setColor(resData.hpChange >= 0 ? 0x2ecc71 : 0xe74c3c)
          .setFooter({ text: `冒險結束。目前生命值：${activeP.hp}/${activeP.maxHp}` });

        await interaction.editReply({ embeds: [resEmbed], components: [] });
      });
      return;
    }
  }
};
