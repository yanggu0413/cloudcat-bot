function splitMessagePreserveCodeBlocks(text, maxLen = 2000) {
  if (!text) return [];
  const lines = text.split('\n');
  const chunks = [];
  let current = '';
  let openFence = null;

  const flush = () => {
    if (!current) return;
    if (openFence && !current.trimEnd().endsWith('```')) current += '\n' + '```';
    chunks.push(current);
    if (openFence) current = openFence + '\n';
    else current = '';
  };

  for (const line of lines) {
    const candidate = (current === '' ? line : '\n' + line);
    const fenceMatch = line.match(/^(`{3,})(.*)$/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      if (!openFence) openFence = fence;
      else openFence = null;
    }

    if ((current + candidate).length > maxLen) {
      if (candidate.length > maxLen) {
        flush();
        let rest = line;
        while (rest.length > 0) {
          const part = rest.slice(0, maxLen - (openFence ? 6 : 0));
          rest = rest.slice(part.length);
          let p = part;
          if (openFence && !p.endsWith('```')) p += '\n' + '```';
          chunks.push(p);
          if (openFence) {
            rest = openFence + '\n' + rest;
          }
        }
        current = '';
      } else {
        flush();
        current = line;
      }
    } else {
      current += candidate;
    }
  }
  if (current) flush();
  const finalChunks = [];
  for (const c of chunks) {
    if (c.length <= maxLen) finalChunks.push(c);
    else for (let i = 0; i < c.length; i += maxLen) finalChunks.push(c.slice(i, i + maxLen));
  }
  const deduped = [];
  let prev = null;
  for (const c of finalChunks) {
    if (c === prev) continue;
    deduped.push(c);
    prev = c;
  }
  return deduped.map(s => s.trim()).filter(Boolean);
}

async function sendChunksSequentially(originalMsg, chunks, options = {}) {
  if (!chunks || chunks.length === 0) return;
  const allowedMentions = options.allowedMentions ?? { parse: [] };

  try {
    await originalMsg.reply({ content: chunks[0], allowedMentions }).catch(async (e) => {
      await originalMsg.channel.send({ content: chunks[0], allowedMentions }).catch(() => {});
    });
    for (let i = 1; i < chunks.length; i++) {
      await new Promise(r => setTimeout(r, 600));
      await originalMsg.channel.send({ content: chunks[i], allowedMentions }).catch(e => {
        console.error('發送分段訊息失敗:', e);
      });
    }
  } catch (e) {
    console.error('順序發送分段訊息發生錯誤:', e);
  }
}

module.exports = {
  splitMessagePreserveCodeBlocks,
  sendChunksSequentially
};
