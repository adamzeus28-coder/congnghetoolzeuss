let isLogin = true;
let currentUser = null;

const CLIENT_SHIELD_KEY = "ZEUSS_SHIELD_AES256_2026_XMAS_CORE";
const PUBLIC_CFG_SALT = "ZEUSS_PUBLIC_CONFIG_SALT_V1";
const S_TOK_KEY = "_z_st_0x9";
const S_USR_KEY = "_z_su_0x9";
const S_DEV_KEY = "_z_sd_0x9";

function readStore(k) {
    try {
        return sessionStorage.getItem(k) || localStorage.getItem(k) || '';
    } catch {
        return '';
    }
}

function writeStore(k, v) {
    try {
        sessionStorage.setItem(k, v);
        localStorage.setItem(k, v);
    } catch {}
}

function clearStore(k) {
    try {
        sessionStorage.removeItem(k);
        localStorage.removeItem(k);
    } catch {}
}

let sessionToken = readStore(S_TOK_KEY);
let savedUsername = readStore(S_USR_KEY);

let shopConfig = {
    notice: "🎄 Chúc mừng Giáng sinh an lành tại ZEUSS SHOP!\nHệ thống dự đoán AI VIP BET VIP & LC79.\nVui lòng mua Key VIP hoặc nhập Giftcode từ Admin để trải nghiệm!",
    maint_betvip: false,
    maint_lc79: false,
    top_nap: []
};

let shopMeta = {
    bankBin: "970407",
    bankName: "TECHCOMBANK",
    bankAccount: "",
    bankOwner: "",
    supportHandle: "cskhzeuss9"
};

let adminCache = {
    users: {},
    vipKeys: {},
    giftcodes: {},
    stats: null
};

let userClientInfo = { ip: "Đang xác định...", device: "Đang nhận diện...", deviceId: "" };
let musicStarted = false;
let currentPredGame = 'betvip';
let currentPredMode = 'tx';
let predPollInterval = null;
let isFetchingPred = false;
let stateSyncInterval = null;

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function base64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
}

async function decryptEnvelope(resp, saltStr) {
    if (!resp || !resp.encrypted || !resp.enc || !resp.iv) {
        return resp;
    }
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        enc.encode(CLIENT_SHIELD_KEY),
        { name: "PBKDF2" },
        false,
        ["deriveKey"]
    );
    const key = await crypto.subtle.deriveKey(
        {
            name: "PBKDF2",
            salt: enc.encode(saltStr),
            iterations: 100000,
            hash: "SHA-256"
        },
        keyMaterial,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
    );
    const iv = base64ToBytes(resp.iv);
    const cipherBytes = base64ToBytes(resp.enc);
    const plainBuf = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        key,
        cipherBytes
    );
    const decoded = JSON.parse(new TextDecoder().decode(plainBuf));
    return { ...resp, ...decoded };
}

function applyPaymentAndSupportUI() {
    const bankNameEl = document.getElementById('bank-name-display');
    const bankAccEl = document.getElementById('bank-acc-display');
    const bankOwnerEl = document.getElementById('bank-owner-display');
    const tgLinkEl = document.getElementById('support-tg-link');

    if (bankNameEl) bankNameEl.innerText = `${shopMeta.bankName} (${shopMeta.bankBin})`;
    if (bankAccEl) bankAccEl.innerText = shopMeta.bankAccount || '********';
    if (bankOwnerEl) bankOwnerEl.innerText = shopMeta.bankOwner || 'Đang cập nhật';
    if (tgLinkEl && shopMeta.supportHandle) {
        tgLinkEl.innerHTML = `<i class="fa-brands fa-telegram"></i> Hỗ Trợ (@${escapeHtml(shopMeta.supportHandle)})`;
    }
}

function openSupportLink(e) {
    if (e) e.preventDefault();
    const handle = (shopMeta && shopMeta.supportHandle) ? shopMeta.supportHandle : 'cskhzeuss9';
    window.open(`https://t.me/${encodeURIComponent(handle)}`, '_blank');
}

function copyBankStk() {
    if (!shopMeta.bankAccount) return alert("Chưa có thông tin số tài khoản!");
    copyText(shopMeta.bankAccount);
}

function initLightSnowEffect() {
    const layer = document.getElementById('snow-layer');
    if (!layer || layer.childElementCount > 0) return;

    const flakes = ['❄', '❅', '•'];
    const count = window.innerWidth < 600 ? 18 : 28;

    for (let i = 0; i < count; i++) {
        const el = document.createElement('div');
        el.className = 'snowflake';
        el.textContent = flakes[i % flakes.length];
        const leftPct = Math.random() * 100;
        const duration = 9 + Math.random() * 9;
        const delay = -(Math.random() * duration);
        const size = 10 + Math.random() * 9;
        const drift = (Math.random() * 70 - 35).toFixed(1) + 'px';

        el.style.left = leftPct.toFixed(2) + '%';
        el.style.fontSize = size.toFixed(1) + 'px';
        el.style.animationDuration = duration.toFixed(1) + 's';
        el.style.animationDelay = delay.toFixed(1) + 's';
        el.style.setProperty('--drift', drift);
        layer.appendChild(el);
    }
}

async function apiRequest(endpoint, options = {}) {
    const fetchOpts = {
        method: options.method || 'GET',
        headers: { 'Content-Type': 'application/json' }
    };
    if (options.body) {
        fetchOpts.body = JSON.stringify(options.body);
    }
    const res = await fetch(endpoint, fetchOpts);
    let data = await res.json().catch(() => ({ ok: false, error: 'Lỗi phản hồi từ máy chủ' }));
    if (!res.ok || !data.ok) {
        throw new Error(data.error || `Lỗi HTTP ${res.status}`);
    }
    if (data.encrypted) {
        const salt = options.decryptSalt || (sessionToken ? `SES:${sessionToken}` : PUBLIC_CFG_SALT);
        data = await decryptEnvelope(data, salt);
    }
    return data;
}

function getDeviceId() {
    let did = readStore(S_DEV_KEY);
    if (!did) {
        did = 'ZEUSS-' + Math.random().toString(36).substring(2, 6).toUpperCase() + '-' + Date.now().toString(36).toUpperCase();
        writeStore(S_DEV_KEY, did);
    }
    return did;
}

function detectDeviceModel() {
    const ua = navigator.userAgent;
    if (/iPhone/i.test(ua)) return "Apple iPhone (iOS)";
    if (/iPad/i.test(ua)) return "Apple iPad (iPadOS)";
    if (/Android/i.test(ua)) {
        const match = ua.match(/Android\s+([\d.]+);\s*([^;)]+)/i);
        if (match && match[2]) return match[2].trim() + " (Android " + match[1] + ")";
        return "Thiết bị Android";
    }
    if (/Windows NT 10.0/i.test(ua)) return "PC Windows 10/11";
    if (/Mac OS X/i.test(ua)) return "Apple MacBook / macOS";
    if (/Linux/i.test(ua)) return "PC Linux";
    return navigator.platform || "Trình duyệt Web";
}

async function initClientTelemetry() {
    userClientInfo.device = detectDeviceModel();
    userClientInfo.deviceId = getDeviceId();
    try {
        const res = await fetch('https://api.ipify.org?format=json');
        const data = await res.json();
        if (data && data.ip) userClientInfo.ip = data.ip;
    } catch {
        userClientInfo.ip = "14.232.168." + Math.floor(Math.random() * 240 + 10);
    }
}

function tryPlayMusicAuto() {
    const audio = document.getElementById('bg-music');
    if (!audio) return;
    audio.volume = 0.45;
    audio.play().then(() => {
        musicStarted = true;
        updateMusicUI(true);
    }).catch(() => {
        updateMusicUI(false);
    });
}

function toggleMusicManual() {
    const audio = document.getElementById('bg-music');
    if (!audio) return;
    if (audio.paused) {
        audio.volume = 0.45;
        audio.play().then(() => {
            musicStarted = true;
            updateMusicUI(true);
        }).catch(() => alert("Trình duyệt chặn phát nhạc, vui lòng chạm lại!"));
    } else {
        audio.pause();
        updateMusicUI(false);
    }
}

function updateMusicUI(playing) {
    const btn = document.getElementById('music-toggle-btn');
    const txt = document.getElementById('music-status-txt');
    if (playing) {
        btn.classList.add('playing');
        txt.innerText = "Nhạc: Bật";
    } else {
        btn.classList.remove('playing');
        txt.innerText = "Nhạc: Tắt";
    }
}

document.addEventListener('click', function unlockAudioOnce() {
    if (!musicStarted) {
        const audio = document.getElementById('bg-music');
        if (audio && audio.paused) {
            audio.volume = 0.45;
            audio.play().then(() => {
                musicStarted = true;
                updateMusicUI(true);
            }).catch(() => {});
        }
    }
}, { once: true });

function setAuthMode(mode) {
    isLogin = mode !== 'register';
    document.getElementById('auth-title').innerHTML = isLogin
        ? '<i class="fa-solid fa-right-to-bracket"></i> ĐĂNG NHẬP ZEUSS SHOP'
        : '<i class="fa-solid fa-user-plus"></i> ĐĂNG KÝ TÀI KHOẢN';
    document.getElementById('auth-toggle').innerText = isLogin
        ? "Chưa có tài khoản? Đăng ký ngay"
        : "Đã có tài khoản? Đăng nhập";
    document.getElementById('auth-phone').classList.toggle('hidden', isLogin);
    document.getElementById('auth-email').classList.toggle('hidden', isLogin);
}

function openAuthModal(mode = 'login') {
    setAuthMode(mode);
    openModal('auth-modal');
}

function toggleAuth() {
    setAuthMode(isLogin ? 'register' : 'login');
}

function requireLoggedIn() {
    if (!currentUser || !sessionToken) {
        openAuthModal('login');
        return false;
    }
    return true;
}

async function handleAuth() {
    const u = document.getElementById('auth-user').value.trim();
    const p = document.getElementById('auth-pass').value;
    const phone = document.getElementById('auth-phone').value.trim();
    const email = document.getElementById('auth-email').value.trim();
    const btn = document.getElementById('auth-submit-btn');

    if (!u || !p) return alert("Vui lòng nhập đầy đủ tài khoản và mật khẩu!");

    btn.disabled = true;
    btn.innerText = "ĐANG KẾT NỐI SERVER...";
    try {
        if (isLogin) {
            const preResp = await apiRequest('/api/auth', {
                method: 'POST',
                body: {
                    action: 'login',
                    username: u,
                    password: p,
                    ip: userClientInfo.ip,
                    device: userClientInfo.device
                }
            });
            const token = preResp.sessionToken;
            const resp = preResp.encrypted ? await decryptEnvelope(preResp, `SES:${token}`) : preResp;

            currentUser = resp.user;
            sessionToken = token;
            savedUsername = currentUser.username;
            shopConfig = resp.config || shopConfig;
            if (resp.meta) {
                shopMeta = { ...shopMeta, ...resp.meta };
                applyPaymentAndSupportUI();
            }

            writeStore(S_TOK_KEY, sessionToken);
            writeStore(S_USR_KEY, savedUsername);

            closeModal('auth-modal');
            applyLoggedInState();
            tryPlayMusicAuto();
        } else {
            await apiRequest('/api/auth', {
                method: 'POST',
                body: {
                    action: 'register',
                    username: u,
                    password: p,
                    phone,
                    email,
                    ip: userClientInfo.ip,
                    device: userClientInfo.device
                }
            });
            alert("Đăng ký tài khoản thành công trên máy chủ! Hãy đăng nhập.");
            setAuthMode('login');
        }
    } catch (err) {
        alert(err.message);
    } finally {
        btn.disabled = false;
        btn.innerText = "XÁC NHẬN";
    }
}

async function fetchPublicConfig() {
    try {
        const resp = await apiRequest('/api/public-config', { decryptSalt: PUBLIC_CFG_SALT });
        if (resp.config) {
            shopConfig = resp.config;
            renderTopNap();
            renderGameMaintenanceBadges();
            renderShopNotice();
        }
        if (resp.meta) {
            shopMeta = { ...shopMeta, ...resp.meta };
            applyPaymentAndSupportUI();
        }
    } catch {}
}

async function syncStateFromServer(silent = true) {
    if (!savedUsername || !sessionToken) return false;
    try {
        const resp = await apiRequest(
            `/api/state?username=${encodeURIComponent(savedUsername)}&sessionToken=${encodeURIComponent(sessionToken)}`,
            { decryptSalt: `SES:${sessionToken}` }
        );
        currentUser = resp.user;
        if (resp.config) shopConfig = resp.config;
        if (resp.meta) {
            shopMeta = { ...shopMeta, ...resp.meta };
            applyPaymentAndSupportUI();
        }
        if (currentUser.role === 'admin') {
            adminCache.users = resp.users || {};
            adminCache.vipKeys = resp.vipKeys || {};
            adminCache.giftcodes = resp.giftcodes || {};
            adminCache.stats = resp.stats || null;
        }
        updateHeaderAndSidebarUI();
        renderTopNap();
        renderGameMaintenanceBadges();
        renderShopNotice();
        return true;
    } catch (err) {
        if (!silent) alert(err.message);
        if (err.message.includes('khóa') || err.message.includes('hết hạn') || err.message.includes('không hợp lệ')) {
            logout(true);
        }
        return false;
    }
}

function isUserVipActive(userObj) {
    if (!userObj) return false;
    if (userObj.role === 'admin') return true;
    return Number(userObj.vipExpiry || 0) > Date.now();
}

function formatVipRemaining(userObj) {
    if (!userObj) return "Chưa Kích Hoạt";
    if (userObj.role === 'admin') return "VIP Admin Vĩnh Viễn";
    const diff = Number(userObj.vipExpiry || 0) - Date.now();
    if (diff <= 0) return "Chưa Kích Hoạt (Hết Hạn)";
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    if (days > 0) return `${userObj.vipPackage || 'VIP'} (Còn ${days} ngày ${hours} giờ)`;
    return `${userObj.vipPackage || 'VIP'} (Còn ${hours} giờ ${mins} phút)`;
}

function updateHeaderAndSidebarUI() {
    const guestBox = document.getElementById('guest-header-actions');
    const loggedBox = document.getElementById('logged-header-actions');
    const sbLoginLink = document.getElementById('sidebar-login-link');
    const sbLogoutLink = document.getElementById('sidebar-logout-link');

    if (!currentUser) {
        guestBox.classList.remove('hidden');
        loggedBox.classList.add('hidden');
        sbLoginLink.classList.remove('hidden');
        sbLogoutLink.classList.add('hidden');
        document.getElementById('sidebar-username').innerText = "Khách Giáng Sinh";
        document.getElementById('sidebar-role').innerText = "Chưa đăng nhập";
        document.getElementById('sidebar-vip-status').innerText = "VIP: Chưa Kích Hoạt";
        document.getElementById('sidebar-vip-status').style.color = "#94a3b8";
        document.getElementById('admin-panel-btn').classList.add('hidden');
        return;
    }

    guestBox.classList.add('hidden');
    loggedBox.classList.remove('hidden');
    sbLoginLink.classList.add('hidden');
    sbLogoutLink.classList.remove('hidden');

    document.getElementById('sidebar-username').innerText = currentUser.username;
    document.getElementById('sidebar-role').innerText = currentUser.role === 'admin' ? '👑 Quản Trị Viên' : '👤 Thành Viên';
    document.getElementById('header-balance').innerText = Number(currentUser.balance || 0).toLocaleString('vi-VN') + 'đ';

    const vipActive = isUserVipActive(currentUser);
    const sbVip = document.getElementById('sidebar-vip-status');
    sbVip.innerText = vipActive ? "👑 " + formatVipRemaining(currentUser) : "VIP: Chưa Kích Hoạt";
    sbVip.style.color = vipActive ? "#fbbf24" : "#94a3b8";

    if (currentUser.role === 'admin') {
        document.getElementById('admin-panel-btn').classList.remove('hidden');
    } else {
        document.getElementById('admin-panel-btn').classList.add('hidden');
    }
}

function applyLoggedInState() {
    updateHeaderAndSidebarUI();
    renderTopNap();
    renderGameMaintenanceBadges();
    renderShopNotice();

    if (stateSyncInterval) clearInterval(stateSyncInterval);
    stateSyncInterval = setInterval(() => {
        syncStateFromServer(true);
    }, 10000);
}

function logout(forced = false) {
    if (stateSyncInterval) clearInterval(stateSyncInterval);
    closePredictionModal();
    clearStore(S_TOK_KEY);
    clearStore(S_USR_KEY);
    sessionToken = '';
    savedUsername = '';
    currentUser = null;
    if (forced) {
        alert("Phiên đăng nhập đã kết thúc hoặc tài khoản bị khóa!");
    }
    location.reload();
}

let lastRenderedNoticeMsg = '';

function renderShopNotice() {
    const modal = document.getElementById('notice-modal');
    const textEl = document.getElementById('notice-text');
    if (!modal || !textEl) return;

    const noticeMsg = String((shopConfig && shopConfig.notice) || '').trim();
    textEl.textContent = noticeMsg;

    if (!noticeMsg) {
        modal.classList.add('hidden');
        lastRenderedNoticeMsg = '';
        return;
    }

    const dismissedKey = readStore('zeuss_dismissed_notice_v1') || '';
    if (noticeMsg !== lastRenderedNoticeMsg || dismissedKey !== noticeMsg) {
        lastRenderedNoticeMsg = noticeMsg;
        modal.classList.remove('hidden');
    }
}

function closeNotice() {
    const currentNotice = String((shopConfig && shopConfig.notice) || '').trim();
    if (currentNotice) {
        writeStore('zeuss_dismissed_notice_v1', currentNotice);
    }
    const modal = document.getElementById('notice-modal');
    if (modal) modal.classList.add('hidden');
    tryPlayMusicAuto();
}

function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('active');
    document.getElementById('sidebar-overlay').classList.toggle('active');
}

function goHome(e) {
    if (e) e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openModal(id) {
    document.getElementById(id).classList.add('active');
}

function closeModal(id) {
    document.getElementById(id).classList.remove('active');
}

function renderGameMaintenanceBadges() {
    const bvBadge = document.getElementById('betvip-status-badge');
    const lcBadge = document.getElementById('lc79-status-badge');

    if (shopConfig.maint_betvip) {
        bvBadge.className = 'game-status-badge badge-maint';
        bvBadge.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> Đang bảo trì';
    } else {
        bvBadge.className = 'game-status-badge badge-online';
        bvBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Đang hoạt động';
    }

    if (shopConfig.maint_lc79) {
        lcBadge.className = 'game-status-badge badge-maint';
        lcBadge.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> Đang bảo trì';
    } else {
        lcBadge.className = 'game-status-badge badge-online';
        lcBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Đang hoạt động';
    }
}

function renderTopNap() {
    const list = document.getElementById('top-nap-list');
    if (!list) return;
    list.innerHTML = '';
    const sorted = [...(shopConfig.top_nap || [])].sort((a, b) => b.amount - a.amount);
    sorted.forEach((item, index) => {
        const safeName = escapeHtml(item.name);
        list.innerHTML += `
            <div class="top-item">
                <div class="user-info">
                    <div class="avatar">#${index + 1}</div>
                    <span>${safeName}</span>
                </div>
                <div class="amount">${Number(item.amount || 0).toLocaleString('vi-VN')}đ</div>
            </div>
        `;
    });
}

function openBuyVipModal() {
    document.getElementById('purchased-key-box').classList.add('hidden');
    openModal('buy-vip-modal');
}

async function buyVipPackage(pkgName, price, hours) {
    if (!requireLoggedIn()) return;

    if (Number(currentUser.balance || 0) < price) {
        alert(`Số dư không đủ (${Number(currentUser.balance || 0).toLocaleString('vi-VN')}đ). Vui lòng nạp thêm tiền để mua ${pkgName}!`);
        closeModal('buy-vip-modal');
        openDeposit();
        return;
    }

    if (!confirm(`Xác nhận mua ${pkgName} với giá ${price.toLocaleString('vi-VN')}đ?`)) return;

    try {
        const resp = await apiRequest('/api/user/buy-vip', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                username: currentUser.username,
                sessionToken,
                pkgName,
                price,
                hours
            }
        });
        currentUser = resp.user;
        updateHeaderAndSidebarUI();
        document.getElementById('purchased-key-value').value = resp.key;
        document.getElementById('purchased-key-box').classList.remove('hidden');
    } catch (err) {
        alert(err.message);
    }
}

function openEnterKeyModal(prefill = '') {
    document.getElementById('vip-key-input').value = prefill || '';
    openModal('enter-key-modal');
}

async function activateVipKey() {
    if (!requireLoggedIn()) return;

    const keyCode = document.getElementById('vip-key-input').value.trim().toUpperCase();
    if (!keyCode) return alert("Vui lòng nhập mã Key VIP!");

    const btn = document.getElementById('btn-activate-key');
    btn.disabled = true;
    try {
        const resp = await apiRequest('/api/user/activate-key', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                username: currentUser.username,
                sessionToken,
                keyCode
            }
        });
        currentUser = resp.user;
        updateHeaderAndSidebarUI();
        closeModal('enter-key-modal');
        alert(`Kích hoạt thành công gói ${resp.keyInfo.pkgName}!\nThời hạn mới: ${formatVipRemaining(currentUser)}`);
    } catch (err) {
        alert(err.message);
    } finally {
        btn.disabled = false;
    }
}

async function openPrediction(game) {
    if (!requireLoggedIn()) return;

    await syncStateFromServer(true);

    if (game === 'betvip' && shopConfig.maint_betvip) {
        return alert("Hệ thống BET VIP hiện đang bảo trì bởi Admin! Vui lòng quay lại sau.");
    }
    if (game === 'lc79' && shopConfig.maint_lc79) {
        return alert("Hệ thống LC79 hiện đang bảo trì bởi Admin! Vui lòng quay lại sau.");
    }

    if (!isUserVipActive(currentUser)) {
        alert("Bạn cần kích hoạt Key VIP để mở khóa tính năng Xem Dự Đoán!\nVui lòng mua Key VIP hoặc nhập Key đã có.");
        openBuyVipModal();
        return;
    }

    currentPredGame = game;
    currentPredMode = 'tx';
    document.getElementById('pred-modal-title').innerHTML =
        `<i class="fa-solid fa-robot"></i> DỰ ĐOÁN AI — ${game === 'betvip' ? 'BET VIP' : 'LC79'}`;

    document.getElementById('tab-btn-tx').classList.add('active');
    document.getElementById('tab-btn-md5').classList.remove('active');

    openModal('prediction-modal');
    fetchPredictionFromApi();

    if (predPollInterval) clearInterval(predPollInterval);
    predPollInterval = setInterval(fetchPredictionFromApi, 5000);
}

function closePredictionModal() {
    if (predPollInterval) {
        clearInterval(predPollInterval);
        predPollInterval = null;
    }
    closeModal('prediction-modal');
}

function switchGameTable(mode) {
    currentPredMode = mode;
    document.getElementById('tab-btn-tx').classList.toggle('active', mode === 'tx');
    document.getElementById('tab-btn-md5').classList.toggle('active', mode === 'md5');
    fetchPredictionFromApi();
}

function refreshPredictionManual() {
    fetchPredictionFromApi();
}

function extractPredictionFields(payload) {
    const obj = (payload && typeof payload === 'object') ? (payload.data || payload.result || payload) : {};
    const session = obj.phien_du_doan ?? obj.phien ?? obj.session ?? obj.id ?? obj.round ?? obj.ma_phien ?? obj.next_session ?? "---";
    const rawPred = String(
        obj.du_doan ?? obj.dudoan ?? obj.prediction ?? obj.ket_qua ?? obj.ketqua ?? obj.kq ?? obj.result ?? obj.chon ?? obj.cua ?? ""
    ).trim();
    const rawConf = obj.do_tin_cay ?? obj.tin_cay ?? obj.confidence ?? obj.ty_le ?? obj.tile ?? obj.percent ?? obj.chinh_xac ?? "";

    let confText = "--%";
    if (rawConf !== "" && rawConf !== null && rawConf !== undefined) {
        const strConf = String(rawConf).trim();
        confText = strConf.includes('%') ? strConf : strConf + '%';
    }
    return { session, rawPred, confText };
}

async function fetchPredictionFromApi() {
    if (isFetchingPred) return;
    isFetchingPred = true;

    const statusEl = document.getElementById('api-conn-status');
    const predBox = document.getElementById('api-pred-box');
    const sessionEl = document.getElementById('api-session-id');
    const confEl = document.getElementById('api-confidence');

    statusEl.style.color = '#fbbf24';
    statusEl.innerText = '● Đang quét dữ liệu...';

    try {
        const activeUser = (currentUser && currentUser.username) ? currentUser.username : savedUsername;
        const resp = await apiRequest(
            `/api/predict?game=${encodeURIComponent(currentPredGame)}&mode=${encodeURIComponent(currentPredMode)}&username=${encodeURIComponent(activeUser || '')}&sessionToken=${encodeURIComponent(sessionToken || '')}&_t=${Date.now()}`,
            { decryptSalt: `PRED:${sessionToken}` }
        );

        const parsed = extractPredictionFields(resp.data || resp);

        sessionEl.innerText = '#' + String(parsed.session).replace(/^#/, '');
        confEl.innerText = parsed.confText;

        const upperPred = parsed.rawPred.toUpperCase();
        if (upperPred.includes('TÀI') || upperPred === 'TAI' || upperPred === 'T') {
            predBox.className = 'pred-result-box tai';
            predBox.innerHTML = `<i class="fa-solid fa-arrow-up"></i> TÀI`;
        } else if (upperPred.includes('XỈU') || upperPred === 'XIU' || upperPred === 'X') {
            predBox.className = 'pred-result-box xiu';
            predBox.innerHTML = `<i class="fa-solid fa-arrow-down"></i> XỈU`;
        } else if (parsed.rawPred) {
            predBox.className = 'pred-result-box';
            predBox.innerHTML = `<span>${escapeHtml(parsed.rawPred)}</span>`;
        } else {
            predBox.className = 'pred-result-box';
            predBox.innerHTML = `<span style="font-size:18px;color:#94a3b8;">Đang cập nhật...</span>`;
        }

        statusEl.style.color = '#34d399';
        statusEl.innerText = '● Kết nối ổn định (AES-GCM)';
    } catch (err) {
        statusEl.style.color = '#f87171';
        statusEl.innerText = '● Lỗi kết nối';
        predBox.className = 'pred-result-box';
        predBox.innerHTML = `<span style="font-size:14px;color:#fca5a5;">${escapeHtml(err.message || 'Không thể lấy dữ liệu')}</span>`;
    } finally {
        isFetchingPred = false;
    }
}

function openProfile() {
    if (!requireLoggedIn()) return;

    document.getElementById('pf-user').innerText = currentUser.username;
    document.getElementById('pf-role').innerText = currentUser.role === 'admin' ? '👑 Quản Trị Viên' : '👤 Thành Viên';
    document.getElementById('pf-balance').innerText = Number(currentUser.balance || 0).toLocaleString('vi-VN') + 'đ';
    document.getElementById('pf-vip-status').innerText = formatVipRemaining(currentUser);
    document.getElementById('pf-device').innerText = userClientInfo.device;
    document.getElementById('pf-ip').innerText = userClientInfo.ip;
    document.getElementById('pf-device-id').innerText = userClientInfo.deviceId;

    document.getElementById('old-pass').value = '';
    document.getElementById('new-pass').value = '';
    document.getElementById('confirm-new-pass').value = '';
    openModal('profile-modal');
}

async function confirmChangePass() {
    if (!requireLoggedIn()) return;

    const oldP = document.getElementById('old-pass').value;
    const newP = document.getElementById('new-pass').value;
    const confP = document.getElementById('confirm-new-pass').value;

    if (!oldP || !newP || !confP) return alert("Vui lòng nhập đầy đủ 3 ô mật khẩu!");
    if (newP !== confP) return alert("Mật khẩu nhập lại không trùng khớp!");

    const btn = document.getElementById('btn-change-pass');
    btn.disabled = true;
    try {
        const resp = await apiRequest('/api/user/change-password', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                username: currentUser.username,
                sessionToken,
                oldPassword: oldP,
                newPassword: newP,
                ip: userClientInfo.ip,
                device: userClientInfo.device
            }
        });
        currentUser = resp.user;
        alert("Đổi mật khẩu thành công trên máy chủ!");
        closeModal('profile-modal');
    } catch (err) {
        alert(err.message);
    } finally {
        btn.disabled = false;
    }
}

function buildVietQRPayload(bankBin, accountNo, amount, addInfo) {
    function f(id, val) {
        const len = String(val.length).padStart(2, '0');
        return id + len + val;
    }
    function crc16(str) {
        let crc = 0xFFFF;
        for (let i = 0; i < str.length; i++) {
            crc ^= str.charCodeAt(i) << 8;
            for (let j = 0; j < 8; j++) {
                crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
            }
        }
        return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
    }

    const guid = f("00", "A000000727");
    const service = f("01", f("00", bankBin) + f("01", accountNo));
    const qrType = f("02", "QRIBFTTA");
    const merchantInfo = f("38", guid + service + qrType);

    const amountStr = String(Math.floor(amount));
    const addData = addInfo ? f("62", f("08", addInfo)) : "";

    const raw =
        f("00", "01") +
        f("01", "12") +
        merchantInfo +
        f("53", "704") +
        f("54", amountStr) +
        f("58", "VN") +
        addData +
        "6304";

    return raw + crc16(raw);
}

function openDeposit() {
    if (!requireLoggedIn()) return;

    applyPaymentAndSupportUI();
    document.getElementById('qr-result').style.display = 'none';
    openModal('deposit-modal');
}

function generateQR() {
    if (!requireLoggedIn()) return;

    const amount = parseInt(document.getElementById('deposit-amount').value);
    if (!amount || amount < 10000) return alert("Số tiền nạp tối thiểu là 10,000đ!");
    if (!shopMeta.bankAccount) return alert("Chưa tải được cấu hình tài khoản ngân hàng từ máy chủ!");

    const content = `NAP ${currentUser.username.toUpperCase()}`;
    const qrString = buildVietQRPayload(shopMeta.bankBin, shopMeta.bankAccount, amount, content);

    const qrContainer = document.getElementById('qrcode-canvas');
    qrContainer.innerHTML = "";
    new QRCode(qrContainer, {
        text: qrString,
        width: 220,
        height: 220,
        colorDark: "#000000",
        colorLight: "#ffffff",
        correctLevel: QRCode.CorrectLevel.M
    });

    applyPaymentAndSupportUI();
    document.getElementById('qr-amount-text').innerText = amount.toLocaleString('vi-VN') + 'đ';
    document.getElementById('qr-content-text').innerText = content;
    document.getElementById('copy-content-btn').onclick = () => copyText(content);
    document.getElementById('qr-result').style.display = 'block';

    apiRequest('/api/user/log', {
        method: 'POST',
        decryptSalt: `SES:${sessionToken}`,
        body: {
            username: currentUser.username,
            sessionToken,
            action: 'Tạo QR Nạp tiền',
            detail: `Số tiền: ${amount.toLocaleString('vi-VN')}đ | Nội dung: ${content}`
        }
    }).catch(() => {});
}

function copyText(txt) {
    navigator.clipboard.writeText(txt).then(() => {
        alert("Đã sao chép thông tin!");
    }).catch(() => {
        prompt("Sao chép thủ công:", txt);
    });
}

function showBillNotice() {
    const handle = (shopMeta && shopMeta.supportHandle) ? shopMeta.supportHandle : 'cskhzeuss9';
    alert(`Vui lòng chụp bill chuyển khoản thành công gửi cho admin @${handle} để cộng tiền nhé!`);
    window.open(`https://t.me/${encodeURIComponent(handle)}`, "_blank");
}

function openGiftcode() {
    if (!requireLoggedIn()) return;

    document.getElementById('giftcode-input').value = '';
    openModal('giftcode-modal');
}

async function redeemGiftcode() {
    if (!requireLoggedIn()) return;

    const code = document.getElementById('giftcode-input').value.trim().toUpperCase();
    if (!code) return alert("Vui lòng nhập mã Giftcode!");

    const btn = document.getElementById('btn-redeem-gift');
    btn.disabled = true;
    try {
        const resp = await apiRequest('/api/user/redeem-giftcode', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                username: currentUser.username,
                sessionToken,
                code
            }
        });
        currentUser = resp.user;
        updateHeaderAndSidebarUI();
        alert(`Chúc mừng! Bạn đã nhận được +${Number(resp.amount).toLocaleString('vi-VN')}đ từ mã ${code}!`);
        closeModal('giftcode-modal');
    } catch (err) {
        alert(err.message);
    } finally {
        btn.disabled = false;
    }
}

async function openHistory() {
    if (!requireLoggedIn()) return;

    await syncStateFromServer(true);
    const listEl = document.getElementById('history-list');
    const txs = currentUser.transactions || [];
    if (txs.length === 0) {
        listEl.innerHTML = `<p style="color:var(--gray); padding:30px 0;">Chưa có giao dịch nào được ghi nhận.</p>`;
    } else {
        listEl.innerHTML = [...txs].reverse().map(t => {
            const isIn = t.direction === 'IN';
            const sign = Number(t.amount || 0) > 0 ? (isIn ? '+' : '-') : '';
            const amtTxt = Number(t.amount || 0) > 0 ? `${sign}${Number(t.amount).toLocaleString('vi-VN')}đ` : 'Kích hoạt';
            return `
                <div class="tx-item">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                        <span class="tx-badge ${isIn ? 'tx-in' : 'tx-out'}">${isIn ? 'CỘNG / KÍCH HOẠT' : 'THANH TOÁN'}</span>
                        <span style="font-size:11px; color:var(--gray);">${escapeHtml(t.date)}</span>
                    </div>
                    <div style="font-weight:800; font-size:14px; color:#fff; margin-bottom:4px;">
                        ${escapeHtml(t.title)} — <span style="color:${isIn ? 'var(--success)' : 'var(--danger)'}">${amtTxt}</span>
                    </div>
                    <div style="font-size:12px; color:var(--gray); white-space:pre-line;">${escapeHtml(t.detail)}</div>
                </div>
            `;
        }).join('');
    }
    openModal('history-modal');
}

function renderServerOverviewUI() {
    const st = adminCache.stats;
    if (st) {
        document.getElementById('srv-time').innerText = st.serverTime || '--';
        document.getElementById('st-total-users').innerText = st.totalUsers + ' tài khoản';
        document.getElementById('st-active-vip').innerText = st.totalActiveVip + ' VIP đang hoạt động';
        document.getElementById('st-total-balance').innerText = Number(st.totalBalance || 0).toLocaleString('vi-VN') + 'đ';
        document.getElementById('st-money-flow').innerText =
            Number(st.totalDeposited || 0).toLocaleString('vi-VN') + 'đ / ' +
            Number(st.totalSpentVip || 0).toLocaleString('vi-VN') + 'đ';
        document.getElementById('st-vip-keys').innerText =
            `${st.totalVipKeys} (${st.usedVipKeys} đã dùng / ${st.unusedVipKeys} chưa dùng)`;
        document.getElementById('st-giftcodes').innerText =
            `${st.totalGiftcodes} mã / ${st.giftRedeemCount} lượt nhận`;
        document.getElementById('st-locked-users').innerText = st.totalLocked + ' bị khóa';
        document.getElementById('st-logs-count').innerText =
            `${st.totalTransactions} GD / ${st.totalActivityLogs} Log`;
    }

    const snapshot = {
        config: shopConfig,
        vipKeys: adminCache.vipKeys,
        giftcodes: adminCache.giftcodes,
        users: adminCache.users
    };
    const jsonBox = document.getElementById('srv-raw-json');
    if (jsonBox) {
        jsonBox.value = JSON.stringify(snapshot, null, 2);
    }
}

async function refreshAdminServerOverview() {
    try {
        const resp = await apiRequest(
            `/api/admin/all?adminUsername=${encodeURIComponent(currentUser.username)}&sessionToken=${encodeURIComponent(sessionToken)}`,
            { decryptSalt: `SES:${sessionToken}` }
        );
        adminCache.users = resp.users || {};
        adminCache.vipKeys = resp.vipKeys || {};
        adminCache.giftcodes = resp.giftcodes || {};
        adminCache.stats = resp.stats || null;
        if (resp.config) shopConfig = resp.config;

        renderServerOverviewUI();
        renderAdminUserList();
        renderAdminGiftList();
        renderAdminVipKeyList();
    } catch (err) {
        alert("Lỗi tải dữ liệu tổng từ Server: " + err.message);
    }
}

async function pushAllDataToServer() {
    if (!confirm("Xác nhận đẩy toàn bộ dữ liệu tổng từ Admin Panel lên máy chủ KV Server?")) return;
    const btn = document.getElementById('btn-push-all-server');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang đồng bộ...';

    try {
        const lines = document.getElementById('admin-top-nap').value.split('\n');
        const newTopNap = [];
        lines.forEach(line => {
            const parts = line.split('-');
            if (parts.length >= 2) {
                const name = parts[0].trim();
                const amount = parseInt(parts[1].replace(/[^0-9]/g, ''));
                if (name && !isNaN(amount)) newTopNap.push({ name, amount });
            }
        });

        const updatedConfig = {
            maint_betvip: document.getElementById('admin-maint-betvip').value === 'true',
            maint_lc79: document.getElementById('admin-maint-lc79').value === 'true',
            notice: document.getElementById('admin-notice').value,
            top_nap: newTopNap.length > 0 ? newTopNap : shopConfig.top_nap
        };

        const resp = await apiRequest('/api/admin/sync-all', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                adminUsername: currentUser.username,
                sessionToken,
                config: updatedConfig,
                vipKeys: adminCache.vipKeys,
                giftcodes: adminCache.giftcodes,
                users: adminCache.users
            }
        });

        shopConfig = resp.config;
        adminCache.users = resp.users || {};
        adminCache.vipKeys = resp.vipKeys || {};
        adminCache.giftcodes = resp.giftcodes || {};
        adminCache.stats = resp.stats || null;

        renderTopNap();
        renderGameMaintenanceBadges();
        renderShopNotice();
        renderServerOverviewUI();
        alert("Đã đẩy toàn bộ dữ liệu tổng lên máy chủ KV Server thành công!");
    } catch (err) {
        alert("Lỗi đồng bộ lên Server: " + err.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> Đẩy Toàn Bộ Lên Server';
    }
}

function copyServerSnapshotJson() {
    const val = document.getElementById('srv-raw-json').value;
    copyText(val);
}

async function openAdmin() {
    if (!currentUser || currentUser.role !== 'admin') return;

    document.getElementById('admin-maint-betvip').value = String(!!shopConfig.maint_betvip);
    document.getElementById('admin-maint-lc79').value = String(!!shopConfig.maint_lc79);
    document.getElementById('admin-notice').value = shopConfig.notice;
    document.getElementById('admin-top-nap').value = (shopConfig.top_nap || []).map(x => `${x.name} - ${x.amount}`).join('\n');
    document.getElementById('adm-executor-name').value = currentUser.username;

    document.getElementById('admin-modal').classList.add('active');
    await refreshAdminServerOverview();
}

function closeAdmin() {
    document.getElementById('admin-modal').classList.remove('active');
}

function switchAdminTab(tabId, btnEl) {
    document.querySelectorAll('.admin-tab-content').forEach(el => el.classList.add('hidden'));
    document.querySelectorAll('.admin-tab-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById(tabId).classList.remove('hidden');
    btnEl.classList.add('active');
}

async function saveAdmin() {
    const lines = document.getElementById('admin-top-nap').value.split('\n');
    const newTopNap = [];
    lines.forEach(line => {
        const parts = line.split('-');
        if (parts.length >= 2) {
            const name = parts[0].trim();
            const amount = parseInt(parts[1].replace(/[^0-9]/g, ''));
            if (name && !isNaN(amount)) newTopNap.push({ name, amount });
        }
    });

    const newConfig = {
        maint_betvip: document.getElementById('admin-maint-betvip').value === 'true',
        maint_lc79: document.getElementById('admin-maint-lc79').value === 'true',
        notice: document.getElementById('admin-notice').value,
        top_nap: newTopNap.length > 0 ? newTopNap : shopConfig.top_nap
    };

    try {
        const resp = await apiRequest('/api/admin/config', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                adminUsername: currentUser.username,
                sessionToken,
                config: newConfig
            }
        });
        shopConfig = resp.config;
        if (resp.stats) adminCache.stats = resp.stats;
        renderTopNap();
        renderGameMaintenanceBadges();
        renderShopNotice();
        renderServerOverviewUI();
        alert("Đã lưu cấu hình lên máy chủ!");
    } catch (err) {
        alert(err.message);
    }
}

async function adminCreateCustomKey() {
    const customKey = document.getElementById('adm-custom-key').value.trim().toUpperCase();
    const pkgName = document.getElementById('adm-key-pkg-name').value.trim() || "Key VIP Admin Cấp";
    const durVal = parseInt(document.getElementById('adm-key-duration-val').value) || 24;
    const durUnit = document.getElementById('adm-key-duration-unit').value;

    try {
        const resp = await apiRequest('/api/admin/key', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                adminUsername: currentUser.username,
                sessionToken,
                customKey,
                pkgName,
                durVal,
                durUnit
            }
        });
        adminCache.vipKeys[resp.key] = resp.keyInfo;
        if (resp.stats) adminCache.stats = resp.stats;
        document.getElementById('adm-custom-key').value = '';
        renderAdminVipKeyList();
        renderServerOverviewUI();
        copyText(resp.key);
    } catch (err) {
        alert(err.message);
    }
}

function renderAdminVipKeyList() {
    const container = document.getElementById('admin-vipkey-list');
    const entries = Object.entries(adminCache.vipKeys || {}).reverse();
    if (entries.length === 0) {
        container.innerHTML = `<p style="color:var(--gray); font-size:13px;">Chưa có Key VIP nào được tạo.</p>`;
        return;
    }
    container.innerHTML = entries.map(([k, v]) => `
        <div class="user-row-item">
            <div>
                <b style="color:var(--gold);">${escapeHtml(k)}</b> (${escapeHtml(v.pkgName)} - ${v.hours} giờ)<br>
                <span style="font-size:11px; color:${v.used ? 'var(--danger)' : 'var(--success)'};">
                    ${v.used ? 'Đã dùng bởi: ' + escapeHtml(v.usedBy) : 'Chưa sử dụng'}
                </span>
            </div>
            <button class="btn btn-primary" style="padding:5px 10px; font-size:11px;" onclick="copyText('${escapeHtml(k)}')">Copy</button>
        </div>
    `).join('');
}

async function adminAdjustBalance(mode) {
    const targetName = document.getElementById('adm-target-user').value.trim();
    const executor = document.getElementById('adm-executor-name').value.trim() || currentUser.username;
    const amount = parseInt(document.getElementById('adm-amount').value);
    const reason = document.getElementById('adm-reason').value.trim() || (mode === 'add' ? 'Admin cộng tiền' : 'Admin trừ tiền');

    if (!targetName || !amount || amount <= 0) return alert("Vui lòng nhập đúng tên tài khoản và số tiền!");

    try {
        const resp = await apiRequest('/api/admin/balance', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                adminUsername: currentUser.username,
                sessionToken,
                targetUsername: targetName,
                executorName: executor,
                amount,
                mode,
                reason
            }
        });
        adminCache.users[resp.targetUsername] = resp.targetUser;
        if (resp.stats) adminCache.stats = resp.stats;
        if (resp.targetUsername.toLowerCase() === currentUser.username.toLowerCase()) {
            currentUser = resp.targetUser;
            updateHeaderAndSidebarUI();
        }
        renderAdminUserList();
        renderServerOverviewUI();
        alert(`Đã ${mode === 'add' ? 'cộng' : 'trừ'} ${amount.toLocaleString('vi-VN')}đ cho tài khoản ${resp.targetUsername} trên Server!`);
    } catch (err) {
        alert(err.message);
    }
}

async function adminToggleLock(shouldLock) {
    const targetName = document.getElementById('adm-lock-user').value.trim();
    const reason = document.getElementById('adm-lock-reason').value.trim() || "Vi phạm quy định hệ thống";
    if (!targetName) return alert("Vui lòng nhập tên tài khoản!");

    try {
        const resp = await apiRequest('/api/admin/lock', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                adminUsername: currentUser.username,
                sessionToken,
                targetUsername: targetName,
                locked: shouldLock,
                reason
            }
        });
        adminCache.users[resp.targetUsername] = resp.targetUser;
        if (resp.stats) adminCache.stats = resp.stats;
        renderAdminUserList();
        renderServerOverviewUI();
        alert(shouldLock ? `Đã KHÓA tài khoản ${resp.targetUsername} trên Server!` : `Đã MỞ KHÓA tài khoản ${resp.targetUsername}!`);
    } catch (err) {
        alert(err.message);
    }
}

function renderAdminUserList() {
    const container = document.getElementById('admin-user-list');
    const datalist = document.getElementById('adm-user-datalist');
    const entries = Object.entries(adminCache.users || {});
    datalist.innerHTML = entries.map(([k]) => `<option value="${escapeHtml(k)}">`).join('');

    container.innerHTML = entries.map(([k, u]) => `
        <div class="user-row-item">
            <div>
                <b>${escapeHtml(k)}</b> (${escapeHtml(u.role)}) — Số dư: <b style="color:var(--success);">${Number(u.balance || 0).toLocaleString('vi-VN')}đ</b><br>
                <span style="font-size:11px; color:${u.locked ? 'var(--danger)' : 'var(--success)'};">
                    ${u.locked ? '🔒 ĐÃ KHÓA (' + escapeHtml(u.lockReason || '') + ')' : '🟢 Đang hoạt động'}
                </span>
            </div>
            <div style="display:flex; gap:6px;">
                <button class="btn btn-primary" style="padding:5px 10px; font-size:11px;" onclick="document.getElementById('adm-lock-user').value='${escapeHtml(k)}'; document.getElementById('adm-target-user').value='${escapeHtml(k)}'">Chọn</button>
            </div>
        </div>
    `).join('');
}

async function adminCreateGiftcode() {
    const code = document.getElementById('adm-new-code').value.trim().toUpperCase();
    const val = parseInt(document.getElementById('adm-code-value').value);
    if (!code || !val || val <= 0) return alert("Vui lòng nhập mã Giftcode và số tiền thưởng hợp lệ!");

    try {
        const resp = await apiRequest('/api/admin/giftcode', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                adminUsername: currentUser.username,
                sessionToken,
                code,
                amount: val
            }
        });
        adminCache.giftcodes[code] = resp.gift;
        if (resp.stats) adminCache.stats = resp.stats;
        document.getElementById('adm-new-code').value = '';
        document.getElementById('adm-code-value').value = '';
        renderAdminGiftList();
        renderServerOverviewUI();
        alert(`Đã tạo mã Giftcode ${code} trị giá ${val.toLocaleString('vi-VN')}đ lên máy chủ!`);
    } catch (err) {
        alert(err.message);
    }
}

async function adminDeleteGiftcode(code) {
    if (!confirm(`Xóa mã Giftcode ${code} khỏi máy chủ?`)) return;
    try {
        const resp = await apiRequest('/api/admin/giftcode/delete', {
            method: 'POST',
            decryptSalt: `SES:${sessionToken}`,
            body: {
                adminUsername: currentUser.username,
                sessionToken,
                code
            }
        });
        delete adminCache.giftcodes[code];
        if (resp.stats) adminCache.stats = resp.stats;
        renderAdminGiftList();
        renderServerOverviewUI();
    } catch (err) {
        alert(err.message);
    }
}

function renderAdminGiftList() {
    const container = document.getElementById('admin-gift-list');
    const entries = Object.entries(adminCache.giftcodes || {});
    if (entries.length === 0) {
        container.innerHTML = `<p style="color:var(--gray); font-size:13px;">Chưa có mã Giftcode nào trên Server.</p>`;
        return;
    }
    container.innerHTML = entries.map(([code, g]) => `
        <div class="user-row-item">
            <div>
                <b style="color:var(--gold);">${escapeHtml(code)}</b> — Thưởng: <b style="color:var(--success);">${Number(g.amount).toLocaleString('vi-VN')}đ</b><br>
                <span style="font-size:11px; color:var(--gray);">Đã dùng: ${(g.usedBy || []).length} lượt</span>
            </div>
            <button class="btn btn-danger" style="padding:5px 10px; font-size:11px;" onclick="adminDeleteGiftcode('${escapeHtml(code)}')">Xóa</button>
        </div>
    `).join('');
}

function adminLookupUserHistory() {
    const targetName = document.getElementById('adm-lookup-user').value.trim();
    const resBox = document.getElementById('adm-lookup-result');
    let u = adminCache.users[targetName];
    if (!u) {
        const foundKey = Object.keys(adminCache.users).find(k => k.toLowerCase() === targetName.toLowerCase());
        if (foundKey) u = adminCache.users[foundKey];
    }
    if (!u) {
        resBox.innerHTML = `<p style="color:var(--danger);">Không tìm thấy người dùng này trên máy chủ!</p>`;
        return;
    }

    const logsHtml = (u.activityLogs || []).slice().reverse().map(l => `
        <div style="padding:7px 10px; border-bottom:1px solid rgba(255,255,255,0.06); font-size:12px; text-align:left;">
            <span style="color:var(--gold);">[${escapeHtml(l.time)}]</span> <b>${escapeHtml(l.action)}</b> — <span style="color:var(--gray);">${escapeHtml(l.detail)}</span>
        </div>
    `).join('') || `<p style="color:var(--gray); font-size:12px;">Chưa có lịch sử hoạt động.</p>`;

    const txHtml = (u.transactions || []).slice().reverse().map(t => `
        <div style="padding:7px 10px; border-bottom:1px solid rgba(255,255,255,0.06); font-size:12px; text-align:left;">
            <span style="color:var(--warning);">[${escapeHtml(t.date)}]</span> <b>${escapeHtml(t.title)}</b> (${Number(t.amount).toLocaleString('vi-VN')}đ) — <span style="color:var(--gray);">${escapeHtml(t.detail)}</span>
        </div>
    `).join('') || `<p style="color:var(--gray); font-size:12px;">Chưa có giao dịch tiền.</p>`;

    resBox.innerHTML = `
        <div style="background:#18223a; padding:14px; border-radius:12px; text-align:left; margin-bottom:12px;">
            <h4 style="color:#fde68a; margin-bottom:6px;">Thông tin: ${escapeHtml(u.username)}</h4>
            <p style="font-size:12.5px;">Số dư: <b style="color:var(--success);">${Number(u.balance || 0).toLocaleString('vi-VN')}đ</b> | Gói VIP: <b>${escapeHtml(formatVipRemaining(u))}</b> | SĐT: <b>${escapeHtml(u.phone || 'Chưa cập nhật')}</b> | Email: <b>${escapeHtml(u.email || 'Chưa cập nhật')}</b></p>
        </div>
        <h4 style="font-size:13px; color:#fde68a; text-align:left; margin-bottom:6px;">Nhật ký đăng nhập & đổi mật khẩu:</h4>
        <div style="background:#11192e; border:1px solid #334155; border-radius:10px; max-height:150px; overflow-y:auto; margin-bottom:12px;">${logsHtml}</div>
        <h4 style="font-size:13px; color:#fde68a; text-align:left; margin-bottom:6px;">Biến động số dư:</h4>
        <div style="background:#11192e; border:1px solid #334155; border-radius:10px; max-height:150px; overflow-y:auto;">${txHtml}</div>
    `;
}

(async function bootstrapApp() {
    initLightSnowEffect();
    await initClientTelemetry();
    updateHeaderAndSidebarUI();
    renderTopNap();
    renderGameMaintenanceBadges();

    if (savedUsername && sessionToken) {
        const ok = await syncStateFromServer(true);
        if (ok && currentUser) {
            applyLoggedInState();
            return;
        }
    }
    await fetchPublicConfig();
})();
