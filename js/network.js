/**
 * 力导向网络图：恐怖组织合作关系。
 *
 * 数据语义（重要）：nodes/links 上的年份字段是「截至该年的累计值」，不是当年快照。
 * 因此 2016 年恰好等于全量（324 节点 / 441 连线），拖动年份滑块看到的是网络逐年生长。
 *
 * 相比 2017 年原版（d3 v4）修复的问题：
 *   1. linkedByIndex 是全局对象且从不重置 → 每次渲染重建。
 *   2. 「重绘网络」只删 circle/line，zoom 矩形与 <g> 逐次叠加 → 每次整体重建。
 *   3. 双击删除节点后仍把全量 graph.nodes 喂给 simulation → 删除的节点仍在参与模拟。
 *      改为维护 removed 集合，渲染时从数据层过滤。
 *   4. highlight() 用 .style('r', 15) 放大节点，r 是 SVG 属性不是 CSS 属性 → 改用 .attr('r')。
 *   5. 重复调用 redraw() 会新建 simulation 而不停止旧的 → 渲染前先 stop()。
 *   6. 单击有 350ms 延迟（用 setTimeout 区分单击/双击）→ 单击立即响应，双击额外执行删除。
 *   7. d3.json 回调写法 → Promise；d3.event → 事件作为回调首参（v7 约定）。
 *   8. 社区配色：d3.schemeCategory20 在 v5 已移除，此处硬编码原版的隐式映射顺序，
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
 * 复现该顺序以保持配色不变。group 编号 → 颜色见下方 colorOf。
 */
const GROUP_ORDER = [6, 1, 3, 13, 2, 15, 9, 12, 8, 4, 10, 5, 11, 7, 14];
const GROUP_COLOR = new Map(GROUP_ORDER.map((g, i) => [g, CATEGORY_20[i]]));

const MIN_YEAR = 1970;
const MAX_YEAR = 2016;
const DEFAULT_YEAR = 2016;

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

  let allNodes = [];          // 全部节点（含 x/y，跨渲染保留坐标）
  let allLinks = [];          // 全部连线，source/target 为字符串
  let year = DEFAULT_YEAR;
  const removed = new Set();  // 「模拟反恐」中被删除的组织名

  let simulation = null;
  let rootG = null;
  let nodeSel = null;
  let linkSel = null;
  let adjacency = new Map();  // name -> Set(邻居 name)，每次渲染重建
  let size = { width: 0, height: 0 };

  /** 把原始 JSON 整理成内部结构，把 source/target 固定为字符串 */
  function normalize(raw) {
    allNodes = raw.nodes.map((n) => {
      const counts = {};
      for (const k of Object.keys(n)) {
        if (/^\d{4}$/.test(k)) counts[k] = n[k];
      }
      return { name: n.name, group: n.group, counts };
    });

    allLinks = raw.links.map((l) => {
      const counts = {};
      for (const k of Object.keys(l)) {
        if (/^\d{4}$/.test(k)) counts[k] = l[k];
      }
      return {
        source: typeof l.source === 'object' ? l.source.name : String(l.source),
        target: typeof l.target === 'object' ? l.target.name : String(l.target),
        counts
      };
    });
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
      .map((l) => ({ source: l.source, target: l.target, counts: l.counts }));

    return { nodes, links };
  }

  function measure() {
    const node = svgEl;
    size = {
      width: node.clientWidth || node.getBoundingClientRect().width || 800,
      height: node.clientHeight || node.getBoundingClientRect().height || 600
    };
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

  /** 完整重建画面 */
  function render() {
    measure();

    if (simulation) {
      simulation.stop();
      simulation = null;
    }

    svg.selectAll('*').remove();

    const { nodes, links } = visibleGraph();

    // 邻接表：每次渲染重建，避免跨年份/跨删除状态串数据
    adjacency = new Map();
    for (const n of nodes) adjacency.set(n.name, new Set());
    for (const l of links) {
      adjacency.get(l.source).add(l.target);
      adjacency.get(l.target).add(l.source);
    }

    rootG = svg.append('g');

    linkSel = rootG.append('g')
      .attr('class', 'links')
      .selectAll('line')
      .data(links)
      .join('line')
      .attr('stroke-width', (d) => linkWidth(d, year));

    nodeSel = rootG.append('g')
      .attr('class', 'nodes')
      .selectAll('circle')
      .data(nodes, (d) => d.name)
      .join('circle')
      .attr('r', (d) => nodeRadius(d, year))
      .attr('fill', (d) => GROUP_COLOR.get(d.group) || '#ccc')
      .attr('fill-opacity', 0.9)
      .attr('stroke-opacity', 0);

    nodeSel.append('title').text((d) => d.name);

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

    simulation = d3.forceSimulation(nodes)
      .force('link', d3.forceLink(links).id((d) => d.name))
      .force('charge', d3.forceManyBody().strength(-4))
      .force('center', d3.forceCenter(size.width / 1.7, size.height / 2))
      .on('tick', ticked);

    const drag = d3.drag()
      .on('start', (event, d) => {
        if (!event.active) simulation.alphaTarget(0.3).restart();
        d.fx = d.x;
        d.fy = d.y;
      })
      .on('drag', (event, d) => {
        d.fx = event.x;
        d.fy = event.y;
      })
      .on('end', (event, d) => {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null;
        d.fy = null;
      });

    nodeSel.call(drag);

    // 缩放与平移：绑定在 svg 上，作用到 rootG；禁用双击缩放（双击用于删除节点）
    svg.call(
      d3.zoom()
        .scaleExtent([0.5, 4])
        .on('zoom', (event) => rootG.attr('transform', event.transform))
    );
    svg.on('dblclick.zoom', null);

    // 重建后沿用上次的缩放/平移状态，避免切换年份时视图跳回原点
    const prev = svg.property('__zoom');
    if (prev) rootG.attr('transform', prev);

    return { nodes: nodes.length, links: links.length };
  }

  function ticked() {
    const radius = 6;
    linkSel
      .attr('x1', (d) => d.source.x)
      .attr('y1', (d) => d.source.y)
      .attr('x2', (d) => d.target.x)
      .attr('y2', (d) => d.target.y);

    nodeSel
      .attr('cx', (d) => {
        d.x = Math.max(radius, Math.min(size.width - radius, d.x));
        return d.x;
      })
      .attr('cy', (d) => {
        d.y = Math.max(radius, Math.min(size.height - radius, d.y));
        return d.y;
      });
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

  /** 「模拟反恐」：删除一个组织及其全部连线 */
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

  /** 窗口尺寸变化后重新居中 */
  function resize() {
    measure();
    if (!simulation) return;
    simulation.force('center', d3.forceCenter(size.width / 1.7, size.height / 2));
    simulation.alpha(0.3).restart();
  }

  async function load() {
    const raw = await d3.json('data/nodeslinks.json');
    normalize(raw);
    return render();
  }

  return { load, render, highlight, removeOrg, resetRemoved, setYear, getYear, stats, resize };
}
