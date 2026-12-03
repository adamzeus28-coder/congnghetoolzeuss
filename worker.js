const DEFAULT_STATE = {
    users: {
        zeuss: {
            password: "123",
            role: "admin",
            balance: 999999999,
            phone: "0999999999",
            email: "admin@zeussshop.vip",
            locked: false,
            lockReason: "",
            vipExpiry: 4102444800000,
            vipPackage: "VIP Admin Vĩnh Viễn",
            transactions: [],
            activityLogs: []
        }
    },
    vipKeys: {},
    giftcodes: {},
    config: {
        notice: "🎄 Chúc mừng Giáng sinh an lành tại ZEUSS SHOP!\nHệ thống dự đoán AI VIP BET VIP & LC79.\nVui lòng mua Key VIP hoặc nhập Giftcode từ Admin để trải nghiệm!",
        maint_betvip: false,
        maint_lc79: false,
        top_nap: [
            { name: "ZeusS_Boss", amount: 25000000 },
            { name: "MinhAnh88", amount: 14500000 },
            { name: "HoangNam_VIP", amount: 9800000 },
            { name: "KhanhHuyen", amount: 6200000 },
            { name: "TuanKiet99", amount: 4500000 }
        ]
    }
};

const DB_KEY = "ZEUSS_SHOP_DB_V1";
const SERVER_ENC_FALLBACK = "ZEUSS_SHIELD_AES256_2026_XMAS_CORE";
const PUBLIC_CFG_SALT = "ZEUSS_PUBLIC_CONFIG_SALT_V1";

function jsonResp(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store, no-cache, must-revalidate, private",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "SAMEORIGIN",
            "Referrer-Policy": "no-referrer",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type"
        }
    });
}

function nowStr() {
    return new Date(Date.now() + 7 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
}

function makeTxId() {
    return "TX" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substring(2, 5).toUpperCase();
}

function cloneDefaultState() {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
}

async function loadDB(env) {
    if (!env.ZEUSS_KV) {
        return cloneDefaultState();
    }
    const raw = await env.ZEUSS_KV.get(DB_KEY);
    if (!raw) {
        const init = cloneDefaultState();
        await env.ZEUSS_KV.put(DB_KEY, JSON.stringify(init));
        return init;
    }
    try {
        const parsed = JSON.parse(raw);
        if (!parsed.users) parsed.users = cloneDefaultState().users;
        if (!parsed.vipKeys) parsed.vipKeys = {};
        if (!parsed.giftcodes) parsed.giftcodes = {};
        if (!parsed.config) parsed.config = cloneDefaultState().config;
        return parsed;
    } catch {
        const init = cloneDefaultState();
        await env.ZEUSS_KV.put(DB_KEY, JSON.stringify(init));
        return init;
    }
}

async function saveDB(env, db) {
    if (env.ZEUSS_KV) {
        await env.ZEUSS_KV.put(DB_KEY, JSON.stringify(db));
    }
}

function findUserEntry(db, rawUsername) {
    const target = String(rawUsername || "").trim().toLowerCase();
    if (!target) return null;
    for (const [k, u] of Object.entries(db.users || {})) {
        if (k.toLowerCase() === target || String(u.username || "").toLowerCase() === target) {
            return { key: k, user: u };
        }
    }
    return null;
}

function sanitizeUser(key, user) {
    const copy = { ...user };
    delete copy.password;
    delete copy.sessionToken;
    copy.username = user.username || key;
    return copy;
}

function sanitizeAllUsers(db) {
    const out = {};
    for (const [k, u] of Object.entries(db.users || {})) {
        out[u.username || k] = sanitizeUser(k, u);
    }
    return out;
}

function computeServerStats(db) {
    const users = Object.values(db.users || {});
    const keys = Object.values(db.vipKeys || {});
    const gifts = Object.values(db.giftcodes || {});
    const now = Date.now();

    let totalBalance = 0;
    let totalLocked = 0;
    let totalActiveVip = 0;
    let totalTransactions = 0;
    let totalActivityLogs = 0;
    let totalDeposited = 0;
    let totalSpentVip = 0;

    for (const u of users) {
        totalBalance += Number(u.balance) || 0;
        if (u.locked) totalLocked += 1;
        if (u.role === "admin" || (Number(u.vipExpiry) || 0) > now) totalActiveVip += 1;
        const txs = Array.isArray(u.transactions) ? u.transactions : [];
        const logs = Array.isArray(u.activityLogs) ? u.activityLogs : [];
        totalTransactions += txs.length;
        totalActivityLogs += logs.length;
        for (const t of txs) {
            const amt = Number(t.amount) || 0;
            if (t.direction === "IN" && amt > 0) totalDeposited += amt;
            if (t.direction === "OUT" && amt > 0) totalSpentVip += amt;
        }
    }

    let usedKeys = 0;
    for (const k of keys) {
        if (k.used) usedKeys += 1;
    }

    let giftRedeemCount = 0;
    for (const g of gifts) {
        if (Array.isArray(g.usedBy)) giftRedeemCount += g.usedBy.length;
    }

    return {
        serverTime: nowStr(),
        kvConnected: Boolean(db),
        totalUsers: users.length,
        totalActiveVip,
        totalLocked,
        totalBalance,
        totalDeposited,
        totalSpentVip,
        totalVipKeys: keys.length,
        usedVipKeys: usedKeys,
        unusedVipKeys: keys.length - usedKeys,
        totalGiftcodes: gifts.length,
        giftRedeemCount,
        totalTransactions,
        totalActivityLogs
    };
}

function pushActivity(user, action, detail = "") {
    if (!Array.isArray(user.activityLogs)) user.activityLogs = [];
    user.activityLogs.push({
        time: nowStr(),
        action,
        detail
    });
    if (user.activityLogs.length > 200) {
        user.activityLogs = user.activityLogs.slice(-200);
    }
}

function pushTransaction(user, direction, title, amount, detail = "") {
    if (!Array.isArray(user.transactions)) user.transactions = [];
    user.transactions.push({
        id: makeTxId(),
        date: nowStr(),
        direction,
        title,
        amount: Number(amount) || 0,
        detail
    });
    if (user.transactions.length > 200) {
        user.transactions = user.transactions.slice(-200);
    }
}

function generateVipKeyCode() {
    const part1 = Math.random().toString(36).substring(2, 6).toUpperCase();
    const part2 = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `ZEUSS-VIP-${part1}-${part2}`;
}

function verifyUserSession(db, username, token) {
    const found = findUserEntry(db, username);
    if (!found) return null;
    if (!token || found.user.sessionToken !== token) return null;
    if (found.user.locked) return null;
    return found;
}

async function deriveAesGcmKey(secretStr, saltStr) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        enc.encode(secretStr || SERVER_ENC_FALLBACK),
        { name: "PBKDF2" },
        false,
        ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
        {
            name: "PBKDF2",
            salt: enc.encode(saltStr || "ZEUSS_SALT"),
            iterations: 100000,
            hash: "SHA-256"
        },
        keyMaterial,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
    );
}

function bytesToBase64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
}

async function encryptPayload(payloadObj, env, saltStr, extraMeta = {}) {
    const ts = Date.now();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const secret = (env && env.MASTER_ENC_KEY) ? env.MASTER_ENC_KEY : SERVER_ENC_FALLBACK;
    const key = await deriveAesGcmKey(secret, saltStr);
    const plainBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
    const cipherBuf = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        plainBytes
    );
    return jsonResp({
        ok: true,
        encrypted: true,
        enc: bytesToBase64(new Uint8Array(cipherBuf)),
        iv: bytesToBase64(iv),
        ts,
        ...extraMeta
    });
}

function getPaymentAndSupportMeta(env) {
    return {
        bankBin: (env && env.BANK_BIN) || "970407",
        bankName: (env && env.BANK_NAME) || "TECHCOMBANK",
        bankAccount: (env && env.BANK_ACCOUNT) || "8869147830",
        bankOwner: (env && env.BANK_OWNER) || "TRA HUY CUONG",
        supportHandle: (env && env.SUPPORT_HANDLE) || "cskhzeuss9"
    };
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const path = url.pathname;

        if (request.method === "OPTIONS") {
            return jsonResp({ ok: true });
        }

        if (path.startsWith("/api/")) {
            try {
                const db = await loadDB(env);
                const paymentMeta = getPaymentAndSupportMeta(env);

                // 0. GET /api/public-config (Encrypted with public salt)
                if (path === "/api/public-config" && request.method === "GET") {
                    return encryptPayload(
                        { config: db.config, meta: paymentMeta },
                        env,
                        PUBLIC_CFG_SALT
                    );
                }

                // 1. GET /api/state (Encrypted with sessionToken)
                if (path === "/api/state" && request.method === "GET") {
                    const username = url.searchParams.get("username");
                    const token = url.searchParams.get("sessionToken");
                    const found = verifyUserSession(db, username, token);
                    if (!found) {
                        return jsonResp({ ok: false, error: "Phiên đăng nhập không hợp lệ hoặc tài khoản đã bị khóa" }, 401);
                    }
                    const isAdmin = found.user.role === "admin";
                    return encryptPayload(
                        {
                            user: sanitizeUser(found.key, found.user),
                            config: db.config,
                            meta: paymentMeta,
                            vipKeys: isAdmin ? db.vipKeys : {},
                            giftcodes: isAdmin ? db.giftcodes : {},
                            users: isAdmin ? sanitizeAllUsers(db) : {},
                            stats: isAdmin ? computeServerStats(db) : null
                        },
                        env,
                        `SES:${token}`
                    );
                }

                // 2. GET /api/predict (Protected by session + VIP + AES-GCM encrypted)
                if (path === "/api/predict" && request.method === "GET") {
                    const username = String(url.searchParams.get("username") || "").trim();
                    const token = String(url.searchParams.get("sessionToken") || "").trim();
                    const found = verifyUserSession(db, username, token);
                    if (!found) {
                        return jsonResp({ ok: false, error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn!" }, 401);
                    }

                    const u = found.user;
                    const isVip = (u.role === "admin") || (Number(u.vipExpiry || 0) > Date.now());
                    if (!isVip) {
                        return jsonResp({ ok: false, error: "Tài khoản chưa kích hoạt Key VIP hoặc đã hết hạn!" }, 403);
                    }

                    const game = (url.searchParams.get("game") || "betvip").toLowerCase();
                    const mode = (url.searchParams.get("mode") || "tx").toLowerCase();

                    if (game === "betvip" && db.config && db.config.maint_betvip) {
                        return jsonResp({ ok: false, error: "Hệ thống BET VIP hiện đang bảo trì!" }, 503);
                    }
                    if (game === "lc79" && db.config && db.config.maint_lc79) {
                        return jsonResp({ ok: false, error: "Hệ thống LC79 hiện đang bảo trì!" }, 503);
                    }

                    let targetUrl = "";
                    if (game === "betvip") {
                        targetUrl = mode === "md5" ? env.BETVIP_MD5_URL : env.BETVIP_TX_URL;
                    } else if (game === "lc79") {
                        targetUrl = mode === "md5" ? env.LC79_MD5_URL : env.LC79_TX_URL;
                    }

                    if (!targetUrl) {
                        return jsonResp({ ok: false, error: "Chưa cấu hình URL API cho bàn này" }, 400);
                    }

                    const upstream = await fetch(targetUrl, {
                        headers: { "Accept": "application/json", "User-Agent": "ZeusS-Worker/1.0" }
                    });
                    const rawText = await upstream.text();
                    let parsedData = {};
                    try {
                        parsedData = JSON.parse(rawText);
                    } catch {
                        parsedData = { du_doan: rawText };
                    }

                    return encryptPayload(
                        { data: parsedData },
                        env,
                        `PRED:${token}`
                    );
                }

                const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};

                // 3. POST /api/auth
                if (path === "/api/auth" && request.method === "POST") {
                    const action = body.action;
                    const username = String(body.username || "").trim();
                    const password = String(body.password || "");

                    if (!username || !password) {
                        return jsonResp({ ok: false, error: "Vui lòng nhập đầy đủ tài khoản và mật khẩu" }, 400);
                    }

                    if (action === "register") {
                        if (findUserEntry(db, username)) {
                            return jsonResp({ ok: false, error: "Tên tài khoản đã tồn tại!" }, 400);
                        }
                        const newUser = {
                            username,
                            password,
                            role: "user",
                            balance: 0,
                            phone: String(body.phone || "").trim(),
                            email: String(body.email || "").trim(),
                            locked: false,
                            lockReason: "",
                            vipExpiry: 0,
                            vipPackage: "",
                            transactions: [],
                            activityLogs: []
                        };
                        pushActivity(newUser, "Đăng ký tài khoản", `IP: ${body.ip || ""} | Thiết bị: ${body.device || ""}`);
                        db.users[username] = newUser;
                        await saveDB(env, db);
                        return jsonResp({ ok: true });
                    }

                    if (action === "login") {
                        const found = findUserEntry(db, username);
                        if (!found || found.user.password !== password) {
                            return jsonResp({ ok: false, error: "Sai tên tài khoản hoặc mật khẩu!" }, 401);
                        }
                        if (found.user.locked) {
                            return jsonResp({
                                ok: false,
                                error: `Tài khoản đã bị khóa! Lý do: ${found.user.lockReason || "Vi phạm quy định"}`
                            }, 403);
                        }
                        const token = crypto.randomUUID();
                        found.user.sessionToken = token;
                        pushActivity(found.user, "Đăng nhập hệ thống", `IP: ${body.ip || ""} | Thiết bị: ${body.device || ""}`);
                        await saveDB(env, db);

                        return encryptPayload(
                            {
                                user: sanitizeUser(found.key, found.user),
                                config: db.config,
                                meta: paymentMeta
                            },
                            env,
                            `SES:${token}`,
                            { sessionToken: token }
                        );
                    }

                    return jsonResp({ ok: false, error: "Hành động không hợp lệ" }, 400);
                }

                const callerName = body.adminUsername || body.username;
                const authCaller = verifyUserSession(db, callerName, body.sessionToken);
                if (!authCaller) {
                    return jsonResp({ ok: false, error: "Phiên đăng nhập hết hạn hoặc không hợp lệ" }, 401);
                }
                const userObj = authCaller.user;
                const sesSalt = `SES:${body.sessionToken}`;

                // 4. POST /api/user/log
                if (path === "/api/user/log" && request.method === "POST") {
                    pushActivity(userObj, String(body.action || "Hoạt động"), String(body.detail || ""));
                    await saveDB(env, db);
                    return encryptPayload({ user: sanitizeUser(authCaller.key, userObj) }, env, sesSalt);
                }

                // 5. POST /api/user/buy-vip
                if (path === "/api/user/buy-vip" && request.method === "POST") {
                    const pkgName = String(body.pkgName || "Gói VIP");
                    const price = Number(body.price) || 0;
                    const hours = Number(body.hours) || 24;

                    if (price <= 0 || Number(userObj.balance || 0) < price) {
                        return jsonResp({ ok: false, error: "Số dư ví không đủ để mua gói này!" }, 400);
                    }

                    userObj.balance = Number(userObj.balance) - price;
                    const newKey = generateVipKeyCode();
                    const keyInfo = {
                        pkgName,
                        hours,
                        createdBy: userObj.username || authCaller.key,
                        createdAt: nowStr(),
                        used: false,
                        usedBy: ""
                    };
                    db.vipKeys[newKey] = keyInfo;
                    pushTransaction(userObj, "OUT", `Mua ${pkgName}`, price, `Mã Key VIP: ${newKey}
Thời hạn: ${hours} giờ`);
                    pushActivity(userObj, `Mua Key VIP (${pkgName})`, `Giá: ${price.toLocaleString("vi-VN")}đ | Key: ${newKey}`);
                    await saveDB(env, db);

                    return encryptPayload(
                        {
                            key: newKey,
                            keyInfo,
                            user: sanitizeUser(authCaller.key, userObj)
                        },
                        env,
                        sesSalt
                    );
                }

                // 6. POST /api/user/activate-key
                if (path === "/api/user/activate-key" && request.method === "POST") {
                    const keyCode = String(body.keyCode || "").trim().toUpperCase();
                    const keyInfo = db.vipKeys[keyCode];
                    if (!keyInfo) {
                        return jsonResp({ ok: false, error: "Mã Key VIP không tồn tại!" }, 400);
                    }
                    if (keyInfo.used) {
                        return jsonResp({ ok: false, error: "Mã Key VIP này đã được sử dụng!" }, 400);
                    }

                    keyInfo.used = true;
                    keyInfo.usedBy = userObj.username || authCaller.key;
                    keyInfo.usedAt = nowStr();

                    const baseTime = Math.max(Date.now(), Number(userObj.vipExpiry) || 0);
                    userObj.vipExpiry = baseTime + (Number(keyInfo.hours) || 24) * 3600 * 1000;
                    userObj.vipPackage = keyInfo.pkgName;

                    pushTransaction(
                        userObj,
                        "IN",
                        `Kích hoạt ${keyInfo.pkgName}`,
                        0,
                        `Mã Key: ${keyCode}
Hạn sử dụng mới: ${new Date(userObj.vipExpiry + 7 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19)}`
                    );
                    pushActivity(userObj, "Kích hoạt Key VIP", `Key: ${keyCode} (${keyInfo.pkgName})`);
                    await saveDB(env, db);

                    return encryptPayload(
                        {
                            keyInfo,
                            user: sanitizeUser(authCaller.key, userObj)
                        },
                        env,
                        sesSalt
                    );
                }

                // 7. POST /api/user/redeem-giftcode
                if (path === "/api/user/redeem-giftcode" && request.method === "POST") {
                    const code = String(body.code || "").trim().toUpperCase();
                    const gift = db.giftcodes[code];
                    if (!gift) {
                        return jsonResp({ ok: false, error: "Mã Giftcode không tồn tại!" }, 400);
                    }
                    if (!Array.isArray(gift.usedBy)) gift.usedBy = [];
                    const uname = userObj.username || authCaller.key;
                    if (gift.usedBy.includes(uname)) {
                        return jsonResp({ ok: false, error: "Bạn đã sử dụng mã Giftcode này rồi!" }, 400);
                    }

                    const reward = Number(gift.amount) || 0;
                    gift.usedBy.push(uname);
                    userObj.balance = Number(userObj.balance || 0) + reward;
                    pushTransaction(userObj, "IN", `Nhận Giftcode ${code}`, reward, `Cộng thưởng từ mã ${code}`);
                    pushActivity(userObj, "Nhập Giftcode", `Mã: ${code} (+${reward.toLocaleString("vi-VN")}đ)`);
                    await saveDB(env, db);

                    return encryptPayload(
                        {
                            amount: reward,
                            gift,
                            user: sanitizeUser(authCaller.key, userObj)
                        },
                        env,
                        sesSalt
                    );
                }

                // 8. POST /api/user/change-password
                if (path === "/api/user/change-password" && request.method === "POST") {
                    const oldPassword = String(body.oldPassword || "");
                    const newPassword = String(body.newPassword || "");
                    if (userObj.password !== oldPassword) {
                        return jsonResp({ ok: false, error: "Mật khẩu cũ không chính xác!" }, 400);
                    }
                    if (!newPassword) {
                        return jsonResp({ ok: false, error: "Mật khẩu mới không được để trống!" }, 400);
                    }
                    userObj.password = newPassword;
                    pushActivity(userObj, "Đổi mật khẩu", `IP: ${body.ip || ""} | Thiết bị: ${body.device || ""}`);
                    await saveDB(env, db);
                    return encryptPayload({ user: sanitizeUser(authCaller.key, userObj) }, env, sesSalt);
                }

                if (path.startsWith("/api/admin/")) {
                    if (userObj.role !== "admin") {
                        return jsonResp({ ok: false, error: "Không có quyền truy cập Admin!" }, 403);
                    }

                    if (path === "/api/admin/all" && request.method === "GET") {
                        return encryptPayload(
                            {
                                users: sanitizeAllUsers(db),
                                vipKeys: db.vipKeys,
                                giftcodes: db.giftcodes,
                                config: db.config,
                                meta: paymentMeta,
                                stats: computeServerStats(db)
                            },
                            env,
                            sesSalt
                        );
                    }

                    if (path === "/api/admin/sync-all" && request.method === "POST") {
                        const incomingConfig = body.config || {};
                        db.config = {
                            maint_betvip: Boolean(incomingConfig.maint_betvip),
                            maint_lc79: Boolean(incomingConfig.maint_lc79),
                            notice: String(incomingConfig.notice || ""),
                            top_nap: Array.isArray(incomingConfig.top_nap) ? incomingConfig.top_nap : db.config.top_nap
                        };

                        if (body.vipKeys && typeof body.vipKeys === "object") {
                            db.vipKeys = body.vipKeys;
                        }
                        if (body.giftcodes && typeof body.giftcodes === "object") {
                            db.giftcodes = body.giftcodes;
                        }
                        if (body.users && typeof body.users === "object") {
                            for (const [k, uPatch] of Object.entries(body.users)) {
                                const found = findUserEntry(db, k);
                                if (found && uPatch) {
                                    if (typeof uPatch.balance === "number") found.user.balance = uPatch.balance;
                                    if (typeof uPatch.locked === "boolean") {
                                        found.user.locked = uPatch.locked;
                                        found.user.lockReason = uPatch.locked ? String(uPatch.lockReason || "") : "";
                                        if (uPatch.locked) found.user.sessionToken = "";
                                    }
                                    if (typeof uPatch.vipExpiry === "number") found.user.vipExpiry = uPatch.vipExpiry;
                                    if (typeof uPatch.vipPackage === "string") found.user.vipPackage = uPatch.vipPackage;
                                }
                            }
                        }

                        pushActivity(userObj, "Đồng bộ toàn bộ dữ liệu lên Server KV", "Đẩy tổng dữ liệu từ Admin Panel");
                        await saveDB(env, db);

                        return encryptPayload(
                            {
                                users: sanitizeAllUsers(db),
                                vipKeys: db.vipKeys,
                                giftcodes: db.giftcodes,
                                config: db.config,
                                stats: computeServerStats(db)
                            },
                            env,
                            sesSalt
                        );
                    }

                    if (path === "/api/admin/config" && request.method === "POST") {
                        const cfg = body.config || {};
                        db.config = {
                            maint_betvip: Boolean(cfg.maint_betvip),
                            maint_lc79: Boolean(cfg.maint_lc79),
                            notice: String(cfg.notice || ""),
                            top_nap: Array.isArray(cfg.top_nap) ? cfg.top_nap : db.config.top_nap
                        };
                        pushActivity(userObj, "Cập nhật cấu hình Shop & Bảo trì");
                        await saveDB(env, db);
                        return encryptPayload({ config: db.config, stats: computeServerStats(db) }, env, sesSalt);
                    }

                    if (path === "/api/admin/key" && request.method === "POST") {
                        const customKey = String(body.customKey || "").trim().toUpperCase();
                        const finalKey = customKey || generateVipKeyCode();
                        if (db.vipKeys[finalKey]) {
                            return jsonResp({ ok: false, error: "Mã Key này đã tồn tại!" }, 400);
                        }
                        const durVal = Number(body.durVal) || 24;
                        const hours = body.durUnit === "days" ? durVal * 24 : durVal;
                        const pkgName = String(body.pkgName || "Key VIP Admin Cấp");

                        const keyInfo = {
                            pkgName,
                            hours,
                            createdBy: userObj.username || authCaller.key,
                            createdAt: nowStr(),
                            used: false,
                            usedBy: ""
                        };
                        db.vipKeys[finalKey] = keyInfo;
                        pushActivity(userObj, "Tạo Key VIP Admin", `Key: ${finalKey} (${hours} giờ)`);
                        await saveDB(env, db);
                        return encryptPayload({ key: finalKey, keyInfo, stats: computeServerStats(db) }, env, sesSalt);
                    }

                    if (path === "/api/admin/balance" && request.method === "POST") {
                        const targetFound = findUserEntry(db, body.targetUsername);
                        if (!targetFound) {
                            return jsonResp({ ok: false, error: "Không tìm thấy tài khoản người dùng!" }, 404);
                        }
                        const amount = Number(body.amount) || 0;
                        if (amount <= 0) {
                            return jsonResp({ ok: false, error: "Số tiền không hợp lệ!" }, 400);
                        }
                        const mode = body.mode === "sub" ? "sub" : "add";
                        const reason = String(body.reason || (mode === "add" ? "Admin cộng tiền" : "Admin trừ tiền"));
                        const executor = String(body.executorName || userObj.username || authCaller.key);

                        if (mode === "add") {
                            targetFound.user.balance = Number(targetFound.user.balance || 0) + amount;
                            pushTransaction(targetFound.user, "IN", `Admin cộng tiền (${executor})`, amount, `Lý do: ${reason}`);
                        } else {
                            targetFound.user.balance = Math.max(0, Number(targetFound.user.balance || 0) - amount);
                            pushTransaction(targetFound.user, "OUT", `Admin trừ tiền (${executor})`, amount, `Lý do: ${reason}`);
                        }
                        pushActivity(userObj, mode === "add" ? "Cộng tiền User" : "Trừ tiền User", `User: ${targetFound.user.username || targetFound.key} | ${amount.toLocaleString("vi-VN")}đ | ${reason}`);
                        await saveDB(env, db);

                        const tName = targetFound.user.username || targetFound.key;
                        return encryptPayload(
                            {
                                targetUsername: tName,
                                targetUser: sanitizeUser(targetFound.key, targetFound.user),
                                stats: computeServerStats(db)
                            },
                            env,
                            sesSalt
                        );
                    }

                    if (path === "/api/admin/lock" && request.method === "POST") {
                        const targetFound = findUserEntry(db, body.targetUsername);
                        if (!targetFound) {
                            return jsonResp({ ok: false, error: "Không tìm thấy tài khoản người dùng!" }, 404);
                        }
                        const locked = Boolean(body.locked);
                        const reason = String(body.reason || "Vi phạm quy định");
                        targetFound.user.locked = locked;
                        targetFound.user.lockReason = locked ? reason : "";
                        if (locked) {
                            targetFound.user.sessionToken = "";
                        }
                        const tName = targetFound.user.username || targetFound.key;
                        pushActivity(userObj, locked ? "Khóa tài khoản" : "Mở khóa tài khoản", `User: ${tName} | Lý do: ${reason}`);
                        await saveDB(env, db);
                        return encryptPayload(
                            {
                                targetUsername: tName,
                                targetUser: sanitizeUser(targetFound.key, targetFound.user),
                                stats: computeServerStats(db)
                            },
                            env,
                            sesSalt
                        );
                    }

                    if (path === "/api/admin/giftcode" && request.method === "POST") {
                        const code = String(body.code || "").trim().toUpperCase();
                        const amount = Number(body.amount) || 0;
                        if (!code || amount <= 0) {
                            return jsonResp({ ok: false, error: "Mã Giftcode hoặc giá trị không hợp lệ!" }, 400);
                        }
                        const gift = { amount, usedBy: [] };
                        db.giftcodes[code] = gift;
                        pushActivity(userObj, "Tạo Giftcode", `Mã: ${code} (${amount.toLocaleString("vi-VN")}đ)`);
                        await saveDB(env, db);
                        return encryptPayload({ gift, stats: computeServerStats(db) }, env, sesSalt);
                    }

                    if (path === "/api/admin/giftcode/delete" && request.method === "POST") {
                        const code = String(body.code || "").trim().toUpperCase();
                        if (!code || !db.giftcodes[code]) {
                            return jsonResp({ ok: false, error: "Không tìm thấy mã Giftcode này!" }, 404);
                        }
                        delete db.giftcodes[code];
                        pushActivity(userObj, "Xóa Giftcode", `Mã: ${code}`);
                        await saveDB(env, db);
                        return encryptPayload({ stats: computeServerStats(db) }, env, sesSalt);
                    }
                }

                return jsonResp({ ok: false, error: "Endpoint không tồn tại" }, 404);
            } catch (err) {
                return jsonResp({ ok: false, error: err.message || "Lỗi xử lý máy chủ" }, 500);
            }
        }

        if (env.ASSETS) {
            return env.ASSETS.fetch(request);
        }
        return new Response("Not Found", { status: 404 });
    }
};
