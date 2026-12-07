# 广西 3D 全息旅行导览地图

一个**单文件、零外链、可直接双击打开**的广西 3D 交互式旅行地图。使用 Three.js 构建全息地形，叠加真实 DEM 高程、14 市区域划分与 113 处景点，支持自动导览、路线规划、景点弹窗、实拍照片、本地音乐播放等交互。

![项目预览](docs/preview.jpg)

> 当前版本：**v0.3.1（航线视觉优化）**  
> 在线源码：[ThePandaQ/guangxi-3d-travel-map](https://github.com/ThePandaQ/guangxi-3d-travel-map)

## 特性

- **3D 全息地形**：真实 DEM 高程，夸张约 33 倍，呈现广西喀斯特地貌起伏。
- **14 市区域划分**：不同市域色调、发光市界、金色省界，市名常驻显示。
- **113 处景点**：自然山水、人文古迹、博物馆、小吃美食、网红打卡、滨海海岛六类，按 5A、4A、特色秘境分级。
- **类型筛选**：侧栏可按类型过滤，地图同步隐藏非当前类型图钉与标签，避免点位堆叠。
- **悬浮棱角标记**：鼠标悬停放大，点击弹出景点信息与实拍照片。
- **自动导览**：逐站飞行、图钉发光、全息扫描弹窗、照片按导览时长轮播。
- **路线规划**：8 条主题路线 + 自定义多选，支持智能排序、总里程/驾车时长/建议天数、一键查看全程。
- **电影感航线**：保留原地图霓虹配色，仅路线采用细红线、方向箭头、红色城市牌与站点序号，接近《流浪地球》导航图风格。
- **照片查看器**：点击弹窗照片打开小窗大图，点击图片切换下一张。
- **本地音乐播放器**：支持 mp3 / wav / flac / m4a / aac / ogg，支持 LRC 歌词、扫描文件夹、单曲删除、一键清空、独立音效音量。
- **曲库保存**：可把本地歌曲打包进新的 HTML，下次打开仍可播放。
- **单文件交付**：构建产物内嵌 Three.js、数据与照片，不依赖任何在线资源。

![自动导览预览](docs/preview-tour.jpg)

![路线规划预览](docs/preview-route.jpg)

## 快速开始

要求 Node.js 18+。

```bash
npm install
npm run build
```

构建完成后直接打开根目录的 `广西3D旅行导览地图.html` 即可，无需启动服务器。

当前仓库已包含构建产物与预生成照片数据，也可以跳过构建直接打开 HTML。

## 测试

测试脚本使用本机 Chrome，默认路径为：

```text
C:/Program Files/Google/Chrome/Application/chrome.exe
```

如路径不同，请修改 `tools/test.mjs`、`tools/flicker.mjs`、`tools/extra.mjs` 中的 `executablePath`。

```bash
npm test          # 113 站逐站核对、自动换站、侧栏收起
npm run test:flicker   # 闪烁 / 黑屏 / 亮度突变
npm run test:extra     # 标签避让与多分辨率检查
npm run test:route     # 路线规划、排序、全程视角与手机面板
```

## 目录结构

```text
gx-map/
├─ src/
│  ├─ main.js             # 场景、交互、弹窗、导览、播放器
│  ├─ terrain.js          # 全息地形、市域着色、边界线
│  ├─ spots.js            # 基础景点数据、类别与分级
│  ├─ spots-extra.js      # 博物馆 / 小吃 / 网红打卡扩充数据
│  ├─ picks.js            # 景点照片选择
│  ├─ audio.js            # UI 音效与本地音乐播放器
│  └─ index.template.html # 单文件 HTML 模板与 UI/CSS
├─ data/
│  ├─ dem.json            # DEM 高程
│  ├─ geo_world.json      # 省界 / 市界世界坐标
│  ├─ regions.json        # 市域栅格、掩膜、边界描边
│  ├─ gx_cities.json      # 广西 14 市边界
│  ├─ gx_province.json    # 广西省界
│  └─ poi_expand.json     # 扩充景点的 POI 解析结果
├─ dem/                   # AWS Terrain Tiles 原始高程瓦片
├─ photos_data.json       # 内嵌照片数据（base64）
├─ tools/
│  ├─ build.mjs           # esbuild 打包并注入单文件 HTML
│  ├─ build_dem.py        # 生成 DEM 数据
│  ├─ build_geo.py        # 生成省界 / 市界坐标
│  ├─ build_regions.py    # 生成市域栅格与边界描边
│  ├─ build_photos.py     # 压缩并内嵌景点照片
│  ├─ search_photos_extra.py # 新增景点候选照片抓取
│  └─ test*.mjs           # Puppeteer 回归测试
├─ 广西3D旅行导览地图.html  # 最终单文件产物
├─ CHANGELOG.md
└─ LICENSE
```

## 数据与素材说明

- 地形高程来自 **AWS Terrain Tiles**。
- 广西省界、14 市边界与景点坐标来自公开地理数据，仅用于地图展示与学习交流。
- 景点照片来自公开网络，版权归原作者所有；本项目仅用于非商业演示。如有侵权，请在 Issues 中联系删除。
- 代码以 MIT License 开源；第三方数据、照片与地图素材不自动适用 MIT 许可，使用前请自行确认授权。

## 版本与分支管理

采用语义化版本 `MAJOR.MINOR.PATCH`：

- `main`：稳定发布分支，只有通过测试的版本才合并进来。
- `develop`：日常开发集成分支，功能与修复先进入这里。
- `feature/<name>`：新功能分支，从 `develop` 切出，完成后合并回 `develop`。
- `fix/<name>`：缺陷修复分支，从 `develop` 或 `main` 切出。
- `release/<version>`：发布准备分支，测试通过后合并到 `main` 并打标签。

发布流程：

```bash
# 1. 从 develop 切功能分支
git checkout develop
git checkout -b feature/example

# 2. 每个独立改动提交一次
git add .
git commit -m "feat: add example"

# 3. 合并回 develop
git checkout develop
git merge --no-ff feature/example

# 4. 准备发布
git checkout -b release/0.2.0
# 更新版本号与 CHANGELOG
git checkout main
git merge --no-ff release/0.2.0
git tag -a v0.2.0 -m "v0.2.0"
git push origin main develop --tags
```

## 路线图

- [ ] 移动端手势与性能优化
- [ ] 景点搜索与筛选
- [ ] 更多城市与景点数据
- [ ] 行程导出为图片 / 文本，便于分享
- [ ] 主题皮肤与配色切换

## License

代码部分采用 [MIT License](LICENSE)。第三方数据与照片版权归原作者所有，详见上方“数据与素材说明”。
