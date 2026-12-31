/**
 * Scheme B + Req #014: Floating Read-Only AI Help Assistant + Screenshot Vision Q&A
 * + Model Label + Offline Glossary Drawer + Manager Q&A Review.
 * Strictly read-only: passes only lightweight identifiers (+ optional single compressed screenshot)
 * to backend POST /ads-auth/help/ask; backend fetches authoritative tenant/store-scoped DB numbers
 * and rules and never persists screenshot binaries/base64.
 * Safe DOM rendering (ZERO innerHTML on user/LLM content).
 */
import { HELP_GLOSSARY, closeHelpPopover } from './help-glossary.mjs?v=20261231-req020-tier';

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 MiB raw input cap
const TARGET_COMPRESSED_BYTES = 450 * 1024;  // 450 KiB decoded (safe under 512 KiB backend & 1m proxy)
const MAX_IMAGE_LONG_EDGE = 1440;
const DEFAULT_IMAGE_ONLY_LABEL = '请帮我解读这张截图里的内容';

const QUICK_PROMPTS_BY_TAB = {
  'knowledge-base': [
    '用当前商品的实盘数字，一步步算一下加码线和可承受 CPA',
    '可承受 CPA 封顶比例是什么意思？我当前设得合理吗？',
    '这个品在新品期不想盈利，毛利目标和开关怎么配最合适？',
    '这里的采购价同步的是哪个系统的数据？怎么校准？',
  ],
  'kb-thresholds': [
    '帮我体检一下当前全站阈值，有没有容易踩坑的设置？',
    '可承受 CPA 封顶比例设 10% 和 100% 差多少？拿本店主力款算一下',
    '新品期想保护正在起量的词，应该调哪几个阈值？',
    '执行器开关和单日写上限是干什么的？',
  ],
  'ops-cards': [
    '用大白话解读当前待处理操作卡：为什么出这些建议？',
    '为什么有些建议行标黄不能勾？',
    '预算「花太快」和「不够花」有什么区别？',
    '为什么一边降基础竞价、一边又加广告位百分比？',
  ],
  'negative-manager': [
    '持续出单不否、关联词放行和必否词根谁优先？',
    '混投防误伤二次确认是什么意思？怎么避免误杀？',
    '词流量三档否词门槛怎么用？',
  ],
  'proposal-workbench': [
    'AI 提案工作台里的「观察提醒 / 跑满假象」是什么意思？',
    '采纳后的建议多久执行？怎么一键回滚？',
  ],
  'keyword-promote': [
    '词根打词组（转正放量）是怎么挑词的？回滚会归档吗？',
  ],
  default: [
    '帮我用当前店铺的主推产品，解释一下加码线和可承受 CPA',
    '可承受 CPA 封顶比例怎么算？',
    '新品期不求盈利，工作台应该怎么配合使用？',
  ],
};

export function formatModelLabel(rawModel) {
  const raw = String(rawModel || '').trim();
  if (!raw) return '';
  const stripped = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
  const lower = stripped.toLowerCase();
  if (lower.startsWith('doubao-seed-2-0-lite')) return '豆包 2.0 Lite';
  if (lower.startsWith('doubao-seed-2-0-pro')) return '豆包 2.0 Pro';
  if (lower.startsWith('doubao-')) return stripped.replace(/^doubao-/i, '豆包 ');
  if (lower === 'gpt-6.3-astra') return 'GPT-6.3 Astra';
  if (lower === 'gpt-5.4-mini') return 'GPT-5.4 Mini';
  if (lower === 'gpt-5.4-nano') return 'GPT-5.4 Nano';
  if (lower === 'gpt-5.4') return 'GPT-5.4';
  if (lower === 'gpt-5-mini') return 'GPT-5 Mini';
  if (lower === 'gpt-5-nano') return 'GPT-5 Nano';
  if (lower === 'gpt-5') return 'GPT-5';
  if (lower === 'gpt-4.1-mini') return 'GPT-4.1 Mini';
  if (lower === 'gpt-4.1-nano') return 'GPT-4.1 Nano';
  if (lower === 'gpt-4.1') return 'GPT-4.1';
  if (lower === 'gpt-4o-mini') return 'GPT-4o Mini';
  if (lower === 'gpt-4o') return 'GPT-4o';
  if (/^gpt-/i.test(stripped)) {
    return stripped
      .replace(/^gpt-/i, 'GPT-')
      .replace(/-([a-z]+)/gi, (_, w) => ` ${w.charAt(0).toUpperCase()}${w.slice(1).toLowerCase()}`);
  }
  return stripped;
}

function formatHelpError(err) {
  const name = err?.name ?? '';
  const code = err?.code ?? err?.message ?? 'REQUEST_FAILED';
  const d = err?.details ?? null;
  if (name === 'TimeoutError' || name === 'AbortError' || code === 23 || code === 'TimeoutError' || code === 'HELP_AI_TIMEOUT') {
    return 'AI 助教响应超时（识图或模型响应较慢），请勿重复连点；可稍后查看右上角额度再重试。';
  }
  if (code === 'HELP_ASSISTANT_DISABLED') return 'AI 助教暂未开启（右侧「📖 名词速查」可继续离线免费使用）。';
  if (code === 'HELP_IMAGE_DISABLED') return '当前暂未开启截图提问功能，请先用文字提问。';
  if (code === 'HELP_IMAGE_INVALID_TYPE') return '仅支持 PNG、JPG、WebP 格式的截图（不支持 SVG 或其他文件）。';
  if (code === 'HELP_IMAGE_TOO_LARGE' || code === 'BODY_TOO_LARGE') return '截图压缩后仍超过大小限制，请裁剪只保留关键区域后再发。';
  if (code === 'HELP_IMAGE_INVALID') return '图片无法识别或已损坏，请重新截图粘贴。';
  if (code === 'HELP_IMAGE_DIMENSIONS_EXCEEDED') return '截图尺寸过大，请截取局部画面后再发。';
  if (code === 'HELP_IMAGE_USER_DAILY_LIMIT_REACHED') return `你今天的截图提问次数已用完（${d?.used ?? ''}/${d?.limit ?? 10} 次），明天自动重置；仍可继续用文字提问。`;
  if (code === 'HELP_IMAGE_STORE_DAILY_LIMIT_REACHED') return `本店今日截图提问总次数已达上限（${d?.limit ?? 50} 次），明天自动重置；仍可继续用文字提问。`;
  if (code === 'HELP_CONCURRENT_REQUEST') return '上一条提问还在思考中，请等它回复完再发下一条。';
  if (code === 'HELP_COOLDOWN_ACTIVE') return `提问太快啦，请等 ${err?.retryAfterSeconds || d?.retryAfterSeconds || 5} 秒后再发。`;
  if (code === 'HELP_USER_DAILY_LIMIT_REACHED') return `你今天的 AI 助教次数已用完（${d?.used ?? ''}/${d?.limit ?? 30} 次），明天自动重置；可先用「📖 名词速查」。`;
  if (code === 'HELP_STORE_DAILY_LIMIT_REACHED') return `本店今日 AI 助教总次数已达上限（${d?.limit ?? 200} 次），明天自动重置；可先用「📖 名词速查」。`;
  if (code === 'HELP_QUESTION_TOO_LONG') return `问题不能超过 ${d?.maxLength ?? 300} 字，请精简后再发。`;
  if (code === 'MANAGER_PERMISSION_REQUIRED') return '仅管理员可查看团队提问记录。';
  return `助教暂时没连上（${code}），请稍后重试（本次不扣额度）。`;
}

function fmtShortTime(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }).format(new Date(iso));
  } catch {
    return String(iso).slice(0, 16);
  }
}

function fmtKb(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 KB';
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function base64ByteLength(b64) {
  const len = b64.length;
  const pad = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
  return Math.floor((len * 3) / 4) - pad;
}

function loadImageElement(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(Object.assign(new Error('HELP_IMAGE_INVALID'), { code: 'HELP_IMAGE_INVALID' }));
    };
    img.src = url;
  });
}

function encodeCanvasDataUrl(canvas, mime, quality) {
  const dataUrl = quality != null ? canvas.toDataURL(mime, quality) : canvas.toDataURL(mime);
  const prefix = `data:${mime};base64,`;
  if (!dataUrl.startsWith(prefix)) return null;
  const dataBase64 = dataUrl.slice(prefix.length);
  return {
    mimeType: mime,
    dataBase64,
    bytes: base64ByteLength(dataBase64),
    previewUrl: dataUrl,
  };
}

/**
 * Compresses & re-encodes screenshot via offscreen Canvas (which also strips EXIF metadata),
 * ensuring final decoded bytes stay safely under backend limit.
 */
async function prepareImageAttachment(file, maxDecodedBytes = TARGET_COMPRESSED_BYTES) {
  if (!file || typeof file.type !== 'string') {
    throw Object.assign(new Error('HELP_IMAGE_INVALID'), { code: 'HELP_IMAGE_INVALID' });
  }
  const mime = file.type.trim().toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(mime)) {
    throw Object.assign(new Error('HELP_IMAGE_INVALID_TYPE'), { code: 'HELP_IMAGE_INVALID_TYPE' });
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw Object.assign(new Error('HELP_IMAGE_TOO_LARGE'), { code: 'HELP_IMAGE_TOO_LARGE' });
  }

  const img = await loadImageElement(file);
  const natW = img.naturalWidth || img.width || 0;
  const natH = img.naturalHeight || img.height || 0;
  if (natW < 8 || natH < 8) {
    throw Object.assign(new Error('HELP_IMAGE_INVALID'), { code: 'HELP_IMAGE_INVALID' });
  }

  const targetLimit = Math.min(TARGET_COMPRESSED_BYTES, Number(maxDecodedBytes) || TARGET_COMPRESSED_BYTES);
  const edges = [MAX_IMAGE_LONG_EDGE, 1080, 840];

  for (const maxEdge of edges) {
    const scale = Math.min(1, maxEdge / Math.max(natW, natH));
    const width = Math.max(8, Math.round(natW * scale));
    const height = Math.max(8, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Object.assign(new Error('HELP_IMAGE_INVALID'), { code: 'HELP_IMAGE_INVALID' });
    // White background prevents transparent PNGs turning black if converted to JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    // Prefer lossless PNG for crisp small UI screenshots when it fits under budget
    if (mime === 'image/png' && maxEdge === MAX_IMAGE_LONG_EDGE) {
      const pngTry = encodeCanvasDataUrl(canvas, 'image/png', null);
      if (pngTry && pngTry.bytes <= targetLimit) {
        return { ...pngTry, width, height };
      }
    }

    const attempts = [
      ['image/webp', 0.86],
      ['image/webp', 0.72],
      ['image/jpeg', 0.84],
      ['image/jpeg', 0.68],
      ['image/jpeg', 0.54],
    ];
    for (const [outMime, q] of attempts) {
      const enc = encodeCanvasDataUrl(canvas, outMime, q);
      if (enc && enc.bytes <= targetLimit) {
        return { ...enc, width, height };
      }
    }
  }

  throw Object.assign(new Error('HELP_IMAGE_TOO_LARGE'), { code: 'HELP_IMAGE_TOO_LARGE' });
}

/**
 * Safely renders inline bold (**text**) and code (`code`) into a parent DOM node (ZERO innerHTML).
 */
function appendInlineSafe(parent, line) {
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m;
  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > last) parent.appendChild(document.createTextNode(line.slice(last, m.index)));
    const tok = m[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = tok.slice(2, -2);
      parent.appendChild(strong);
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      const code = document.createElement('code');
      code.textContent = tok.slice(1, -1);
      parent.appendChild(code);
    }
    last = m.index + tok.length;
  }
  if (last < line.length) parent.appendChild(document.createTextNode(line.slice(last)));
}

const MD_TABLE_SEP_RE = /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/;

function splitTableRow(line) {
  let s = String(line || '').trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map(cell => cell.trim());
}

function isTableRowLine(line) {
  const s = String(line || '').trim();
  return s.includes('|') && splitTableRow(s).length >= 2;
}

function parseTableAlignments(sepLine) {
  return splitTableRow(sepLine).map(cell => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

/**
 * Cleans flattened single-line Markdown previews (used in admin Team Logs) so headings
 * and flattened pipe-tables read cleanly while keeping valid **bold** / `code` pairs
 * for safe DOM rendering.
 */
export function cleanMarkdownPreview(raw) {
  let s = String(raw || '').replace(/\r?\n/g, ' ').trim();
  if (!s) return '';
  // Remove flattened Markdown table divider runs like "|---|---|---:|"
  s = s.replace(/\|\s*:?-{2,}:?(?:\s*\|\s*:?-{2,}:?)+\s*\|?/g, ' ');
  // Remove heading markers like "### "
  s = s.replace(/(?:^|\s)#{1,4}\s+/g, ' ');
  // Turn flattened table row boundaries "| |" into Chinese semicolons
  s = s.replace(/\|\s+\|/g, '；');
  // Clean remaining outer/inner table pipes into subtle middle dots
  s = s.replace(/\s*\|\s*/g, ' · ');
  // Tidy consecutive separators and whitespace
  s = s
    .replace(/\s*·\s*；\s*/g, '；')
    .replace(/\s*；\s*·\s*/g, '；')
    .replace(/([：:])\s*·\s*/g, '$1')
    .replace(/([。！？；])\s*·\s*/g, '$1 ')
    .replace(/；{2,}/g, '；')
    .replace(/(?:\s*·\s*){2,}/g, ' · ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[·；\s]+/, '')
    .replace(/[·\s]+$/, '')
    .trim();
  // If preview was truncated mid-bold or mid-code, strip unmatched trailing marker
  const boldCount = (s.match(/\*\*/g) || []).length;
  if (boldCount % 2 === 1) {
    const idx = s.lastIndexOf('**');
    s = s.slice(0, idx) + s.slice(idx + 2);
  }
  const codeCount = (s.match(/`/g) || []).length;
  if (codeCount % 2 === 1) {
    const idx = s.lastIndexOf('`');
    s = s.slice(0, idx) + s.slice(idx + 1);
  }
  return s;
}

function renderSafeMarkdown(container, text) {
  container.replaceChildren();
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  let curList = null;
  let curListTag = '';
  const flushList = () => {
    curList = null;
    curListTag = '';
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) {
      flushList();
      continue;
    }

    // Markdown table block: header row + separator row + 0..N body rows
    if (i + 1 < lines.length && isTableRowLine(line) && MD_TABLE_SEP_RE.test(lines[i + 1].trim())) {
      flushList();
      const headers = splitTableRow(line);
      const aligns = parseTableAlignments(lines[i + 1].trim());
      i += 2;
      const bodyRows = [];
      while (i < lines.length) {
        const nextLine = lines[i].trim();
        if (!nextLine || !isTableRowLine(nextLine)) break;
        if (MD_TABLE_SEP_RE.test(nextLine)) { i += 1; continue; }
        bodyRows.push(splitTableRow(nextLine));
        i += 1;
      }
      i -= 1; // outer loop increments

      const wrap = document.createElement('div');
      wrap.className = 'amz-help-md-table-wrap';
      const table = document.createElement('table');
      table.className = 'amz-help-md-table';
      const thead = document.createElement('thead');
      const headTr = document.createElement('tr');
      headers.forEach((hText, colIdx) => {
        const th = document.createElement('th');
        th.scope = 'col';
        if (aligns[colIdx] === 'right') th.className = 'is-num';
        else if (aligns[colIdx] === 'center') th.className = 'is-center';
        appendInlineSafe(th, hText);
        headTr.appendChild(th);
      });
      thead.appendChild(headTr);
      table.appendChild(thead);

      if (bodyRows.length) {
        const tbody = document.createElement('tbody');
        for (const cells of bodyRows) {
          const tr = document.createElement('tr');
          for (let colIdx = 0; colIdx < headers.length; colIdx += 1) {
            const td = document.createElement('td');
            if (aligns[colIdx] === 'right') td.className = 'is-num';
            else if (aligns[colIdx] === 'center') td.className = 'is-center';
            appendInlineSafe(td, cells[colIdx] ?? '');
            tr.appendChild(td);
          }
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
      }
      wrap.appendChild(table);
      container.appendChild(wrap);
      continue;
    }

    const headingMatch = line.match(/^#{1,4}\s+(.*)$/);
    if (headingMatch) {
      flushList();
      const h = document.createElement('div');
      h.className = 'amz-help-md-h';
      appendInlineSafe(h, headingMatch[1]);
      container.appendChild(h);
      continue;
    }

    const olMatch = line.match(/^\d+[.、)]\s+(.*)$/);
    const ulMatch = !olMatch ? line.match(/^[-•*]\s+(.*)$/) : null;
    if (olMatch || ulMatch) {
      const wantTag = olMatch ? 'ol' : 'ul';
      if (!curList || curListTag !== wantTag) {
        curList = document.createElement(wantTag);
        curList.className = wantTag === 'ol' ? 'amz-help-md-olist' : 'amz-help-md-list';
        curListTag = wantTag;
        container.appendChild(curList);
      }
      const li = document.createElement('li');
      appendInlineSafe(li, (olMatch || ulMatch)[1]);
      curList.appendChild(li);
      continue;
    }

    flushList();
    const p = document.createElement('p');
    p.className = 'amz-help-md-p';
    appendInlineSafe(p, line);
    container.appendChild(p);
  }
}

export function mountHelpAssistant({ call, getContext }) {
  let disposed = false;
  let open = false;
  let drawerTab = 'ai'; // 'ai' | 'glossary' | 'logs'
  let statusData = null;
  let logsData = null;
  let asking = false;
  let processingImage = false;
  let lastScopeKey = '';
  let historyLoadedScope = '';
  let historyLoading = false;
  let historyReqSeq = 0;
  let clearedByUser = false;
  let hasServerHistory = false;
  let overrideCtx = null; // temporary focus (e.g., specific ops card campaignId)
  let messages = []; // [{ role, content, contextLabel?, model?, latencyMs?, imagePreviewUrl?, hadImage?, createdAt?, fromHistory? }]
  let pendingImage = null; // { mimeType, dataBase64, bytes, width, height, previewUrl }
  let glossaryQuery = '';
  let glossaryGroup = '全部';

  const host = document.createElement('div');
  host.className = 'amz-help-host';
  host.dataset.helpHost = '1';

  host.innerHTML = `
    <button type="button" class="amz-help-fab" data-help-fab aria-expanded="false" aria-controls="amz-help-drawer">
      <span class="amz-help-fab-icon" aria-hidden="true">?</span>
      <span>问助教</span>
    </button>
    <div class="amz-help-backdrop" data-help-backdrop hidden></div>
    <aside id="amz-help-drawer" class="amz-help-drawer" data-help-drawer role="dialog" aria-label="工作台只读助教" hidden>
      <div class="amz-help-drawer-head">
        <div>
          <strong class="amz-help-drawer-title">工作台只读助教</strong>
          <div class="amz-help-drawer-sub" data-help-drawer-sub>用当前实盘数据大白话举例 · 只读答疑，绝不改设置</div>
        </div>
        <button type="button" class="amz-help-pop-close" data-help-close aria-label="关闭助教抽屉">×</button>
      </div>
      <div class="amz-help-tabs" role="tablist">
        <button type="button" role="tab" class="amz-help-tab" data-help-tab="ai" aria-selected="true">🤖 问 AI 助教</button>
        <button type="button" role="tab" class="amz-help-tab" data-help-tab="glossary" aria-selected="false">📖 名词速查（0费）</button>
        <button type="button" role="tab" class="amz-help-tab" data-help-tab="logs" aria-selected="false" hidden>📋 团队提问</button>
      </div>

      <div class="amz-help-pane amz-help-pane-ai" data-help-pane="ai">
        <div class="amz-help-ctx-bar">
          <span class="amz-help-ctx-pill" data-help-ctx-pill>正在读取当前页上下文…</span>
          <div class="amz-help-ctx-right">
            <span class="amz-help-quota-pill" data-help-quota-pill>额度加载中</span>
            <button type="button" class="amz-help-link-btn" data-help-clear-override hidden>取消锁定</button>
            <button type="button" class="amz-help-link-btn" data-help-restore-history hidden>恢复历史</button>
            <button type="button" class="amz-help-link-btn" data-help-clear title="清空当前画面开始新对话（云端历史不会删除）">新对话</button>
          </div>
        </div>
        <div class="amz-help-chat-scroll" data-help-chat>
          <div class="amz-help-history-banner" data-help-history-banner hidden></div>
          <div class="amz-help-welcome" data-help-welcome>
            <p class="amz-help-welcome-lead">有任何看不懂的名词、公式或活动操作卡建议，直接打字或 <strong>Ctrl+V 粘贴截图</strong>问我就行——我会<strong>自动带入你当前正在看的真实商品/活动数字</strong>来举例。</p>
            <div class="amz-help-quick-title">快捷提问（点击直发）：</div>
            <div class="amz-help-quick-list" data-help-quick-list></div>
          </div>
          <div class="amz-help-msg-list" data-help-msg-list></div>
        </div>
        <p class="ads-error amz-help-err" data-help-err role="alert" hidden></p>
        <form class="amz-help-composer" data-help-form>
          <div class="amz-help-img-preview" data-help-img-preview hidden>
            <img class="amz-help-img-thumb" data-help-img-thumb alt="待发送截图预览" />
            <div class="amz-help-img-meta">
              <div class="amz-help-img-info" data-help-img-info></div>
              <div class="amz-help-img-note">截图仅用于本次识别，不存入后台记录；请勿包含密码或客户隐私</div>
            </div>
            <button type="button" class="amz-help-link-btn amz-help-img-remove" data-help-img-remove aria-label="移除截图">移除</button>
          </div>
          <textarea class="amz-help-input" data-help-input rows="2" maxlength="300" placeholder="输入问题，或直接 Ctrl+V 粘贴截图（每次 1 张）…"></textarea>
          <input type="file" accept="image/png,image/jpeg,image/webp" data-help-file hidden />
          <div class="amz-help-composer-foot">
            <div class="amz-help-composer-left">
              <button type="button" class="ads-button amz-help-attach-btn" data-help-attach title="选择本地截图（支持 PNG/JPG/WebP，也可直接在输入框 Ctrl+V 粘贴）">📎 传截图</button>
              <span class="ads-subtle amz-help-counter" data-help-counter>0 / 300</span>
            </div>
            <button type="submit" class="ads-button ads-primary amz-help-send" data-help-send>发送提问</button>
          </div>
        </form>
      </div>

      <div class="amz-help-pane amz-help-pane-glossary" data-help-pane="glossary" hidden>
        <div class="amz-help-gloss-tools">
          <input type="search" class="kb-input amz-help-gloss-search" data-help-gloss-search placeholder="搜名词、缩写或场景（如：封顶、倒挂、采购价、压0%）…" />
          <div class="amz-help-gloss-groups" data-help-gloss-groups></div>
        </div>
        <div class="amz-help-gloss-list" data-help-gloss-list></div>
      </div>

      <div class="amz-help-pane amz-help-pane-logs" data-help-pane="logs" hidden>
        <div class="amz-help-logs-head">
          <div class="amz-help-logs-summary" data-help-logs-summary>正在加载团队提问统计…</div>
          <button type="button" class="ads-button kb-btn-xs" data-help-logs-reload>刷新</button>
        </div>
        <div class="amz-help-logs-list" data-help-logs-list></div>
      </div>
    </aside>
  `;

  document.body.appendChild(host);
  const el = k => host.querySelector(`[data-help-${k}]`);

  function effectiveCtx() {
    const base = typeof getContext === 'function' ? (getContext() || {}) : {};
    return overrideCtx ? { ...base, ...overrideCtx } : base;
  }

  function contextPillText(ctx) {
    const parts = [
      ctx.storeName || '',
      ctx.countryCode || 'US',
      ctx.tabLabel || ctx.tab || '',
      ctx.focusedCard?.campaignName || ctx.kbName || '',
    ].filter(Boolean);
    return `当前带入：${parts.join(' · ') || '工作台'}`;
  }

  function clearPendingImage() {
    pendingImage = null;
    const preview = el('img-preview');
    if (preview) preview.hidden = true;
    const thumb = el('img-thumb');
    if (thumb) thumb.removeAttribute('src');
    const info = el('img-info');
    if (info) info.textContent = '';
    const fileInput = el('file');
    if (fileInput) fileInput.value = '';
  }

  function renderPendingImage() {
    const preview = el('img-preview');
    if (!preview) return;
    if (!pendingImage) {
      preview.hidden = true;
      return;
    }
    const thumb = el('img-thumb');
    if (thumb) thumb.src = pendingImage.previewUrl;
    const info = el('img-info');
    if (info) {
      const imgLimit = statusData?.userImageDailyLimit ?? 10;
      const imgUsed = statusData?.userImageUsedToday ?? 0;
      const imgRem = Math.max(0, imgLimit - imgUsed);
      const quotaHint = statusData ? ` · 今日附图剩余 ${imgRem}/${imgLimit} 次` : '';
      info.textContent = `已附截图（${pendingImage.width}×${pendingImage.height} · ${fmtKb(pendingImage.bytes)}${quotaHint}）`;
    }
    preview.hidden = false;
  }

  async function handleImageFile(file) {
    if (!file || disposed || asking || processingImage) return;
    if (statusData && statusData.imageEnabled === false) {
      el('err').hidden = false;
      el('err').textContent = formatHelpError({ code: 'HELP_IMAGE_DISABLED' });
      return;
    }
    el('err').hidden = true;
    processingImage = true;
    const attachBtn = el('attach');
    if (attachBtn) {
      attachBtn.disabled = true;
      attachBtn.textContent = '压缩中…';
    }
    try {
      const maxBytes = statusData?.imageMaxBytes ? Math.min(TARGET_COMPRESSED_BYTES, statusData.imageMaxBytes - 16384) : TARGET_COMPRESSED_BYTES;
      pendingImage = await prepareImageAttachment(file, maxBytes);
      if (disposed) return;
      renderPendingImage();
      el('input')?.focus();
    } catch (e) {
      if (disposed) return;
      clearPendingImage();
      el('err').hidden = false;
      el('err').textContent = formatHelpError(e);
    } finally {
      processingImage = false;
      if (!disposed && attachBtn) {
        attachBtn.disabled = asking || statusData?.imageEnabled === false;
        attachBtn.textContent = '📎 传截图';
      }
    }
  }

  function renderQuickPrompts() {
    const ctx = effectiveCtx();
    const list = QUICK_PROMPTS_BY_TAB[ctx.tab] || QUICK_PROMPTS_BY_TAB.default;
    const wrap = el('quick-list');
    wrap.replaceChildren();
    for (const q of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'amz-help-quick-chip';
      btn.textContent = q;
      btn.addEventListener('click', () => submitQuestion(q));
      wrap.appendChild(btn);
    }
  }

  function renderQuota() {
    const pill = el('quota-pill');
    const sub = el('drawer-sub');
    const attachBtn = el('attach');
    if (!statusData) {
      pill.textContent = '只读助教';
      return;
    }
    if (sub) {
      const textLbl = formatModelLabel(statusData.activeModel);
      const visionLbl = statusData.imageEnabled !== false ? formatModelLabel(statusData.activeVisionModel) : '';
      if (textLbl && visionLbl && visionLbl !== textLbl) {
        sub.textContent = `只读答疑 · 文字：${textLbl} · 识图：${visionLbl}`;
      } else if (textLbl) {
        sub.textContent = `用当前实盘数据大白话举例 · 只读答疑 · 模型：${textLbl}`;
      } else {
        sub.textContent = '用当前实盘数据大白话举例 · 只读答疑，绝不改设置';
      }
    }
    if (attachBtn) {
      const imgOff = statusData.imageEnabled === false;
      attachBtn.hidden = imgOff;
      attachBtn.disabled = asking || processingImage || imgOff;
    }
    if (!statusData.enabled) {
      pill.textContent = 'AI 暂未开启';
      pill.className = 'amz-help-quota-pill is-warn';
      return;
    }
    const rem = Math.max(0, (statusData.userDailyLimit ?? 30) - (statusData.userUsedToday ?? 0));
    const imgLimit = statusData.userImageDailyLimit ?? 10;
    const imgRem = Math.max(0, imgLimit - (statusData.userImageUsedToday ?? 0));
    pill.textContent = `今日剩余 ${rem}/${statusData.userDailyLimit ?? 30} 次`;
    pill.title = statusData.imageEnabled !== false
      ? `文字与总提问剩余 ${rem}/${statusData.userDailyLimit ?? 30} 次；截图提问剩余 ${imgRem}/${imgLimit} 次`
      : `今日提问剩余 ${rem}/${statusData.userDailyLimit ?? 30} 次`;
    pill.className = `amz-help-quota-pill${rem <= 3 ? ' is-warn' : ''}`;
    const logsTabBtn = host.querySelector('[data-help-tab="logs"]');
    if (logsTabBtn) logsTabBtn.hidden = !statusData.canManage;
    if (pendingImage) renderPendingImage();
  }

  function renderMessages() {
    const listEl = el('msg-list');
    const bannerEl = el('history-banner');
    const restoreBtn = el('restore-history');
    listEl.replaceChildren();
    el('welcome').hidden = messages.length > 0;
    if (restoreBtn) {
      restoreBtn.hidden = !(clearedByUser && hasServerHistory && messages.length === 0);
    }
    if (bannerEl) {
      const historyPairs = messages.filter(m => m.fromHistory && m.role === 'assistant').length;
      if (historyLoading && messages.length === 0) {
        bannerEl.textContent = '正在同步你在本店本站的历史问答…';
        bannerEl.hidden = false;
      } else if (historyPairs > 0) {
        bannerEl.textContent = `已同步最近 ${historyPairs} 条云端历史问答（跨设备保留）· 可直接接着追问`;
        bannerEl.hidden = false;
      } else {
        bannerEl.hidden = true;
      }
    }
    for (const m of messages) {
      const item = document.createElement('div');
      item.className = `amz-help-msg amz-help-msg-${m.role}`;
      if (m.role === 'assistant' && m.contextLabel) {
        const meta = document.createElement('div');
        meta.className = 'amz-help-msg-meta';
        meta.textContent = `依据：${m.contextLabel}`;
        item.appendChild(meta);
      }
      const bubble = document.createElement('div');
      bubble.className = 'amz-help-bubble';
      if (m.loading) {
        bubble.textContent = m.hasImage
          ? '正在结合截图与当前页实盘数据分析并组织解答…'
          : '正在结合当前页实盘数据计算并组织解答…';
      } else if (m.role === 'assistant') {
        renderSafeMarkdown(bubble, m.content);
      } else {
        if (m.imagePreviewUrl) {
          const imgEl = document.createElement('img');
          imgEl.className = 'amz-help-bubble-img';
          imgEl.src = m.imagePreviewUrl;
          imgEl.alt = '已发送的截图';
          bubble.appendChild(imgEl);
        } else if (m.hadImage) {
          const imgTag = document.createElement('div');
          imgTag.className = 'amz-help-bubble-img-tag';
          imgTag.textContent = '🖼️ 含截图（原图不留存）';
          bubble.appendChild(imgTag);
        }
        const txtDiv = document.createElement('div');
        txtDiv.textContent = m.content;
        bubble.appendChild(txtDiv);
      }
      item.appendChild(bubble);

      if (m.role === 'assistant' && !m.loading && (m.model || m.createdAt)) {
        const foot = document.createElement('div');
        foot.className = 'amz-help-msg-foot';
        if (m.model) {
          const chip = document.createElement('span');
          chip.className = 'amz-help-model-chip';
          chip.dataset.helpModelTag = m.model;
          chip.title = `模型标识：${m.model}`;
          chip.textContent = `模型：${formatModelLabel(m.model)}`;
          foot.appendChild(chip);
        }
        if (Number.isFinite(Number(m.latencyMs)) && Number(m.latencyMs) > 0) {
          const lat = document.createElement('span');
          lat.className = 'amz-help-latency';
          lat.textContent = `${(Number(m.latencyMs) / 1000).toFixed(1)}s`;
          foot.appendChild(lat);
        }
        if (m.createdAt) {
          const ts = document.createElement('span');
          ts.className = 'amz-help-latency';
          ts.textContent = fmtShortTime(m.createdAt);
          foot.appendChild(ts);
        }
        item.appendChild(foot);
      }
      listEl.appendChild(item);
    }
    const sc = el('chat');
    sc.scrollTop = sc.scrollHeight;
  }

  function renderGlossary() {
    const ctx = effectiveCtx();
    const groups = ['全部', ...new Set(HELP_GLOSSARY.map(g => g.group))];
    const gWrap = el('gloss-groups');
    gWrap.replaceChildren();
    for (const g of groups) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `amz-help-gloss-pill${glossaryGroup === g ? ' is-active' : ''}`;
      b.textContent = g;
      b.addEventListener('click', () => { glossaryGroup = g; renderGlossary(); });
      gWrap.appendChild(b);
    }

    const q = glossaryQuery.trim().toLowerCase();
    const matched = HELP_GLOSSARY.filter(item => {
      if (glossaryGroup !== '全部' && item.group !== glossaryGroup) return false;
      if (!q) return true;
      const hay = `${item.title} ${item.group} ${(item.aliases || []).join(' ')} ${item.plain} ${item.formula || ''} ${item.pitfall || ''}`.toLowerCase();
      return hay.includes(q);
    });

    const listEl = el('gloss-list');
    listEl.replaceChildren();
    if (!matched.length) {
      const empty = document.createElement('p');
      empty.className = 'ads-subtle';
      empty.textContent = '没有找到匹配的名词，可以直接切到「🤖 问 AI 助教」提问。';
      listEl.appendChild(empty);
      return;
    }

    for (const item of matched) {
      const card = document.createElement('article');
      card.className = 'amz-help-gloss-card';
      card.dataset.glossId = item.id;

      const h = document.createElement('div');
      h.className = 'amz-help-gloss-head';
      const st = document.createElement('strong');
      st.textContent = item.title;
      const badge = document.createElement('span');
      badge.className = 'amz-help-pop-group';
      badge.textContent = item.group;
      h.append(st, badge);

      const p = document.createElement('p');
      p.className = 'amz-help-pop-plain';
      p.textContent = item.plain;
      card.append(h, p);

      const liveText = typeof item.calcLive === 'function' ? item.calcLive(ctx) : null;
      if (liveText) {
        const liveBox = document.createElement('div');
        liveBox.className = 'amz-help-live-calc';
        const lbl = document.createElement('div');
        lbl.className = 'amz-help-live-lbl';
        lbl.textContent = '📊 当前实盘试算';
        const txt = document.createElement('div');
        txt.textContent = liveText;
        liveBox.append(lbl, txt);
        card.appendChild(liveBox);
      }

      if (item.formula) {
        const f = document.createElement('div');
        f.className = 'amz-help-pop-meta';
        const b = document.createElement('strong');
        b.textContent = '算法：';
        f.append(b, document.createTextNode(item.formula));
        card.appendChild(f);
      }
      if (item.pitfall) {
        const pit = document.createElement('div');
        pit.className = 'amz-help-pop-pitfall';
        const b = document.createElement('strong');
        b.textContent = '避坑：';
        pit.append(b, document.createTextNode(item.pitfall));
        card.appendChild(pit);
      }

      const foot = document.createElement('div');
      foot.className = 'amz-help-gloss-foot';
      const askBtn = document.createElement('button');
      askBtn.type = 'button';
      askBtn.className = 'amz-help-link-btn';
      askBtn.textContent = '带当前商品问 AI 助教详细讲 →';
      askBtn.addEventListener('click', () => {
        setDrawerTab('ai');
        submitQuestion(`请用当前产品的实盘数字，详细解释一下「${item.title}」以及我现在该怎么看？`);
      });
      foot.appendChild(askBtn);
      card.appendChild(foot);
      listEl.appendChild(card);
    }
  }

  async function loadStatus() {
    const ctx = effectiveCtx();
    if (!ctx.storeId || disposed) return;
    try {
      const res = await call(`/ads-auth/help/status?storeId=${encodeURIComponent(ctx.storeId)}&countryCode=${encodeURIComponent(ctx.countryCode || 'US')}`);
      if (disposed) return;
      statusData = res;
      renderQuota();
    } catch {
      // Non-blocking: glossary still works offline even if status probe fails
    }
  }

  async function loadHistory({ force = false } = {}) {
    const ctx = effectiveCtx();
    if (!ctx.storeId || disposed) return;
    const country = ctx.countryCode || 'US';
    const scopeKey = `${ctx.storeId}|${country}`;
    if (!force && (historyLoadedScope === scopeKey || clearedByUser)) return;
    const seq = ++historyReqSeq;
    historyLoading = true;
    renderMessages();
    try {
      const res = await call(
        `/ads-auth/help/history?storeId=${encodeURIComponent(ctx.storeId)}&countryCode=${encodeURIComponent(country)}&limit=20`,
      );
      if (disposed || seq !== historyReqSeq) return;
      const curCtx = effectiveCtx();
      const curScopeKey = `${curCtx.storeId || ''}|${curCtx.countryCode || 'US'}`;
      if (curScopeKey !== scopeKey) return;

      historyLoadedScope = scopeKey;
      const items = Array.isArray(res?.items) ? res.items : [];
      hasServerHistory = items.length > 0;
      if (force) clearedByUser = false;

      if (force || (messages.length === 0 && !clearedByUser)) {
        const restored = [];
        for (const row of items) {
          restored.push({
            role: 'user',
            content: row.question || DEFAULT_IMAGE_ONLY_LABEL,
            hadImage: Boolean(row.hasImage),
            createdAt: row.createdAt || null,
            fromHistory: true,
          });
          restored.push({
            role: 'assistant',
            content: row.answer || '（未返回内容）',
            contextLabel: row.contextLabel || '',
            model: row.model || '',
            latencyMs: row.latencyMs ?? null,
            createdAt: row.createdAt || null,
            fromHistory: true,
          });
        }
        messages = restored;
      }
    } catch {
      // Non-blocking: chat still works even if history probe fails
    } finally {
      if (!disposed && seq === historyReqSeq) {
        historyLoading = false;
        renderMessages();
      }
    }
  }

  async function loadLogs() {
    const ctx = effectiveCtx();
    if (!ctx.storeId || disposed || !statusData?.canManage) return;
    const sumEl = el('logs-summary');
    const listEl = el('logs-list');
    sumEl.textContent = '正在加载团队提问复盘…';
    try {
      const res = await call(`/ads-auth/help/logs?storeId=${encodeURIComponent(ctx.storeId)}&countryCode=${encodeURIComponent(ctx.countryCode || 'US')}&limit=40`);
      if (disposed) return;
      logsData = res;
      const s = res.summary || {};
      const byTabStr = (s.byTab || []).slice(0, 4).map(x => `${x.tab}:${x.cnt}`).join(' · ');
      sumEl.textContent = `近 7 天 ${s.ok7d ?? 0} 次 · 近 30 天 ${s.ok30d ?? 0} 次（约 ${Number(s.tokens30d || 0).toLocaleString('en-US')} tokens）${byTabStr ? ` · 热点：${byTabStr}` : ''}`;
      listEl.replaceChildren();
      if (!(res.items || []).length) {
        const empty = document.createElement('p');
        empty.className = 'ads-subtle';
        empty.textContent = '暂无团队提问记录。';
        listEl.appendChild(empty);
        return;
      }
      for (const row of res.items) {
        const item = document.createElement('div');
        item.className = 'amz-help-log-card';
        const top = document.createElement('div');
        top.className = 'amz-help-log-meta';
        const metaParts = [fmtShortTime(row.createdAt), row.countryCode, row.tab];
        if (row.model) metaParts.push(`模型：${formatModelLabel(row.model)}`);
        if (row.hasImage) metaParts.push('含截图');
        if (row.status !== 'ok') metaParts.push(`失败(${row.errorCode || 'ERR'})`);
        top.textContent = metaParts.join(' · ');
        const qEl = document.createElement('div');
        qEl.className = 'amz-help-log-q';
        qEl.textContent = `问：${row.question}`;
        const aEl = document.createElement('div');
        aEl.className = 'amz-help-log-a';
        if (row.answerPreview) {
          const cleaned = cleanMarkdownPreview(row.answerPreview);
          appendInlineSafe(aEl, `答：${cleaned}${row.answerTruncated || row.answerPreview.length >= 240 ? '…' : ''}`);
        } else {
          aEl.textContent = '（无回答）';
        }
        item.append(top, qEl, aEl);

        const fullAnswer = typeof row.answer === 'string' ? row.answer.trim() : '';
        const canExpand = Boolean(fullAnswer && (row.answerTruncated || fullAnswer.length > 240 || fullAnswer.includes('\n')));
        if (canExpand) {
          const fullEl = document.createElement('div');
          fullEl.className = 'amz-help-log-full';
          fullEl.hidden = true;
          let renderedFull = false;
          const foot = document.createElement('div');
          foot.className = 'amz-help-log-foot';
          const toggleBtn = document.createElement('button');
          toggleBtn.type = 'button';
          toggleBtn.className = 'amz-help-link-btn amz-help-log-toggle';
          toggleBtn.setAttribute('aria-expanded', 'false');
          toggleBtn.textContent = '展开全文';
          toggleBtn.addEventListener('click', () => {
            const expanded = fullEl.hidden;
            if (expanded && !renderedFull) {
              renderSafeMarkdown(fullEl, fullAnswer);
              renderedFull = true;
            }
            fullEl.hidden = !expanded;
            aEl.hidden = expanded;
            toggleBtn.setAttribute('aria-expanded', String(expanded));
            toggleBtn.textContent = expanded ? '收起' : '展开全文';
          });
          foot.appendChild(toggleBtn);
          item.append(fullEl, foot);
        }
        listEl.appendChild(item);
      }
    } catch (e) {
      if (!disposed) sumEl.textContent = formatHelpError(e);
    }
  }

  function setDrawerTab(next) {
    drawerTab = next;
    for (const btn of host.querySelectorAll('[data-help-tab]')) {
      btn.setAttribute('aria-selected', String(btn.dataset.helpTab === next));
    }
    for (const pane of host.querySelectorAll('[data-help-pane]')) {
      pane.hidden = pane.dataset.helpPane !== next;
    }
    if (next === 'glossary') renderGlossary();
    if (next === 'logs') loadLogs();
  }

  function refreshContext() {
    if (disposed) return;
    const ctx = effectiveCtx();
    const scopeKey = `${ctx.storeId || ''}|${ctx.countryCode || 'US'}`;
    if (lastScopeKey && scopeKey !== lastScopeKey) {
      messages = [];
      historyLoadedScope = '';
      historyLoading = false;
      historyReqSeq += 1;
      clearedByUser = false;
      hasServerHistory = false;
      clearPendingImage();
      overrideCtx = null;
      statusData = null;
      logsData = null;
    }
    lastScopeKey = scopeKey;
    el('ctx-pill').textContent = contextPillText(ctx);
    el('clear-override').hidden = !overrideCtx;
    renderQuickPrompts();
    renderMessages();
    if (open) {
      if (drawerTab === 'glossary') renderGlossary();
      if (!statusData && ctx.storeId) loadStatus();
      if (ctx.storeId && historyLoadedScope !== scopeKey && !clearedByUser) loadHistory();
      if (drawerTab === 'logs' && statusData?.canManage) loadLogs();
    }
  }

  function setOpen(nextOpen) {
    open = Boolean(nextOpen);
    closeHelpPopover();
    el('drawer').hidden = !open;
    el('backdrop').hidden = !open;
    el('fab').setAttribute('aria-expanded', String(open));
    if (open) {
      refreshContext();
      loadStatus();
      loadHistory();
      if (drawerTab === 'glossary') renderGlossary();
      if (drawerTab === 'ai') el('input')?.focus();
    }
  }

  async function submitQuestion(rawText) {
    const isDirectQuick = rawText !== undefined && rawText !== null;
    const rawInput = String(isDirectQuick ? rawText : (el('input').value ?? '')).trim();
    const attached = isDirectQuick ? null : pendingImage;
    if ((!rawInput && !attached) || asking || processingImage || disposed) return;
    const ctx = effectiveCtx();
    if (!ctx.storeId) {
      el('err').hidden = false;
      el('err').textContent = '请先等待店铺加载完成后再提问。';
      return;
    }
    el('err').hidden = true;
    const displayQuestion = rawInput || DEFAULT_IMAGE_ONLY_LABEL;
    const historyPayload = messages
      .filter(m => !m.loading && (m.role === 'user' || m.role === 'assistant'))
      .slice(-8)
      .map(m => ({ role: m.role, content: m.content.slice(0, 600) }));

    messages.push({
      role: 'user',
      content: displayQuestion,
      imagePreviewUrl: attached?.previewUrl || null,
    });
    const loadingMsg = { role: 'assistant', content: '', loading: true, hasImage: Boolean(attached) };
    messages.push(loadingMsg);
    if (!isDirectQuick) {
      el('input').value = '';
      el('counter').textContent = '0 / 300';
      clearPendingImage();
    }
    asking = true;
    el('send').disabled = true;
    if (el('attach')) el('attach').disabled = true;
    renderMessages();

    try {
      const payload = {
        storeId: ctx.storeId,
        countryCode: ctx.countryCode || 'US',
        tab: ctx.tab || 'overview',
        question: rawInput,
        history: historyPayload,
      };
      if (attached) {
        payload.image = {
          mimeType: attached.mimeType,
          dataBase64: attached.dataBase64,
        };
      }
      if (ctx.kbId) payload.kbId = ctx.kbId;
      if (ctx.campaignId) payload.campaignId = String(ctx.campaignId);
      if (ctx.proposalId) payload.proposalId = ctx.proposalId;
      if (ctx.termNorm) payload.termNorm = ctx.termNorm;

      const res = await call('/ads-auth/help/ask', {
        method: 'POST',
        body: payload,
        timeoutMs: attached ? 65000 : 40000,
      });
      if (disposed) return;
      loadingMsg.loading = false;
      loadingMsg.content = res.answer || '（未返回内容）';
      loadingMsg.contextLabel = res.contextLabel || '';
      loadingMsg.model = res.model || '';
      loadingMsg.latencyMs = res.latencyMs ?? null;
      loadingMsg.createdAt = new Date().toISOString();
      hasServerHistory = true;
      if (res.quota) {
        statusData = { ...(statusData || {}), enabled: true, ...res.quota };
        renderQuota();
      }
      renderMessages();
    } catch (e) {
      if (disposed) return;
      // Remove optimistic placeholder & user bubble so user can retry cleanly
      messages = messages.filter(m => m !== loadingMsg);
      messages.pop();
      renderMessages();
      if (!isDirectQuick) {
        el('input').value = rawInput;
        el('counter').textContent = `${rawInput.length} / 300`;
        if (attached) {
          pendingImage = attached;
          renderPendingImage();
        }
      }
      el('err').hidden = false;
      el('err').textContent = formatHelpError(e);
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || e?.code === 23 || e?.code === 'HELP_AI_TIMEOUT') {
        loadStatus();
      }
    } finally {
      asking = false;
      if (!disposed) {
        el('send').disabled = false;
        if (el('attach')) el('attach').disabled = processingImage || statusData?.imageEnabled === false;
      }
    }
  }

  el('fab').addEventListener('click', () => setOpen(!open));
  el('close').addEventListener('click', () => setOpen(false));
  el('backdrop').addEventListener('click', () => setOpen(false));
  el('clear').addEventListener('click', () => {
    messages = [];
    clearedByUser = true;
    clearPendingImage();
    el('err').hidden = true;
    renderMessages();
  });
  el('restore-history').addEventListener('click', () => {
    clearedByUser = false;
    el('err').hidden = true;
    loadHistory({ force: true });
  });
  el('clear-override').addEventListener('click', () => { overrideCtx = null; refreshContext(); });
  el('logs-reload').addEventListener('click', () => loadLogs());
  el('attach').addEventListener('click', () => el('file')?.click());
  el('img-remove').addEventListener('click', () => { clearPendingImage(); el('err').hidden = true; });
  el('file').addEventListener('change', e => {
    const file = e.target?.files?.[0] || null;
    if (file) handleImageFile(file);
  });
  el('input').addEventListener('paste', e => {
    const items = e.clipboardData?.items;
    if (!items || !items.length) return;
    for (const item of items) {
      if (item.kind === 'file' && item.type && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) {
          e.preventDefault();
          handleImageFile(f);
          return;
        }
      }
    }
  });
  const formEl = el('form');
  formEl.addEventListener('dragover', e => {
    if (e.dataTransfer?.types && [...e.dataTransfer.types].includes('Files')) {
      e.preventDefault();
      formEl.classList.add('is-dragover');
    }
  });
  formEl.addEventListener('dragleave', () => formEl.classList.remove('is-dragover'));
  formEl.addEventListener('drop', e => {
    formEl.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0] || null;
    if (file && file.type && file.type.startsWith('image/')) {
      e.preventDefault();
      handleImageFile(file);
    }
  });

  for (const btn of host.querySelectorAll('[data-help-tab]')) {
    btn.addEventListener('click', () => setDrawerTab(btn.dataset.helpTab));
  }
  el('gloss-search').addEventListener('input', e => {
    glossaryQuery = e.target.value || '';
    renderGlossary();
  });
  el('input').addEventListener('input', e => {
    el('counter').textContent = `${(e.target.value || '').length} / 300`;
  });
  el('input').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitQuestion();
    }
  });
  formEl.addEventListener('submit', e => {
    e.preventDefault();
    submitQuestion();
  });

  const onKeyDown = e => {
    if (e.key === 'Escape' && open) setOpen(false);
  };
  document.addEventListener('keydown', onKeyDown);

  return {
    openWithQuestion(question, nextOverride = null) {
      overrideCtx = nextOverride ? { ...nextOverride } : null;
      setDrawerTab('ai');
      setOpen(true);
      if (question) submitQuestion(question);
    },
    openGlossary(termId = '') {
      setDrawerTab('glossary');
      setOpen(true);
      if (termId) {
        const found = HELP_GLOSSARY.find(g => g.id === termId);
        if (found) {
          glossaryQuery = found.title;
          el('gloss-search').value = found.title;
          renderGlossary();
        }
      }
    },
    refreshContext,
    destroy() {
      disposed = true;
      messages = [];
      clearPendingImage();
      closeHelpPopover();
      document.removeEventListener('keydown', onKeyDown);
      host.remove();
    },
  };
}
