const {
  Plugin,
  ItemView,
  Modal,
  Notice,
  PluginSettingTab,
  Setting,
  TFile,
  TFolder,
  AbstractInputSuggest,
  getLanguage,
  setIcon,
  normalizePath,
} = require("obsidian");

const MEMOS_VIEW_TYPE = "jot-memos-view";
const MEMO_TAG_RE = /#([^\s#]+)/g;

let UI_LANG = "zh";

function systemLocale() {
  try {
    if (typeof getLanguage === "function") return getLanguage() || "";
  } catch (e) {
    /* 忽略 */
  }
  return typeof navigator !== "undefined" ? navigator.language || "" : "";
}

function isChineseLocale(locale) {
  return /^zh/i.test(String(locale || "").trim());
}

function resolveLanguage(pref, locale) {
  if (pref === "zh" || pref === "en") return pref;
  const loc = locale || systemLocale() || "zh";
  return isChineseLocale(loc) ? "zh" : "en";
}

function applyUiLanguage(pref) {
  UI_LANG = resolveLanguage(pref, systemLocale());
  return UI_LANG;
}

function t(zh, en) {
  return UI_LANG === "en" ? en : zh;
}

const SHARE_TEMPLATE_LABELS = {
  paper: ["纸白", "Paper"],
  warm: ["暖纸", "Warm Paper"],
  dark: ["墨黑", "Ink Dark"],
  mint: ["青笺", "Mint Note"],
};

function shareTemplateName(tpl) {
  const pair = SHARE_TEMPLATE_LABELS[tpl && tpl.id];
  return pair ? t(pair[0], pair[1]) : (tpl && tpl.name) || "";
}

const DEFAULT_SETTINGS = {
  memoFolder: "小记",
  defaultFullText: false,
  shareTemplate: "paper",
  captureDraft: "",
  quickDraft: "",
  language: "auto",
};

const REPO_URL = "https://github.com/rockdork/jot-memos";

/* ------------------------------------------------------------------ 小记工具 */

function parseMemoFile(text) {
  const meta = {};
  let body = text || "";
  const m = body.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const mm = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*?)\s*$/);
      if (!mm) continue;
      let val = mm[2];
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (val === "true") meta[mm[1]] = true;
      else if (val === "false") meta[mm[1]] = false;
      else meta[mm[1]] = val;
    }
    body = body.slice(m[0].length);
  }
  return { meta, body: body.trim() };
}

function stringifyMemo(meta, body) {
  const lines = ["---"];
  if (meta.created) lines.push('created: "' + meta.created + '"');
  if (meta.pinned === true) lines.push("pinned: true");
  if (meta.archived === true) lines.push("archived: true");
  lines.push("---", "", body.trim(), "");
  return lines.join("\n");
}

function extractMemoTags(body) {
  const tags = new Set();
  const src = String(body || "").replace(/\[\[[^\[\]\n]+\]\]/g, " ");
  MEMO_TAG_RE.lastIndex = 0;
  let m;
  while ((m = MEMO_TAG_RE.exec(src)) !== null) {
    const t = m[1].replace(/[，。,.!?！？；;：:、）)】\]]+$/g, "");
    if (!t || /^\d+$/.test(t)) continue;
    tags.add(t);
  }
  return Array.from(tags);
}

function cleanTagName(raw) {
  return String(raw || "").replace(/[，。,.!?！？；;：:、）)】\]]+$/g, "");
}

function tagHasPrefix(tag, prefix) {
  return !!prefix && (tag === prefix || tag.startsWith(prefix + "/"));
}

function tagAncestors(tag) {
  const parts = String(tag || "").split("/");
  const out = [];
  for (let i = 1; i < parts.length; i++) {
    const anc = parts.slice(0, i).join("/");
    if (anc) out.push(anc);
  }
  return out;
}

function memoMatchesTag(memo, tag) {
  return !!tag && !!memo && (memo.tags || []).some((t) => tagHasPrefix(t, tag));
}

function collectTagCounts(memos) {
  const counts = new Map();
  for (const m of memos || []) {
    if (!m) continue;
    const names = new Set();
    for (const t of m.tags || []) {
      names.add(t);
      for (const anc of tagAncestors(t)) names.add(anc);
    }
    for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
  }
  return counts;
}

function rewriteMemoTag(body, oldTag, newTag) {
  const src = String(body || "");
  const keepTags = new Set(extractMemoTags(src).filter((t) => !tagHasPrefix(t, oldTag)));
  const marker = "\u0000";
  let changed = false;
  let out = src.replace(/\[\[[^\[\]\n]+\]\]|#([^\s#]+)/g, (raw, name) => {
    if (name == null) return raw;
    const clean = cleanTagName(name);
    if (!clean || /^\d+$/.test(clean) || !tagHasPrefix(clean, oldTag)) return raw;
    changed = true;
    const trail = raw.slice(1 + clean.length);
    const next = newTag ? newTag + clean.slice(oldTag.length) : "";
    if (!next || keepTags.has(next)) return marker + trail;
    return "#" + next + trail;
  });
  if (!changed) return src;
  if (out.indexOf(marker) >= 0) {
    out = out
      .split("\n")
      .map((line) => {
        if (line.indexOf(marker) < 0) return line;
        line = line.replace(/[ \t]*\u0000[ \t]*/g, (match, offset, str) => {
          const before = str[offset - 1] || "";
          const after = str[offset + match.length] || "";
          const hasBefore = !!before && !/[ \t]/.test(before);
          const afterIsWord = !!after && !/[ \t，。,.!?！？；;：:、）)】\]]/.test(after);
          return hasBefore && afterIsWord ? " " : "";
        });
        return line.replace(/[ \t]+$/, "");
      })
      .join("\n");
  }
  return out;
}

function measureCaretInInput(input, pos) {
  const rect = input.getBoundingClientRect();
  const cs = window.getComputedStyle(input);
  const mirror = document.createElement("div");
  for (const prop of [
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "textAlign",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
    "boxSizing", "textTransform", "wordSpacing",
  ]) {
    mirror.style[prop] = cs[prop];
  }
  mirror.style.position = "fixed";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.left = rect.left + "px";
  mirror.style.top = rect.top + "px";
  mirror.style.width = rect.width + "px";
  mirror.style.height = "auto";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.overflowWrap = "break-word";
  mirror.style.wordBreak = "break-word";
  const value = input.value || "";
  const at = pos != null ? pos : input.selectionStart != null ? input.selectionStart : value.length;
  mirror.textContent = value.slice(0, at);
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const mr = marker.getBoundingClientRect();
  const top = mr.top - rect.top;
  const height = Math.max(mr.height, parseFloat(cs.lineHeight) || 18);
  mirror.remove();
  return { top, bottom: top + height };
}

function ensureCaretVisible(input) {
  if (!input) return;
  const value = input.value || "";
  // 输入框先变成 auto 再收回 max-height 会把 scrollTop 清零：按光标位置重新滚到可见区
  if (input.scrollHeight <= input.clientHeight + 1) {
    if (input.scrollTop !== 0) input.scrollTop = 0;
    return;
  }
  const pos = input.selectionStart != null ? input.selectionStart : value.length;
  const caret = measureCaretInInput(input, pos);
  let st = input.scrollTop;
  const viewH = input.clientHeight;
  if (caret.top < st) st = Math.max(0, caret.top - 4);
  else if (caret.bottom > st + viewH) st = caret.bottom - viewH + 4;
  if (st !== input.scrollTop) input.scrollTop = st;
}

function memoSlug(text) {
  const s = (text || "")
    .replace(MEMO_TAG_RE, " ")
    .replace(/[\\/:*?"<>|#^\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 16)
    .trim();
  return s || "小记";
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function localIso(d) {
  const tz = -d.getTimezoneOffset();
  const sign = tz >= 0 ? "+" : "-";
  const abs = Math.abs(tz);
  return (
    d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
    "T" + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds()) +
    sign + pad2(Math.floor(abs / 60)) + ":" + pad2(abs % 60)
  );
}

function memoStamp(d) {
  return (
    d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
    "-" + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds())
  );
}

function fmtMemoTime(ms) {
  const d = new Date(ms);
  if (isNaN(d.getTime())) return "";
  return pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}

/* ------------------------------------------------------------------ 分享图片 */

const SHARE_TEMPLATES = [
  {
    id: "paper",
    name: "纸白",
    swatch: ["#FFFFFF", "#F4F1EA"],
    swatchAccent: "#E36D32",
    render: {
      bg: ["#FFFFFF", "#F8F6F0"],
      text: "#242321",
      muted: "#99948B",
      accent: "#E36D32",
      tagBg: "rgba(227,109,50,0.12)",
      tagText: "#C95C25",
      divider: "#ECE9E2",
      font: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    },
  },
  {
    id: "warm",
    name: "暖纸",
    swatch: ["#FCF6EA", "#F0DFC5"],
    swatchAccent: "#B45B32",
    render: {
      bg: ["#FCF6EA", "#F4E6D0"],
      text: "#3D2F25",
      muted: "#A18C77",
      accent: "#B45B32",
      tagBg: "rgba(180,91,50,0.13)",
      tagText: "#9E4A25",
      divider: "#E7D8C1",
      font: '"Songti SC", "STSong", "Noto Serif SC", "SimSun", Georgia, serif',
    },
  },
  {
    id: "dark",
    name: "墨黑",
    swatch: ["#232832", "#121419"],
    swatchAccent: "#F0A35C",
    render: {
      bg: ["#20242C", "#111318"],
      text: "#F1EEE8",
      muted: "#8D929D",
      accent: "#F0A35C",
      tagBg: "rgba(240,163,92,0.16)",
      tagText: "#F5B77C",
      divider: "#2C313B",
      font: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    },
  },
  {
    id: "mint",
    name: "青笺",
    swatch: ["#FBFDFC", "#DDECE4"],
    swatchAccent: "#2F7D6E",
    render: {
      bg: ["#FBFDFC", "#E8F2ED"],
      text: "#203530",
      muted: "#7F9990",
      accent: "#2F7D6E",
      tagBg: "rgba(47,125,110,0.12)",
      tagText: "#276B5E",
      divider: "#DCEAE4",
      font: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    },
  },
];

function shareRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function parseShareInlineRuns(text) {
  const runs = [];
  const str = text || "";
  const re = /\*\*([^*\n]+)\*\*|#([^\s#]+)/g;
  let last = 0;
  let m;
  while ((m = re.exec(str)) !== null) {
    if (m.index > last) runs.push({ style: "normal", text: str.slice(last, m.index) });
    if (m[1] != null) {
      runs.push({ style: "bold", text: m[1] });
    } else {
      const clean = m[2].replace(/[，。,.!?！？；;：:、）)】\]]+$/g, "");
      if (clean) runs.push({ style: "tag", text: "#" + clean });
      if (clean && m[2].length > clean.length) {
        runs.push({ style: "normal", text: m[2].slice(clean.length) });
      }
    }
    last = m.index + m[0].length;
  }
  if (last < str.length) runs.push({ style: "normal", text: str.slice(last) });
  return runs;
}

function layoutShareLines(ctx, body, maxWidth, tpl, fontSize, lineHeight) {
  const tagFontSize = Math.round(fontSize * 0.92);
  const normalFont = `400 ${fontSize}px ${tpl.font}`;
  const boldFont = `700 ${fontSize}px ${tpl.font}`;
  const tagFont = `500 ${tagFontSize}px ${tpl.font}`;
  const measure = (font, text) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
  const tokenize = (text) => text.match(/\s+|[\u4e00-\u9fff]|[^\s\u4e00-\u9fff]+/g) || [];

  const lines = [];
  const rawLines = String(body || "").replace(/\r\n/g, "\n").split("\n");
  for (const rawLine of rawLines) {
    if (!rawLine.trim()) {
      lines.push({ type: "blank", height: 24 });
      continue;
    }
    const lm = rawLine.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    const indent = lm ? 46 : 0;
    const marker = lm ? (/^\d+\.$/.test(lm[2]) ? lm[2] : "•") : "";
    const content = lm ? lm[3] : rawLine;
    const runs = parseShareInlineRuns(content);

    let current = [];
    let x = indent;
    let hasText = false;
    let firstLine = true;
    const pushCurrent = () => {
      lines.push({
        type: "line",
        indent,
        marker: firstLine ? marker : "",
        runs: current,
        height: lineHeight,
      });
      current = [];
      x = indent;
      hasText = false;
      firstLine = false;
    };

    for (const run of runs) {
      if (run.style === "tag") {
        const pad = 10;
        const w = measure(tagFont, run.text) + pad * 2;
        if (x + w > maxWidth && hasText) pushCurrent();
        current.push({
          style: "tag",
          text: run.text,
          x,
          width: w,
          font: tagFont,
          textX: x + pad,
        });
        x += w;
        hasText = true;
        continue;
      }
      const font = run.style === "bold" ? boldFont : normalFont;
      const style = run.style;
      for (const token of tokenize(run.text)) {
        let tw = measure(font, token);
        if (tw > maxWidth && Array.from(token).length > 1) {
          for (const ch of Array.from(token)) {
            const cw = measure(font, ch);
            const closingCh = /^[，。！？；：、）)\]】》”’.,!?;:…]$/.test(ch);
            if (x + cw > maxWidth && hasText && !closingCh) pushCurrent();
            if (/^\s$/.test(ch) && !hasText) continue;
            current.push({ style, text: ch, x, width: cw, font });
            x += cw;
            hasText = true;
          }
          continue;
        }
        if (/^\s+$/.test(token)) {
          if (!hasText) continue;
          if (x + tw > maxWidth) {
            pushCurrent();
            continue;
          }
          current.push({ style, text: token, x, width: tw, font });
          x += tw;
          continue;
        }
        const closingToken = /^[，。！？；：、）)\]】》”’.,!?;:…]+$/.test(token);
        if (x + tw > maxWidth && hasText && !closingToken) pushCurrent();
        current.push({ style, text: token, x, width: tw, font });
        x += tw;
        hasText = true;
      }
    }
    if (current.length) {
      lines.push({
        type: "line",
        indent,
        marker: firstLine ? marker : "",
        runs: current,
        height: lineHeight,
      });
    } else if (firstLine && marker) {
      lines.push({ type: "line", indent, marker, runs: [], height: lineHeight });
    }
  }
  return lines;
}

function renderMemoShareCanvas(memo, templateId) {
  const tpl = SHARE_TEMPLATES.find((t) => t.id === templateId) || SHARE_TEMPLATES[0];
  const c = tpl.render;
  const W = 1080;
  const contentX = 96;
  const contentWidth = W - contentX * 2;
  const headerY = 112;
  const contentTop = 236;
  const footerDividerOffset = 132;
  const footerTextOffset = 78;
  const footerGap = 44;
  const footerSpace = footerDividerOffset + footerGap;
  const fontSize = 40;
  const lineHeight = 68;

  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");
  const allLines = layoutShareLines(mctx, memo.body || "", contentWidth, c, fontSize, lineHeight);
  const totalContentHeight = allLines.reduce((sum, l) => sum + l.height, 0);
  const desiredHeight = contentTop + totalContentHeight + footerSpace;
  const H = Math.max(1080, Math.min(4800, desiredHeight));

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // 单张卡片：整张画布就是背景，不再套内层卡片
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, c.bg[0]);
  bg.addColorStop(1, c.bg[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  if (tpl.id === "dark") {
    const glow = ctx.createRadialGradient(W - 80, 60, 10, W - 80, 60, 620);
    glow.addColorStop(0, "rgba(240,163,92,0.13)");
    glow.addColorStop(1, "rgba(240,163,92,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }

  // 顶栏
  ctx.fillStyle = c.accent;
  ctx.beginPath();
  ctx.arc(contentX + 7, headerY + 1, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `600 26px ${c.font}`;
  ctx.fillStyle = c.text;
  ctx.fillText(t("小记", "Jot Memos"), contentX + 26, headerY);

  const date = new Date(memo.createdMs || Date.now());
  const validDate = !isNaN(date.getTime());
  const dateText = validDate
    ? date.getFullYear() + "." + pad2(date.getMonth() + 1) + "." + pad2(date.getDate())
    : "";
  ctx.textAlign = "right";
  ctx.font = `400 24px ${c.font}`;
  ctx.fillStyle = c.muted;
  ctx.fillText(dateText, contentX + contentWidth, headerY);

  // 正文（超出最大高度时截断）
  const footerLineY = H - footerDividerOffset;
  const maxContentHeight = footerLineY - footerGap - contentTop;
  const drawLines = [];
  let usedHeight = 0;
  for (const line of allLines) {
    if (usedHeight + line.height > maxContentHeight) break;
    drawLines.push(line);
    usedHeight += line.height;
  }
  const truncated = drawLines.length < allLines.length;

  let y = contentTop;
  for (const line of drawLines) {
    if (line.type === "blank") {
      y += line.height;
      continue;
    }
    const mid = y + line.height / 2;
    if (line.marker) {
      ctx.font = `600 36px ${c.font}`;
      ctx.fillStyle = c.accent;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(line.marker, contentX, mid);
    }
    for (const run of line.runs) {
      if (run.style === "tag") {
        const tagH = Math.round(fontSize * 0.92) + 18;
        shareRoundRect(ctx, contentX + run.x, mid - tagH / 2, run.width, tagH, 12);
        ctx.fillStyle = c.tagBg;
        ctx.fill();
        ctx.font = run.font;
        ctx.fillStyle = c.tagText;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(run.text, contentX + run.textX, mid + 1);
      } else {
        ctx.font = run.font;
        ctx.fillStyle = c.text;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(run.text, contentX + run.x, mid);
      }
    }
    y += line.height;
  }
  if (truncated && drawLines.length) {
    const lastMid = y - lineHeight / 2;
    ctx.font = `600 36px ${c.font}`;
    ctx.fillStyle = c.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText("…", contentX + contentWidth, lastMid);
  }

  // 底栏
  ctx.strokeStyle = c.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(contentX, footerLineY);
  ctx.lineTo(contentX + contentWidth, footerLineY);
  ctx.stroke();

  const footerY = H - footerTextOffset;
  const timeText = validDate
    ? date.getFullYear() + "." + pad2(date.getMonth() + 1) + "." + pad2(date.getDate()) +
      " " + pad2(date.getHours()) + ":" + pad2(date.getMinutes())
    : "";
  ctx.font = `400 22px ${c.font}`;
  ctx.fillStyle = c.muted;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(timeText, contentX, footerY);
  ctx.textAlign = "right";
  ctx.font = `500 20px ${c.font}`;
  ctx.fillText(t("小记", "Jot Memos"), contentX + contentWidth, footerY);

  return canvas;
}

/* ------------------------------------------------------------------ 确认弹窗 */

class MemoConfirmModal extends Modal {
  constructor(app, opts) {
    super(app);
    this.opts = opts || {};
  }

  onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("gm-confirm-modal");
    contentEl.addClass("gm-confirm-content");
    contentEl.createEl("h3", { cls: "gm-confirm-title", text: this.opts.title || t("确认操作", "Confirm") });
    if (this.opts.message) {
      contentEl.createDiv({ cls: "gm-confirm-desc", text: this.opts.message });
    }
    if (this.opts.preview) {
      contentEl.createDiv({ cls: "gm-confirm-quote", text: this.opts.preview });
    }
    const btns = contentEl.createDiv({ cls: "gm-confirm-btns" });
    const cancelBtn = btns.createEl("button", { text: this.opts.cancelText || t("取消", "Cancel"), attr: { type: "button" } });
    const okBtn = btns.createEl("button", {
      cls: this.opts.danger === false ? "mod-cta" : "mod-warning",
      text: this.opts.confirmText || t("确定", "OK"),
      attr: { type: "button" },
    });
    cancelBtn.addEventListener("click", () => this.close());
    okBtn.addEventListener("click", async () => {
      const cb = this.opts.onConfirm;
      this.close();
      if (typeof cb === "function") await cb();
    });
    cancelBtn.focus();
  }

  onClose() {
    this.contentEl.empty();
  }
}

/* ------------------------------------------------------------------ 标签编辑弹窗 */

class MemoTagRenameModal extends Modal {
  constructor(app, oldTag, onSubmit) {
    super(app);
    this.oldTag = oldTag;
    this.onSubmit = onSubmit;
  }

  onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("gm-confirm-modal", "gm-tag-edit-modal");
    contentEl.addClass("gm-confirm-content");
    contentEl.createEl("h3", { cls: "gm-confirm-title", text: t("编辑标签", "Edit tag") });
    contentEl.createDiv({
      cls: "gm-confirm-desc",
      text: t(
        "修改后，所有用到这个标签（及其子标签）的小记都会同步更新。",
        "All memos using this tag or its child tags will be updated."
      ),
    });
    const wrap = contentEl.createDiv({ cls: "gm-tag-edit-wrap" });
    wrap.createSpan({ cls: "gm-tag-edit-hash", text: "#" });
    const input = wrap.createEl("input", {
      cls: "gm-tag-edit-input",
      attr: { type: "text", autocomplete: "off", spellcheck: "false" },
    });
    input.value = this.oldTag;
    const errEl = contentEl.createDiv({ cls: "gm-tag-edit-error" });
    const btns = contentEl.createDiv({ cls: "gm-confirm-btns" });
    const cancelBtn = btns.createEl("button", { text: t("取消", "Cancel"), attr: { type: "button" } });
    const okBtn = btns.createEl("button", { cls: "mod-cta", text: t("保存", "Save"), attr: { type: "button" } });
    cancelBtn.addEventListener("click", () => this.close());
    let saving = false;
    const submit = () => {
      if (saving) return;
      const nextTag = input.value.trim().replace(/^#+/, "");
      if (!nextTag) {
        errEl.setText(t("请输入标签名", "Enter a tag name"));
        input.focus();
        return;
      }
      if (/[\s#]/.test(nextTag)) {
        errEl.setText(t("标签名不能包含空格或 #", "Tag name cannot contain spaces or #"));
        input.focus();
        return;
      }
      if (/^\d+$/.test(nextTag)) {
        errEl.setText(t("标签名不能只有数字", "Tag name cannot be numbers only"));
        input.focus();
        return;
      }
      if (nextTag === this.oldTag) {
        this.close();
        return;
      }
      saving = true;
      okBtn.disabled = true;
      const cb = this.onSubmit;
      this.close();
      if (typeof cb === "function") cb(nextTag);
    };
    okBtn.addEventListener("click", submit);
    input.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter") {
        evt.preventDefault();
        submit();
      }
      evt.stopPropagation();
    });
    window.setTimeout(() => {
      try {
        input.focus();
        input.select();
      } catch (e) {
        /* 忽略 */
      }
    }, 0);
  }

  onClose() {
    this.contentEl.empty();
  }
}

/* ------------------------------------------------------------------ 分享弹窗 */

class MemoShareModal extends Modal {
  constructor(app, plugin, memo) {
    super(app);
    this.plugin = plugin;
    this.memo = memo;
    const saved = plugin && plugin.settings ? plugin.settings.shareTemplate : "paper";
    this.templateId = SHARE_TEMPLATES.some((t) => t.id === saved) ? saved : SHARE_TEMPLATES[0].id;
    this.canvas = null;
    this.tplButtons = [];
  }

  onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("gm-share-modal");
    contentEl.addClass("gm-share-content");

    const head = contentEl.createDiv({ cls: "gm-share-head" });
    head.createDiv({ cls: "gm-share-title", text: t("分享", "Share") });

    const tplRow = contentEl.createDiv({ cls: "gm-share-templates" });
    for (const tpl of SHARE_TEMPLATES) {
      const tplLabel = shareTemplateName(tpl);
      const btn = tplRow.createEl("button", {
        cls: "gm-share-tpl" + (tpl.id === this.templateId ? " is-active" : ""),
        attr: { type: "button", "aria-label": tplLabel, title: tplLabel },
      });
      btn.dataset.id = tpl.id;
      const sw = btn.createSpan({ cls: "gm-share-tpl-swatch" });
      sw.style.background = `linear-gradient(135deg, ${tpl.swatch[0]}, ${tpl.swatch[1]})`;
      const dot = sw.createSpan({ cls: "gm-share-tpl-dot" });
      dot.style.background = tpl.swatchAccent;
      btn.createSpan({ cls: "gm-share-tpl-name", text: tplLabel });
      btn.addEventListener("click", async () => {
        this.templateId = tpl.id;
        this.tplButtons.forEach((b) => b.classList.toggle("is-active", b.dataset.id === tpl.id));
        if (this.plugin && this.plugin.settings) {
          this.plugin.settings.shareTemplate = tpl.id;
          await this.plugin.saveSettings();
        }
        this.draw();
      });
      this.tplButtons.push(btn);
    }

    const previewWrap = contentEl.createDiv({ cls: "gm-share-preview" });
    this.canvas = previewWrap.createEl("canvas", { cls: "gm-share-canvas" });

    const actions = contentEl.createDiv({ cls: "gm-share-actions" });
    const copyBtn = actions.createEl("button", {
      cls: "gm-share-btn",
      text: t("复制图片", "Copy image"),
      attr: { type: "button" },
    });
    const saveBtn = actions.createEl("button", {
      cls: "gm-share-btn mod-accent",
      text: t("保存图片", "Save image"),
      attr: { type: "button" },
    });
    copyBtn.addEventListener("click", () => this.copyImage());
    saveBtn.addEventListener("click", () => this.saveImage());

    this.draw();
  }

  draw() {
    if (!this.canvas) return;
    const rendered = renderMemoShareCanvas(this.memo, this.templateId);
    this.canvas.width = rendered.width;
    this.canvas.height = rendered.height;
    const ctx = this.canvas.getContext("2d");
    ctx.drawImage(rendered, 0, 0);
  }

  async copyImage() {
    if (!this.canvas) return;
    try {
      const dataUrl = this.canvas.toDataURL("image/png");
      try {
        const electron = require("electron");
        if (electron.clipboard && electron.nativeImage && typeof electron.clipboard.writeImage === "function") {
          electron.clipboard.writeImage(electron.nativeImage.createFromDataURL(dataUrl));
          new Notice(t("图片已复制", "Image copied"));
          return;
        }
      } catch (e) {
        /* 继续尝试浏览器剪贴板 */
      }
      const blob = await new Promise((resolve) => this.canvas.toBlob(resolve, "image/png"));
      if (navigator.clipboard && window.ClipboardItem && blob) {
        await navigator.clipboard.write([new window.ClipboardItem({ "image/png": blob })]);
        new Notice(t("图片已复制", "Image copied"));
        return;
      }
    } catch (e) {
      /* 下方统一提示 */
    }
    new Notice(t("复制失败，请使用保存图片", "Copy failed. Please use Save image."));
  }

  async saveImage() {
    if (!this.canvas) return;
    const dataUrl = this.canvas.toDataURL("image/png");
    const date = new Date(this.memo.createdMs || Date.now());
    const filename = `jot-memos-${memoSlug(this.memo.body)}-${memoStamp(date)}.png`;
    let filePath = null;
    try {
      const electron = require("electron");
      const remote = electron.remote || require("@electron/remote");
      const dialog = remote && remote.dialog;
      if (dialog && typeof dialog.showSaveDialog === "function") {
        let defaultPath = filename;
        try {
          const path = require("path");
          const os = require("os");
          defaultPath = path.join(os.homedir(), "Downloads", filename);
        } catch (e) {
          /* 使用纯文件名 */
        }
        const win = remote.getCurrentWindow ? remote.getCurrentWindow() : undefined;
        const res = win
          ? await dialog.showSaveDialog(win, {
              title: t("保存分享图片", "Save share image"),
              defaultPath,
              filters: [{ name: t("PNG 图片", "PNG image"), extensions: ["png"] }],
            })
          : await dialog.showSaveDialog({
              title: t("保存分享图片", "Save share image"),
              defaultPath,
              filters: [{ name: t("PNG 图片", "PNG image"), extensions: ["png"] }],
            });
        if (!res || res.canceled || !res.filePath) return;
        filePath = res.filePath;
      }
    } catch (e) {
      /* 回退到浏览器下载 */
    }
    try {
      if (filePath) {
        const fs = require("fs");
        const base64 = dataUrl.split(",")[1] || "";
        await fs.promises.writeFile(filePath, Buffer.from(base64, "base64"));
        new Notice(t("分享图片已保存", "Share image saved"));
        return;
      }
      const a = document.createElement("a");
      a.download = filename;
      a.href = dataUrl;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      new Notice(t("已导出分享图片", "Share image exported"));
    } catch (e) {
      new Notice(t("保存失败，请尝试复制图片", "Save failed. Try Copy image instead."));
    }
  }

  onClose() {
    this.contentEl.empty();
    this.canvas = null;
    this.tplButtons = [];
  }
}

/* ------------------------------------------------------------------ 小记视图 */

class MemosView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.memos = [];
    this.showArchived = false;
    this.activeTag = null;
    this.expandedPath = null;
    this.expandAll = false;
    this.collapsedPaths = new Set();
    this._anyCardExpanded = false;
    this._listOverflow = false;
    this._editingCard = false;
    this.searchOpen = false;
    this.searchQuery = "";
    this._cardMenu = null;
    this._cardMenuAnchor = null;
  }

  getViewType() {
    return MEMOS_VIEW_TYPE;
  }

  getIcon() {
    return "sticky-note";
  }

  getDisplayText() {
    return t("小记", "Jot Memos");
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("gm-view");

    const header = root.createDiv({ cls: "gm-header" });
    const titleWrap = header.createDiv({ cls: "gm-title-wrap" });
    const iconEl = titleWrap.createSpan({ cls: "gm-title-icon" });
    setIcon(iconEl, "sticky-note");
    this.titleEl = titleWrap.createDiv({ cls: "gm-title", text: t("小记", "Jot Memos") });
    this.countEl = titleWrap.createSpan({ cls: "gm-count", text: t("0 条", "0 memos") });

    const actions = header.createDiv({ cls: "gm-actions" });
    this.searchBtn = actions.createEl("button", {
      cls: "gm-icon-btn clickable-icon",
      attr: { type: "button", "aria-label": t("搜索小记", "Search memos"), "data-tip": t("搜索小记", "Search memos") },
    });
    setIcon(this.searchBtn, "search");
    this.searchBtn.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      if (this.searchOpen) this.closeSearch();
      else this.openSearch();
    });
    this.archiveBtn = actions.createEl("button", {
      cls: "gm-icon-btn clickable-icon",
      attr: { type: "button", "aria-label": t("查看归档", "View archive"), "data-tip": t("查看归档", "View archive") },
    });
    this.archiveIconEl = this.archiveBtn.createSpan({ cls: "gm-action-icon" });
    setIcon(this.archiveIconEl, "archive");
    this.archiveBtn.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      this.showArchived = !this.showArchived;
      this.activeTag = null;
      this.render();
    });
    this.moreBtn = this.addIconBtn(actions, "more-horizontal", t("更多", "More"), (evt) => this.toggleMoreMenu(evt));

    // 自定义下拉菜单，避免默认菜单样式和位置不好看
    this.moreMenuEl = actions.createDiv({ cls: "gm-more-menu" });
    this.makeMoreItem(this.moreMenuEl, "refresh-cw", t("刷新", "Refresh"), () => {
      this.closeMoreMenu();
      this.refresh();
    });
    this.moreMenuEl.createDiv({ cls: "gm-more-sep" });
    this.defaultCollapseItem = this.makeMoreItem(this.moreMenuEl, "chevrons-down", t("默认收起", "Collapsed by default"), () => {
      this.setDefaultFullText(false);
    });
    this.defaultFullItem = this.makeMoreItem(this.moreMenuEl, "chevrons-up", t("默认全文", "Full text by default"), () => {
      this.setDefaultFullText(true);
    });
    for (const item of [this.defaultCollapseItem, this.defaultFullItem]) {
      const check = item.createSpan({ cls: "gm-more-check" });
      setIcon(check, "check");
    }
    this.moreMenuEl.createDiv({ cls: "gm-more-sep" });
    this.makeMoreItem(this.moreMenuEl, "keyboard", t("快捷键", "Shortcuts"), () => {
      this.closeMoreMenu();
      this.plugin.openShortcuts();
    });
    this.makeMoreItem(this.moreMenuEl, "settings", t("设置", "Settings"), () => {
      this.closeMoreMenu();
      this.plugin.openPluginSettings();
    });
    this.outsideHandler = (evt) => {
      if (this.moreMenuEl && this.moreBtn && !this.moreMenuEl.contains(evt.target) && !this.moreBtn.contains(evt.target)) {
        this.closeMoreMenu();
      }
      if (
        this.tagMenuEl &&
        this.tagMenuEl.classList.contains("is-open") &&
        !this.tagMenuEl.contains(evt.target) &&
        !(this.tagMoreBtnEl && this.tagMoreBtnEl.contains(evt.target))
      ) {
        this.closeTagMenu();
      }
    };
    document.addEventListener("mousedown", this.outsideHandler);

    // 速记区
    this.captureEl = root.createDiv({ cls: "gm-capture" });
    const captureWrap = this.captureEl.createDiv({ cls: "gm-editor-wrap" });
    this.captureInput = captureWrap.createEl("textarea", {
      cls: "gm-capture-input",
      attr: { rows: "1", placeholder: t("记点什么…", "Jot something…") },
    });
    this.captureBackdrop = captureWrap.createDiv({
      cls: "gm-editor-backdrop",
      attr: { "aria-hidden": "true" },
    });
    this.cleanupCaptureHighlight = this.bindEditorHighlight(this.captureInput, this.captureBackdrop);
    this.cleanupCaptureTags = this.bindTagAutocomplete(this.captureInput);
    this.cleanupCaptureLinks = this.bindWikilinkAutocomplete(this.captureInput);
    this.cleanupCaptureShortcut = this.bindEditorShortcut(this.captureInput);
    const captureFoot = this.captureEl.createDiv({ cls: "gm-capture-foot" });
    this.makeFormatBar(captureFoot, this.captureInput);
    this.saveBtn = captureFoot.createEl("button", {
      cls: "gm-capture-btn",
      attr: { type: "button", "aria-label": t("记下", "Save") },
    });
    setIcon(this.saveBtn, "arrow-up");
    this.saveBtn.addEventListener("click", () => this.submitMemo());
    this.captureInput.addEventListener("input", () => {
      this.autoGrow();
      ensureCaretVisible(this.captureInput);
      if (this.captureBackdrop) this.captureBackdrop.scrollTop = this.captureInput.scrollTop;
      this.updateSaveBtn();
      this.plugin.setDraft(this.captureInput.value);
    });
    this.captureInput.addEventListener("keydown", (evt) => {
      if (this.handleEditorShortcut(evt, this.captureInput)) return;
      if (evt.key === "Enter" && !evt.shiftKey && !evt.isComposing && evt.keyCode !== 229) {
        evt.preventDefault();
        this.submitMemo();
      }
    });
    if (this.plugin.settings.captureDraft) {
      this.captureInput.value = this.plugin.settings.captureDraft;
      this.autoGrow();
      const len = this.captureInput.value.length;
      try {
        this.captureInput.setSelectionRange(len, len);
      } catch (e) {
        /* 忽略 */
      }
      ensureCaretVisible(this.captureInput);
      if (this.captureBackdrop) {
        this.renderEditorHighlight(this.captureInput, this.captureBackdrop);
        this.captureBackdrop.scrollTop = this.captureInput.scrollTop;
      }
    }
    this.updateSaveBtn();

    // 搜索条（默认隐藏，点击顶栏搜索按钮或命令打开）
    this.searchBarEl = root.createDiv({ cls: "gm-searchbar" });
    this.searchBarEl.style.display = "none";
    const searchIco = this.searchBarEl.createSpan({ cls: "gm-search-icon" });
    setIcon(searchIco, "search");
    this.searchInput = this.searchBarEl.createEl("input", {
      cls: "gm-search-input",
      attr: { type: "text", placeholder: t("搜索小记", "Search memos") },
    });
    this.searchClearBtn = this.searchBarEl.createEl("button", {
      cls: "gm-search-clear",
      attr: { type: "button", "aria-label": t("清空搜索", "Clear search") },
    });
    setIcon(this.searchClearBtn, "x");
    this.searchClearBtn.style.display = "none";
    this.searchInput.addEventListener("input", () => {
      this.searchQuery = this.searchInput.value;
      this.syncSearchClear();
      this.rerenderKeepScroll();
    });
    this.searchInput.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") {
        evt.preventDefault();
        evt.stopPropagation();
        this.closeSearch();
      }
    });
    this.searchClearBtn.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      this.searchInput.value = "";
      this.searchQuery = "";
      this.syncSearchClear();
      this.rerenderKeepScroll();
      try {
        this.searchInput.focus();
      } catch (e) {
        /* 忽略 */
      }
    });

    this.tagBarEl = root.createDiv({ cls: "gm-tagbar" });
    // 挂到 body，避免被侧栏的堆叠上下文 / transform 偏移导致定位到屏幕外
    this.tagMenuEl = document.body.createDiv({ cls: "gm-tag-menu" });
    this.listEl = root.createDiv({ cls: "gm-list" });

    this.floatCollapseBtn = root.createEl("button", {
      cls: "gm-float-collapse",
      attr: { type: "button", "aria-label": t("收起全文", "Collapse full text") },
    });
    const floatIco = this.floatCollapseBtn.createSpan({ cls: "gm-float-collapse-icon" });
    setIcon(floatIco, "chevron-up");
    this.floatCollapseBtn.createSpan({ text: t("收起", "Collapse") });
    this.floatCollapseBtn.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      this.collapseExpanded();
    });
    this.floatCollapseBtn.style.display = "none";

    this.expandAll = !!this.plugin.settings.defaultFullText;
    await this.plugin.onMemosOpen(this);
  }

  async setDefaultFullText(on) {
    this.closeMoreMenu();
    const st = this.listEl ? this.listEl.scrollTop : 0;
    this.expandAll = !!on;
    this.expandedPath = null;
    this.collapsedPaths.clear();
    this.plugin.settings.defaultFullText = !!on;
    await this.plugin.saveSettings();
    this.render();
    if (this.listEl) this.listEl.scrollTop = st;
  }

  async rebuildUi() {
    if (this._activeEdit && typeof this._activeEdit.finish === "function") {
      try {
        await this._activeEdit.finish();
      } catch (e) {
        /* 忽略 */
      }
    }
    this.closeCardMenu();
    if (this.outsideHandler) {
      document.removeEventListener("mousedown", this.outsideHandler);
      this.outsideHandler = null;
    }
    if (this.tagMenuEl) {
      this.tagMenuEl.remove();
      this.tagMenuEl = null;
    }
    for (const key of [
      "cleanupCaptureHighlight",
      "cleanupCaptureTags",
      "cleanupCaptureLinks",
      "cleanupCaptureShortcut",
    ]) {
      if (typeof this[key] === "function") {
        try {
          this[key]();
        } catch (e) {
          /* 忽略 */
        }
      }
      this[key] = null;
    }
    this.searchOpen = false;
    this.searchQuery = "";
    this._activeEdit = null;
    this._editingCard = false;
    await this.onOpen();
    await this.refresh();
  }

  onClose() {
    this.closeCardMenu();
    if (this.outsideHandler) document.removeEventListener("mousedown", this.outsideHandler);
    if (this.tagMenuEl) {
      this.tagMenuEl.remove();
      this.tagMenuEl = null;
    }
    if (this.cleanupCaptureTags) {
      this.cleanupCaptureTags();
      this.cleanupCaptureTags = null;
    }
    if (this.cleanupCaptureLinks) {
      this.cleanupCaptureLinks();
      this.cleanupCaptureLinks = null;
    }
    if (this.cleanupCaptureHighlight) {
      this.cleanupCaptureHighlight();
      this.cleanupCaptureHighlight = null;
    }
    if (this.cleanupCaptureShortcut) {
      this.cleanupCaptureShortcut();
      this.cleanupCaptureShortcut = null;
    }
    this.plugin.onMemosClosed(this);
  }

  addIconBtn(parent, icon, label, onClick) {
    const btn = parent.createEl("button", {
      cls: "gm-icon-btn clickable-icon",
      attr: { "aria-label": label, type: "button", "data-tip": label },
    });
    setIcon(btn, icon);
    btn.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      onClick(evt);
    });
    return btn;
  }

  makeMoreItem(parent, icon, label, onClick) {
    const btn = parent.createEl("button", { cls: "gm-more-item", attr: { type: "button" } });
    const ico = btn.createSpan({ cls: "gm-more-item-icon" });
    setIcon(ico, icon);
    btn.createSpan({ cls: "gm-more-item-label", text: label });
    btn.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      onClick();
    });
    return btn;
  }

  toggleMoreMenu(evt) {
    if (evt) evt.stopPropagation();
    if (!this.moreMenuEl) return;
    this.closeTagMenu();
    this.closeCardMenu();
    this.moreMenuEl.classList.toggle("is-open");
  }

  closeTagMenu() {
    if (this.tagMenuEl) this.tagMenuEl.classList.remove("is-open");
  }

  openTagMenu() {
    if (!this.tagMenuEl) return;
    this.closeMoreMenu();
    this.closeCardMenu();
    const el = this.tagMenuEl;
    el.empty();
    const entries = Array.from((this._tagCounts || new Map()).entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    );
    for (const [tag, count] of entries) {
      const row = el.createDiv({ cls: "gm-tag-row" + (this.activeTag === tag ? " is-active" : "") });
      const main = row.createEl("button", {
        cls: "gm-tag-row-label",
        attr: { type: "button", "aria-label": t("筛选标签 #" + tag, "Filter by #" + tag) },
      });
      main.createSpan({ cls: "gm-tag-row-name", text: "#" + tag });
      main.createSpan({ cls: "gm-tag-row-count", text: String(count) });
      main.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        this.activeTag = tag;
        this.closeTagMenu();
        this._revealActiveTag = true;
        this.render();
      });
      const editBtn = row.createEl("button", {
        cls: "gm-tag-row-btn",
        attr: { type: "button", "aria-label": t("编辑标签", "Edit tag"), "data-tip": t("编辑标签", "Edit tag") },
      });
      setIcon(editBtn, "pencil");
      editBtn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        this.closeTagMenu();
        this.openTagRename(tag);
      });
      const delBtn = row.createEl("button", {
        cls: "gm-tag-row-btn is-danger",
        attr: { type: "button", "aria-label": t("删除标签", "Delete tag"), "data-tip": t("删除标签", "Delete tag") },
      });
      setIcon(delBtn, "trash-2");
      delBtn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        this.closeTagMenu();
        this.confirmDeleteTag(tag);
      });
    }
    el.classList.add("is-open");
    const btn = this.tagMoreBtnEl;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      const width = 224;
      const maxH = Math.min(280, window.innerHeight - 16);
      el.style.width = width + "px";
      el.style.maxHeight = maxH + "px";
      el.style.left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) + "px";
      const height = Math.min(el.scrollHeight, maxH);
      let top = rect.bottom + 6;
      if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
      el.style.top = top + "px";
    }
  }

  openTagRename(oldTag) {
    new MemoTagRenameModal(this.app, oldTag, async (nextTag) => {
      const res = await this.renameTag(oldTag, nextTag);
      if (res.failed > 0) {
        new Notice(t("部分小记保存失败，请重试", "Some memos failed to save. Please try again."));
      } else if (res.count > 0) {
        new Notice(t("已重命名标签 #" + oldTag + " → #" + nextTag, "Renamed #" + oldTag + " → #" + nextTag));
      }
    }).open();
  }

  confirmDeleteTag(tag) {
    const affected = new Set();
    const childTags = new Set();
    for (const m of this.memos || []) {
      if (!m) continue;
      for (const t of extractMemoTags(m.body)) {
        if (!tagHasPrefix(t, tag)) continue;
        affected.add(m);
        if (t !== tag) childTags.add(t);
      }
    }
    const total = affected.size;
    const hasChildren = childTags.size > 0;
    new MemoConfirmModal(this.app, {
      title: t("删除标签 #" + tag + "？", "Delete #" + tag + "?"),
      message: hasChildren
        ? t(
            "会从 " + total + " 条小记的正文中移除 #" + tag + " 及其 " + childTags.size + " 个子标签，小记本身会保留。",
            "This removes #" + tag + " and its " + childTags.size + " child tag(s) from " + total + " memo(s); the memos themselves stay."
          )
        : t(
            "会从 " + total + " 条小记的正文中移除这个标签，小记本身会保留。",
            "This removes the tag from " + total + " memo(s); the memos themselves stay."
          ),
      confirmText: t("删除标签", "Delete tag"),
      onConfirm: async () => {
        const res = await this.removeTag(tag);
        if (res.failed > 0) {
          new Notice(t("部分小记保存失败，请重试", "Some memos failed to save. Please try again."));
        } else if (res.count > 0) {
          new Notice(t("已删除标签 #" + tag, "Deleted tag #" + tag));
        }
      },
    }).open();
  }

  async renameTag(oldTag, newTag) {
    const affected = (this.memos || []).filter((m) => memoMatchesTag(m, oldTag));
    let count = 0;
    let failed = 0;
    for (const memo of affected) {
      const nextBody = rewriteMemoTag(memo.body, oldTag, newTag);
      if (nextBody === memo.body) continue;
      const ok = await this.plugin.updateMemoBody(memo, nextBody);
      if (ok) count++;
      else failed++;
    }
    if (this.activeTag && tagHasPrefix(this.activeTag, oldTag)) {
      this.activeTag = newTag + this.activeTag.slice(oldTag.length);
    }
    await this.refresh();
    return { count, failed };
  }

  async removeTag(tag) {
    const affected = (this.memos || []).filter((m) => memoMatchesTag(m, tag));
    let count = 0;
    let failed = 0;
    for (const memo of affected) {
      const nextBody = rewriteMemoTag(memo.body, tag, null);
      if (nextBody === memo.body) continue;
      const ok = await this.plugin.updateMemoBody(memo, nextBody);
      if (ok) count++;
      else failed++;
    }
    if (this.activeTag && tagHasPrefix(this.activeTag, tag)) this.activeTag = null;
    await this.refresh();
    return { count, failed };
  }

  toggleTagMenu() {
    if (this.tagMenuEl && this.tagMenuEl.classList.contains("is-open")) this.closeTagMenu();
    else this.openTagMenu();
  }

  closeMoreMenu() {
    if (this.moreMenuEl) this.moreMenuEl.classList.remove("is-open");
  }

  focusInput() {
    if (this.captureInput && !this.showArchived) {
      try {
        this.captureInput.focus();
      } catch (e) {
        /* 忽略 */
      }
    }
  }

  syncSearchClear() {
    if (!this.searchClearBtn) return;
    this.searchClearBtn.style.display = this.searchQuery ? "" : "none";
  }

  openSearch() {
    if (!this.searchBarEl || !this.searchInput) return;
    this.closeMoreMenu();
    this.closeTagMenu();
    this.closeCardMenu();
    this.searchOpen = true;
    this.searchBarEl.style.display = "";
    if (this.searchBtn) this.searchBtn.classList.add("is-active");
    try {
      this.searchInput.focus();
      this.searchInput.select();
    } catch (e) {
      /* 忽略 */
    }
  }

  closeSearch() {
    if (this.searchInput) this.searchInput.value = "";
    this.searchQuery = "";
    this.searchOpen = false;
    if (this.searchBarEl) this.searchBarEl.style.display = "none";
    if (this.searchBtn) this.searchBtn.classList.remove("is-active");
    this.syncSearchClear();
    this.rerenderKeepScroll();
    if (!this.showArchived) this.focusInput();
  }

  setCaptureValue(text, persist) {
    if (!this.captureInput) return;
    const val = text || "";
    this.captureInput.value = val;
    if (persist !== false) this.plugin.setDraft(val);
    this.autoGrow();
    ensureCaretVisible(this.captureInput);
    this.updateSaveBtn();
    if (this.captureBackdrop) {
      this.renderEditorHighlight(this.captureInput, this.captureBackdrop);
      this.captureBackdrop.scrollTop = this.captureInput.scrollTop;
    }
  }

  autoGrow() {
    if (!this.captureInput) return;
    this.captureInput.style.height = "auto";
    const h = Math.min(Math.max(this.captureInput.scrollHeight || 46, 46), 140);
    this.captureInput.style.height = h + "px";
  }

  updateSaveBtn() {
    if (!this.saveBtn || !this.captureInput) return;
    const has = !!this.captureInput.value.trim();
    this.saveBtn.classList.toggle("has-value", has);
    this.saveBtn.setAttr("aria-label", has ? t("记下", "Save") : t("记下（先输入内容）", "Save (write something first)"));
  }

  replaceInputRange(input, start, end, text, selStart, selEnd) {
    if (!input) return;
    const val = input.value || "";
    const expected = val.slice(0, start) + text + val.slice(end);
    input.focus();
    let usedNative = false;
    let nativeInputSeen = false;
    const markInput = () => {
      nativeInputSeen = true;
    };
    input.addEventListener("input", markInput, true);
    try {
      input.setSelectionRange(start, end);
      usedNative = document.execCommand("insertText", false, text);
    } catch (e) {
      usedNative = false;
    }
    input.removeEventListener("input", markInput, true);
    const needsFallback = !usedNative || input.value !== expected;
    if (needsFallback) {
      input.value = expected;
    }
    const s = selStart == null ? start + text.length : selStart;
    const e = selEnd == null ? s : selEnd;
    try {
      input.setSelectionRange(s, e);
    } catch (e) {
      /* 忽略 */
    }
    if (!nativeInputSeen || needsFallback) {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  bindEditorShortcut(input) {
    const onWinKeydown = (evt) => {
      if (evt.target !== input) return;
      const mod = evt.metaKey || evt.ctrlKey;
      if (mod && !evt.altKey && !evt.shiftKey && String(evt.key).toLowerCase() === "b") {
        evt.preventDefault();
        evt.stopPropagation();
        this.applyMemoFormat(input, "bold");
      }
    };
    window.addEventListener("keydown", onWinKeydown, true);
    return () => window.removeEventListener("keydown", onWinKeydown, true);
  }

  handleEditorShortcut(evt, input) {
    if (!evt || !input) return false;
    const mod = evt.metaKey || evt.ctrlKey;
    if (mod && !evt.altKey && !evt.shiftKey && String(evt.key).toLowerCase() === "b") {
      evt.preventDefault();
      evt.stopPropagation();
      this.applyMemoFormat(input, "bold");
      return true;
    }
    if (evt.key === "Enter" && evt.shiftKey && !evt.isComposing && evt.keyCode !== 229) {
      const val = input.value || "";
      const start = input.selectionStart != null ? input.selectionStart : val.length;
      const end = input.selectionEnd != null ? input.selectionEnd : start;
      if (start !== end) return false;
      const lineStart = val.lastIndexOf("\n", start - 1) + 1;
      const nl = val.indexOf("\n", start);
      const lineEnd = nl === -1 ? val.length : nl;
      const line = val.slice(lineStart, lineEnd);
      const taskMatch = line.match(/^(\s*)([-*+])\s+\[[ xX]\](\s*)(.*)$/);
      if (taskMatch) {
        const indent = taskMatch[1];
        const marker = taskMatch[2];
        const prefixLen = line.length - taskMatch[4].length;
        if (start < lineStart + prefixLen) return false;
        const before = val.slice(lineStart + prefixLen, start);
        const after = val.slice(start, lineEnd);
        evt.preventDefault();
        evt.stopPropagation();
        if (!before.trim() && !after.trim()) {
          this.replaceInputRange(input, lineStart, start, "\n", lineStart + 1);
          return true;
        }
        const ins = "\n" + indent + marker + " [ ] ";
        this.replaceInputRange(input, start, start, ins, start + ins.length);
        return true;
      }
      const m = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
      if (!m) return false;
      const indent = m[1];
      const marker = m[2];
      const prefixLen = indent.length + marker.length + 1;
      if (start < lineStart + prefixLen) return false;
      const before = val.slice(lineStart + prefixLen, start);
      const after = val.slice(start, lineEnd);
      evt.preventDefault();
      evt.stopPropagation();
      if (!before.trim() && !after.trim()) {
        this.replaceInputRange(input, lineStart, start, "\n", lineStart + 1);
        return true;
      }
      const nextMarker = /^\d+\.$/.test(marker) ? parseInt(marker, 10) + 1 + "." : marker;
      const ins = "\n" + indent + nextMarker + " ";
      this.replaceInputRange(input, start, start, ins, start + ins.length);
      return true;
    }
    return false;
  }

  appendEditorTagHighlights(parent, src) {
    MEMO_TAG_RE.lastIndex = 0;
    let last = 0;
    let m;
    while ((m = MEMO_TAG_RE.exec(src)) !== null) {
      const raw = m[0];
      const clean = m[1].replace(/[，。,.!?！？；;：:、）)】\]]+$/g, "");
      if (!clean) continue;
      const start = m.index;
      if (start > last) parent.appendChild(document.createTextNode(src.slice(last, start)));
      parent.createSpan({ cls: "gm-editor-tag", text: "#" + clean });
      const tagLen = 1 + clean.length;
      if (raw.length > tagLen) parent.appendChild(document.createTextNode(raw.slice(tagLen)));
      last = start + raw.length;
    }
    if (last < src.length) parent.appendChild(document.createTextNode(src.slice(last)));
  }

  appendEditorInline(parent, src) {
    const str = src || "";
    const re = /\[\[[^\[\]\n]+\]\]|\*\*[^*\n]*\*\*|#[^\s#]+/g;
    let last = 0;
    let m;
    while ((m = re.exec(str)) !== null) {
      if (m.index > last) parent.appendChild(document.createTextNode(str.slice(last, m.index)));
      const tok = m[0];
      if (tok.startsWith("[[") && tok.endsWith("]]")) {
        parent.createSpan({ cls: "gm-editor-wikilink", text: tok });
      } else if (tok.length >= 4 && tok.startsWith("**") && tok.endsWith("**")) {
        parent.createSpan({ cls: "gm-editor-md-mark", text: "**" });
        const strong = parent.createSpan({ cls: "gm-editor-bold" });
        this.appendEditorTagHighlights(strong, tok.slice(2, -2));
        parent.createSpan({ cls: "gm-editor-md-mark", text: "**" });
      } else {
        const raw = tok;
        const clean = raw.slice(1).replace(/[，。,.!?！？；;：:、）)】\]]+$/g, "");
        if (clean) {
          parent.createSpan({ cls: "gm-editor-tag", text: "#" + clean });
          if (raw.length > 1 + clean.length) {
            parent.appendChild(document.createTextNode(raw.slice(1 + clean.length)));
          }
        } else {
          parent.appendChild(document.createTextNode(raw));
        }
      }
      last = m.index + tok.length;
    }
    if (last < str.length) parent.appendChild(document.createTextNode(str.slice(last)));
  }

  renderEditorHighlight(input, backdrop) {
    if (!input || !backdrop) return;
    backdrop.empty();
    const text = input.value || "";
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) backdrop.appendChild(document.createTextNode("\n"));
      const line = lines[i];
      const tm = line.match(/^(\s*)([-*+])(\s+)(\[[ xX]\])(\s*)(.*)$/);
      if (tm) {
        if (tm[1]) backdrop.appendChild(document.createTextNode(tm[1]));
        backdrop.createSpan({ cls: "gm-editor-list-mark", text: tm[2] });
        backdrop.appendChild(document.createTextNode(tm[3]));
        const checked = tm[4].toLowerCase() === "[x]";
        backdrop.createSpan({
          cls: "gm-editor-task-mark" + (checked ? " is-checked" : ""),
          text: tm[4],
        });
        if (tm[5]) backdrop.appendChild(document.createTextNode(tm[5]));
        this.appendEditorInline(backdrop, tm[6]);
      } else {
        const lm = line.match(/^(\s*)([-*+]|\d+\.)(\s+)/);
        if (lm) {
          if (lm[1]) backdrop.appendChild(document.createTextNode(lm[1]));
          backdrop.createSpan({ cls: "gm-editor-list-mark", text: lm[2] });
          backdrop.appendChild(document.createTextNode(lm[3]));
          this.appendEditorInline(backdrop, line.slice(lm[0].length));
        } else {
          this.appendEditorInline(backdrop, line);
        }
      }
    }
    backdrop.appendChild(document.createTextNode("\u200b"));
    backdrop.scrollTop = input.scrollTop;
    backdrop.scrollLeft = input.scrollLeft;
  }

  bindEditorHighlight(input, backdrop) {
    const sync = () => this.renderEditorHighlight(input, backdrop);
    const syncScroll = () => {
      backdrop.scrollTop = input.scrollTop;
      backdrop.scrollLeft = input.scrollLeft;
    };
    input.addEventListener("input", sync);
    input.addEventListener("scroll", syncScroll);
    sync();
    return () => {
      input.removeEventListener("input", sync);
      input.removeEventListener("scroll", syncScroll);
    };
  }

  makeFormatBar(parent, input) {
    const bar = parent.createDiv({ cls: "gm-format-bar" });
    const defs = [
      ["hash", t("添加标签", "Add tag"), "tag"],
      ["bold", t("加粗", "Bold"), "bold"],
      ["list", t("无序列表", "Bullet list"), "ul"],
      ["list-ordered", t("有序列表", "Numbered list"), "ol"],
      ["square-check", t("任务勾选", "Task checkbox"), "task"],
      ["brackets", t("双链", "Wikilink"), "link"],
    ];
    for (const [icon, label, kind] of defs) {
      const btn = bar.createEl("button", {
        cls: "gm-format-btn",
        attr: { type: "button", "aria-label": label, "data-tip": label },
      });
      setIcon(btn, icon);
      btn.addEventListener("mousedown", (evt) => {
        evt.preventDefault();
      });
      btn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        this.applyMemoFormat(input, kind);
      });
    }
    return bar;
  }

  applyMemoFormat(input, kind) {
    if (!input) return;
    const val = input.value || "";
    const start = input.selectionStart != null ? input.selectionStart : val.length;
    const end = input.selectionEnd != null ? input.selectionEnd : start;
    const commitRange = (from, to, replacement, selStart, selEnd) => {
      this.replaceInputRange(input, from, to, replacement, selStart, selEnd);
    };

    if (kind === "tag") {
      const sel = val.slice(start, end);
      if (sel && !/[\s#]/.test(sel)) {
        const ins = "#" + sel + " ";
        commitRange(start, end, ins, start + ins.length);
        return;
      }
      const needSpace = start > 0 && !/[\s，。、；：！？,.;:!?]/.test(val[start - 1]);
      const ins = (needSpace ? " " : "") + "#";
      commitRange(start, end, ins, start + ins.length);
      return;
    }

    if (kind === "bold") {
      if (end > start) {
        const sel = val.slice(start, end);
        const before = val.slice(0, start);
        const after = val.slice(end);
        if (before.endsWith("**") && after.startsWith("**")) {
          commitRange(start - 2, end + 2, sel, start - 2, end - 2);
          return;
        }
        if (sel.startsWith("**") && sel.endsWith("**") && sel.length >= 4) {
          const inner = sel.slice(2, -2);
          commitRange(start, end, inner, start, start + inner.length);
          return;
        }
        commitRange(start, end, "**" + sel + "**", start + 2, end + 2);
        return;
      }
      commitRange(start, end, "****", start + 2, start + 2);
      return;
    }

    if (kind === "link") {
      const sel = val.slice(start, end);
      if (sel.trim()) {
        const clean = sel.replace(/[\r\n]+/g, " ").trim();
        const ins = "[[" + clean + "]]";
        commitRange(start, end, ins, start + ins.length, start + ins.length);
        return;
      }
      commitRange(start, end, "[[]]", start + 2, start + 2);
      return;
    }

    if (kind === "task") {
      const lineStart = val.lastIndexOf("\n", start - 1) + 1;
      const nl = val.indexOf("\n", end);
      const lineEnd = nl === -1 ? val.length : nl;
      const block = val.slice(lineStart, lineEnd);
      if (!block.trim()) {
        const ins = "- [ ] ";
        commitRange(lineStart, lineEnd, ins, lineStart + ins.length, lineStart + ins.length);
        return;
      }
      const lines = block.split("\n");
      const nonEmpty = lines.filter((l) => l.trim());
      const isTask = /^\s*[-*+]\s+\[[ xX]\]\s+/;
      const allTask = nonEmpty.length > 0 && nonEmpty.every((l) => isTask.test(l));
      const nextLines = lines.map((l) => {
        if (!l.trim()) return l;
        const indent = (l.match(/^\s*/) || [""])[0];
        const body = l
          .slice(indent.length)
          .replace(/^(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/, "");
        return allTask ? indent + body : indent + "- [ ] " + body;
      });
      const nextBlock = nextLines.join("\n");
      const newEnd = lineStart + nextBlock.length;
      commitRange(lineStart, lineEnd, nextBlock, newEnd, newEnd);
      return;
    }

    if (kind === "ul" || kind === "ol") {
      const lineStart = val.lastIndexOf("\n", start - 1) + 1;
      const nl = val.indexOf("\n", end);
      const lineEnd = nl === -1 ? val.length : nl;
      const block = val.slice(lineStart, lineEnd);
      if (!block.trim()) {
        const ins = kind === "ul" ? "- " : "1. ";
        const caret = lineStart + ins.length;
        commitRange(lineStart, lineEnd, ins, caret, caret);
        return;
      }
      const lines = block.split("\n");
      const nonEmpty = lines.filter((l) => l.trim());
      if (kind === "ul") {
        const allUl = nonEmpty.length > 0 && nonEmpty.every((l) => /^\s*[-*+]\s+/.test(l));
        const nextLines = lines.map((l) => {
          if (!l.trim()) return l;
          if (allUl) return l.replace(/^(\s*)[-*+]\s+/, "$1");
          const indent = (l.match(/^\s*/) || [""])[0];
          const body = l.slice(indent.length).replace(/^(?:\d+\.\s+|[-*+]\s+)/, "");
          return indent + "- " + body;
        });
        const nextBlock = nextLines.join("\n");
        const newEnd = lineStart + nextBlock.length;
        commitRange(lineStart, lineEnd, nextBlock, newEnd, newEnd);
        return;
      }
      const allOl = nonEmpty.length > 0 && nonEmpty.every((l) => /^\s*\d+\.\s+/.test(l));
      let n = 1;
      const nextLines = lines.map((l) => {
        if (!l.trim()) return l;
        if (allOl) return l.replace(/^(\s*)\d+\.\s+/, "$1");
        const indent = (l.match(/^\s*/) || [""])[0];
        const body = l.slice(indent.length).replace(/^(?:\d+\.\s+|[-*+]\s+)/, "");
        return indent + (n++) + ". " + body;
      });
      const nextBlock = nextLines.join("\n");
      const newEnd = lineStart + nextBlock.length;
      commitRange(lineStart, lineEnd, nextBlock, newEnd, newEnd);
    }
  }

  getKnownTags() {
    const counts = new Map();
    const addTag = (raw) => {
      const t = String(raw || "").replace(/^#/, "");
      if (!t) return;
      for (const name of [t, ...tagAncestors(t)]) counts.set(name, (counts.get(name) || 0) + 1);
    };
    for (const m of this.memos || []) {
      for (const t of m.tags || []) addTag(t);
    }
    const cache = this.app.metadataCache;
    if (cache && typeof cache.getTags === "function") {
      const vaultTags = cache.getTags() || {};
      for (const raw of Object.keys(vaultTags)) addTag(raw);
    }
    return Array.from(counts.keys()).sort(
      (a, b) => (counts.get(b) - counts.get(a)) || a.localeCompare(b, "zh")
    );
  }

  bindTagAutocomplete(input) {
    let pop = null;
    let matches = [];
    let items = [];
    let activeIndex = 0;
    let tokenStart = 0;
    let tokenEnd = 0;
    let open = false;

    const ensurePop = () => {
      if (!pop) pop = document.body.createDiv({ cls: "gm-tag-pop" });
      return pop;
    };
    const hide = () => {
      open = false;
      matches = [];
      items = [];
      if (pop) pop.style.display = "none";
    };
    const pick = (tag) => {
      if (!tag) return;
      const end = Math.max(tokenEnd, input.selectionEnd != null ? input.selectionEnd : tokenEnd);
      const caret = tokenStart + 1 + tag.length + 1;
      hide();
      this.replaceInputRange(input, tokenStart, end, "#" + tag + " ", caret, caret);
    };
    const updateActive = () => {
      items.forEach((it, i) => it.classList.toggle("is-active", i === activeIndex));
    };
    const getCaretPoint = (atPos) => {
      const rect = input.getBoundingClientRect();
      const cs = window.getComputedStyle(input);
      const mirror = document.createElement("div");
      for (const prop of [
        "fontFamily",
        "fontSize",
        "fontWeight",
        "fontStyle",
        "lineHeight",
        "letterSpacing",
        "textAlign",
        "paddingTop",
        "paddingRight",
        "paddingBottom",
        "paddingLeft",
        "borderTopWidth",
        "borderRightWidth",
        "borderBottomWidth",
        "borderLeftWidth",
        "boxSizing",
        "textTransform",
        "wordSpacing",
      ]) {
        mirror.style[prop] = cs[prop];
      }
      mirror.style.position = "fixed";
      mirror.style.visibility = "hidden";
      mirror.style.pointerEvents = "none";
      mirror.style.left = rect.left + "px";
      mirror.style.top = rect.top + "px";
      mirror.style.width = rect.width + "px";
      mirror.style.height = "auto";
      mirror.style.whiteSpace = "pre-wrap";
      mirror.style.overflowWrap = "break-word";
      mirror.style.wordBreak = "break-word";
      const pos =
        atPos != null
          ? atPos
          : input.selectionStart != null
          ? input.selectionStart
          : input.value.length;
      mirror.textContent = input.value.slice(0, pos);
      const marker = document.createElement("span");
      marker.textContent = "\u200b";
      mirror.appendChild(marker);
      document.body.appendChild(mirror);
      const mr = marker.getBoundingClientRect();
      const caretLeft = mr.left - input.scrollLeft;
      const caretTop = mr.top - input.scrollTop;
      const caretBottom = caretTop + Math.max(mr.height, parseFloat(cs.lineHeight) || 18);
      mirror.remove();
      return { left: caretLeft, top: caretTop, bottom: caretBottom, rect };
    };
    const renderPop = () => {
      if (!open || !matches.length) {
        hide();
        return;
      }
      const el = ensurePop();
      el.empty();
      items = [];
      matches.forEach((tag, i) => {
        const item = el.createDiv({
          cls: "gm-tag-pop-item" + (i === activeIndex ? " is-active" : ""),
        });
        item.createSpan({ cls: "gm-tag-pop-hash", text: "#" });
        item.createSpan({ cls: "gm-tag-pop-label", text: tag });
        item.addEventListener("mousedown", (evt) => {
          evt.preventDefault();
          evt.stopPropagation();
          pick(tag);
        });
        items.push(item);
      });
      el.style.display = "flex";
      const pt = getCaretPoint(tokenStart);
      const width = Math.min(Math.max(150, pt.rect.width), 240);
      el.style.width = width + "px";
      const left = Math.max(8, Math.min(pt.left - 2, window.innerWidth - width - 8));
      el.style.left = left + "px";
      const ph = el.offsetHeight || matches.length * 30 + 10;
      let top = pt.bottom + 3;
      if (top + ph > window.innerHeight - 8) top = Math.max(8, pt.top - ph - 3);
      el.style.top = top + "px";
    };
    const update = () => {
      if (input.disabled || input.readOnly) {
        hide();
        return;
      }
      const pos = input.selectionStart != null ? input.selectionStart : input.value.length;
      const before = input.value.slice(0, pos);
      const m = before.match(/(?:^|\s)#([^\s#]*)$/);
      if (!m) {
        hide();
        return;
      }
      const q = m[1].toLowerCase();
      const filtered = this.getKnownTags().filter((t) => !q || t.toLowerCase().includes(q));
      filtered.sort((a, b) => {
        const as = q && a.toLowerCase().startsWith(q) ? 0 : 1;
        const bs = q && b.toLowerCase().startsWith(q) ? 0 : 1;
        return as - bs;
      });
      matches = filtered.slice(0, 8);
      if (!matches.length) {
        hide();
        return;
      }
      tokenStart = pos - m[1].length - 1;
      tokenEnd = pos;
      activeIndex = 0;
      open = true;
      renderPop();
    };
    const onKeydown = (evt) => {
      if (!open || !matches.length) return;
      if (evt.key === "ArrowDown") {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        activeIndex = (activeIndex + 1) % matches.length;
        updateActive();
      } else if (evt.key === "ArrowUp") {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        activeIndex = (activeIndex - 1 + matches.length) % matches.length;
        updateActive();
      } else if (
        evt.key === "Tab" ||
        (evt.key === "Enter" && !evt.isComposing && evt.keyCode !== 229)
      ) {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        pick(matches[activeIndex]);
      } else if (evt.key === "Escape") {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        hide();
      }
    };
    const onOutside = (evt) => {
      if (!open) return;
      if (evt.target === input || (pop && pop.contains(evt.target))) return;
      hide();
    };
    const onBlur = () => {
      setTimeout(() => {
        if (open && document.activeElement !== input) hide();
      }, 120);
    };
    const onWindowBlur = () => hide();

    const onScroll = () => {
      if (open && matches.length) renderPop();
    };
    input.addEventListener("keydown", onKeydown);
    input.addEventListener("input", update);
    input.addEventListener("click", update);
    input.addEventListener("scroll", onScroll);
    input.addEventListener("blur", onBlur);
    document.addEventListener("mousedown", onOutside, true);
    window.addEventListener("blur", onWindowBlur);

    return () => {
      hide();
      input.removeEventListener("keydown", onKeydown);
      input.removeEventListener("input", update);
      input.removeEventListener("click", update);
      input.removeEventListener("scroll", onScroll);
      input.removeEventListener("blur", onBlur);
      document.removeEventListener("mousedown", onOutside, true);
      window.removeEventListener("blur", onWindowBlur);
      if (pop) {
        pop.remove();
        pop = null;
      }
    };
  }

  bindWikilinkAutocomplete(input) {
    let pop = null;
    let matches = [];
    let items = [];
    let activeIndex = 0;
    let tokenStart = 0;
    let tokenEnd = 0;
    let open = false;

    const ensurePop = () => {
      if (!pop) pop = document.body.createDiv({ cls: "gm-tag-pop gm-link-pop" });
      return pop;
    };
    const hide = () => {
      open = false;
      matches = [];
      items = [];
      if (pop) pop.style.display = "none";
    };
    const getContext = (pos) => {
      const before = input.value.slice(0, pos);
      const openIdx = before.lastIndexOf("[[");
      if (openIdx === -1) return null;
      if (before.indexOf("]]", openIdx + 2) !== -1) return null;
      const query = before.slice(openIdx + 2);
      if (/[\n\[\]|]/.test(query)) return null;
      const after = input.value.slice(pos);
      const closeIdx = after.indexOf("]]");
      let end = pos;
      if (closeIdx !== -1) {
        const between = after.slice(0, closeIdx);
        if (!/[\n\[\]]/.test(between)) end = pos + closeIdx + 2;
      }
      return { start: openIdx, end, query };
    };
    const linkTargetFor = (file) => {
      const files = this.app.vault.getMarkdownFiles ? this.app.vault.getMarkdownFiles() : [];
      const duplicates = files.filter((f) => f.basename === file.basename).length > 1;
      const target = duplicates ? file.path.replace(/\.md$/i, "") : file.basename;
      return "[[" + target + "]]";
    };
    const pick = (file) => {
      if (!file) return;
      const link = linkTargetFor(file);
      const caretx = tokenStart + link.length;
      hide();
      this.replaceInputRange(input, tokenStart, tokenEnd, link, caretx, caretx);
    };
    const updateActive = () => {
      items.forEach((it, i) => it.classList.toggle("is-active", i === activeIndex));
    };
    const getCaretPoint = (atPos) => {
      const rect = input.getBoundingClientRect();
      const cs = window.getComputedStyle(input);
      const mirror = document.createElement("div");
      for (const prop of [
        "fontFamily",
        "fontSize",
        "fontWeight",
        "fontStyle",
        "lineHeight",
        "letterSpacing",
        "textAlign",
        "paddingTop",
        "paddingRight",
        "paddingBottom",
        "paddingLeft",
        "borderTopWidth",
        "borderRightWidth",
        "borderBottomWidth",
        "borderLeftWidth",
        "boxSizing",
        "textTransform",
        "wordSpacing",
      ]) {
        mirror.style[prop] = cs[prop];
      }
      mirror.style.position = "fixed";
      mirror.style.visibility = "hidden";
      mirror.style.pointerEvents = "none";
      mirror.style.left = rect.left + "px";
      mirror.style.top = rect.top + "px";
      mirror.style.width = rect.width + "px";
      mirror.style.height = "auto";
      mirror.style.whiteSpace = "pre-wrap";
      mirror.style.overflowWrap = "break-word";
      mirror.style.wordBreak = "break-word";
      const pos =
        atPos != null
          ? atPos
          : input.selectionStart != null
          ? input.selectionStart
          : input.value.length;
      mirror.textContent = input.value.slice(0, pos);
      const marker = document.createElement("span");
      marker.textContent = "\u200b";
      mirror.appendChild(marker);
      document.body.appendChild(mirror);
      const mr = marker.getBoundingClientRect();
      const caretLeft = mr.left - input.scrollLeft;
      const caretTop = mr.top - input.scrollTop;
      const caretBottom = caretTop + Math.max(mr.height, parseFloat(cs.lineHeight) || 18);
      mirror.remove();
      return { left: caretLeft, top: caretTop, bottom: caretBottom, rect };
    };
    const renderPop = () => {
      if (!open || !matches.length) {
        hide();
        return;
      }
      const el = ensurePop();
      el.empty();
      items = [];
      matches.forEach((file, i) => {
        const item = el.createDiv({
          cls: "gm-tag-pop-item" + (i === activeIndex ? " is-active" : ""),
        });
        item.setAttr("title", file.path);
        const icon = item.createSpan({ cls: "gm-link-pop-icon" });
        setIcon(icon, "file-text");
        item.createSpan({ cls: "gm-tag-pop-label", text: file.basename });
        item.addEventListener("mousedown", (evt) => {
          evt.preventDefault();
          evt.stopPropagation();
          pick(file);
        });
        items.push(item);
      });
      el.style.display = "flex";
      const pt = getCaretPoint(tokenStart);
      const width = Math.min(Math.max(170, pt.rect.width), 240);
      el.style.width = width + "px";
      const left = Math.max(8, Math.min(pt.left - 2, window.innerWidth - width - 8));
      el.style.left = left + "px";
      const ph = el.offsetHeight || matches.length * 30 + 10;
      let top = pt.bottom + 3;
      if (top + ph > window.innerHeight - 8) top = Math.max(8, pt.top - ph - 3);
      el.style.top = top + "px";
    };
    const update = () => {
      if (input.disabled || input.readOnly) {
        hide();
        return;
      }
      const pos = input.selectionStart != null ? input.selectionStart : input.value.length;
      const ctx = getContext(pos);
      if (!ctx) {
        hide();
        return;
      }
      const q = ctx.query.trim().toLowerCase();
      const files = this.app.vault.getMarkdownFiles ? this.app.vault.getMarkdownFiles() : [];
      const scored = [];
      for (const file of files) {
        const base = file.basename.toLowerCase();
        const path = file.path.toLowerCase();
        let score = -1;
        if (!q) score = 0;
        else if (base === q) score = 0;
        else if (base.startsWith(q)) score = 1;
        else if (base.includes(q)) score = 2;
        else if (path.includes(q)) score = 3;
        if (score < 0) continue;
        scored.push({ file, score });
      }
      scored.sort(
        (a, b) =>
          a.score - b.score ||
          a.file.basename.length - b.file.basename.length ||
          a.file.basename.localeCompare(b.file.basename)
      );
      matches = scored.slice(0, 8).map((x) => x.file);
      if (!matches.length) {
        hide();
        return;
      }
      tokenStart = ctx.start;
      tokenEnd = ctx.end;
      activeIndex = 0;
      open = true;
      renderPop();
    };
    const onKeydown = (evt) => {
      if (!open || !matches.length) return;
      if (evt.key === "ArrowDown") {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        activeIndex = (activeIndex + 1) % matches.length;
        updateActive();
      } else if (evt.key === "ArrowUp") {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        activeIndex = (activeIndex - 1 + matches.length) % matches.length;
        updateActive();
      } else if (
        evt.key === "Tab" ||
        (evt.key === "Enter" && !evt.isComposing && evt.keyCode !== 229)
      ) {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        pick(matches[activeIndex]);
      } else if (evt.key === "Escape") {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        hide();
      }
    };
    const onOutside = (evt) => {
      if (!open) return;
      if (evt.target === input || (pop && pop.contains(evt.target))) return;
      hide();
    };
    const onBlur = () => {
      setTimeout(() => {
        if (open && document.activeElement !== input) hide();
      }, 120);
    };
    const onWindowBlur = () => hide();
    const onScroll = () => {
      if (open && matches.length) renderPop();
    };
    input.addEventListener("keydown", onKeydown);
    input.addEventListener("input", update);
    input.addEventListener("click", update);
    input.addEventListener("scroll", onScroll);
    input.addEventListener("blur", onBlur);
    document.addEventListener("mousedown", onOutside, true);
    window.addEventListener("blur", onWindowBlur);

    return () => {
      hide();
      input.removeEventListener("keydown", onKeydown);
      input.removeEventListener("input", update);
      input.removeEventListener("click", update);
      input.removeEventListener("scroll", onScroll);
      input.removeEventListener("blur", onBlur);
      document.removeEventListener("mousedown", onOutside, true);
      window.removeEventListener("blur", onWindowBlur);
      if (pop) {
        pop.remove();
        pop = null;
      }
    };
  }

  async refresh() {
    this.memos = await this.plugin.loadMemos();
    if (this.expandedPath && !this.memos.some((m) => m.path === this.expandedPath)) {
      this.expandedPath = null;
    }
    this.render();
  }

  async submitMemo() {
    const text = (this.captureInput.value || "").trim();
    if (!text) return;
    const ok = await this.plugin.createMemo(text);
    if (ok) {
      this.plugin.clearDraft();
      this.setCaptureValue("", false);
      await this.refresh();
      this.focusInput();
    }
  }

  render() {
    this.closeCardMenu();
    const prevTagScrollLeft = this.tagScrollEl ? this.tagScrollEl.scrollLeft : 0;
    const all = this.memos || [];
    const pool = all.filter((m) => !!m.archived === this.showArchived);
    const query = (this.searchQuery || "").trim().toLowerCase();
    const tokens = query ? query.split(/\s+/).filter((tok) => tok && tok !== "#") : [];

    // 标签统计（含从嵌套标签派生的父标签，按小记去重）
    const tagCounts = collectTagCounts(pool);
    if (this.activeTag && !tagCounts.has(this.activeTag)) this.activeTag = null;
    let filtered = this.activeTag ? pool.filter((m) => memoMatchesTag(m, this.activeTag)) : pool;
    if (tokens.length) {
      filtered = filtered.filter((m) => {
        const body = (m.body || "").toLowerCase();
        const tags = (m.tags || []).map((t) => t.toLowerCase());
        return tokens.every((tok) => {
          if (tok.startsWith("#")) {
            const t = tok.slice(1);
            return !!t && tags.some((tag) => tagHasPrefix(tag, t));
          }
          return body.includes(tok) || tags.some((t) => t.includes(tok));
        });
      });
    }

    // 排序：置顶在前，其余按创建时间倒序
    const sorted = filtered.slice().sort((a, b) => {
      const pa = a.pinned && !this.showArchived ? 1 : 0;
      const pb = b.pinned && !this.showArchived ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return (b.createdMs || 0) - (a.createdMs || 0);
    });

    if (this.defaultCollapseItem) this.defaultCollapseItem.classList.toggle("is-active", !this.expandAll);
    if (this.defaultFullItem) this.defaultFullItem.classList.toggle("is-active", this.expandAll);

    // 顶栏
    this.titleEl.setText(t("小记", "Jot Memos"));
    const visibleCount = this.activeTag || tokens.length ? sorted.length : pool.length;
    this.countEl.setText(t(visibleCount + " 条", visibleCount === 1 ? "1 memo" : visibleCount + " memos"));
    this.archiveBtn.classList.toggle("is-active", this.showArchived);
    const archiveLabel = this.showArchived ? t("返回小记", "Back to memos") : t("查看归档", "View archive");
    this.archiveBtn.setAttr("aria-label", archiveLabel);
    this.archiveBtn.setAttr("data-tip", archiveLabel);
    setIcon(this.archiveIconEl, this.showArchived ? "arrow-left" : "archive");
    this.captureEl.style.display = this.showArchived ? "none" : "";

    // 标签栏
    this.tagBarEl.empty();
    this._tagCounts = tagCounts;
    this.tagMoreBtnEl = null;
    if (tagCounts.size > 0) {
      this.tagBarEl.style.display = "";
      this.tagBarEl.classList.remove("has-overflow");
      const scroll = this.tagBarEl.createDiv({ cls: "gm-tag-scroll" });
      this.tagScrollEl = scroll;
      const chips = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      this.makeTagChip(scroll, t("全部", "All"), null, !this.activeTag);
      for (const [tag, count] of chips) {
        this.makeTagChip(scroll, "#" + tag, tag, this.activeTag === tag, count);
      }
      const moreBtn = this.tagBarEl.createEl("button", {
        cls: "gm-tag-more",
        attr: { type: "button", "aria-label": t("全部标签", "All tags"), "data-tip": t("全部标签", "All tags") },
      });
      setIcon(moreBtn, "chevron-down");
      moreBtn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        this.toggleTagMenu();
      });
      this.tagMoreBtnEl = moreBtn;
      // 重绘后恢复原来的横向滚动位置，避免点击标签时整排标签跳动
      scroll.scrollLeft = prevTagScrollLeft;
      const updateOverflowUI = () => {
        if (!this.tagScrollEl) return;
        const overflowing = this.tagScrollEl.scrollWidth > this.tagScrollEl.clientWidth + 1;
        this.tagBarEl.classList.toggle("has-overflow", overflowing);
      };
      scroll.addEventListener(
        "wheel",
        (evt) => {
          if (scroll.scrollWidth <= scroll.clientWidth + 1) return;
          if (Math.abs(evt.deltaY) > Math.abs(evt.deltaX)) {
            evt.preventDefault();
            scroll.scrollLeft += evt.deltaY;
          }
        },
        { passive: false }
      );
      requestAnimationFrame(updateOverflowUI);
      const revealActive = !!this._revealActiveTag;
      this._revealActiveTag = false;
      if (revealActive && this.activeTag) {
        requestAnimationFrame(() => {
          const activeChip = scroll.querySelector(".gm-tag-chip.is-active");
          if (!activeChip) return;
          const chipRect = activeChip.getBoundingClientRect();
          const scrollRect = scroll.getBoundingClientRect();
          const margin = 16;
          if (chipRect.left < scrollRect.left + margin) {
            scroll.scrollLeft = Math.max(0, scroll.scrollLeft - (scrollRect.left + margin - chipRect.left));
          } else if (chipRect.right > scrollRect.right - margin) {
            scroll.scrollLeft += chipRect.right - (scrollRect.right - margin);
          }
        });
      }
    } else {
      this.tagBarEl.style.display = "none";
      this.tagBarEl.classList.remove("has-overflow");
      this.closeTagMenu();
    }

    // 列表
    this.listEl.empty();
    this._anyCardExpanded = false;
    if (!sorted.length) {
      this._listOverflow = false;
      this.listEl.classList.remove("is-overflowing");
      this.syncFloatVisibility();
      const searching = tokens.length > 0;
      const empty = this.listEl.createDiv({ cls: "gm-empty" });
      const ico = empty.createDiv({ cls: "gm-empty-icon" });
      setIcon(ico, searching ? "search" : this.showArchived ? "archive" : "sticky-note");
      empty.createDiv({
        cls: "gm-empty-title",
        text: searching
          ? this.showArchived
            ? t("归档里没有匹配的小记", "No matching archived memos")
            : t("没有找到匹配的小记", "No matching memos")
          : this.showArchived
          ? t("归档里还没有小记", "No archived memos yet")
          : this.activeTag
          ? t("这个标签下还没有小记", "No memos with this tag yet")
          : t("还没有小记", "No memos yet"),
      });
      empty.createDiv({
        cls: "gm-empty-desc",
        text: searching
          ? t("换个关键词，或清空搜索。", "Try another keyword, or clear the search.")
          : this.showArchived
          ? t("归档的小记会收在这里，随时可以还原。", "Archived memos live here and can be restored anytime.")
          : t("上面写一句，回车就记下了。", "Write something above and press Enter to save it."),
      });
      return;
    }

    for (const m of sorted) this.renderCard(m);
    this._listOverflow = this.listEl.scrollHeight > this.listEl.clientHeight + 4;
    this.listEl.classList.toggle("is-overflowing", this._listOverflow);
    this.syncFloatVisibility();
  }

  syncFloatVisibility() {
    if (!this.floatCollapseBtn) return;
    if (this._editingCard) {
      this.floatCollapseBtn.style.display = "none";
      return;
    }
    const show = !!this._anyCardExpanded && !!this._listOverflow;
    this.floatCollapseBtn.style.display = show ? "" : "none";
  }

  findCardEl(path) {
    if (!this.listEl || !path) return null;
    const cards = this.listEl.querySelectorAll(".gm-card");
    for (const c of cards) {
      if (c.dataset && c.dataset.path === path) return c;
    }
    return null;
  }

  rerenderKeepScroll() {
    const st = this.listEl ? this.listEl.scrollTop : 0;
    this.render();
    if (this.listEl) this.listEl.scrollTop = st;
  }

  expandCard(path) {
    this.expandedPath = path;
    this.rerenderKeepScroll();
  }

  collapseSingleCard(path) {
    if (!this.expandAll) return;
    this.collapsedPaths.add(path);
    this.rerenderKeepScroll();
  }

  expandCollapsedCard(path) {
    if (!this.expandAll) return;
    this.collapsedPaths.delete(path);
    this.rerenderKeepScroll();
  }

  collapseExpanded() {
    const targetPath = this.expandedPath;
    const wasExpandAll = this.expandAll;
    const st = this.listEl ? this.listEl.scrollTop : 0;
    this.expandAll = false;
    this.expandedPath = null;
    this.collapsedPaths.clear();
    if (wasExpandAll) {
      this.plugin.settings.defaultFullText = false;
      this.plugin.saveSettings();
    }
    this.render();
    if (targetPath) {
      const card = this.findCardEl(targetPath);
      if (card) {
        card.scrollIntoView({ block: "nearest" });
        return;
      }
    }
    if (this.listEl) this.listEl.scrollTop = st;
  }

  makeTagChip(parent, label, tag, active, count) {
    const chip = parent.createEl("button", {
      cls: "gm-tag-chip" + (active ? " is-active" : ""),
      attr: { type: "button" },
    });
    chip.createSpan({ text: label });
    if (typeof count === "number") chip.createSpan({ cls: "gm-tag-count", text: String(count) });
    chip.addEventListener("click", () => {
      this.activeTag = tag;
      this._revealActiveTag = false;
      this.render();
    });
  }

  renderCard(m) {
    const card = this.listEl.createDiv({
      cls: "gm-card" + (m.pinned && !this.showArchived ? " is-pinned" : ""),
    });
    card.dataset.path = m.path || "";

    const bodyEl = card.createDiv({ cls: "gm-card-text" });
    this.renderTextWithTags(bodyEl, m.body, m);

    const isLong = bodyEl.scrollHeight > 228;
    const expanded = this.expandAll ? !this.collapsedPaths.has(m.path) : this.expandedPath === m.path;
    if (isLong) {
      card.classList.add(expanded ? "is-expanded" : "is-collapsed");
      if (expanded) this._anyCardExpanded = true;
    }

    const foot = card.createDiv({ cls: "gm-card-foot" });
    card.addEventListener("dblclick", (evt) => {
      const t = evt.target;
      if (t && t.closest && t.closest("button, a, input, textarea, .gm-inline-tag, .gm-wikilink, .gm-card-editor")) return;
      evt.preventDefault();
      evt.stopPropagation();
      this.startEditCard(card, m, bodyEl, foot);
    });

    const meta = foot.createDiv({ cls: "gm-card-meta" });
    if (m.pinned && !this.showArchived) {
      const pinIco = meta.createSpan({ cls: "gm-card-pin" });
      setIcon(pinIco, "pin");
    }
    meta.createSpan({ cls: "gm-card-time", text: fmtMemoTime(m.createdMs) });

    if (isLong) {
      const toggleBtn = meta.createEl("button", {
        cls: expanded ? "gm-card-collapse" : "gm-card-expand",
        attr: { type: "button" },
      });
      const toggleIco = toggleBtn.createSpan({ cls: "gm-card-expand-icon" });
      setIcon(toggleIco, expanded ? "chevron-up" : "chevron-down");
      toggleBtn.createSpan({ text: expanded ? t("收起", "Collapse") : t("展开", "Expand") });
      toggleBtn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        if (this.expandAll) {
          if (expanded) this.collapseSingleCard(m.path);
          else this.expandCollapsedCard(m.path);
        } else if (expanded) {
          this.collapseExpanded();
        } else {
          this.expandCard(m.path);
        }
      });
    }

    const actions = foot.createDiv({ cls: "gm-card-actions" });
    if (!this.showArchived) {
      this.addCardBtn(
        actions,
        m.pinned ? "pin-off" : "pin",
        m.pinned ? t("取消置顶", "Unpin") : t("置顶", "Pin"),
        m.pinned,
        async () => {
          await this.plugin.toggleMemoPin(m);
          await this.refresh();
        }
      );
    }
    this.addCardBtn(
      actions,
      this.showArchived ? "rotate-ccw" : "archive",
      this.showArchived ? t("取消归档", "Unarchive") : t("归档", "Archive"),
      false,
      async () => {
        await this.plugin.toggleMemoArchive(m);
        await this.refresh();
      }
    );
    const moreBtn = this.addCardBtn(
      actions,
      "more-horizontal",
      t("更多操作", "More actions"),
      false,
      () => this.toggleCardMenu(m, moreBtn)
    );
    moreBtn.classList.add("gm-card-more");
    let hoverOpenTimer = null;
    const cancelHoverOpen = () => {
      if (hoverOpenTimer) {
        clearTimeout(hoverOpenTimer);
        hoverOpenTimer = null;
      }
    };
    moreBtn.addEventListener("mouseenter", () => {
      if (this._cardMenu && this._cardMenuAnchor === moreBtn) return;
      cancelHoverOpen();
      hoverOpenTimer = setTimeout(() => {
        hoverOpenTimer = null;
        if (this._cardMenu && this._cardMenuAnchor === moreBtn) return;
        this.openCardMenu(m, moreBtn, true);
      }, 110);
    });
    moreBtn.addEventListener("mouseleave", cancelHoverOpen);
  }

  toggleCardMenu(memo, anchor) {
    if (this._cardMenu && this._cardMenuAnchor === anchor) {
      if (this._cardMenu.openedByHover) {
        this._cardMenu.openedByHover = false;
        return;
      }
      this.closeCardMenu();
      return;
    }
    this.openCardMenu(memo, anchor, false);
  }

  openCardMenu(memo, anchor, fromHover) {
    if (this._cardMenu && this._cardMenuAnchor === anchor) {
      if (!fromHover) this._cardMenu.openedByHover = false;
      return;
    }
    this.closeCardMenu();
    this.closeMoreMenu();
    this.closeTagMenu();
    const menu = document.body.createDiv({ cls: "gm-more-menu gm-card-menu is-open" });
    const addItem = (icon, label, fn, extraCls) => {
      const item = this.makeMoreItem(menu, icon, label, () => {
        this.closeCardMenu();
        fn();
      });
      if (extraCls) item.classList.add(extraCls);
      return item;
    };
    addItem("pencil", t("编辑", "Edit"), () => {
      const card = this.findCardEl(memo.path);
      if (!card || card.classList.contains("is-editing")) return;
      const bodyEl = card.querySelector(".gm-card-text");
      const footEl = card.querySelector(".gm-card-foot");
      if (bodyEl && footEl) this.startEditCard(card, memo, bodyEl, footEl);
    });
    addItem("pencil-line", t("在主编辑区打开", "Open in main editor"), () => {
      this.plugin.openNoteInMain(memo.file);
    });
    addItem("share-2", t("分享", "Share"), () => {
      this.openShareMemo(memo);
    });
    menu.createDiv({ cls: "gm-more-sep" });
    addItem("trash-2", t("删除", "Delete"), () => this.confirmDeleteMemo(memo), "is-danger");

    const rect = anchor.getBoundingClientRect();
    const mr = menu.getBoundingClientRect();
    let left = Math.min(rect.right - mr.width, window.innerWidth - 8);
    left = Math.max(8, left);
    let top = rect.bottom + 6;
    if (top + mr.height > window.innerHeight - 8) top = Math.max(8, rect.top - mr.height - 6);
    menu.style.left = left + "px";
    menu.style.top = top + "px";

    const onDown = (evt) => {
      if (menu.contains(evt.target) || anchor.contains(evt.target)) return;
      this.closeCardMenu();
    };
    const onKey = (evt) => {
      if (evt.key === "Escape") this.closeCardMenu();
    };
    const onScroll = () => this.closeCardMenu();
    let hoverTimer = null;
    const cancelHoverClose = () => {
      if (hoverTimer) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
    };
    const scheduleHoverClose = () => {
      cancelHoverClose();
      hoverTimer = setTimeout(() => {
        hoverTimer = null;
        if (menu.matches(":hover") || anchor.matches(":hover")) return;
        this.closeCardMenu();
      }, 220);
    };
    anchor.addEventListener("mouseleave", scheduleHoverClose);
    anchor.addEventListener("mouseenter", cancelHoverClose);
    menu.addEventListener("mouseleave", scheduleHoverClose);
    menu.addEventListener("mouseenter", cancelHoverClose);
    document.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, true);
    anchor.classList.add("is-open");
    anchor.setAttribute("aria-expanded", "true");
    this._cardMenu = {
      menu,
      anchor,
      onDown,
      onKey,
      onScroll,
      scheduleHoverClose,
      cancelHoverClose,
      openedByHover: !!fromHover,
    };
    this._cardMenuAnchor = anchor;
  }

  closeCardMenu() {
    if (!this._cardMenu) return;
    const { menu, anchor, onDown, onKey, onScroll, scheduleHoverClose, cancelHoverClose } = this._cardMenu;
    cancelHoverClose();
    anchor.removeEventListener("mouseleave", scheduleHoverClose);
    anchor.removeEventListener("mouseenter", cancelHoverClose);
    menu.removeEventListener("mouseleave", scheduleHoverClose);
    menu.removeEventListener("mouseenter", cancelHoverClose);
    document.removeEventListener("mousedown", onDown, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", onScroll);
    window.removeEventListener("scroll", onScroll, true);
    menu.remove();
    if (this._cardMenuAnchor) {
      this._cardMenuAnchor.classList.remove("is-open");
      this._cardMenuAnchor.removeAttribute("aria-expanded");
    }
    this._cardMenu = null;
    this._cardMenuAnchor = null;
  }

  confirmDeleteMemo(memo) {
    const raw = (memo.body || "").replace(/\s+/g, " ").trim();
    const preview = raw.length > 80 ? raw.slice(0, 80) + "…" : raw;
    new MemoConfirmModal(this.app, {
      title: t("删除这条小记？", "Delete this memo?"),
      message: this.plugin.getDeleteHint(),
      preview,
      confirmText: t("删除", "Delete"),
      onConfirm: async () => {
        await this.plugin.deleteMemo(memo);
        await this.refresh();
      },
    }).open();
  }

  openShareMemo(memo) {
    if (!memo) return;
    new MemoShareModal(this.app, this.plugin, memo).open();
  }

  async startEditCard(card, memo, bodyEl, footEl) {
    if (card.classList.contains("is-editing") || this._startingEdit) return;
    if (this._activeEdit) {
      this._startingEdit = true;
      const ok = await this._activeEdit.finish();
      this._startingEdit = false;
      if (!ok) {
        if (this._activeEdit) this._activeEdit.focus();
        return;
      }
      const freshCard = this.findCardEl(memo.path);
      if (!freshCard) return;
      const freshBody = freshCard.querySelector(".gm-card-text");
      const freshFoot = freshCard.querySelector(".gm-card-foot");
      if (freshBody && freshFoot) this.startEditCard(freshCard, memo, freshBody, freshFoot);
      return;
    }
    card.classList.add("is-editing");
    bodyEl.style.display = "none";
    footEl.style.display = "none";
    const toggleBtns = card.querySelectorAll(".gm-card-expand, .gm-card-collapse");
    toggleBtns.forEach((b) => (b.style.display = "none"));
    this._editingCard = true;
    this.syncFloatVisibility();

    const editor = card.createDiv({ cls: "gm-card-editor" });
    const inputWrap = editor.createDiv({ cls: "gm-editor-wrap" });
    const input = inputWrap.createEl("textarea", {
      cls: "gm-card-editor-input",
      attr: { rows: "1" },
    });
    const backdrop = inputWrap.createDiv({
      cls: "gm-editor-backdrop",
      attr: { "aria-hidden": "true" },
    });
    input.value = memo.body || "";
    const cleanupHighlight = this.bindEditorHighlight(input, backdrop);
    const cleanupTags = this.bindTagAutocomplete(input);
    const cleanupLinks = this.bindWikilinkAutocomplete(input);
    const cleanupShortcut = this.bindEditorShortcut(input);

    const foot = editor.createDiv({ cls: "gm-card-editor-foot" });
    this.makeFormatBar(foot, input);
    const btns = foot.createDiv({ cls: "gm-card-editor-btns" });
    const cancelBtn = btns.createEl("button", { cls: "gm-edit-btn", text: t("取消", "Cancel"), attr: { type: "button" } });
    const saveBtn = btns.createEl("button", { cls: "gm-edit-btn mod-accent", text: t("保存", "Save"), attr: { type: "button" } });

    const grow = () => {
      input.style.height = "auto";
      input.style.height = Math.min(Math.max(input.scrollHeight || 46, 46), 260) + "px";
      ensureCaretVisible(input);
      if (backdrop) backdrop.scrollTop = input.scrollTop;
    };
    grow();

    let done = false;
    const close = () => {
      if (done) return;
      done = true;
      cleanupTags();
      cleanupLinks();
      cleanupHighlight();
      cleanupShortcut();
      this._editingCard = false;
      if (this._activeEdit && this._activeEdit.card === card) this._activeEdit = null;
      editor.remove();
      card.classList.remove("is-editing");
      bodyEl.style.display = "";
      footEl.style.display = "";
      toggleBtns.forEach((b) => (b.style.display = ""));
      this.syncFloatVisibility();
    };
    const save = async () => {
      if (done) return false;
      const next = (input.value || "").trim();
      if (!next) {
        new Notice(t("小记不能为空", "Memo cannot be empty"));
        input.focus();
        return false;
      }
      if (next === (memo.body || "").trim()) {
        close();
        return true;
      }
      done = true;
      const ok = await this.plugin.updateMemoBody(memo, next);
      if (!ok) {
        done = false;
        input.focus();
        return false;
      }
      cleanupTags();
      cleanupLinks();
      cleanupHighlight();
      cleanupShortcut();
      this._editingCard = false;
      if (this._activeEdit && this._activeEdit.card === card) this._activeEdit = null;
      await this.refresh();
      return true;
    };
    const finish = async () => {
      const next = (input.value || "").trim();
      if (next === (memo.body || "").trim()) {
        close();
        return true;
      }
      return await save();
    };

    this._activeEdit = {
      card,
      focus: () => {
        try {
          input.focus();
        } catch (e) {
          /* 忽略 */
        }
      },
      finish,
    };

    input.addEventListener("input", grow);
    input.addEventListener("keydown", (evt) => {
      if (this.handleEditorShortcut(evt, input)) return;
      if (evt.key === "Escape") {
        evt.preventDefault();
        evt.stopPropagation();
        close();
        return;
      }
      if (evt.key === "Enter" && !evt.shiftKey && !evt.isComposing && evt.keyCode !== 229) {
        evt.preventDefault();
        save();
      }
    });
    cancelBtn.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      close();
    });
    saveBtn.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      save();
    });
    editor.addEventListener("dblclick", (evt) => evt.stopPropagation());

    input.focus();
    const len = input.value.length;
    try {
      input.setSelectionRange(len, len);
    } catch (e) {
      /* 忽略 */
    }
    ensureCaretVisible(input);
    if (backdrop) backdrop.scrollTop = input.scrollTop;
  }

  addCardBtn(parent, icon, label, active, onClick, extraCls) {
    const btn = parent.createEl("button", {
      cls: "gm-card-btn clickable-icon" + (active ? " is-active" : "") + (extraCls ? " " + extraCls : ""),
      attr: { "aria-label": label, type: "button", "data-tip": label },
    });
    setIcon(btn, icon);
    btn.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      onClick();
    });
    return btn;
  }

  renderSegmentsWithTags(el, src) {
    MEMO_TAG_RE.lastIndex = 0;
    let last = 0;
    let m;
    while ((m = MEMO_TAG_RE.exec(src)) !== null) {
      const rawTag = m[0];
      const clean = m[1].replace(/[，。,.!?！？；;：:、）)】\]]+$/g, "");
      const trailing = rawTag.length - 1 - clean.length;
      const start = m.index;
      if (start > last) el.appendChild(document.createTextNode(src.slice(last, start)));
      if (clean && !/^\d+$/.test(clean)) {
        const tagText = src.slice(start, start + 1 + clean.length);
        const span = el.createSpan({ cls: "gm-inline-tag", text: tagText });
        span.addEventListener("click", (evt) => {
          evt.preventDefault();
          evt.stopPropagation();
          this.activeTag = clean;
          this.render();
        });
        if (trailing > 0) {
          el.appendChild(document.createTextNode(src.slice(start + 1 + clean.length, start + rawTag.length)));
        }
      } else {
        el.appendChild(document.createTextNode(rawTag));
      }
      last = start + rawTag.length;
    }
    if (last < src.length) el.appendChild(document.createTextNode(src.slice(last)));
  }

  renderMemoWikilink(el, raw, memo) {
    const inner = raw.slice(2, -2).trim();
    if (!inner) {
      el.appendChild(document.createTextNode(raw));
      return;
    }
    const pipe = inner.indexOf("|");
    const targetPart = (pipe >= 0 ? inner.slice(0, pipe) : inner).trim();
    const alias = pipe >= 0 ? inner.slice(pipe + 1).trim() : "";
    const display = alias || targetPart || raw;
    const sourcePath = memo && memo.path ? memo.path : "";
    const fileTarget = targetPart.split("#")[0].trim();
    let resolved = !fileTarget;
    if (fileTarget) {
      try {
        resolved = !!this.app.metadataCache.getFirstLinkpathDest(fileTarget, sourcePath);
      } catch (e) {
        resolved = true;
      }
    }
    const span = el.createSpan({
      cls: "gm-wikilink" + (resolved ? "" : " is-unresolved"),
      text: display,
    });
    span.setAttr("title", raw);
    span.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      try {
        this.app.workspace.openLinkText(targetPart, sourcePath, false);
      } catch (e) {
        /* 忽略 */
      }
    });
  }

  async toggleMemoTask(memo, lineIndex, checked) {
    if (!memo) return false;
    const lines = String(memo.body || "").replace(/\r\n/g, "\n").split("\n");
    const line = lines[lineIndex];
    if (typeof line !== "string") return false;
    const re = /^(\s*)([-*+])(\s+)\[[ xX]\]/;
    if (!re.test(line)) return false;
    lines[lineIndex] = line.replace(re, (m, indent, marker, space) => {
      return indent + marker + space + (checked ? "[x]" : "[ ]");
    });
    return await this.plugin.updateMemoBody(memo, lines.join("\n"));
  }

  renderInlineMd(el, src, memo) {
    const str = src || "";
    const tokenRe = /\[\[[^\[\]\n]+\]\]|\*\*([^*\n]+)\*\*/g;
    let last = 0;
    let m;
    while ((m = tokenRe.exec(str)) !== null) {
      if (m.index > last) this.renderSegmentsWithTags(el, str.slice(last, m.index));
      if (m[0].startsWith("[[")) {
        this.renderMemoWikilink(el, m[0], memo);
      } else {
        const strong = el.createEl("strong");
        this.renderInlineMd(strong, m[1], memo);
      }
      last = m.index + m[0].length;
    }
    if (last < str.length) this.renderSegmentsWithTags(el, str.slice(last));
  }

  renderTextWithTags(el, text, memo) {
    const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const task = line.match(/^(\s*)[-*+]\s+\[([ xX])\]\s*(.*)$/);
      if (task) {
        const checked = task[2].toLowerCase() === "x";
        const row = el.createDiv({
          cls: "gm-md-line gm-md-task-item" + (checked ? " is-checked" : ""),
        });
        const taskIndent = Math.min(5, Math.floor((task[1] || "").replace(/\t/g, "  ").length / 2));
        if (taskIndent) row.style.paddingLeft = taskIndent * 16 + "px";
        const box = row.createEl("button", {
          cls: "gm-md-task-box" + (checked ? " is-checked" : ""),
          attr: {
            type: "button",
            role: "checkbox",
            "aria-checked": checked ? "true" : "false",
            "aria-label": checked ? t("标记为未完成", "Mark as incomplete") : t("标记为已完成", "Mark as complete"),
          },
        });
        if (checked) setIcon(box, "check");
        box.addEventListener("click", async (evt) => {
          evt.preventDefault();
          evt.stopPropagation();
          if (!memo || box.disabled) return;
          box.disabled = true;
          const st = this.listEl ? this.listEl.scrollTop : 0;
          const ok = await this.toggleMemoTask(memo, i, !checked);
          if (!ok) {
            box.disabled = false;
            return;
          }
          await this.refresh();
          if (this.listEl) this.listEl.scrollTop = st;
        });
        box.addEventListener("dblclick", (evt) => evt.stopPropagation());
        const content = row.createDiv({ cls: "gm-md-li-content" });
        this.renderInlineMd(content, task[3], memo);
        continue;
      }
      const ul = line.match(/^(\s*)[-*+]\s+(.*)$/);
      const ol = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
      if (ul || ol) {
        const kind = ul ? "gm-md-ul-item" : "gm-md-ol-item";
        const indentText = (ul ? ul[1] : ol[1]) || "";
        const level = Math.min(5, Math.floor(indentText.replace(/\t/g, "  ").length / 2));
        const row = el.createDiv({ cls: "gm-md-line gm-md-list-item " + kind });
        if (level) row.style.paddingLeft = level * 16 + "px";
        const marker = row.createSpan({
          cls: "gm-md-marker",
          text: ul ? "" : ol[2] + ".",
        });
        const content = row.createDiv({ cls: "gm-md-li-content" });
        this.renderInlineMd(content, ul ? ul[2] : ol[3], memo);
        if (marker) marker.setAttr("aria-hidden", "true");
      } else if (!line) {
        el.createDiv({ cls: "gm-md-line gm-md-blank" });
      } else {
        const row = el.createDiv({ cls: "gm-md-line" });
        this.renderInlineMd(row, line, memo);
      }
    }
  }
}

/* ------------------------------------------------------------------ 全局速记弹窗 */

class MemoQuickCaptureModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this._saving = false;
    this._cleanups = [];
  }

  onOpen() {
    this.modalEl.addClass("gm-quick-modal");
    this.titleEl.setText(t("记一条", "New memo"));

    const host = Object.create(MemosView.prototype);
    host.app = this.app;
    host.plugin = this.plugin;
    host.memos = this.plugin.memosView ? this.plugin.memosView.memos : this.plugin._lastMemos || [];
    this._host = host;

    const wrap = this.contentEl.createDiv({ cls: "gm-quick-editor gm-editor-wrap" });
    this.input = wrap.createEl("textarea", {
      cls: "gm-quick-input gm-capture-input",
      attr: { rows: "1", placeholder: t("记点什么…", "Jot something…") },
    });
    this.backdrop = wrap.createDiv({ cls: "gm-editor-backdrop", attr: { "aria-hidden": "true" } });

    this._cleanups.push(host.bindEditorHighlight(this.input, this.backdrop));
    this._cleanups.push(host.bindTagAutocomplete(this.input));
    this._cleanups.push(host.bindWikilinkAutocomplete(this.input));
    this._cleanups.push(host.bindEditorShortcut(this.input));

    const foot = this.contentEl.createDiv({ cls: "gm-quick-foot" });
    host.makeFormatBar(foot, this.input);
    this.saveBtn = foot.createEl("button", {
      cls: "gm-capture-btn",
      attr: { type: "button", "aria-label": t("记下", "Save") },
    });
    setIcon(this.saveBtn, "arrow-up");

    const autoGrow = () => {
      if (!this.input) return;
      this.input.style.height = "auto";
      const h = Math.min(Math.max(this.input.scrollHeight || 72, 72), 260);
      this.input.style.height = h + "px";
    };
    const updateSaveBtn = () => {
      if (!this.saveBtn || !this.input) return;
      const has = !!this.input.value.trim();
      this.saveBtn.classList.toggle("has-value", has);
      this.saveBtn.setAttr("aria-label", has ? t("记下", "Save") : t("记下（先输入内容）", "Save (write something first)"));
    };

    const draft = this.plugin.settings.quickDraft || "";
    if (draft) {
      this.input.value = draft;
      host.renderEditorHighlight(this.input, this.backdrop);
    }
    autoGrow();
    ensureCaretVisible(this.input);
    updateSaveBtn();

    this.input.addEventListener("input", () => {
      autoGrow();
      ensureCaretVisible(this.input);
      if (this.backdrop) this.backdrop.scrollTop = this.input.scrollTop;
      updateSaveBtn();
      this.plugin.setQuickDraft(this.input.value);
    });
    this.input.addEventListener("keydown", (evt) => {
      if (host.handleEditorShortcut(evt, this.input)) return;
      if (evt.key === "Enter" && !evt.shiftKey && !evt.isComposing && evt.keyCode !== 229) {
        evt.preventDefault();
        this.submit();
      }
    });
    this.saveBtn.addEventListener("click", () => this.submit());

    window.setTimeout(() => {
      try {
        if (this.input) {
          this.input.focus();
          const len = this.input.value.length;
          this.input.setSelectionRange(len, len);
          ensureCaretVisible(this.input);
          if (this.backdrop) this.backdrop.scrollTop = this.input.scrollTop;
        }
      } catch (e) {
        /* 忽略 */
      }
    }, 0);
  }

  async submit() {
    if (this._saving || !this.input) return;
    const text = (this.input.value || "").trim();
    if (!text) return;
    this._saving = true;
    const ok = await this.plugin.createMemo(text);
    this._saving = false;
    if (!ok) return;

    this.plugin.clearQuickDraft();
    const view = this.plugin.memosView;
    if (view) await view.refresh();
    this.close();
  }

  onClose() {
    for (const fn of this._cleanups) {
      try {
        if (typeof fn === "function") fn();
      } catch (e) {
        /* 忽略 */
      }
    }
    this._cleanups = [];
    this.input = null;
    this.backdrop = null;
    this.saveBtn = null;
  }
}

function renderShortcutGroups(parent, groups) {
  for (const group of groups || []) {
    const sec = parent.createDiv({ cls: "gm-shortcuts-group" });
    sec.createDiv({ cls: "gm-shortcuts-group-title", text: group.title });
    for (const item of group.items || []) {
      const row = sec.createDiv({ cls: "gm-shortcut-row" });
      row.createSpan({ cls: "gm-shortcut-label", text: item.label });
      const keys = row.createDiv({ cls: "gm-shortcut-keys" });
      if (item.keys && item.keys.length) {
        for (const key of item.keys) keys.createEl("kbd", { cls: "gm-kbd", text: key });
      } else {
        keys.createSpan({ cls: "gm-shortcut-unset", text: t("未设置", "Not set") });
      }
    }
  }
}

class MemoShortcutsModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    this.modalEl.addClass("gm-shortcuts-modal");
    this.titleEl.setText(t("快捷键", "Shortcuts"));
    const body = this.contentEl.createDiv({ cls: "gm-shortcuts" });
    renderShortcutGroups(body, this.plugin.getShortcutGroups());
    const foot = this.contentEl.createDiv({ cls: "gm-shortcuts-foot" });
    foot.createDiv({
      cls: "gm-shortcuts-tip",
      text: t(
        "可在「设置 → 快捷键」搜索“小记”修改。",
        "Edit these in Settings → Hotkeys by searching “Jot Memos”."
      ),
    });
    const btn = foot.createEl("button", {
      cls: "gm-shortcuts-btn",
      text: t("修改快捷键", "Change shortcuts"),
      attr: { type: "button" },
    });
    btn.addEventListener("click", () => {
      this.close();
      this.plugin.openHotkeySettings();
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

/* ------------------------------------------------------------------ 插件 */

class GlobalMemosPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this.memosView = null;
    this.memoRefreshTimer = 0;

    this.registerView(MEMOS_VIEW_TYPE, (leaf) => new MemosView(leaf, this));

    this.addRibbonIcon("sticky-note", t("小记：打开 / 收起", "Jot Memos: open / close"), () => this.toggleMemosPanel(false));

    this.addCommand({
      id: "open-memos-panel",
      name: t("打开 / 收起小记面板", "Open / close memos panel"),
      callback: () => this.toggleMemosPanel(false),
    });
    this.addCommand({
      id: "quick-memo",
      name: t("快速记一条小记", "Quick memo"),
      hotkeys: [{ modifiers: ["Mod", "Shift"], key: "M" }],
      callback: () => this.openQuickCapture(),
    });
    this.addCommand({
      id: "search-memos",
      name: t("搜索小记", "Search memos"),
      callback: async () => {
        await this.openMemosPanel(false);
        if (this.memosView) this.memosView.openSearch();
      },
    });

    this.addSettingTab(new MemosSettingTab(this.app, this));

    // 小记文件变动 → 刷新小记面板
    this.registerEvent(
      this.app.vault.on("create", (f) => {
        if (this.isMemoFile(f)) this.scheduleMemosRefresh();
      })
    );
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (this.isMemoFile(f)) this.scheduleMemosRefresh();
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (f) => {
        if (this.isMemoFile(f)) this.scheduleMemosRefresh();
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (f, oldPath) => {
        if (this.isMemoFile(f) || this.isMemoPath(oldPath)) this.scheduleMemosRefresh();
      })
    );
    this.registerEvent(this.app.workspace.on("layout-change", () => this.dedupeMemos()));
    this.app.workspace.onLayoutReady(() => {
      if (!this._folderConfigured) this.ensureMemoFolder();
    });
  }

  onunload() {
    if (this.memoRefreshTimer) clearTimeout(this.memoRefreshTimer);
    this.memoRefreshTimer = 0;
    if (this._draftTimer) {
      clearTimeout(this._draftTimer);
      this._draftTimer = 0;
      this.saveSettings();
    }
    if (this._quickDraftTimer) {
      clearTimeout(this._quickDraftTimer);
      this._quickDraftTimer = 0;
      this.saveSettings();
    }
  }

  async loadSettings() {
    const data = await this.loadData();
    this._folderConfigured = !!(data && data.memoFolder && String(data.memoFolder).trim());
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data || {});
    if (!this.settings.memoFolder || !String(this.settings.memoFolder).trim()) {
      this.settings.memoFolder = DEFAULT_SETTINGS.memoFolder;
    }
    if (!["auto", "zh", "en"].includes(this.settings.language)) {
      this.settings.language = DEFAULT_SETTINGS.language;
    }
    if (!SHARE_TEMPLATES.some((tpl) => tpl.id === this.settings.shareTemplate)) {
      this.settings.shareTemplate = DEFAULT_SETTINGS.shareTemplate;
    }
    applyUiLanguage(this.settings.language);
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async rebuildOpenViews() {
    if (!this.memosView || typeof this.memosView.rebuildUi !== "function") return;
    try {
      await this.memosView.rebuildUi();
    } catch (e) {
      /* 忽略 */
    }
  }

  setDraft(text) {
    const val = text || "";
    if ((this.settings.captureDraft || "") === val) return;
    this.settings.captureDraft = val;
    if (this._draftTimer) clearTimeout(this._draftTimer);
    this._draftTimer = window.setTimeout(() => {
      this._draftTimer = 0;
      this.saveSettings();
    }, 300);
  }

  clearDraft() {
    if (this._draftTimer) {
      clearTimeout(this._draftTimer);
      this._draftTimer = 0;
    }
    this.settings.captureDraft = "";
    this.saveSettings();
  }

  setQuickDraft(text) {
    const val = text || "";
    if ((this.settings.quickDraft || "") === val) return;
    this.settings.quickDraft = val;
    if (this._quickDraftTimer) clearTimeout(this._quickDraftTimer);
    this._quickDraftTimer = window.setTimeout(() => {
      this._quickDraftTimer = 0;
      this.saveSettings();
    }, 300);
  }

  clearQuickDraft() {
    if (this._quickDraftTimer) {
      clearTimeout(this._quickDraftTimer);
      this._quickDraftTimer = 0;
    }
    this.settings.quickDraft = "";
    this.saveSettings();
  }

  openQuickCapture() {
    if (document.querySelector(".modal.gm-quick-modal")) return;
    new MemoQuickCaptureModal(this.app, this).open();
  }

  openShortcuts() {
    if (document.querySelector(".modal.gm-shortcuts-modal")) return;
    new MemoShortcutsModal(this.app, this).open();
  }

  openHotkeySettings() {
    try {
      const setting = this.app.setting;
      if (setting && typeof setting.open === "function") setting.open();
      if (setting && typeof setting.openTabById === "function") setting.openTabById("hotkeys");
    } catch (e) {
      new Notice(t("打开快捷键设置失败：", "Failed to open hotkey settings: ") + ((e && e.message) || e));
    }
  }

  refreshCommandLabels() {
    try {
      const commands = this.app.commands && this.app.commands.commands;
      if (!commands) return;
      const id = this.manifest.id;
      const labels = {
        "open-memos-panel": t("打开 / 收起小记面板", "Open / close memos panel"),
        "quick-memo": t("快速记一条小记", "Quick memo"),
        "search-memos": t("搜索小记", "Search memos"),
      };
      for (const [suffix, name] of Object.entries(labels)) {
        const cmd = commands[`${id}:${suffix}`];
        if (cmd) cmd.name = name;
      }
    } catch (e) {
      /* 忽略 */
    }
  }

  getCommandShortcutKeys(commandId) {
    try {
      const hm = this.app.hotkeyManager;
      if (hm && typeof hm.printHotkeyForCommand === "function") {
        const text = hm.printHotkeyForCommand(commandId);
        if (text && String(text).trim()) {
          return String(text)
            .trim()
            .split(/\s+/)
            .map((part) => part.replace(/\+/g, ""))
            .filter(Boolean);
        }
      }
    } catch (e) {
      /* 回退到命令自带的默认快捷键 */
    }
    const cmd = this.app.commands && this.app.commands.commands && this.app.commands.commands[commandId];
    const hotkeys = cmd && Array.isArray(cmd.hotkeys) ? cmd.hotkeys : null;
    const hk = hotkeys && hotkeys.length ? hotkeys[0] : null;
    if (!hk || !hk.key) return [];
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || "");
    const map = isMac
      ? { Mod: "⌘", Cmd: "⌘", Meta: "⌘", Shift: "⇧", Alt: "⌥", Ctrl: "⌃" }
      : { Mod: "Ctrl", Cmd: "Ctrl", Meta: "Win", Shift: "Shift", Alt: "Alt", Ctrl: "Ctrl" };
    const mods = Array.isArray(hk.modifiers) ? hk.modifiers : [];
    return mods.map((m) => map[m] || m).concat([hk.key]);
  }

  getShortcutGroups() {
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || "");
    const mod = isMac ? "⌘" : "Ctrl";
    const id = this.manifest.id;
    return [
      {
        title: t("面板与速记", "Panel & quick capture"),
        items: [
          { label: t("快速记一条小记", "Quick memo"), keys: this.getCommandShortcutKeys(`${id}:quick-memo`) },
          { label: t("打开 / 收起小记面板", "Open / close memos panel"), keys: this.getCommandShortcutKeys(`${id}:open-memos-panel`) },
          { label: t("搜索小记", "Search memos"), keys: this.getCommandShortcutKeys(`${id}:search-memos`) },
        ],
      },
      {
        title: t("输入与编辑", "Writing & editing"),
        items: [
          { label: t("记下 / 保存", "Save memo"), keys: ["Enter"] },
          { label: t("换行 / 列表与任务续行", "New line / continue list or task"), keys: ["Shift", "Enter"] },
          { label: t("加粗", "Bold"), keys: [mod, "B"] },
          { label: t("取消编辑 / 关闭搜索 / 关闭弹窗", "Cancel edit / close search / close modal"), keys: ["Esc"] },
          { label: t("标签 / 双链联想选择", "Select tag / wikilink suggestion"), keys: ["↑", "↓"] },
          { label: t("补全标签或双链", "Accept tag or wikilink suggestion"), keys: ["Enter", "Tab"] },
        ],
      },
    ];
  }

  /* ---------------- 面板生命周期 ---------------- */

  async onMemosOpen(view) {
    this.memosView = view;
    if (!this._folderConfigured) await this.ensureMemoFolder();
    await view.refresh();
  }

  onMemosClosed(view) {
    if (this.memosView === view) this.memosView = null;
  }

  async openMemosPanel(focusInput) {
    let leaf = this.app.workspace.getLeavesOfType(MEMOS_VIEW_TYPE)[0] || null;
    if (!leaf) {
      const ws = this.app.workspace;
      if (typeof ws.ensureSideLeaf === "function") {
        try {
          leaf = await ws.ensureSideLeaf(MEMOS_VIEW_TYPE, "right", { active: true, reveal: true });
        } catch (e) {
          leaf = null;
        }
      }
      if (!leaf) {
        leaf = ws.getRightLeaf(false);
        if (!leaf) return;
        await leaf.setViewState({ type: MEMOS_VIEW_TYPE, active: true });
      }
    }
    try {
      this.app.workspace.revealLeaf(leaf);
    } catch (e) {
      /* 忽略 */
    }
    if (leaf && leaf.view instanceof MemosView) {
      this.memosView = leaf.view;
      await leaf.view.refresh();
      if (focusInput) leaf.view.focusInput();
    }
    window.setTimeout(() => this.dedupeMemos(), 400);
  }

  toggleMemosPanel(focusInput) {
    const leaf = this.app.workspace.getLeavesOfType(MEMOS_VIEW_TYPE)[0];
    if (!leaf) {
      this.openMemosPanel(focusInput);
      return;
    }
    if (this.isLeafVisible(leaf)) {
      this.setRightSidebar(false);
    } else {
      try {
        this.app.workspace.revealLeaf(leaf);
      } catch (e) {
        /* 忽略 */
      }
      if (leaf.view instanceof MemosView) {
        this.memosView = leaf.view;
        leaf.view.refresh().then(() => {
          if (focusInput) leaf.view.focusInput();
        });
      }
    }
  }

  dedupeMemos() {
    const leaves = this.app.workspace.getLeavesOfType(MEMOS_VIEW_TYPE);
    if (!leaves || leaves.length <= 1) return;
    let keep = null;
    if (this.memosView && leaves.includes(this.memosView.leaf)) keep = this.memosView.leaf;
    if (!keep) keep = leaves.find((l) => this.isLeafVisible(l)) || leaves[0];
    for (const l of leaves) {
      if (l === keep) continue;
      try {
        l.detach();
      } catch (e) {
        /* 忽略 */
      }
    }
    if (keep.view instanceof MemosView) this.memosView = keep.view;
  }

  isLeafVisible(leaf) {
    const view = leaf && leaf.view;
    if (!view || !view.containerEl) return false;
    if (!view.containerEl.isConnected) return false;
    const rs = this.app.workspace.rightSplit;
    if (!rs || rs.collapsed) return false;
    return view.containerEl.offsetParent !== null;
  }

  setRightSidebar(open) {
    const rs = this.app.workspace.rightSplit;
    if (open) {
      if (rs && rs.collapsed) this.app.commands.executeCommandById("app:toggle-right-sidebar");
      return;
    }
    if (rs && !rs.collapsed) {
      if (typeof this.app.commands.executeCommandById === "function") {
        this.app.commands.executeCommandById("app:toggle-right-sidebar");
      } else {
        rs.collapsed = true;
      }
    }
  }

  /* ---------------- 小记数据 ---------------- */

  memoFolderPath() {
    const raw = normalizePath((this.settings.memoFolder || "小记").trim() || "小记");
    return raw.replace(/^\/+|\/+$/g, "") || "小记";
  }

  async ensureMemoFolder() {
    const folder = this.memoFolderPath();
    let dir = this.app.vault.getAbstractFileByPath(folder);
    if (dir instanceof TFolder) return dir;
    try {
      await this.app.vault.createFolder(folder);
    } catch (e) {
      /* 可能已被并发创建，稍后重新读取 */
    }
    dir = this.app.vault.getAbstractFileByPath(folder);
    return dir instanceof TFolder ? dir : null;
  }

  isMemoPath(path) {
    if (typeof path !== "string") return false;
    const f = this.memoFolderPath();
    return path === f || path.startsWith(f + "/");
  }

  isMemoFile(file) {
    return file instanceof TFile && file.extension === "md" && this.isMemoPath(file.path);
  }

  scheduleMemosRefresh() {
    if (this.memoRefreshTimer) clearTimeout(this.memoRefreshTimer);
    this.memoRefreshTimer = window.setTimeout(() => {
      this.memoRefreshTimer = 0;
      if (this.memosView) this.memosView.refresh();
    }, 250);
  }

  async loadMemos() {
    const folder = this.memoFolderPath();
    const dir = this.app.vault.getAbstractFileByPath(folder);
    if (!(dir instanceof TFolder)) return [];
    const files = (dir.children || []).filter((c) => c instanceof TFile && c.extension === "md");
    const results = await Promise.all(
      files.map(async (file) => {
        let text = "";
        try {
          text = await this.app.vault.cachedRead(file);
        } catch (e) {
          return null;
        }
        const { meta, body } = parseMemoFile(text);
        const createdMs = Date.parse(meta.created) || file.stat.ctime || file.stat.mtime || 0;
        return {
          file,
          path: file.path,
          body,
          tags: extractMemoTags(body),
          createdMs,
          pinned: meta.pinned === true,
          archived: meta.archived === true,
        };
      })
    );
    const loaded = results.filter(Boolean);
    this._lastMemos = loaded;
    return loaded;
  }

  async createMemo(text) {
    const folder = this.memoFolderPath();
    const dir = await this.ensureMemoFolder();
    if (!(dir instanceof TFolder)) {
      new Notice(t("创建小记文件夹失败：", "Failed to create memo folder: ") + this.memoFolderPath());
      return null;
    }
    const now = new Date();
    const base = memoSlug(text) + "-" + memoStamp(now);
    let path = normalizePath(folder + "/" + base + ".md");
    let i = 2;
    while (this.app.vault.getAbstractFileByPath(path)) {
      path = normalizePath(folder + "/" + base + "-" + i + ".md");
      i++;
    }
    try {
      const file = await this.app.vault.create(path, stringifyMemo({ created: localIso(now) }, text));
      this.scheduleMemosRefresh();
      return file;
    } catch (e) {
      new Notice(t("保存小记失败：", "Failed to save memo: ") + ((e && e.message) || e));
      return null;
    }
  }

  async updateMemoMeta(memo, patch) {
    if (!memo || !(memo.file instanceof TFile)) return false;
    try {
      await this.app.vault.process(memo.file, (data) => {
        const { meta, body } = parseMemoFile(data);
        const next = Object.assign({}, meta, patch);
        if (!next.created) next.created = localIso(new Date(memo.createdMs || Date.now()));
        return stringifyMemo(next, body);
      });
      this.scheduleMemosRefresh();
      return true;
    } catch (e) {
      new Notice(t("更新小记失败：", "Failed to update memo: ") + ((e && e.message) || e));
      return false;
    }
  }

  async updateMemoBody(memo, body) {
    if (!memo || !(memo.file instanceof TFile)) return false;
    try {
      await this.app.vault.process(memo.file, (data) => {
        const { meta } = parseMemoFile(data);
        if (!meta.created) meta.created = localIso(new Date(memo.createdMs || Date.now()));
        return stringifyMemo(meta, body);
      });
      this.scheduleMemosRefresh();
      return true;
    } catch (e) {
      new Notice(t("保存小记失败：", "Failed to save memo: ") + ((e && e.message) || e));
      return false;
    }
  }

  async toggleMemoPin(memo) {
    return this.updateMemoMeta(memo, { pinned: !memo.pinned });
  }

  async toggleMemoArchive(memo) {
    return this.updateMemoMeta(memo, { archived: !memo.archived });
  }

  getDeleteMode() {
    const option = this.app.vault.getConfig ? this.app.vault.getConfig("trashOption") : "system";
    if (option === "local") return "local";
    if (option === "none") return "none";
    return "system";
  }

  getDeleteHint() {
    const mode = this.getDeleteMode();
    if (mode === "local") {
      return t(
        "删除后小记会移到仓库内的 .trash 文件夹。",
        "The memo will be moved to the vault's local .trash folder."
      );
    }
    if (mode === "none") {
      return t(
        "当前 Obsidian 设置为永久删除，删除后不可恢复。",
        "Obsidian is set to permanently delete files. This cannot be undone."
      );
    }
    return t("删除后小记会移到系统回收站。", "The memo will be moved to the system trash.");
  }

  async deleteMemo(memo) {
    if (!memo || !(memo.file instanceof TFile)) return;
    const mode = this.getDeleteMode();
    try {
      if (this.app.fileManager && typeof this.app.fileManager.trashFile === "function") {
        const ok = await this.app.fileManager.trashFile(memo.file);
        if (ok === false) return; // 系统回收站失败时 Obsidian 已自行弹出提示
      } else if (mode === "none") {
        await this.app.vault.delete(memo.file, true);
      } else {
        await this.app.vault.trash(memo.file, mode === "system");
      }
      const notice =
        mode === "local"
          ? t("小记已移到仓库内的 .trash", "Memo moved to local .trash")
          : mode === "none"
          ? t("小记已永久删除", "Memo permanently deleted")
          : t("小记已移到系统回收站", "Memo moved to system trash");
      new Notice(notice);
      this.scheduleMemosRefresh();
    } catch (e) {
      new Notice(t("删除小记失败：", "Failed to delete memo: ") + ((e && e.message) || e));
    }
  }

  openPluginSettings() {
    try {
      const setting = this.app.setting;
      if (setting && typeof setting.open === "function") setting.open();
      else this.app.commands.executeCommandById("app:open-settings");
      if (setting && typeof setting.openTabById === "function") setting.openTabById(this.manifest.id);
    } catch (e) {
      new Notice(t("打开设置失败：", "Failed to open settings: ") + ((e && e.message) || e));
    }
  }

  async openNoteInMain(note) {
    if (!(note instanceof TFile)) return;
    const ws = this.app.workspace;
    let leaf = null;
    try {
      leaf = ws.getLeaf("tab");
    } catch (e) {
      leaf = null;
    }
    if (!leaf) leaf = ws.getLeaf(true);
    await leaf.openFile(note, { active: true });
  }
}

/* ------------------------------------------------------------------ 文件夹选择建议 */

class FolderSuggest extends AbstractInputSuggest {
  constructor(app, inputEl, onPick) {
    super(app, inputEl);
    this._inputEl = inputEl;
    this.onPick = onPick;
  }

  getSuggestions(query) {
    const folders = this.app.vault
      .getAllLoadedFiles()
      .filter((f) => f instanceof TFolder && f.path && f.path !== "/");
    folders.sort((a, b) => a.path.localeCompare(b.path, "zh"));
    return folders;
  }

  renderSuggestion(folder, el) {
    el.addClass("gm-folder-suggestion");
    const ico = el.createSpan({ cls: "gm-folder-suggestion-icon" });
    setIcon(ico, "folder");
    el.createSpan({ text: folder.path });
  }

  selectSuggestion(folder) {
    const el = this._inputEl;
    if (el) el.value = folder.path;
    if (typeof this.onPick === "function") this.onPick(folder.path);
    this.close();
    window.setTimeout(() => {
      try {
        if (el) el.blur();
      } catch (e) {
        /* 忽略 */
      }
    }, 0);
  }
}

/* ------------------------------------------------------------------ 设置页 */

class MemosSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /* 声明式分组（Obsidian 1.13+）：常规块无小标题，支持块带轻量小标题。 */
  getSettingDefinitions() {
    const openExternal = (url) => {
      try {
        window.open(url, "_blank", "noopener,noreferrer");
      } catch (e) {
        new Notice(t("无法打开链接", "Unable to open link"));
      }
    };

    return [
      {
        type: "group",
        cls: "gm-settings-group",
        items: [
          {
            name: t("界面语言", "Interface language"),
            desc: t("默认跟随 Obsidian。", "Defaults to Obsidian's language."),
            render: (setting) => {
              setting.addDropdown((dropdown) => {
                dropdown.addOption("auto", t("自动（跟随 Obsidian）", "Auto (follow Obsidian)"));
                dropdown.addOption("zh", "简体中文");
                dropdown.addOption("en", "English");
                dropdown.setValue(this.plugin.settings.language || "auto");
                dropdown.onChange(async (value) => {
                  this.plugin.settings.language = ["auto", "zh", "en"].includes(value) ? value : "auto";
                  await this.plugin.saveSettings();
                  applyUiLanguage(this.plugin.settings.language);
                  if (typeof this.update === "function") this.update();
                  else this.display();
                  this.plugin.refreshCommandLabels();
                  await this.plugin.rebuildOpenViews();
                });
              });
            },
          },
          {
            name: t("小记文件夹", "Memo folder"),
            desc: t("点击选择文件夹；修改后旧小记不自动迁移。", "Click to choose a folder. Existing memos are not moved."),
            render: (setting) => {
              setting.addText((text) => {
                text
                  .setPlaceholder(t("点击选择文件夹", "Click to choose a folder"))
                  .setValue(this.plugin.settings.memoFolder);
                const inputEl = text.inputEl;
                inputEl.readOnly = true;
                inputEl.addClass("gm-folder-input");
                const suggest = new FolderSuggest(this.app, inputEl, async (path) => {
                  this.plugin.settings.memoFolder = path || "小记";
                  this.plugin._folderConfigured = true;
                  await this.plugin.saveSettings();
                  if (this.plugin.memosView) this.plugin.memosView.refresh();
                });
                const openSuggest = () => {
                  try {
                    if (typeof suggest.showSuggestions === "function") suggest.showSuggestions();
                  } catch (e) {
                    /* 忽略 */
                  }
                };
                inputEl.addEventListener("focus", openSuggest);
                inputEl.addEventListener("click", () => {
                  try {
                    inputEl.focus();
                  } catch (e) {
                    /* 忽略 */
                  }
                  openSuggest();
                });
                inputEl.addEventListener("keydown", (evt) => {
                  if (evt.key === "Enter" || evt.key === "ArrowDown") {
                    evt.preventDefault();
                    openSuggest();
                  }
                });
              });
            },
          },
          {
            name: t("默认展示方式", "Default card display"),
            desc: t("打开小记时，卡片默认收起或展开全文。", "Whether cards start collapsed or expanded."),
            render: (setting) => {
              setting.addDropdown((dropdown) => {
                dropdown.addOption("collapse", t("默认收起", "Collapsed by default"));
                dropdown.addOption("full", t("默认全文", "Full text by default"));
                dropdown.setValue(this.plugin.settings.defaultFullText ? "full" : "collapse");
                dropdown.onChange(async (value) => {
                  const on = value === "full";
                  this.plugin.settings.defaultFullText = on;
                  if (this.plugin.memosView && typeof this.plugin.memosView.setDefaultFullText === "function") {
                    await this.plugin.memosView.setDefaultFullText(on);
                  } else {
                    await this.plugin.saveSettings();
                  }
                });
              });
            },
          },
          {
            name: t("默认分享模板", "Default share template"),
            desc: t("分享时默认使用的样式。", "Default style when sharing."),
            render: (setting) => {
              setting.addDropdown((dropdown) => {
                for (const tpl of SHARE_TEMPLATES) {
                  dropdown.addOption(tpl.id, shareTemplateName(tpl));
                }
                dropdown.setValue(this.plugin.settings.shareTemplate || "paper");
                dropdown.onChange(async (value) => {
                  this.plugin.settings.shareTemplate = SHARE_TEMPLATES.some((tpl) => tpl.id === value)
                    ? value
                    : DEFAULT_SETTINGS.shareTemplate;
                  await this.plugin.saveSettings();
                });
              });
            },
          },
          {
            name: t("快捷键", "Shortcuts"),
            desc: t("查看当前快捷键，或前往 Obsidian 快捷键设置修改。", "View current shortcuts, or change them in Obsidian's Hotkeys settings."),
            render: (setting) => {
              setting.addButton((btn) => {
                btn.setButtonText(t("查看快捷键", "View shortcuts"));
                btn.onClick(() => new MemoShortcutsModal(this.app, this.plugin).open());
              });
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("支持", "Support"),
        cls: "gm-settings-group",
        items: [
          {
            name: t("问题反馈", "Feedback"),
            desc: t("遇到问题或有优化建议，请在 GitHub 提交 Issue。", "Found a bug or have a suggestion? Open an issue on GitHub."),
            render: (setting) => {
              setting.addButton((btn) => {
                btn.setButtonText(t("提交反馈", "Submit feedback"));
                btn.onClick(() => openExternal(`${REPO_URL}/issues`));
              });
            },
          },
          {
            name: t("关于", "About"),
            desc: `v${this.plugin.manifest.version} · rockdork`,
            render: (setting) => {
              setting.addButton((btn) => {
                btn.setButtonText(t("GitHub 仓库", "GitHub repository"));
                btn.onClick(() => openExternal(REPO_URL));
              });
            },
          },
        ],
      },
    ];
  }

  /* 旧版 Obsidian 不支持 getSettingDefinitions 时，用经典 Setting 渲染同一份设置。 */
  display() {
    const { containerEl } = this;
    containerEl.empty();
    const flat = [];
    for (const groupDef of this.getSettingDefinitions()) {
      if (groupDef.type === "group" || groupDef.type === "list") {
        for (const item of groupDef.items || []) flat.push(item);
      } else {
        flat.push(groupDef);
      }
    }
    for (const def of flat) {
      const setting = new Setting(containerEl).setName(def.name).setDesc(def.desc);
      if (def.render) def.render(setting);
    }
  }
}

module.exports = GlobalMemosPlugin;
