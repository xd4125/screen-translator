const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync, exec } = require('child_process');
const koffi = require('koffi');

// ── Win32 API ────────────────────────────────
const user32 = koffi.load('user32.dll');
const GetAsyncKeyState = user32.func('short __stdcall GetAsyncKeyState(int vKey)');
const keybd_event = user32.func('void __stdcall keybd_event(uint8_t bVk, uint8_t bScan, uint32_t dwFlags, uintptr_t dwExtraInfo)');

const VK_MENU = 0x12;    // Alt
const VK_CONTROL = 0x11;
const VK_C = 0x43;
const KEYEVENTF_KEYUP = 2;

const PORT = 8766;
const POLL_MS = 80;
const MAX_LEN = 5000;
const MIN_LEN = 2;

// ── DeepSeek API ─────────────────────────────
const API_KEY = process.env.DEEPSEEK_API_KEY || (() => {
  try { require('dotenv').config(); return process.env.DEEPSEEK_API_KEY; } catch { return ''; }
})();

if (!API_KEY) {
  console.error('错误: 请在 .env 文件中设置 DEEPSEEK_API_KEY');
  process.exit(1);
}

// ── 共享状态 (popup.html 通过 /api/translation 轮询) ──
let state = { status: 'idle', time: 0 };

let altDown = false;
let savedClip = '';
let busy = false;

// ── 系统交互 (全部走 Win32, 零 PowerShell 高频调用) ──

function isAltDown() {
  return (GetAsyncKeyState(VK_MENU) & 0x8000) !== 0;
}

const syncSleep = ms => { const end = Date.now() + ms; while (Date.now() < end) {} };

function sendCtrlC() {
  keybd_event(VK_CONTROL, 0, 0, 0);     syncSleep(5);
  keybd_event(VK_C, 0, 0, 0);            syncSleep(5);
  keybd_event(VK_C, 0, KEYEVENTF_KEYUP, 0); syncSleep(5);
  keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, 0);
}

function getClip() {
  try {
    return execSync(
      'powershell -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::GetText()"',
      { encoding: 'utf-8', timeout: 2000, windowsHide: true }
    ).trim();
  } catch { return ''; }
}

function getMousePos() {
  try {
    const r = execSync(
      'powershell -Command "Add-Type -AssemblyName System.Windows.Forms; Write-Host ([System.Windows.Forms.Cursor]::Position.X); Write-Host ([System.Windows.Forms.Cursor]::Position.Y)"',
      { encoding: 'utf-8', timeout: 1000, windowsHide: true }
    ).trim().split(/\r?\n/);
    return { x: parseInt(r[0]) || 0, y: parseInt(r[1]) || 0 };
  } catch { return { x: 0, y: 0 }; }
}

// ── 翻译 ─────────────────────────────────────

function translate(text) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      model: 'deepseek-chat',
      messages: [
        { role: 'system', content: '你是一个翻译助手。将用户输入的英文翻译成简体中文。只输出中文译文，不输出任何解释、注释或额外内容。' },
        { role: 'user', content: text },
      ],
      temperature: 0.1,
      max_tokens: 4096,
    });

    const req = https.request({
      hostname: 'api.deepseek.com',
      path: '/v1/chat/completions',
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${API_KEY}`,
        'Content-Type': 'application/json',
      },
      timeout: 15000,
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const result = json.choices?.[0]?.message?.content?.trim();
          if (result) { resolve(result); }
          else { reject(new Error(json.error?.message || '翻译返回为空')); }
        } catch { reject(new Error('翻译结果解析失败')); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('翻译超时')); });
    req.write(body);
    req.end();
  });
}

// ── 弹窗 ─────────────────────────────────────

function showPopup(text, duration = 10000, showClose = false) {
  const { x, y } = getMousePos();
  const b64 = Buffer.from(text, 'utf-8').toString('base64');
  const psPath = path.join(__dirname, 'show-popup.ps1');
  const closeFlag = showClose ? ' -ShowClose' : '';
  exec(
    `powershell -WindowStyle Hidden -ExecutionPolicy Bypass -File "${psPath}" -Text "${b64}" -X ${x} -Y ${y} -Duration ${duration}${closeFlag}`,
    { windowsHide: true, timeout: 15000 }
  );
}

// ── HTTP 服务器 ──────────────────────────────

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css' };

const server = http.createServer((req, res) => {
  if (req.url === '/api/translation') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(state));
  }

  let filePath = req.url === '/' ? '/popup.html' : req.url;
  filePath = path.join(__dirname, filePath);

  const ext = path.extname(filePath);
  const contentType = MIME[ext] || 'text/plain';

  try {
    const content = fs.readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end('Not Found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`  Web UI: http://127.0.0.1:${PORT}`);
  console.log();
});

// ── 主循环 (koffi 轮询, 零进程创建) ─────────

const sleep = ms => new Promise(r => setTimeout(r, ms));

setInterval(async () => {
  if (busy) return;

  const now = isAltDown();

  if (!altDown && now) {
    altDown = true;
    savedClip = getClip();
  } else if (altDown && !now) {
    altDown = false;
    busy = true;

    await sleep(50);
    sendCtrlC();
    await sleep(120);

    const text = getClip();
    if (!text || text === savedClip || text.length < MIN_LEN || text.length > MAX_LEN) {
      busy = false;
      return;
    }

    if (!/[a-zA-Z]/.test(text)) {
      busy = false;
      return;
    }

    const preview = text.length > 60 ? text.slice(0, 60) + '...' : text;
    console.log(`[译] ${preview}`);

    state = { status: 'translating', time: Date.now(), original: text };
    showPopup('翻译中...', 5000, false);

    try {
      const result = await translate(text);
      if (result) {
        const p = result.length > 60 ? result.slice(0, 60) + '...' : result;
        console.log(`  → ${p}`);
        state = { status: 'done', time: Date.now(), original: text, result };
        showPopup(result, 10000, true);
      }
    } catch (e) {
      console.error(`[失败] ${e.message}`);
      state = { status: 'error', time: Date.now(), original: text, error: e.message };
    }

    busy = false;
  }
}, POLL_MS);

console.log('╔══════════════════════════════════╗');
console.log('║       划 词 翻 译  EN → 中       ║');
console.log('╚══════════════════════════════════╝');
console.log();
console.log('  用法：按住 Alt → 鼠标选中英文 → 松开 Alt → 弹窗翻译 (5s 自动消失)');
console.log();
