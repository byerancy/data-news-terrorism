/**
 * 图表模块：Chart.js v4
 *
 * 相比 2017 年原版（Chart.js 2.6）的配置变化：
 *   - xAxes / yAxes  →  scales.x / scales.y
 *   - scaleLabel     →  scales.*.title
 *   - hoverMode      →  interaction.mode
 *   - tooltips       →  plugins.tooltip
 *   - title          →  plugins.title
 *   - window.chartColors（Chart.js 官方示例 utils.js）→ 本文件内的常量
 *   - 新增小数位格式化：原版直接把 0.15360983、90.10357 这类原始值渲染到坐标轴和 tooltip，
 *     显得不专业。现在按指标含义限制为 0 / 1 / 2 位小数。
 */

import {
  ATTACKS_AND_DEATHS,
  JOINT_ATTACKS,
  SUCCESS_RATE,
  AVG_DEATHS
} from './chart-data.js';

const RED = '#e5484d';
const BLUE = '#3b82f6';
const GRID = 'rgba(0, 0, 0, 0.05)';
const TICK_COLOR = '#737373';
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

/**
 * 按指定小数位格式化数值。
 * @param {number} value
 * @param {number} digits 小数位数；0 表示取整
 */
function fmt(value, digits) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  return digits === 0
    ? Math.round(value).toLocaleString('en-US')
    : value.toFixed(digits);
}

/** 生成坐标轴刻度与 tooltip 共用的格式化回调 */
function formatters(digits) {
  return {
    tick: (value) => fmt(value, digits),
    label: (ctx) => {
      const raw = ctx.parsed.y;
      return ` ${ctx.dataset.label}: ${fmt(raw, digits)}`;
    }
  };
}

/** 单 Y 轴折线图的公共配置 */
function singleAxisConfig(title, unit, digits) {
  const f = formatters(digits);
  return {
    type: 'line',
    options: {
      responsive: true,
      aspectRatio: 1.45,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        title: { display: true, text: title, font: { size: 14, weight: '600', family: FONT }, color: '#262626' },
        legend: { position: 'bottom', labels: { boxWidth: 12, boxHeight: 2, font: { size: 11, family: FONT }, color: '#525252' } },
        tooltip: { mode: 'index', intersect: false, callbacks: { label: f.label } }
      },
      scales: {
        x: {
          title: { display: true, text: '年份', font: { size: 11, family: FONT }, color: TICK_COLOR },
          ticks: { maxTicksLimit: 8, font: { size: 10, family: FONT }, color: TICK_COLOR },
          grid: { color: GRID }
        },
        y: {
          title: { display: true, text: unit, font: { size: 11, family: FONT }, color: TICK_COLOR },
          ticks: { font: { size: 10, family: FONT }, color: TICK_COLOR, callback: f.tick },
          grid: { color: GRID }
        }
      }
    }
  };
}

/** 双 Y 轴折线图的公共配置 */
function dualAxisConfig(title, leftLabel, rightLabel, leftDigits, rightDigits) {
  const fl = formatters(leftDigits);
  const fr = formatters(rightDigits);
  return {
    type: 'line',
    options: {
      responsive: true,
      aspectRatio: 1.45,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        title: { display: true, text: title, font: { size: 14, weight: '600', family: FONT }, color: '#262626' },
        legend: { position: 'bottom', labels: { boxWidth: 12, boxHeight: 2, font: { size: 11, family: FONT }, color: '#525252' } },
        tooltip: {
          mode: 'index',
          intersect: false,
          // 每个数据集按自己所属 Y 轴的小数位格式化
          callbacks: {
            label: (ctx) =>
              ` ${ctx.dataset.label}: ${fmt(ctx.parsed.y, ctx.dataset.yAxisID === 'y1' ? rightDigits : leftDigits)}`
          }
        }
      },
      scales: {
        x: {
          title: { display: true, text: '年份', font: { size: 11, family: FONT }, color: TICK_COLOR },
          ticks: { maxTicksLimit: 8, font: { size: 10, family: FONT }, color: TICK_COLOR },
          grid: { color: GRID }
        },
        y: {
          type: 'linear',
          position: 'left',
          title: { display: true, text: leftLabel, font: { size: 11, family: FONT }, color: TICK_COLOR },
          ticks: { font: { size: 10, family: FONT }, color: TICK_COLOR, callback: fl.tick },
          grid: { color: GRID }
        },
        y1: {
          type: 'linear',
          position: 'right',
          title: { display: true, text: rightLabel, font: { size: 11, family: FONT }, color: TICK_COLOR },
          ticks: { font: { size: 10, family: FONT }, color: TICK_COLOR, callback: fr.tick },
          grid: { drawOnChartArea: false }
        }
      }
    }
  };
}

/** 生成一条折线的数据集 */
function line(label, data, color, yAxisID) {
  return {
    label,
    data,
    borderColor: color,
    backgroundColor: color,
    fill: false,
    tension: 0.25,
    pointRadius: 1.5,
    pointHoverRadius: 4,
    borderWidth: 2,
    ...(yAxisID ? { yAxisID } : {})
  };
}

/**
 * 初始化四张折线图。
 *
 * 小数位取舍：
 *   图 1 袭击数量 / 死亡人数      → 整数
 *   图 2 每 100 起中的联合发动数   → 2 位（0.15、4.44）
 *   图 2 联合发动数量              → 整数
 *   图 3 平均成功率（%）           → 1 位（90.1、100.0）
 *   图 4 平均死亡人数（人）        → 2 位（2.49、16.80）
 *
 * @param {string[]} ids 四个 canvas 的 id，顺序对应图 1–4
 */
export function initCharts(ids) {
  const [id1, id2, id3, id4] = ids;

  const configs = [
    {
      ...dualAxisConfig('历年恐怖袭击数量与死亡人数', '袭击数量（起）', '死亡人数（人）', 0, 0),
      data: {
        labels: ATTACKS_AND_DEATHS.labels,
        datasets: [
          line('恐怖袭击数量', ATTACKS_AND_DEATHS.attacks, RED, 'y'),
          line('死亡人数', ATTACKS_AND_DEATHS.deaths, BLUE, 'y1')
        ]
      }
    },
    {
      ...dualAxisConfig('恐怖组织联合发动恐怖袭击趋势', '每 100 起中的联合发动数', '联合发动数量（起）', 2, 0),
      data: {
        labels: JOINT_ATTACKS.labels,
        datasets: [
          line('多组织联合发动恐怖袭击数量 / 每 100 起', JOINT_ATTACKS.per100, RED, 'y'),
          line('历年联合发动的恐怖袭击数量', JOINT_ATTACKS.count, BLUE, 'y1')
        ]
      }
    },
    {
      ...singleAxisConfig('恐怖袭击平均成功率对比', '成功率（%）', 1),
      data: {
        labels: SUCCESS_RATE.labels,
        datasets: [
          line('独立发动恐袭平均成功率', SUCCESS_RATE.solo, RED),
          line('联合发动恐袭平均成功率', SUCCESS_RATE.joint, BLUE)
        ]
      }
    },
    {
      ...singleAxisConfig('恐怖袭击平均死亡人数对比', '平均死亡人数（人）', 2),
      data: {
        labels: AVG_DEATHS.labels,
        datasets: [
          line('独立发动恐袭平均死亡人数', AVG_DEATHS.solo, RED),
          line('联合发动恐袭平均死亡人数', AVG_DEATHS.joint, BLUE)
        ]
      }
    }
  ];

  configs.forEach((config, i) => {
    const canvas = document.getElementById(ids[i]);
    if (!canvas) {
      console.warn(`[charts] 找不到 canvas #${ids[i]}，跳过该图表`);
      return;
    }
    // eslint-disable-next-line no-new
    new window.Chart(canvas, config);
  });
}
