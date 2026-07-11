const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ComponentType,
  MessageFlags
} = require('discord.js');

const gameData = require('../../utils/gameData.js');
const { generateAIResponse } = require('../../modules/aiAgent.js');

// === 2048 遊戲邏輯 ===
class Game2048 {
  constructor(size = 4) {
    this.size = size;
    this.board = Array.from({ length: size }, () => Array(size).fill(0));
    this.score = 0;
    this.addRandomTile();
    this.addRandomTile();
  }
  cloneBoard() { return this.board.map(r => r.slice()); }
  addRandomTile() {
    const empties = [];
    for (let r = 0; r < this.size; r++)
      for (let c = 0; c < this.size; c++)
        if (this.board[r][c] === 0) empties.push([r, c]);
    if (empties.length === 0) return false;
    const [r, c] = empties[Math.floor(Math.random() * empties.length)];
    this.board[r][c] = Math.random() < 0.9 ? 2 : 4;
    return true;
  }
  static compressAndMergeRowLeft(row) {
    const nonZero = row.filter(x => x !== 0);
    const merged = [];
    let scoreGain = 0;
    for (let i = 0; i < nonZero.length; i++) {
      if (nonZero[i] === nonZero[i + 1]) {
        const val = nonZero[i] * 2;
        merged.push(val);
        scoreGain += val;
        i++;
      } else { merged.push(nonZero[i]); }
    }
    while (merged.length < row.length) merged.push(0);
    return { row: merged, scoreGain };
  }
  move(direction) {
    let board = this.cloneBoard();
    let totalGain = 0;
    let moved = false;
    const doLeft = b => {
      for (let r = 0; r < this.size; r++) {
        const { row, scoreGain } = Game2048.compressAndMergeRowLeft(b[r]);
        if (!arraysEqual(row, b[r])) moved = true;
        b[r] = row;
        totalGain += scoreGain;
      }
    };
    const transpose = m => m[0].map((_, c) => m.map(r => r[c]));
    if (direction === 'left') doLeft(board);
    else if (direction === 'right') { board = board.map(row => row.slice().reverse()); doLeft(board); board = board.map(row => row.slice().reverse()); }
    else if (direction === 'up') { board = transpose(board); doLeft(board); board = transpose(board); }
    else if (direction === 'down') { board = transpose(board); board = board.map(row => row.slice().reverse()); doLeft(board); board = board.map(row => row.slice().reverse()); board = transpose(board); }
    if (moved) { this.board = board; this.score += totalGain; this.addRandomTile(); return true; }
    return false;
  }
  canMove() {
    for (let r = 0; r < this.size; r++) for (let c = 0; c < this.size; c++) if (this.board[r][c] === 0) return true;
    for (let r = 0; r < this.size; r++) for (let c = 0; c < this.size; c++) {
      const v = this.board[r][c];
      if (r + 1 < this.size && this.board[r + 1][c] === v) return true;
      if (c + 1 < this.size && this.board[r][c + 1] === v) return true;
    }
    return false;
  }
  boardToCodeBlock() {
    let maxNum = 4;
    for (let r = 0; r < this.size; r++) for (let c = 0; c < this.size; c++) maxNum = Math.max(maxNum, String(this.board[r][c]).length);
    const lines = this.board.map(row => row.map(n => (n === 0 ? '.'.repeat(maxNum) : String(n).padStart(maxNum, ' '))).join(' | '));
    return '```\n' + lines.join('\n') + '\n```';
  }
}

function arraysEqual(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }

// === 撲克牌輔助 ===
function drawCard() {
  const suits = ["♠", "♥", "♦", "♣"];
  const ranks = [
    { n: "A", v: 11 }, { n: "2", v: 2 }, { n: "3", v: 3 }, { n: "4", v: 4 },
    { n: "5", v: 5 }, { n: "6", v: 6 }, { n: "7", v: 7 }, { n: "8", v: 8 },
    { n: "9", v: 9 }, { n: "10", v: 10 }, { n: "J", v: 10 }, { n: "Q", v: 10 }, { n: "K", v: 10 }
  ];
  const r = ranks[Math.floor(Math.random() * ranks.length)];
  const s = suits[Math.floor(Math.random() * suits.length)];
  return { text: `${r.n}${s}`, value: r.v, isAce: r.n === "A" };
}

function calcBJScore(hand) {
  let score = hand.reduce((acc, c) => acc + c.value, 0);
  let aces = hand.filter(c => c.isAce).length;
  while (score > 21 && aces > 0) { score -= 10; aces--; }
  return score;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("遊戲")
    .setDescription("白雲娛樂中心 - 各種有趣的小遊戲")
    .addSubcommand(sub => sub.setName("2048").setDescription("經典 2048 遊戲"))
    .addSubcommand(sub => sub.setName("猜拳").setDescription("來跟白雲玩剪刀石頭布！"))
    .addSubcommand(sub => sub.setName("拉霸機").setDescription("試試手氣！")
      .addIntegerOption(o => o.setName("下注").setDescription("要下注的金幣數量 (10 - 1000，預設 100)").setRequired(false).setMinValue(10).setMaxValue(1000))
    )
    .addSubcommand(sub => sub.setName("數字炸彈").setDescription("終極密碼，看誰踩到炸彈"))
    .addSubcommand(sub => sub.setName("21點").setDescription("撲克 21 點對決")
      .addIntegerOption(o => o.setName("下注").setDescription("要下注的金幣數量 (10 - 1000，預設 100)").setRequired(false).setMinValue(10).setMaxValue(1000))
    )
    .addSubcommand(sub => sub.setName("1a2b").setDescription("益智猜數字遊戲"))
    .addSubcommand(sub => sub.setName("20問").setDescription("白雲想一個東西，你來猜！")),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const user = interaction.user;

    // === 2048 ===
    if (sub === "2048") {
      const game = new Game2048();
      const embed = new EmbedBuilder().setTitle("🧩 2048 遊戲").setDescription(game.boardToCodeBlock()).setFooter({ text: `分數：${game.score}` }).setColor(0x3BA9FF);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("up").setEmoji("⬆️").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("down").setEmoji("⬇️").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("left").setEmoji("⬅️").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("right").setEmoji("➡️").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("quit").setEmoji("❌").setStyle(ButtonStyle.Danger)
      );
      const msg = await interaction.reply({ embeds: [embed], components: [row], fetchReply: true });
      const collector = msg.createMessageComponentCollector({ filter: i => i.user.id === user.id, time: 600000 });
      
      collector.on("collect", async i => {
        await i.deferUpdate();
        if (i.customId === "quit") return collector.stop("quit");
        game.move(i.customId);
        if (!game.canMove()) return collector.stop("dead");
        await msg.edit({ embeds: [new EmbedBuilder().setTitle("🧩 2048 遊戲").setDescription(game.boardToCodeBlock()).setFooter({ text: `分數：${game.score}` }).setColor(0x3BA9FF)] });
      });
      collector.on("end", (_, reason) => {
        interaction.editReply({ content: `🎮 2048 遊戲結束！最終分數：\`${game.score}\``, components: [] });
      });
      return;
    }

    // === 猜拳 ===
    if (sub === "猜拳") {
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("rock").setEmoji("✊").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("paper").setEmoji("✋").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("scissors").setEmoji("✌️").setStyle(ButtonStyle.Danger)
      );
      const embed = new EmbedBuilder().setTitle("✌️ 剪刀、石頭、布！").setDescription("請出拳：").setColor(0x3498db);
      const msg = await interaction.reply({ embeds: [embed], components: [row], fetchReply: true });
      const i = await msg.awaitMessageComponent({ filter: i => i.user.id === user.id, time: 30000 }).catch(() => null);
      if (!i) return interaction.editReply({ content: "⏳ 猜拳超時囉！", components: [] });
      
      const choices = ["rock", "paper", "scissors"];
      const botChoice = choices[Math.floor(Math.random() * 3)];
      const playerChoice = i.customId;
      let res = "";
      if (playerChoice === botChoice) res = "🤝 平手！";
      else if ((playerChoice==="rock" && botChoice==="scissors") || (playerChoice==="paper" && botChoice==="rock") || (playerChoice==="scissors" && botChoice==="paper")) res = "🎉 你贏了！";
      else res = "😝 我贏了！";
      
      const formatChoice = c => c === 'rock' ? '✊ 石頭' : c === 'paper' ? '✋ 布' : '✌️ 剪刀';
      return i.update({ embeds: [new EmbedBuilder().setTitle(res).setDescription(`你出了 **${formatChoice(playerChoice)}**，我出了 **${formatChoice(botChoice)}**`).setColor(0x00FF00)], components: [] });
    }

    // === 拉霸機 ===
    if (sub === "拉霸機") {
      const bet = interaction.options.getInteger("下注") || 100;
      const userCoins = await gameData.getCoins(user.id);
      if (userCoins < bet) {
        return interaction.reply({ content: `❌ 餘額不足！你目前只有 \`${userCoins}\` 💰，不夠下注 \`${bet}\` 💰。`, flags: MessageFlags.Ephemeral });
      }

      await interaction.deferReply();
      const items = ['🍎', '🍊', '🍇', '🍒', '💎', '🔔', '7️⃣'];
      const reel1 = items[Math.floor(Math.random() * items.length)];
      const reel2 = items[Math.floor(Math.random() * items.length)];
      const reel3 = items[Math.floor(Math.random() * items.length)];

      let multiplier = 0;
      let resultText = '';

      if (reel1 === reel2 && reel2 === reel3) {
        if (reel1 === '7️⃣') { multiplier = 15; resultText = '🔥 終極大獎！！！'; }
        else if (reel1 === '💎') { multiplier = 10; resultText = '💎 鑽石大獎！！'; }
        else { multiplier = 5; resultText = '🎉 三連線大獎！'; }
      } else if (reel1 === reel2 || reel2 === reel3 || reel1 === reel3) {
        multiplier = 1.5;
        resultText = '✨ 雙連線獎勵！';
      } else {
        multiplier = 0;
        resultText = '😭 摃龜了，下回再接再厲！';
      }

      const totalWin = Math.floor(bet * multiplier);
      let coinsChange = totalWin - bet;
      await gameData.addCoins(user.id, coinsChange);

      const embed = new EmbedBuilder()
        .setTitle('🎰 歡樂拉霸機')
        .setDescription(`【  ${reel1}  |  ${reel2}  |  ${reel3}  】\n\n**${resultText}**\n下注金額：\`${bet}\` 💰\n${coinsChange >= 0 ? `贏得：\`${totalWin}\` 💰 (淨賺 \`+${coinsChange}\` 💰)` : `扣除：\`${bet}\` 💰`}`)
        .setColor(coinsChange >= 0 ? 0x2ecc71 : 0xe74c3c)
        .setFooter({ text: `剩餘金幣：${userCoins + coinsChange} 💰` });

      return interaction.editReply({ embeds: [embed] });
    }

    // === 數字炸彈 ===
    if (sub === "數字炸彈") {
      const secret = Math.floor(Math.random() * 100) + 1;
      let min = 1;
      let max = 100;
      let turns = 0;
      const maxTurns = 7;

      const embed = new EmbedBuilder()
        .setTitle('💣 數字炸彈 (1-100)')
        .setDescription(`我已經想好了一個數字，請在 \`${maxTurns}\` 回合內避開炸彈！\n避開炸彈完成 \`${maxTurns}\` 次猜測可獲得 200 💰，若踩中炸彈則會損失 200 💰！\n\n**目前安全範圍：** \`[${min} - ${max}]\``)
        .setColor(0x34495e)
        .setFooter({ text: `目前回合：0/${maxTurns}` });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("guess_bomb").setLabel("進行猜測").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("quit_bomb").setLabel("放棄遊戲").setStyle(ButtonStyle.Danger)
      );

      const msg = await interaction.reply({ embeds: [embed], components: [row], fetchReply: true });
      const collector = msg.createMessageComponentCollector({ filter: i => i.user.id === user.id, time: 300000 });

      collector.on("collect", async i => {
        if (i.customId === "quit_bomb") {
          collector.stop("quit");
          return i.reply({ content: '已退出遊戲。', flags: MessageFlags.Ephemeral });
        }

        // 開啟 Modal 輸入數字
        const modal = new ModalBuilder()
          .setCustomId("modal_bomb")
          .setTitle("輸入猜測數字");

        const input = new TextInputBuilder()
          .setCustomId("bomb_num")
          .setLabel(`請輸入 ${min} 到 ${max} 之間的整數：`)
          .setStyle(TextInputStyle.Short)
          .setMinLength(1)
          .setMaxLength(3)
          .setRequired(true);

        modal.addComponents(new ActionRowBuilder().addComponents(input));
        await i.showModal(modal);

        const submitted = await i.awaitModalSubmit({ time: 60000 }).catch(() => null);
        if (!submitted) return;
        await submitted.deferUpdate();

        const val = parseInt(submitted.fields.getTextInputValue("bomb_num").trim(), 10);
        if (isNaN(val) || val < min || val > max) {
          return submitted.followUp({ content: `⚠️ 請輸入有效的範圍數字！目前範圍是 \`[${min} - ${max}]\`。`, flags: MessageFlags.Ephemeral });
        }

        turns++;
        if (val === secret) {
          collector.stop("boom");
          return;
        }

        if (val < secret) {
          min = val + 1;
        } else {
          max = val - 1;
        }

        if (turns >= maxTurns) {
          collector.stop("win");
          return;
        }

        const nextEmbed = new EmbedBuilder()
          .setTitle('💣 數字炸彈')
          .setDescription(`呼...安全避開了！\n\n**目前安全範圍：** \`[${min} - ${max}]\``)
          .setColor(0xf1c40f)
          .setFooter({ text: `目前回合：${turns}/${maxTurns}` });

        await msg.edit({ embeds: [nextEmbed] });
      });

      collector.on("end", async (_, reason) => {
        if (reason === "boom") {
          await gameData.addCoins(user.id, -200);
          const boomEmbed = new EmbedBuilder()
            .setTitle('💥 💥 💥 砰！！！')
            .setDescription(`你踩中了炸彈數字 \`${secret}\`！炸彈引爆了！\n你扣除了 \`200\` 💰！`)
            .setColor(0xe74c3c);
          await interaction.editReply({ embeds: [boomEmbed], components: [] });
        } else if (reason === "win") {
          await gameData.addCoins(user.id, 200);
          const winEmbed = new EmbedBuilder()
            .setTitle('🎉 恭喜生存！')
            .setDescription(`你成功在 ${maxTurns} 回合內避開了炸彈！炸彈解除！\n你贏得了 \`200\` 💰！`)
            .setColor(0x2ecc71);
          await interaction.editReply({ embeds: [winEmbed], components: [] });
        } else {
          await interaction.editReply({ content: '遊戲已結束。', components: [] });
        }
      });
      return;
    }

    // === 21點 ===
    if (sub === "21點") {
      const bet = interaction.options.getInteger("下注") || 100;
      const userCoins = await gameData.getCoins(user.id);
      if (userCoins < bet) {
        return interaction.reply({ content: `❌ 餘額不足！你目前只有 \`${userCoins}\` 💰，不夠下注 \`${bet}\` 💰。`, flags: MessageFlags.Ephemeral });
      }

      const playerHand = [drawCard(), drawCard()];
      const dealerHand = [drawCard(), drawCard()];

      const generateEmbed = (hideDealer = true) => {
        const playerScore = calcBJScore(playerHand);
        const dealerScore = hideDealer ? '?' : calcBJScore(dealerHand);
        const dealerCardsText = hideDealer ? `${dealerHand[0].text}, 🎴` : dealerHand.map(c => c.text).join(', ');
        
        return new EmbedBuilder()
          .setTitle('🃏 撲克 21點對決')
          .setColor(0x2c3e50)
          .setDescription(`下注金額：\`${bet}\` 💰`)
          .addFields(
            { name: '你的手牌', value: `${playerHand.map(c => c.text).join(', ')}\n(總計：\`${playerScore}\` 點)`, inline: true },
            { name: '莊家的手牌', value: `${dealerCardsText}\n(總計：\`${dealerScore}\` 點)`, inline: true }
          );
      };

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("bj_hit").setLabel("補牌 (Hit)").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("bj_stand").setLabel("停牌 (Stand)").setStyle(ButtonStyle.Success)
      );

      const msg = await interaction.reply({ embeds: [generateEmbed(true)], components: [row], fetchReply: true });
      const collector = msg.createMessageComponentCollector({ filter: i => i.user.id === user.id, time: 300000 });

      collector.on("collect", async i => {
        await i.deferUpdate();
        if (i.customId === "bj_hit") {
          playerHand.push(drawCard());
          const score = calcBJScore(playerHand);
          if (score > 21) {
            collector.stop("bust");
          } else {
            await msg.edit({ embeds: [generateEmbed(true)] });
          }
        } else if (i.customId === "bj_stand") {
          collector.stop("stand");
        }
      });

      collector.on("end", async (_, reason) => {
        let pScore = calcBJScore(playerHand);
        let dScore = calcBJScore(dealerHand);
        let resultMsg = '';
        let color = 0x2ecc71;

        if (reason === "bust") {
          resultMsg = '💥 爆牌了！你超過了 21 點。';
          color = 0xe74c3c;
          await gameData.addCoins(user.id, -bet);
        } else if (reason === "stand") {
          // 莊家補牌
          while (dScore < 17) {
            dealerHand.push(drawCard());
            dScore = calcBJScore(dealerHand);
          }

          if (dScore > 21) {
            resultMsg = '🎉 莊家爆牌了！你贏了！';
            await gameData.addCoins(user.id, bet);
          } else if (pScore > dScore) {
            resultMsg = `🎉 你以 \`${pScore}\` 點勝過莊家的 \`${dScore}\` 點！`;
            await gameData.addCoins(user.id, bet);
          } else if (pScore < dScore) {
            resultMsg = `😭 莊家以 \`${dScore}\` 點勝過你的 \`${pScore}\` 點！`;
            color = 0xe74c3c;
            await gameData.addCoins(user.id, -bet);
          } else {
            resultMsg = '🤝 平手 (Push)！金幣已退還。';
            color = 0x7f8c8d;
          }
        } else {
          resultMsg = '⏳ 遊戲超時關閉。';
          color = 0x7f8c8d;
        }

        const finalEmbed = generateEmbed(false)
          .setTitle('🃏 21點對決結束')
          .setDescription(`${resultMsg}\n\n下注金額：\`${bet}\` 💰`)
          .setColor(color);

        await interaction.editReply({ embeds: [finalEmbed], components: [] });
      });
      return;
    }

    // === 1a2b ===
    if (sub === "1a2b") {
      const generateDigits = () => {
        const pool = ['0','1','2','3','4','5','6','7','8','9'];
        const result = [];
        for (let i = 0; i < 4; i++) {
          const idx = Math.floor(Math.random() * pool.length);
          result.push(pool.splice(idx, 1)[0]);
        }
        return result;
      };

      const secretDigits = generateDigits();
      const guessHistory = [];
      let turns = 0;
      const maxTurns = 10;

      const getEmbed = () => {
        let desc = `猜出我心中不重複的 4 位數，你有 **${maxTurns}** 次機會。猜對可以獲得 300 💰！\n\n`;
        if (guessHistory.length > 0) {
          desc += `**猜測記錄：**\n` + guessHistory.map((g, idx) => `\`#${idx+1}\` ${g.input} ➡️ **${g.result}**`).join('\n');
        } else {
          desc += `目前尚未有猜測記錄。`;
        }
        return new EmbedBuilder()
          .setTitle('🧩 1A2B 猜數字')
          .setDescription(desc)
          .setColor(0x9b59b6)
          .setFooter({ text: `回合：${turns}/${maxTurns}` });
      };

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("1a2b_guess").setLabel("進行猜測").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("1a2b_quit").setLabel("放棄").setStyle(ButtonStyle.Danger)
      );

      const msg = await interaction.reply({ embeds: [getEmbed()], components: [row], fetchReply: true });
      const collector = msg.createMessageComponentCollector({ filter: i => i.user.id === user.id, time: 600000 });

      collector.on("collect", async i => {
        if (i.customId === "1a2b_quit") {
          collector.stop("quit");
          return i.reply({ content: '已放棄遊戲。', flags: MessageFlags.Ephemeral });
        }

        const modal = new ModalBuilder()
          .setCustomId("modal_1a2b")
          .setTitle("輸入猜測 4 位數");

        const input = new TextInputBuilder()
          .setCustomId("guess_code")
          .setLabel("請輸入 4 位不重複的數字 (例如 1234)：")
          .setStyle(TextInputStyle.Short)
          .setMinLength(4)
          .setMaxLength(4)
          .setRequired(true);

        modal.addComponents(new ActionRowBuilder().addComponents(input));
        await i.showModal(modal);

        const submitted = await i.awaitModalSubmit({ time: 60000 }).catch(() => null);
        if (!submitted) return;
        await submitted.deferUpdate();

        const val = submitted.fields.getTextInputValue("guess_code").trim();
        if (!/^\d{4}$/.test(val) || new Set(val).size !== 4) {
          return submitted.followUp({ content: '⚠️ 請輸入 4 位【不重複】的數字！', flags: MessageFlags.Ephemeral });
        }

        turns++;
        let a = 0;
        let b = 0;
        for (let idx = 0; idx < 4; idx++) {
          if (val[idx] === secretDigits[idx]) {
            a++;
          } else if (secretDigits.includes(val[idx])) {
            b++;
          }
        }

        guessHistory.push({ input: val, result: `${a}A${b}B` });

        if (a === 4) {
          collector.stop("win");
          return;
        }

        if (turns >= maxTurns) {
          collector.stop("lose");
          return;
        }

        await msg.edit({ embeds: [getEmbed()] });
      });

      collector.on("end", async (_, reason) => {
        if (reason === "win") {
          await gameData.addCoins(user.id, 300);
          const winEmbed = new EmbedBuilder()
            .setTitle('🎉 恭喜猜對了！')
            .setDescription(`答對了！答案就是 **${secretDigits.join('')}**！\n獲得獎金 \`300\` 💰！`)
            .setColor(0x2ecc71);
          await interaction.editReply({ embeds: [winEmbed], components: [] });
        } else if (reason === "lose") {
          const loseEmbed = new EmbedBuilder()
            .setTitle('😭 挑戰失敗')
            .setDescription(`次數已用盡！答案是 **${secretDigits.join('')}**。`)
            .setColor(0xe74c3c);
          await interaction.editReply({ embeds: [loseEmbed], components: [] });
        } else {
          await interaction.editReply({ content: '遊戲已結束。', components: [] });
        }
      });
      return;
    }

    // === 20問 ===
    if (sub === "20問") {
      const secrets = ['月亮', '咖啡', '雲朵', '手機', '星星', '森林', '海洋', '電腦', '漢堡', '鋼琴', '跑車', '西瓜'];
      const secret = secrets[Math.floor(Math.random() * secrets.length)];
      const questionHistory = [];
      let turns = 0;
      const maxTurns = 20;

      const getEmbed = () => {
        let desc = `我想好了一個日常事物，你有 **${maxTurns}** 次「提問」或「猜答案」的機會！\n猜對可獲得 500 💰！\n\n**提示：** 第一個字是「${secret[0]}」\n\n`;
        if (questionHistory.length > 0) {
          desc += `**問答記錄：**\n` + questionHistory.map((q, idx) => `\`#${idx+1}\` **問**：${q.q}\n ➡️ **答**：${q.a}`).join('\n\n');
        } else {
          desc += `目前尚未開始提問。`;
        }
        return new EmbedBuilder()
          .setTitle('🎮 AI 20問遊戲')
          .setDescription(desc)
          .setColor(0x8B7AFF)
          .setFooter({ text: `提問次數：${turns}/${maxTurns}` });
      };

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("q20_ask").setLabel("提出是非題").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("q20_guess").setLabel("直接猜答案").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("q20_quit").setLabel("放棄").setStyle(ButtonStyle.Danger)
      );

      const msg = await interaction.reply({ embeds: [getEmbed()], components: [row], fetchReply: true });
      const collector = msg.createMessageComponentCollector({ filter: i => i.user.id === user.id, time: 900000 });

      collector.on("collect", async i => {
        if (i.customId === "q20_quit") {
          collector.stop("quit");
          return i.reply({ content: '已結束遊戲。', flags: MessageFlags.Ephemeral });
        }

        if (i.customId === "q20_ask") {
          const modal = new ModalBuilder()
            .setCustomId("modal_q20_ask")
            .setTitle("向 AI 提出是非題");

          const input = new TextInputBuilder()
            .setCustomId("q20_q")
            .setLabel("輸入你想問的问题 (需為是非題)：")
            .setPlaceholder("例如：它是活的嗎？")
            .setStyle(TextInputStyle.Short)
            .setRequired(true);

          modal.addComponents(new ActionRowBuilder().addComponents(input));
          await i.showModal(modal);

          const submitted = await i.awaitModalSubmit({ time: 60000 }).catch(() => null);
          if (!submitted) return;
          await submitted.deferUpdate();

          const question = submitted.fields.getTextInputValue("q20_q").trim();
          turns++;

          // 呼叫 AI 回應「是/否」
          const prompt = `你是一個20問遊戲的裁判。我心中想的秘密詞彙是：「${secret}」。
現在使用者向你提出了一個問題：「${question}」。
你必須根據「${secret}」的物理屬性或特徵做出回答。
請你只能從以下回答中選擇一個回答（不要說廢話，也不要洩漏答案）：
- 是
- 否
- 可能是
- 不一定
- 無關`;

          let answer = '不知道';
          try {
            const aiRes = await generateAIResponse({
              preamble: "你是一個20問是非題裁判，只回答是、否、可能是、不一定、無關。",
              message: prompt,
              temperature: 0.1,
              maxTokens: 10
            });
            answer = String(aiRes.text || aiRes).trim();
          } catch (e) {
            console.error('20問 AI 失敗:', e);
          }

          questionHistory.push({ q: question, a: answer });
          
          if (turns >= maxTurns) {
            collector.stop("lose");
            return;
          }

          await msg.edit({ embeds: [getEmbed()] });
        }

        if (i.customId === "q20_guess") {
          const modal = new ModalBuilder()
            .setCustomId("modal_q20_guess")
            .setTitle("猜測最終答案");

          const input = new TextInputBuilder()
            .setCustomId("q20_g")
            .setLabel("輸入你猜測的事物名稱：")
            .setStyle(TextInputStyle.Short)
            .setRequired(true);

          modal.addComponents(new ActionRowBuilder().addComponents(input));
          await i.showModal(modal);

          const submitted = await i.awaitModalSubmit({ time: 60000 }).catch(() => null);
          if (!submitted) return;
          await submitted.deferUpdate();

          const guess = submitted.fields.getTextInputValue("q20_g").trim();
          if (guess === secret || guess.includes(secret) || secret.includes(guess)) {
            collector.stop("win");
          } else {
            turns++;
            questionHistory.push({ q: `猜答案：${guess}`, a: '❌ 猜錯囉！' });
            
            if (turns >= maxTurns) {
              collector.stop("lose");
              return;
            }
            await msg.edit({ embeds: [getEmbed()] });
          }
        }
      });

      collector.on("end", async (_, reason) => {
        if (reason === "win") {
          await gameData.addCoins(user.id, 500);
          const winEmbed = new EmbedBuilder()
            .setTitle('🎉 恭喜你答對了！')
            .setDescription(`沒錯！秘密答案就是 **${secret}**！\n你贏得了 \`500\` 💰！`)
            .setColor(0x2ecc71);
          await interaction.editReply({ embeds: [winEmbed], components: [] });
        } else if (reason === "lose") {
          const loseEmbed = new EmbedBuilder()
            .setTitle('😭 挑戰失敗')
            .setDescription(`次數已用盡！秘密答案是 **${secret}**。`)
            .setColor(0xe74c3c);
          await interaction.editReply({ embeds: [loseEmbed], components: [] });
        } else {
          await interaction.editReply({ content: '遊戲已結束。', components: [] });
        }
      });
      return;
    }
  }
};
