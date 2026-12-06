/**
 * 图表渲染器：把 content/charts.js 里的定义变成 Chart.js 实例。
 *
 * 这里不写任何具体图表的数据 —— 数据全在 content/charts.js。
 * 正文里出现几个 {{chart:xxx}} 就渲染几个，按 id 查定义。
 *
 * 相比 2017 年原版（Chart.js 2.6）的配置变化：
 *   - xAxes / yAxes  →  scales.x / scales.y
 *   - scaleLabel     →  scales.*.title
 *   - hoverMode      →  interaction.mode
 *   - tooltips       →  plugins.tooltip
 *   - title          →  plugins.title
 *   - window.chartColors（Chart.js 官方示例 utils.js）→ 本文件内的常量
 *   - 新增小数位格式化：原版直接把 0.15360983、90.10357 这类原始值渲染到坐标轴和 tooltip，
 *     显得不专业。现在按 series.decimals 限制为 0 / 1 / 2 位。
 */

import { CHARTS } from '../content/charts.js';

const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const GRID = 'rgba(0, 0, 0, 0.05)';
const TICK_COLOR = '#737373';

/** 折线配色：按顺序自动取，也可以在定义里用 color 覆盖 */
const PALETTE = {
  red: '#e5484d',
  blue: '#3b82f6',
  green: '#16a34a',
  amber: '#d97706',
  violet: '#7c3aed',
  gray: '#737373'
};
const AUTO_COLORS = ['red', 'blue', 'green', 'amber', 'violet', 'gray'];

/**
 * 按指定小数位格式化数值。
 * @param {number} value
 * @param {number} digits 小数位数；0 表示取整并带千分位
 */
function fmt(value, digits) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  return digits === 0
    ? Math.round(value).toLocaleString('en-US')
    : value.toFixed(digits);
}

/** 生成一条折线的数据集。decimals 挂在数据集上，tooltip 直接读 */
function line(series, index) {
  const color = PALETTE[series.color] || PALETTE[AUTO_COLORS[index % AUTO_COLORS.length]];
  return {
    label: series.name,
    data: series.data,
    decimals: series.decimals ?? 0,
    borderColor: color,
    backgroundColor: color,
    fill: false,
    tension: 0.25,
    pointRadius: 1.5,
    pointHoverRadius: 4,
    borderWidth: 2,
    ...(series.axis === 'right' ? { yAxisID: 'y1' } : {})
  };
}

/** 由定义生成完整的 Chart.js 配置 */
function buildConfig(def) {
  const hasRight = def.series.some((s) => s.axis === 'right');
  const leftDigits = def.series.find((s) => s.axis !== 'right')?.decimals ?? 0;
  const rightDigits = def.series.find((s) => s.axis === 'right')?.decimals ?? 0;

  const scales = {
    x: {
      title: { display: true, text: def.xLabel || '年份', font: { size: 11, family: FONT }, color: TICK_COLOR },
      ticks: { maxTicksLimit: 8, font: { size: 10, family: FONT }, color: TICK_COLOR },
      grid: { color: GRID }
    },
    y: {
      type: 'linear',
      position: 'left',
      title: { display: true, text: def.axes?.left, font: { size: 11, family: FONT }, color: TICK_COLOR },
      ticks: {
        font: { size: 10, family: FONT },
        color: TICK_COLOR,
        callback: (value) => fmt(value, leftDigits)
      },
      grid: { color: GRID }
    }
  };

  if (hasRight) {
    scales.y1 = {
      type: 'linear',
      position: 'right',
      title: { display: true, text: def.axes?.right, font: { size: 11, family: FONT }, color: TICK_COLOR },
      ticks: {
        font: { size: 10, family: FONT },
        color: TICK_COLOR,
        callback: (value) => fmt(value, rightDigits)
      },
      grid: { drawOnChartArea: false }
    };
  }

  return {
    type: 'line',
    data: {
      labels: def.labels,
      datasets: def.series.map(line)
    },
    options: {
      responsive: true,
      aspectRatio: 1.45,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        title: {
          display: true,
          text: def.title,
          font: { size: 14, weight: '600', family: FONT },
          color: '#262626'
        },
        legend: {
          position: 'bottom',
          labels: { boxWidth: 12, boxHeight: 2, font: { size: 11, family: FONT }, color: '#525252' }
        },
        tooltip: {
          mode: 'index',
          intersect: false,
          // 每条线按自己的 decimals 格式化
          callbacks: {
            label: (ctx) => ` ${ctx.dataset.label}: ${fmt(ctx.parsed.y, ctx.dataset.decimals)}`
          }
        }
      },
      scales
    }
  };
}

/**
 * 渲染正文里出现的所有图表。
 * @param {string[]} ids 正文里 {{chart:id}} 用到的 id 列表
 */
export function initCharts(ids) {
  ids.forEach((id) => {
    const canvas = document.getElementById(id);
    if (!canvas) {
      console.warn(`[charts] 找不到 canvas #${id}，跳过`);
      return;
    }

    const def = CHARTS[id];
    if (!def) {
      console.warn(`[charts] content/charts.js 里没有 "${id}" 的定义，跳过`);
      canvas.parentElement?.insertAdjacentHTML(
        'beforeend',
        `<span class="article__figure-error">图表 ${id} 缺少数据定义</span>`
      );
      return;
    }

    // eslint-disable-next-line no-new
    new window.Chart(canvas, buildConfig(def));
  });
}
