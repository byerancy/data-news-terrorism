/**
 * 左上角地图：显示恐怖袭击的地理分布。
 *
 * 两种模式：
 *   - 全球视图（默认）：显示全部 45,022 个袭击地点，呈现整体分布。
 *   - 组织视图：点击网络图节点或正文红色词后，只显示该组织的袭击地点。
 *
 * 为什么点层用 canvas 而不是 SVG：
 *   全球视图要画 45,022 个点。实测 SVG 会留下 4.5 万个 DOM 节点（创建 77ms + 布局 47ms），
 *   之后页面上任何 hover / zoom / 重排都要拖着这批节点；canvas 画同样数据只要 13–35ms
 *   且零 DOM 节点。底图只有一条 path，仍用 SVG。
 *
 * 相比 2017 年原版的修复：
 *   - 原版只有组织视图，没有空值保护：mapData() 直接访问 data[0].locations，
 *     组织名对不上时抛 TypeError 导致整个页面脚本中断。现在找不到时给出文字提示。
 *   - 原版切换组织时旧圆点会残留（selectAll('circle') 但从不清理）。
 *   - 原版用 d3.json 的回调写法，v7 改为 Promise。
 */

const MAP_W = 280;
const MAP_H = 210;
const DOT_RADIUS = 1.3;
const DOT_ALPHA = 0.32;

/** 全球视图下的提示文字 */
const WORLD_CAPTION = '全球 45,022 起袭击 · 324 个组织';

/** 读取 CSS 里的 --brand，地图点色跟随主题色，避免配色要改两处 */
function brandRGB() {
  const css = getComputedStyle(document.documentElement)
    .getPropertyValue('--brand')
    .trim();
  const m = /^#([0-9a-f]{6})$/i.exec(css);
  if (!m) return [229, 72, 77];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function createMap(svgEl, canvasEl, captionEl) {
  const svg = d3.select(svgEl)
    .attr('viewBox', `0 0 ${MAP_W} ${MAP_H}`)
    .attr('preserveAspectRatio', 'xMidYMid meet');

  const projection = d3.geoMercator()
    .scale(42)
    .translate([MAP_W / 2, MAP_H / 1.35]);

  const path = d3.geoPath().projection(projection);

  const landLayer = svg.append('g').attr('class', 'map-land');

  // canvas 按 devicePixelRatio 放大，避免高分屏发虚
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvasEl.width = MAP_W * dpr;
  canvasEl.height = MAP_H * dpr;
  const ctx = canvasEl.getContext('2d');

  /** 全部地点（扁平数组）与按组织索引的映射 */
  const allPoints = [];
  const pointsByOrg = new Map();
  let currentOrg = null;

  const [r, g, b] = brandRGB();
  const dotColor = `rgba(${r}, ${g}, ${b}, ${DOT_ALPHA})`;

  function drawPoints(points) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, MAP_W, MAP_H);
    ctx.fillStyle = dotColor;
    for (const p of points) {
      const xy = projection([p[1], p[0]]);
      if (!xy) continue;
      ctx.beginPath();
      ctx.arc(xy[0], xy[1], DOT_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function clearPoints() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, MAP_W, MAP_H);
  }

  function setCaption(text, href) {
    if (!captionEl) return;
    captionEl.textContent = '';
    if (!text) return;

    if (href) {
      const a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = text;
      captionEl.appendChild(a);
    } else {
      captionEl.appendChild(document.createTextNode(text));
    }

    // 组织视图下附一个返回全球视图的按钮
    if (currentOrg) {
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'map-card__back';
      back.textContent = '全球视图';
      back.setAttribute('aria-label', '返回全球视图');
      back.addEventListener('click', (event) => {
        event.stopPropagation();
        show(null);
      });
      captionEl.appendChild(back);
    }
  }

  /** 加载底图与地点数据 */
  async function load() {
    const [geojson, attacks] = await Promise.all([
      d3.json('data/world-110m.geojson'),
      d3.json('data/attackLocations.json')
    ]);

    landLayer.append('path').attr('d', path(geojson));

    for (const org of attacks.locations) {
      pointsByOrg.set(org.name, org.locations);
      for (const p of org.locations) allPoints.push(p);
    }
  }

  /**
   * 显示指定组织的袭击地点。
   * @param {string|null} orgName 组织名；传 null 显示全球视图
   */
  function show(orgName) {
    currentOrg = orgName || null;

    if (!currentOrg) {
      drawPoints(allPoints);
      setCaption(WORLD_CAPTION);
      return;
    }

    const locs = pointsByOrg.get(currentOrg);

    if (!locs || locs.length === 0) {
      clearPoints();
      setCaption(`${currentOrg}（暂无地点数据）`);
      return;
    }

    drawPoints(locs);

    const wiki = `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(currentOrg)}`;
    setCaption(currentOrg, wiki);
  }

  /** 当前是否处于组织视图 */
  function isOrgView() {
    return currentOrg !== null;
  }

  return { load, show, isOrgView };
}
