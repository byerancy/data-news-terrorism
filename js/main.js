/**
 * 入口：加载数据、绑定界面事件。
 *
 * 相比 2017 年原版：
 *   - 去掉 jQuery，改用原生 DOM 与事件委托。
 *   - 「模拟反恐」的 alert() 改为非阻塞的提示条。
 *   - 新增年份滑块与播放按钮（数据本来就带 1970–2016 的累计值）。
 *   - 正文里 <span class="high" alt="..."> 的 alt 属性改为 data-org（alt 在 span 上无效）。
 */

import { createNetwork, MIN_YEAR, MAX_YEAR, DEFAULT_YEAR } from './network.js';
import { createMap } from './map.js';
import { initCharts } from './charts.js';
import { loadArticle } from './article.js';

const PLAY_INTERVAL = 900; // 播放时每年间隔（毫秒）

const $ = (sel) => document.querySelector(sel);

function showToast(el, html, ms = 6000) {
  if (!el) return;
  el.innerHTML = html;
  el.classList.add('is-visible');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('is-visible'), ms);
}

async function main() {
  const networkSvg = $('#network');
  const mapSvg = $('#map');
  const mapCanvas = $('#map-dots');
  const mapCaption = $('#map-caption');
  const yearRange = $('#year-range');
  const yearValue = $('#year-value');
  const yearStat = $('#year-stat');
  const playBtn = $('#year-play');
  const toast = $('#toast');
  const articleEl = $('#article');

  const network = createNetwork(networkSvg, {
    onSelectOrg: (name) => map.show(name)
  });
  const map = createMap(mapSvg, mapCanvas, mapCaption);

  function updateStat() {
    const s = network.stats();
    if (yearStat) {
      yearStat.textContent = `组织 ${s.nodes} · 合作关系 ${s.links}`;
    }
  }

  function applyYear(y) {
    network.setYear(y);
    if (yearRange) yearRange.value = String(network.getYear());
    if (yearValue) yearValue.textContent = String(network.getYear());
    updateStat();
  }

  // ---------- 正文 ----------
  // 与数据并行加载；正文失败不阻塞网络图与地图，只在正文区给出提示。
  const articleReady = articleEl
    ? loadArticle(articleEl).catch((err) => {
        console.error(err);
        articleEl.innerHTML =
          '<p class="article__loading">正文加载失败。若是直接双击打开的 index.html，' +
          '请改用本地服务器访问（见 README）。</p>';
        return { chartIds: [] };
      })
    : Promise.resolve({ chartIds: [] });

  // ---------- 数据加载 ----------
  try {
    await Promise.all([network.load(), map.load()]);
  } catch (err) {
    console.error(err);
    showToast(
      toast,
      '数据加载失败。若是直接双击打开的 index.html，请改用本地服务器访问（见 README）。',
      12000
    );
    return;
  }

  // 默认呈现全球视图：45,022 个袭击地点的整体分布
  map.show(null);

  if (yearRange) {
    yearRange.min = String(MIN_YEAR);
    yearRange.max = String(MAX_YEAR);
    yearRange.value = String(DEFAULT_YEAR);
  }
  if (yearValue) yearValue.textContent = String(DEFAULT_YEAR);
  updateStat();

  // 图表 id 来自正文里的 {{chart:xxx}}，不再硬编码
  const { chartIds } = await articleReady;
  initCharts(chartIds);

  // ---------- 年份滑块 ----------
  if (yearRange) {
    yearRange.addEventListener('input', () => {
      stopPlay();
      applyYear(Number(yearRange.value));
    });
  }

  // ---------- 播放 ----------
  let playTimer = null;

  function stopPlay() {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
    if (playBtn) {
      playBtn.textContent = '▶';
      playBtn.setAttribute('aria-label', '播放');
    }
  }

  function startPlay() {
    if (network.getYear() >= MAX_YEAR) applyYear(MIN_YEAR);
    if (playBtn) {
      playBtn.textContent = '❚❚';
      playBtn.setAttribute('aria-label', '暂停');
    }
    playTimer = setInterval(() => {
      const next = network.getYear() + 1;
      if (next > MAX_YEAR) {
        stopPlay();
        return;
      }
      applyYear(next);
    }, PLAY_INTERVAL);
  }

  if (playBtn) {
    playBtn.addEventListener('click', () => {
      if (playTimer) stopPlay();
      else startPlay();
    });
  }

  // ---------- 右上角按钮 ----------
  const resetBtn = $('#btn-reset');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      stopPlay();
      network.resetRemoved();
      updateStat();
    });
  }

  const simBtn = $('#btn-simulate');
  if (simBtn) {
    simBtn.addEventListener('click', () => {
      showToast(
        toast,
        '<b>模拟反恐</b><br>双击网络图中的节点，可删除该节点代表的恐怖组织；' +
          '尝试删除不同节点，观察恐怖网络如何瓦解。<br>点击「重绘网络」可恢复初始状态。'
      );
    });
  }

  // ---------- 正文联动（事件委托） ----------
  const article = articleEl;
  if (article) {
    article.addEventListener('click', (event) => {
      const target = event.target.closest('.high');
      if (!target) return;
      const orgName = target.dataset.org;
      if (!orgName) return;
      network.highlight(orgName);
      map.show(orgName);
    });
  }

  // ---------- 窗口尺寸变化 ----------
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => network.resize(), 200);
  });
}

main();
