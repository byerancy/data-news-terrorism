# 暗流：恐怖网络的诞生

第三届数据新闻大赛参赛作品（2017）。基于全球恐怖主义数据库（GTD, 1970–2016），
用社会网络分析方法呈现恐怖组织之间的合作网络。

- **在线访问**：<https://byerancy.github.io/data-news-terrorism/>
- **作者**：刘智

## 交互说明

| 操作 | 效果 |
|---|---|
| 单击网络图中的节点 | 左上角地图显示该组织发动过袭击的地点，并高亮其合作关系 |
| 双击节点 | 「模拟反恐」：删除该组织及其全部连线 |
| 「重绘网络」 | 恢复全部被删除的组织 |
| 拖动底部滑块 | 回看 1970–2016 年合作网络的生长过程（数据为**累计值**） |
| 拖动 / 滚轮 | 平移 / 缩放网络图 |
| 点击正文中的红色词 | 高亮对应组织并显示其活动地点 |

## 本地运行

页面用 ES Modules + `fetch` 加载数据，**不能直接双击 `index.html` 打开**（浏览器在 `file://`
协议下会拦截），需要起一个本地静态服务器：

```bash
cd data-news-terrorism
python3 -m http.server 8000
# 然后访问 http://localhost:8000
```

或者用 Node：

```bash
npx serve . -l 8000
```

## 目录结构

```
index.html          页面结构与正文（无内联脚本与样式）
css/style.css       全部样式，含 <900px 的移动端单栏布局
js/main.js          入口：加载数据、绑定事件
js/network.js       力导向网络图（d3 v7）
js/map.js           左上角小地图
js/charts.js        四张折线图（Chart.js v4）
js/chart-data.js    图表数据，从原 HTML 中抽出的硬编码数组
data/               网络、地点、世界底图三份 JSON
vendor/             d3 v7.9.2 与 Chart.js v4.6.2 的本地副本（不依赖 CDN）
vercel.json         Vercel 部署配置
```

零构建步骤：没有 `package.json`、没有打包器，改完文件直接刷新即可。

## 部署

**GitHub Pages**（当前线上）：推送到 `master` 分支即自动发布，无需额外配置。

```bash
git add . && git commit -m "..." && git push origin master
```

**Vercel**：在 Vercel 导入本仓库即可，Framework Preset 选 *Other*，
Build Command 留空，Output Directory 留空（纯静态）。

## 重构记录（2017 → 2026）

原版是 2017 年边学边写的 875 行单文件 HTML，HTML / CSS / JS / 数据全部混在一起。
本次重构保持视觉与交互不变，主要改动：

**结构**
- 拆分为 `index.html` + `css/` + `js/` + `data/` + `vendor/`，去掉 jQuery。
- d3 v4.10 → v7.9，Chart.js 2.6 → v4.6（改为本地副本，仍不走 CDN）。
- 删除 20+ 个废弃文件（`index2.html`、`large.html`、`m;.html`、试验用 JSON 等，共约 6.5MB）。
- 补 `.gitignore`（`.DS_Store`、`.idea/`、`.ipynb_checkpoints/`）。

**修复的 bug**
- `linkedByIndex` 是全局对象且从不重置 → 每次渲染重建邻接表。
- 「重绘网络」只删 `circle`/`line`，zoom 矩形与 `<g>` 逐次叠加 → 每次整体重建。
- 双击删除节点后仍把全量节点喂给 simulation，删除的节点仍在参与模拟 → 改为从数据层过滤。
- `highlight()` 用 `.style('r', 15)` 放大节点（`r` 是 SVG 属性不是 CSS 属性）→ 改用 `.attr('r')`。
- 重复 `redraw()` 会新建 simulation 而不停止旧的 → 渲染前先 `stop()`。
- 单击有 350ms 延迟（`setTimeout` 区分单击/双击）→ 单击立即响应。
- `mapData()` 直接访问 `data[0].locations`，组织名对不上时整个脚本崩溃 → 加空值保护。
- **图表 labels 有 47 个年份（1970–2016）但 data 只有 46 个值** —— GTD 缺 1993 年数据，
  labels 忘了同步删掉，导致 1993–2015 整体错位一年、2016 悬空 → 修正为 46 个年份。
- `window.myLine` 被 4 个图表重复赋值 → 各自独立持有。
- 缺少 `<meta viewport>`，移动端显示为缩小的桌面版 → 补上并加单栏布局。
- 财新外链为 `http://` → 改 `https://`。

**新增**
- 年份滑块与播放按钮。`nodeslinks.json` 里每个节点和连线都带 1970–2016 的累计值，
  原版 `redraw(year)` 已参数化但只调用了 `redraw('2016')`，UI 也未实现。
- 「模拟反恐」的 `alert()` 改为非阻塞提示条。
- 正文里 `<span class="high" alt="...">` 的 `alt` 改为 `data-org`（`alt` 在 `span` 上无效）。
