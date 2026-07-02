require('dotenv').config();
const express = require('express');
const session = require('express-session');
const passport = require('passport');
const DiscordStrategy = require('passport-discord').Strategy;
const path = require('path');
const { loadDocument, saveDocument } = require('../utils/mongodb.js'); 

module.exports = function startDashboard(client) {
    const app = express();
    const port = process.env.DASHBOARD_PORT || 30031;

    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use(express.static(path.join(__dirname, 'public')));

    passport.serializeUser((user, done) => done(null, user));
    passport.deserializeUser((obj, done) => done(null, obj));

    passport.use(new DiscordStrategy({
        clientID: process.env.DISCORD_CLIENT_ID,
        clientSecret: process.env.DISCORD_CLIENT_SECRET,
        callbackURL: process.env.CALLBACK_URL,
        scope: ['identify', 'guilds']
    }, (accessToken, refreshToken, profile, done) => done(null, profile)));

    app.use(session({ secret: process.env.SESSION_SECRET || 'Secret123', resave: false, saveUninitialized: false }));
    app.use(passport.initialize());
    app.use(passport.session());

    function checkAuth(req, res, next) {
        if (req.isAuthenticated()) return next();
        res.status(401).json({ error: '未登入' });
    }

    function checkAuthHTML(req, res, next) {
        if (req.isAuthenticated()) return next();
        res.redirect('/');
    }

    function hasManagePermission(permissions) {
        try { const p = BigInt(permissions); return (p & 0x20n) === 0x20n || (p & 0x8n) === 0x8n; } catch { return false; }
    }

    async function verifyGuildAccess(req, res, next) {
        const guildId = req.params.guildId;
        const userGuild = req.user.guilds.find(g => g.id === guildId);
        if (!userGuild || !hasManagePermission(userGuild.permissions)) return res.status(403).json({ error: '權限不足' });
        next();
    }

    // --- HTML 頁面路由 ---
    app.get('/', (req, res) => { if (req.isAuthenticated()) return res.redirect('/select_server'); res.sendFile(path.join(__dirname, 'public', 'index.html')); });
    app.get('/login', passport.authenticate('discord'));
    app.get('/auth/discord/callback', passport.authenticate('discord', { failureRedirect: '/' }), (req, res) => res.redirect('/select_server'));
    app.get('/logout', (req, res) => req.logout(() => res.redirect('/')));
    app.get('/select_server', checkAuthHTML, (req, res) => res.sendFile(path.join(__dirname, 'public', 'select_server.html')));
    app.get('/dashboard/:guildId', checkAuthHTML, async (req, res) => {
        const userGuild = req.user.guilds.find(g => g.id === req.params.guildId);
        if (!userGuild || !hasManagePermission(userGuild.permissions)) return res.status(403).sendFile(path.join(__dirname, 'public', '404.html'));
        res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
    });

    // --- 讀取 API ---
    app.get('/api/user', checkAuth, (req, res) => res.json({ id: req.user.id, username: req.user.username, avatar: req.user.avatar ? `https://cdn.discordapp.com/avatars/${req.user.id}/${req.user.avatar}.png` : 'https://cdn.discordapp.com/embed/avatars/0.png' }));
    
    app.get('/api/guilds', checkAuth, (req, res) => {
        const manageable = (req.user.guilds || []).filter(g => hasManagePermission(g.permissions));
        res.json(manageable.map(g => ({ id: g.id, name: g.name, icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png` : null, member_count: client.guilds.cache.get(g.id)?.memberCount || 0 })));
    });

    app.get('/api/server_info/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        const guild = client.guilds.cache.get(req.params.guildId);
        if (!guild) return res.json({ error: '機器人未載入該伺服器' });
        
        let prefix = process.env.PREFIX || '>';
        try {
            const guildDoc = await loadDocument('guilds', guild.id);
            if (guildDoc?.settings?.prefix) prefix = guildDoc.settings.prefix;
        } catch(e) {}

        res.json({
            name: guild.name,
            members: guild.memberCount,
            bots: guild.members.cache.filter(m => m.user.bot).size || 0,
            roles: guild.roles.cache.size || 0,
            text_channels: guild.channels.cache.filter(c => c.type === 0).size || 0,
            voice_channels: guild.channels.cache.filter(c => c.type === 2).size || 0,
            ping: client.ws.ping > 0 ? client.ws.ping : 0,
            prefix: prefix
        });
    });

    app.get('/api/discord_data/:guildId', checkAuth, verifyGuildAccess, (req, res) => {
        const guild = client.guilds.cache.get(req.params.guildId);
        if (!guild) return res.json({ channels: [], categories: [], roles: [] });
        res.json({
            channels: guild.channels.cache.filter(c => c.type === 0).map(c => ({ id: c.id, name: c.name })),
            categories: guild.channels.cache.filter(c => c.type === 4).map(c => ({ id: c.id, name: c.name })),
            roles: guild.roles.cache.filter(r => r.name !== '@everyone').map(r => ({ id: r.id, name: r.name }))
        });
    });

    // 🚀 補回 1：歡迎系統 API
    app.get('/api/settings/welcome/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        const doc = await loadDocument('system_configs', 'welcome') || {};
        const data = doc[req.params.guildId] || {};
        res.json({ enabled: !!data.enabled, channel_id: data.channel || '', message: data.message || '' });
    });
    app.post('/api/save/welcome/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        const doc = await loadDocument('system_configs', 'welcome') || {};
        doc[req.params.guildId] = { enabled: req.body.enabled, channel: req.body.channel_id, message: req.body.message };
        await saveDocument('system_configs', 'welcome', doc);
        res.json({ success: true });
    });

    // 🚀 補回 2：生日系統 API
    app.get('/api/settings/birthdays/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        const doc = await loadDocument('system_configs', 'birthday_config') || {};
        const data = doc[req.params.guildId] || {};
        res.json({ enabled: !!data.enabled, channel_id: data.channelId || '' });
    });
    app.post('/api/save/birthdays/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        const doc = await loadDocument('system_configs', 'birthday_config') || {};
        doc[req.params.guildId] = { enabled: req.body.enabled, channelId: req.body.channel_id };
        await saveDocument('system_configs', 'birthday_config', doc);
        res.json({ success: true });
    });

    // 🚀 補回 3：臨時語音 API
    app.get('/api/settings/temp_voice/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        const doc = await loadDocument('system_configs', 'temp_voice') || {};
        const data = doc[req.params.guildId] || {};
        res.json({ enabled: !!data.enabled, category_id: data.categoryId || '', channel_id: data.setupChannelId || '' });
    });
    app.post('/api/save/temp_voice/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        const doc = await loadDocument('system_configs', 'temp_voice') || {};
        doc[req.params.guildId] = { enabled: req.body.enabled, categoryId: req.body.category_id, setupChannelId: req.body.channel_id };
        await saveDocument('system_configs', 'temp_voice', doc);
        res.json({ success: true });
    });

    // 🚀 補回 4：活躍度分析 API
    app.get('/api/data/statistics/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        try {
            const usageDoc = await loadDocument('system_configs', 'command_usage');
            const signDoc = await loadDocument('system_configs', 'daily_sign');
            const activeUsers = signDoc?.users ? Object.keys(signDoc.users).length : client.users.cache.size;
            res.json({ commands: usageDoc?.count || 0, active_users: activeUsers });
        } catch (e) {
            res.json({ commands: 0, active_users: 0 });
        }
    });

    // 客服單 API
    app.get('/api/settings/tickets/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        let doc = await loadDocument('system_configs', 'ticket_config') || {};
        const data = doc[req.params.guildId] || (doc.data && doc.data[req.params.guildId]) || {};
        res.json(data);
    });

    app.post('/api/save/tickets/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        try {
            let doc = await loadDocument('system_configs', 'ticket_config') || {};
            if (doc.data && !doc[req.params.guildId]) doc = doc.data;
            if (!doc[req.params.guildId]) doc[req.params.guildId] = {};
            
            doc[req.params.guildId] = {
                ...doc[req.params.guildId],
                enabled: req.body.enabled,
                panelChannelId: req.body.panelChannelId,
                panelTitle: req.body.panelTitle,
                panelDesc: req.body.panelDesc,
                panelBtnText: req.body.panelBtnText,
                panelBtnEmoji: req.body.panelBtnEmoji,
                panelBtnColor: req.body.panelBtnColor,
                categoryId: req.body.categoryId,
                ticketTitle: req.body.ticketTitle,
                ticketDesc: req.body.ticketDesc,
                showCloseBtn: req.body.showCloseBtn,
                showClaimBtn: req.body.showClaimBtn,
                showAddUserBtn: req.body.showAddUserBtn,
                supportRoleId: req.body.supportRoleId,
                logChannelId: req.body.logChannelId,
                maxTickets: parseInt(req.body.maxTickets) || 1
            };
            
            const toSave = { ...doc }; delete toSave._id;
            await saveDocument('system_configs', 'ticket_config', toSave);
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });

    // 發送客服單面板 API
    app.post('/api/action/send_ticket_panel/:guildId', checkAuth, verifyGuildAccess, async (req, res) => {
        try {
            const guildId = req.params.guildId;
            let doc = await loadDocument('system_configs', 'ticket_config') || {};
            const config = doc[guildId] || (doc.data && doc.data[guildId]);
            if (!config) return res.status(400).json({ error: '請先填寫並儲存設定！' });
            
            const channel = client.channels.cache.get(config.panelChannelId);
            if (!channel) return res.status(400).json({ error: '找不到你設定的面板發送頻道！' });
            
            const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
            const embed = new EmbedBuilder()
                .setTitle(config.panelTitle || '🎫 客服支援中心')
                .setDescription(config.panelDesc || '點擊下方按鈕開啟客服單。')
                .setColor(0x2b2d31);
                
            let btnStyle = ButtonStyle.Primary;
            if (config.panelBtnColor === 'Success') btnStyle = ButtonStyle.Success;
            if (config.panelBtnColor === 'Danger') btnStyle = ButtonStyle.Danger;
            if (config.panelBtnColor === 'Secondary') btnStyle = ButtonStyle.Secondary;
            
            const btn = new ButtonBuilder().setCustomId('ticket_create').setLabel(config.panelBtnText || '建立客服單').setStyle(btnStyle);
            if (config.panelBtnEmoji) btn.setEmoji(config.panelBtnEmoji);
            
            await channel.send({ embeds: [embed], components: [new ActionRowBuilder().addComponents(btn)] });
            res.json({ success: true });
        } catch(e) { res.status(500).json({ error: e.message }); }
    });

    // 警告紀錄 API
    app.get('/api/data/warnings/:guildId', checkAuth, async (req, res) => {
        try {
            const doc = await loadDocument('system_configs', 'warnings') || {};
            const guildWarnings = doc[req.params.guildId] || [];
            res.json({ warnings: guildWarnings.slice(-15).reverse() });
        } catch (e) {
            res.json({ warnings: [] });
        }
    });

    app.listen(port, () => console.log(`[Dashboard] 🌐 網頁伺服器啟動: http://localhost:${port}`));
};
// by cat6666.me