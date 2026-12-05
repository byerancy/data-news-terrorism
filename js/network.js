/**
 * 力导向网络图：恐怖组织合作关系。
 *
 * 数据语义（重要）：nodes/links 上的年份字段是「截至该年的累计值」，不是当年快照。
 * 因此 2016 年恰好等于全量（324 节点 / 441 连线），拖动年份滑块看到的是网络逐年生长。
 *
 * 布局策略（关键）：
 *   早期版本每次切换年份都重建 simulation —— 所有节点带着旧坐标重新受力，
 *   于是每出现一个新节点，整张画布都会跟着抖一下。
 *
 *   现在改为「一次性预计算布局」：用 2016 年的全量图把力导向同步跑完，
 *   把每个节点的最终坐标固定下来。之后切换年份 / 删除节点只做显隐（data join），
 *   节点坐标一个字节都不改：
 *     - 已经出现的节点原地不动，不抖；
 *     - 新出现的节点直接出现在它最终该在的位置，该连的线连上，然后定住。
 *
 *   因此节点位置与当前年份无关，也与「模拟反恐」删掉了哪些节点无关，
 *   播放 1970→2016 时看到的是同一张图上逐年生长的网络。
 *
 * 相比 2017 年原版（d3 v4）修复的问题：
 *   1. linkedByIndex 是全局对象且从不重置 → 每次渲染重建。
 *   2. 「重绘网络」只删 circle/line，zoom 矩形与 <g> 逐次叠加 → 舞台只建一次。
 *   3. 双击删除节点后仍把全量 graph.nodes 喂给 simulation → 删除的节点仍在参与模拟。
 *      现在根本没有常驻 simulation，删除只是隐藏。
 *   4. highlight() 用 .style('r', 15) 放大节点，r 是 SVG 属性不是 CSS 属性 → 改用 .attr('r')。
 *   5. 单击有 350ms 延迟（用 setTimeout 区分单击/双击）→ 单击立即响应，双击额外执行删除。
 *   6. d3.json 回调写法 → Promise；d3.event → 事件作为回调首参（v7 约定）。
 *   7. 社区配色：d3.schemeCategory20 在 v5 已移除，此处硬编码原版的隐式映射顺序，
 *      保证重构后每个社区的颜色与 2017 年版本一致。
 */

/** d3 v4 的 schemeCategory20，v7 已移除 */
const CATEGORY_20 = [
  '#1f77b4', '#aec7e8', '#ff7f0e', '#ffbb78', '#2ca02c', '#98df8a',
  '#d62728', '#ff9896', '#9467bd', '#c5b0d5', '#8c564b', '#c49c94',
  '#e377c2', '#f7b6d2', '#7f7f7f', '#c7c7c7', '#bcbd22', '#dbdb8d',
  '#17becf', '#9edae5'
];

/**
 * 原版 d3.scaleOrdinal(schemeCategory20) 按节点首次出现顺序建立隐式 domain，
 * 复现该顺序以保持配色不变。group 编号 → 颜色见下方 GROUP_COLOR。
 */
const GROUP_ORDER = [6, 1, 3, 13, 2, 15, 9, 12, 8, 4, 10, 5, 11, 7, 14];
const GROUP_COLOR = new Map(GROUP_ORDER.map((g, i) => [g, CATEGORY_20[i]]));

const MIN_YEAR = 1970;
const MAX_YEAR = 2016;
const DEFAULT_YEAR = 2016;

/** 同步跑力导向的迭代次数。默认 alphaDecay 下约 300 次收敛，取 320 留余量 */
const LAYOUT_TICKS = 320;

/** 节点坐标的边界留白，与原版 ticked() 里的 radius 一致 */
const EDGE_PAD = 6;

/** 新节点 / 新连线的淡入时长（毫秒） */
const FADE_IN_MS = 350;

/** 节点半径：累计袭击数，夹在 3–8 之间（原版逻辑） */
function nodeRadius(d, year) {
  const v = d.counts[year] || 0;
  if (v > 8) return 8;
  if (v < 3) return 3;
  return v;
}

/** 连线粗细：累计合作次数开方（原版逻辑） */
function linkWidth(d, year) {
  return Math.sqrt(d.counts[year] || 0) + 1;
}

export { MIN_YEAR, MAX_YEAR, DEFAULT_YEAR };

export function createNetwork(svgEl, { onSelectOrg } = {}) {
  const svg = d3.select(svgEl);

  let allNodes = [];          // 全部节点（x/y 为预计算好的固定坐标）
  let allLinks = [];          // 全部连线，source/target 为字符串
  let nodeByName = new Map(); // name -> 节点对象
  let year = DEFAULT_YEAR;
  const removed = new Set();  // 「模拟反恐」中被删除的组织名

  let rootG = null;           // 承载 zoom 变换的根 <g>，只建一次
  let linkLayer = null;
  let nodeLayer = null;
  let nodeSel = null;
  let linkSel = null;
  let adjacency = new Map();  // name -> Set(邻居 name)，每次渲染重建
  let size = { width: 0, height: 0 };

  const ALL_YEARS = [];
  for (let y = MIN_YEAR; y <= MAX_YEAR; y++) ALL_YEARS.push(String(y));

  /**
   * 把散落的年份字段整理成 1970–2016 的连续累计值。
   *
   * nodeslinks.json 里其实只有 46 个年份字段 —— GTD 本身缺 1993 年数据，
   * 1993 这个 key 根本不存在。不补齐的话，播放到 1993 时整个网络会消失一帧，
   * 1994 再全部弹回来（这正是「播放时在跳」的主要来源之一）。
   * 年份字段是累计值，缺一年时沿用上一年即为「截至该年的累计」，语义正确。
   */
  function countsOf(raw) {
    const counts = {};
    let prev = 0;
    for (const y of ALL_YEARS) {
      const v = raw[y];
      const val = typeof v === 'number' ? v : prev;
      counts[y] = val;
      prev = val;
    }
    return counts;
  }

  /** 把原始 JSON 整理成内部结构，把 source/target 固定为字符串 */
  function normalize(raw) {
    allNodes = raw.nodes.map((n) => ({
      name: n.name,
      group: n.group,
      counts: countsOf(n),
      x: 0,
      y: 0
    }));

    allLinks = raw.links.map((l) => ({
      source: typeof l.source === 'object' ? l.source.name : String(l.source),
      target: typeof l.target === 'object' ? l.target.name : String(l.target),
      counts: countsOf(l)
    }));

    nodeByName = new Map(allNodes.map((n) => [n.name, n]));
  }

  /** 按当前年份与删除集合过滤出要画的子图 */
  function visibleGraph() {
    const y = String(year);

    const nodes = allNodes.filter(
      (n) => !removed.has(n.name) && (n.counts[y] || 0) > 0
    );
    const present = new Set(nodes.map((n) => n.name));

    const links = allLinks
      .filter((l) => (l.counts[y] || 0) > 0)
      .filter((l) => present.has(l.source) && present.has(l.target))
      .map((l) => ({
        // 直接引用节点对象，免去 forceLink 的 id 解析
        source: nodeByName.get(l.source),
        target: nodeByName.get(l.target),
        counts: l.counts,
        key: l.source + '\u0000' + l.target
      }));

    return { nodes, links };
  }

  function measure() {
    const node = svgEl;
    size = {
      width: node.clientWidth || node.getBoundingClientRect().width || 800,
      height: node.clientHeight || node.getBoundingClientRect().height || 600
    };
  }

  /**
   * 一次性预计算布局：直接改写 allNodes 上的 x/y。
   * 用全量图（不看当前年份、不看 removed），这样任何时候位置都稳定一致。
   * 同步跑完 LAYOUT_TICKS 步后停掉 simulation，之后不再有任何力在作用。
   */
  function computeLayout() {
    measure();

    // 布局专用的连线副本：forceLink 会把 source/target 改写成对象引用，
    // 不能污染 allLinks（那边要保留字符串用于按年份过滤）。
    const layoutLinks = allLinks.map((l) => ({ source: l.source, target: l.target }));

    const sim = d3.forceSimulation(allNodes)
      .force('link', d3.forceLink(layoutLinks).id((d) => d.name))
      .force('charge', d3.forceManyBody().strength(-4))
      .force('center', d3.forceCenter(size.width / 1.7, size.height / 2))
      .stop();

    for (let i = 0; i < LAYOUT_TICKS; i++) {
      sim.tick(1);
      // 与原版 ticked() 相同的边界夹紧，逐轮生效
      for (const n of allNodes) {
        n.x = Math.max(EDGE_PAD, Math.min(size.width - EDGE_PAD, n.x));
        n.y = Math.max(EDGE_PAD, Math.min(size.height - EDGE_PAD, n.y));
      }
    }

    sim.stop();
  }

  /** 舞台（根 <g> + zoom）只建一次，避免切换年份时 zoom 监听重复绑定 */
  function ensureStage() {
    if (rootG) return;

    svg.selectAll('*').remove();
    rootG = svg.append('g');
    linkLayer = rootG.append('g').attr('class', 'links');
    nodeLayer = rootG.append('g').attr('class', 'nodes');

    svg.call(
      d3.zoom()
        .scaleExtent([0.5, 4])
        .on('zoom', (event) => rootG.attr('transform', event.transform))
    );
    // 双击用于删除节点，禁用双击缩放
    svg.on('dblclick.zoom', null);
  }

  /** 把节点与连线的固定坐标写到 DOM */
  function applyPositions() {
    if (!linkSel || !nodeSel) return;

    linkSel
      .attr('x1', (d) => d.source.x)
      .attr('y1', (d) => d.source.y)
      .attr('x2', (d) => d.target.x)
      .attr('y2', (d) => d.target.y);

    nodeSel.attr('cx', (d) => d.x).attr('cy', (d) => d.y);
  }

  function isNeighbor(a, b) {
    const set = adjacency.get(a);
    return set ? set.has(b) : false;
  }

  /** 鼠标悬停：非邻居节点与连线淡出 */
  function fade(opacity) {
    return function (event, d) {
      if (!nodeSel || !linkSel) return;

      nodeSel.style('fill-opacity', (o) => (isNeighbor(d.name, o.name) ? 1 : opacity));
      d3.select(this).style('fill-opacity', 1);

      linkSel.style('opacity', (l) =>
        l.source.name === d.name || l.target.name === d.name ? 1 : opacity
      );
    };
  }

  function restore() {
    if (!nodeSel || !linkSel) return;
    nodeSel.style('fill-opacity', 0.9);
    linkSel.style('opacity', 1);
  }

  /** 按当前年份刷新画面（只做显隐与样式，不改任何坐标） */
  function render() {
    measure();
    ensureStage();

    const { nodes, links } = visibleGraph();

    // 邻接表：每次渲染重建，避免跨年份/跨删除状态串数据
    adjacency = new Map();
    for (const n of nodes) adjacency.set(n.name, new Set());
    for (const l of links) {
      adjacency.get(l.source.name).add(l.target.name);
      adjacency.get(l.target.name).add(l.source.name);
    }

    // 退场立即移除；入场标记 is-new，随后统一淡入
    linkSel = linkLayer.selectAll('line')
      .data(links, (d) => d.key)
      .join(
        (enter) => enter.append('line').classed('is-new', true),
        (update) => update.classed('is-new', false),
        (exit) => exit.remove()
      )
      .attr('stroke-width', (d) => linkWidth(d, year));

    nodeSel = nodeLayer.selectAll('circle')
      .data(nodes, (d) => d.name)
      .join(
        (enter) => enter.append('circle').classed('is-new', true),
        (update) => update.classed('is-new', false),
        (exit) => exit.remove()
      )
      .attr('r', (d) => nodeRadius(d, year))
      .attr('fill', (d) => GROUP_COLOR.get(d.group) || '#ccc')
      .attr('fill-opacity', 0.9)
      .attr('stroke-opacity', 0);

    // <title> 用 data join，避免每次渲染重复追加
    nodeSel.selectAll('title').data((d) => [d.name]).join('title').text((d) => d);

    nodeSel
      .on('mouseover', fade(0.1))
      .on('mouseout', restore)
      .on('click', function (event, d) {
        event.stopPropagation();
        highlight(d.name);
        if (onSelectOrg) onSelectOrg(d.name);
      })
      .on('dblclick', function (event, d) {
        event.stopPropagation();
        event.preventDefault();
        removeOrg(d.name);
      });

    // 拖动：直接把节点挪到指针处并保持（没有 simulation 会把它拽回去）
    nodeSel.call(
      d3.drag()
        .on('start', function () {
          d3.select(this).raise();
        })
        .on('drag', function (event, d) {
          d.x = Math.max(EDGE_PAD, Math.min(size.width - EDGE_PAD, event.x));
          d.y = Math.max(EDGE_PAD, Math.min(size.height - EDGE_PAD, event.y));
          applyPositions();
        })
    );

    applyPositions();

    // 只给新出现的元素做淡入；已经在场的元素保持原样，不产生任何位移或闪烁
    linkSel.filter('.is-new').style('opacity', 0)
      .transition().duration(FADE_IN_MS).style('opacity', 1);
    nodeSel.filter('.is-new').style('opacity', 0)
      .transition().duration(FADE_IN_MS).style('opacity', 1);

    return { nodes: nodes.length, links: links.length };
  }

  /** 淡出与指定组织无关的节点和连线 */
  function fadeOthers(orgName) {
    nodeSel.style('fill-opacity', (o) =>
      o.name === orgName || isNeighbor(orgName, o.name) ? 1 : 0.1
    );
    linkSel.style('opacity', (l) =>
      l.source.name === orgName || l.target.name === orgName ? 1 : 0.1
    );
  }

  /** 放大并高亮指定组织，同时淡出无关节点 */
  function highlight(orgName) {
    if (!nodeSel) return;

    const target = nodeSel.filter((d) => d.name === orgName);
    if (target.empty()) return;

    target.interrupt()
      .transition().duration(700).attr('r', 15)
      .transition().duration(3000).attr('r', (d) => nodeRadius(d, year));

    fadeOthers(orgName);
  }

  /** 「模拟反恐」：删除一个组织及其全部连线（其余节点位置不变） */
  function removeOrg(orgName) {
    removed.add(orgName);
    return render();
  }

  /** 「重绘网络」：恢复全部被删除的组织 */
  function resetRemoved() {
    removed.clear();
    return render();
  }

  /** 切换年份 */
  function setYear(next) {
    year = Math.min(MAX_YEAR, Math.max(MIN_YEAR, Math.round(next)));
    return render();
  }

  function getYear() {
    return year;
  }

  /** 当前画面的统计信息 */
  function stats() {
    const { nodes, links } = visibleGraph();
    return { nodes: nodes.length, links: links.length, removed: removed.size };
  }

  /** 窗口尺寸变化后按新画布重新计算布局 */
  function resize() {
    computeLayout();
    return render();
  }

  async function load() {
    const raw = await d3.json('data/nodeslinks.json');
    normalize(raw);
    computeLayout();
    return render();
  }

  return { load, render, highlight, removeOrg, resetRemoved, setYear, getYear, stats, resize };
}
