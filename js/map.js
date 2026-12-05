/**
 * 左上角小地图：显示某个恐怖组织发动过袭击的地点。
 *
 * 相比 2017 年原版的修复：
 *   - 原版 mapData() 直接访问 data[0].locations，若组织名在数据中不存在会抛 TypeError，
 *     导致整个页面脚本中断。现在找不到时清空标记并给出文字提示。
 *   - 原版对同一个 svg 反复 selectAll('circle') 但从不清理，切换组织时旧点会残留。
 *   - 原版用 d3.json 的回调写法，v7 改为 Promise。
 */

const MAP_W = 200;
const MAP_H = 150;

export function createMap(svgEl, captionEl) {
  const svg = d3.select(svgEl)
    .attr('viewBox', `0 0 ${MAP_W} ${MAP_H}`)
    .attr('preserveAspectRatio', 'xMidYMid meet');

  // 原版 scale(width3) 被随后的 scale(30) 覆盖，等价于 scale(30)
  const projection = d3.geoMercator()
    .scale(30)
    .translate([MAP_W / 2, MAP_H / 1.35]);

  const path = d3.geoPath().projection(projection);

  const landLayer = svg.append('g').attr('class', 'map-land');
  const dotLayer = svg.append('g').attr('class', 'map-dots');

  let locationsByOrg = null;

  /** 加载底图与地点数据 */
  async function load() {
    const [geojson, attacks] = await Promise.all([
      d3.json('data/world-110m.geojson'),
      d3.json('data/attackLocations.json')
    ]);

    landLayer.append('path').attr('d', path(geojson));

    locationsByOrg = new Map();
    for (const org of attacks.locations) {
      locationsByOrg.set(org.name, org.locations);
    }
  }

  function clearDots() {
    dotLayer.selectAll('circle').remove();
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
      captionEl.textContent = text;
    }
  }

  /**
   * 显示指定组织的袭击地点。
   * @param {string|null} orgName 组织名；传 null 清空
   */
  function show(orgName) {
    clearDots();

    if (!orgName) {
      setCaption('');
      return;
    }

    const locs = locationsByOrg ? locationsByOrg.get(orgName) : null;

    if (!locs || locs.length === 0) {
      setCaption(`${orgName}（暂无地点数据）`);
      return;
    }

    dotLayer.selectAll('circle')
      .data(locs)
      .join('circle')
      .attr('class', 'map-dot')
      .attr('cx', (d) => projection([d[1], d[0]])[0])
      .attr('cy', (d) => projection([d[1], d[0]])[1])
      .attr('r', 2.5);

    const wiki = `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(orgName)}`;
    setCaption(orgName, wiki);
  }

  return { load, show };
}
