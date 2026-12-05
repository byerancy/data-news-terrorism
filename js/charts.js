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
 */

import {
  ATTACKS_AND_DEATHS,
  JOINT_ATTACKS,
  SUCCESS_RATE,
  AVG_DEATHS
} from './chart-data.js';

const RED = '#fd6585';
const BLUE = '#4a90d9';
const GRID = 'rgba(0, 0, 0, 0.06)';

/** 单 Y 轴折线图的公共配置 */
function singleAxisConfig(title, unit) {
  return {
    type: 'line',
    options: {
      responsive: true,
      aspectRatio: 1.45,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        title: { display: true, text: title, font: { size: 14 } },
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: { mode: 'index', intersect: false }
      },
      scales: {
        x: {
          title: { display: true, text: '年份' },
          ticks: { maxTicksLimit: 8, font: { size: 10 } },
          grid: { color: GRID }
        },
        y: {
          title: { display: true, text: unit },
          ticks: { font: { size: 10 } },
          grid: { color: GRID }
        }
      }
    }
  };
}

/** 双 Y 轴折线图的公共配置 */
function dualAxisConfig(title, leftLabel, rightLabel) {
  return {
    type: 'line',
    options: {
      responsive: true,
      aspectRatio: 1.45,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        title: { display: true, text: title, font: { size: 14 } },
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: { mode: 'index', intersect: false }
      },
      scales: {
        x: {
          title: { display: true, text: '年份' },
          ticks: { maxTicksLimit: 8, font: { size: 10 } },
          grid: { color: GRID }
        },
        y: {
          type: 'linear',
          position: 'left',
          title: { display: true, text: leftLabel },
          ticks: { font: { size: 10 } },
          grid: { color: GRID }
        },
        y1: {
          type: 'linear',
          position: 'right',
          title: { display: true, text: rightLabel },
          ticks: { font: { size: 10 } },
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
 * @param {string[]} ids 四个 canvas 的 id，顺序对应图 1–4
 */
export function initCharts(ids) {
  const [id1, id2, id3, id4] = ids;

  const configs = [
    {
      ...dualAxisConfig('历年恐怖袭击数量与死亡人数', '袭击数量（起）', '死亡人数（人）'),
      data: {
        labels: ATTACKS_AND_DEATHS.labels,
        datasets: [
          line('恐怖袭击数量', ATTACKS_AND_DEATHS.attacks, RED, 'y'),
          line('死亡人数', ATTACKS_AND_DEATHS.deaths, BLUE, 'y1')
        ]
      }
    },
    {
      ...dualAxisConfig('恐怖组织联合发动恐怖袭击趋势', '每 100 起中的联合发动数', '联合发动数量（起）'),
      data: {
        labels: JOINT_ATTACKS.labels,
        datasets: [
          line('多组织联合发动恐怖袭击数量 / 每 100 起', JOINT_ATTACKS.per100, RED, 'y'),
          line('历年联合发动的恐怖袭击数量', JOINT_ATTACKS.count, BLUE, 'y1')
        ]
      }
    },
    {
      ...singleAxisConfig('恐怖袭击平均成功率对比', '成功率（%）'),
      data: {
        labels: SUCCESS_RATE.labels,
        datasets: [
          line('独立发动恐袭平均成功率', SUCCESS_RATE.solo, RED),
          line('联合发动恐袭平均成功率', SUCCESS_RATE.joint, BLUE)
        ]
      }
    },
    {
      ...singleAxisConfig('恐怖袭击平均死亡人数对比', '平均死亡人数（人）'),
      data: {
        labels: AVG_DEATHS.labels,
        datasets: [
          line('独立发动恐袭平均死亡人数', AVG_DEATHS.solo, RED),
          line('联合发动恐袭平均死亡人数', AVG_DEATHS.joint, BLUE)
        ]
      }
    }
  ];

  const canvases = [id1, id2, id3, id4].map((id) => document.getElementById(id));

  configs.forEach((config, i) => {
    const canvas = canvases[i];
    if (!canvas) {
      console.warn(`[charts] 找不到 canvas #${[id1, id2, id3, id4][i]}，跳过该图表`);
      return;
    }
    // eslint-disable-next-line no-new
    new window.Chart(canvas, config);
  });
}
