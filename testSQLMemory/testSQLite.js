const { extractMemoryTriplets, saveTripletsToLocalDB } = require('./modules/localMemory.js');

async function test() {
    const userId = "user_123";
    const text = "我超討厭吃香菜，但我很喜歡喝珍珠奶茶。我有一隻狗叫做布丁。";
    
    console.log('思考中...');
    const triplets = await extractMemoryTriplets(text);
    console.log(triplets);
    
    console.log('寫入大腦...');
    saveTripletsToLocalDB(userId, triplets);
}

test();