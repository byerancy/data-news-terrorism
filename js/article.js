/**
 * 正文加载器：读取 content/article.md，渲染成 HTML 注入右侧栏。
 *
 * 为什么用 Markdown：
 *   2017 年原版把整篇文章硬编码在 index.html 里，改一个字都要在 HTML 标签堆里翻。
 *   现在正文在 content/article.md，改完保存、刷新浏览器就能看到 —— 不需要任何构建步骤。
 *
 * 在标准 Markdown 之上加了三个自定义语法（marked 扩展）：
 *
 *   ==重点文字==              → <span class="imp">重点文字</span>（红色下划线）
 *   [[组织名]]                 → <span class="high" data-org="组织名">组织名</span>（可点击）
 *   [[组织名|显示文字]]        → 同上，但显示文字与组织名不同
 *   {{chart:chart1}}          → 图表占位，渲染成 <canvas id="chart1">
 *
 * 另外：
 *   - # 一级标题  → <h1 class="article__title">
 *   - ## 二级标题 → <p class="article__heading">
 *   - 普通链接自动补 class="link" target="_blank" rel="noopener noreferrer"
 *   - 单个换行会变成 <br>（breaks: true），所以「一段写一行，需要换行直接回车」
 *   - 原生 HTML 直接透传，可作为逃生舱写带 class 的结构块
 *
 * 组织名必须是 data/nodeslinks.json 与 data/attackLocations.json 里的名字，
 * 否则点击后网络图不放大、地图显示「暂无地点数据」。
 */

const ORG_RE = /^\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/;
const IMP_RE = /^==(?!=)([^\n]+?)==(?!=)/;
const CHART_RE = /^\{\{chart:([A-Za-z0-9_-]+)\}\}[ \t]*\n?/;

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let configured = false;

/** 配置 marked 的自定义语法。只需执行一次 */
function configure() {
  if (configured) return;
  configured = true;

  const { marked } = window;
  if (!marked) {
    throw new Error('marked 未加载：检查 index.html 里是否引入了 vendor/marked.umd.min.js');
  }

  marked.use({
    gfm: true,
    breaks: true,

    extensions: [
      {
        // ==重点== → 红色下划线
        name: 'imp',
        level: 'inline',
        start(src) { return src.indexOf('=='); },
        tokenizer(src) {
          const m = IMP_RE.exec(src);
          if (m) return { type: 'imp', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
        },
        renderer(token) {
          return `<span class="imp">${this.parser.parseInline(token.tokens)}</span>`;
        }
      },
      {
        // [[组织名|显示文字]] → 可点击的组织名
        name: 'org',
        level: 'inline',
        start(src) { return src.indexOf('[['); },
        tokenizer(src) {
          const m = ORG_RE.exec(src);
          if (!m) return undefined;
          const org = m[1].trim();
          const label = (m[2] || m[1]).trim();
          return { type: 'org', raw: m[0], org, label };
        },
        renderer(token) {
          return `<span class="high" data-org="${escapeHtml(token.org)}">${escapeHtml(token.label)}</span>`;
        }
      },
      {
        // {{chart:id}} → 图表占位
        name: 'chart',
        level: 'block',
        start(src) { return src.indexOf('{{chart:'); },
        tokenizer(src) {
          const m = CHART_RE.exec(src);
          if (m) return { type: 'chart', raw: m[0], id: m[1] };
        },
        renderer(token) {
          return `<span class="article__figure"><canvas id="${escapeHtml(token.id)}"></canvas></span>\n`;
        }
      }
    ],

    renderer: {
      heading(token) {
        const inner = this.parser.parseInline(token.tokens);
        if (token.depth === 1) return `<h1 class="article__title">${inner}</h1>\n`;
        return `<p class="article__heading">${inner}</p>\n`;
      },
      link(token) {
        const inner = this.parser.parseInline(token.tokens);
        const href = escapeHtml(token.href || '');
        const title = token.title ? ` title="${escapeHtml(token.title)}"` : '';
        return `<a class="link" href="${href}"${title} target="_blank" rel="noopener noreferrer">${inner}</a>`;
      }
    }
  });
}

/**
 * 加载并渲染正文。
 * @param {HTMLElement} container 正文容器（#article）
 * @param {string} src Markdown 文件路径
 * @returns {Promise<{chartIds: string[]}>} 正文里用到的图表 id，按出现顺序
 */
export async function loadArticle(container, src = 'content/article.md') {
  configure();

  const res = await fetch(src, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`读取 ${src} 失败（HTTP ${res.status}）`);
  }

  const html = window.marked.parse(await res.text());
  container.innerHTML = html;

  const chartIds = [...container.querySelectorAll('canvas[id]')].map((c) => c.id);
  return { chartIds };
}
