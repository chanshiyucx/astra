# 跟读网页（web/）

## 1. 架构

```
pipeline ──▶ pipeline/library/ ──同步──▶ R2（自定义域名）
                                                  ▲
                         Vercel 上的 Next.js ──读取─┘   浏览器 <audio> 直接从 R2 播放
```

- **收藏的句子**、**播放进度**、**学习统计**和**句子解析**是仅有的由网页写入的数据：同一个桶里的 `user/favorites.json`、`user/progress.json`、`user/stats.json` 和 `user/explanations/<课程>.json`，由 `/api/favorites`、`/api/progress`、`/api/stats`、`/api/explain` 在服务端通过 R2 的 S3 接口读写，所以每台设备看到的是同一份（见第 5、6、9、10 节）。
- **代码和内容分开发布**。新增一课只需跑完流程，再运行 `./sync_r2.sh` 同步到 R2，不用改代码。
- 页面在服务端读取 `catalog.json` 和 `alignment.json`，用 `"use cache"` 缓存：课程列表 `minutes`，单课 `days`（还取不到对齐结果的课 `minutes`，免得同步途中打开的新课一直显示不存在）。浏览器只直接请求音频，`<audio>` 播放跨域文件不需要 CORS，所以 R2 不用配置 CORS 规则。
- 构建时 `generateStaticParams` 会把已有课程预渲染成静态页。之后新增的课程第一次访问时按需渲染并缓存，列表按缓存策略重新验证。想立即生效就在 Vercel 重新部署。读取 R2 的 `fetch` 都加了 `cache: "no-store"`，缓存只由 `"use cache"` 管理；否则 `fetch` 的结果会另外存进 `.next/cache`，而 Vercel 会在两次构建之间保留它，重新部署后仍可能读到旧内容。

## 2. 网页读取的文件（R2 根目录 = `pipeline/library/`）

```
catalog.json                    {"schema": 1, "lessons": [{"id", "dir", "title", "duration", "sentences"}]}
lessons/<dir>/alignment.json    对齐结果（格式见 alignment-pipeline.md 第 4 节），带 "schema": 1
lessons/<dir>/audio.mp3         与对齐时使用的音频为同一文件
```

同目录下的 `transcript.txt` 网页不读，放在 R2 上是作为备份。

```
user/favorites.json             收藏，由网页写入，格式见第 5 节
user/progress.json              播放进度，由网页写入，格式见第 6 节
user/stats.json                 学习统计，由网页写入，格式见第 9 节
user/explanations/<slug>.json   每课的句子解析，由网页写入，格式见第 10 节
```

`user/` 只属于网页：`sync_r2.sh` 推送和拉取都排除它，镜像推送时也不会删掉它。

网页地址用 catalog 里的 slug，如 `/lessons/0016-attending-an-exs-wedding`。页面通过 catalog 找到对应的 `dir`，再到 R2 取文件，路径中的每一段都做 URL 编码，因为目录名可能带空格和 `’`。列表和标题栏显示目录名开头的编号和 `title`。命名规则见 alignment-pipeline.md 的“课程目录命名”。

`schema` 是 pipeline 与网页之间的接口版本，格式不兼容地变化时递增。

## 3. 项目结构

由 `pnpm create next-app@latest`（Next.js 16，App Router、TypeScript、Tailwind CSS v4、ESLint，默认开启 Cache Components）生成，在此基础上增加：

```
web/
  app/
    icon.svg                 favicon，与 logo.tsx 同一图形，跟随系统明暗切换配色
    layout.tsx               左侧栏（手机上是抽屉）+ 右侧阅读区，ThemeProvider
    page.tsx                 首页：有上次读的课程就直接打开它，否则提示选课
    favorites/page.tsx       我的收藏：所有收藏的句子一起列出和播放
    stats/page.tsx           学习统计：听力时长、天数、热力图和每课时长
    api/favorites/route.ts   收藏接口：GET 读全部，POST 改一处，都要口令
    api/favorites/sentences/route.ts  收藏页的数据：每句的原文、单词时间和音频地址
    api/stats/route.ts       统计接口：GET 读全部，POST 加一次上传，都要口令
    api/progress/route.ts    进度接口：GET 读，POST 合并一台设备的进度并返回结果，都要口令
    api/explain/route.ts     解析接口：GET 读若干课的解析，POST 取一句的解析（没有就调用 Gemini 生成并保存），DELETE 删除一条，都要口令
    lessons/[id]/page.tsx    按 slug 查 catalog，读取数据并渲染 LessonReader
    manifest.ts              添加到主屏幕用的 Web App 清单
    not-found.tsx            页面或课程不存在时的提示，保留侧栏和手机顶栏
    error.tsx                页面渲染出错时的提示和重试，保留侧栏和手机顶栏
  components/
    shell/
      access-gate.tsx        根据站点配置和本机会话显示口令框或阅读界面
      token-unlock.tsx       访问口令输入框和输错后的锁定倒计时
      catalog.tsx            侧栏、首页和统计页共享服务端传入的课程目录
      lesson-list-skeleton.tsx 侧栏课程列表的加载占位
      lesson-nav.tsx         侧栏的两个 tab（全部课程 / 我的收藏）和共用的课程列表
      nav.tsx                侧栏、手机顶栏和抽屉开关
      playing-lesson.ts      侧栏订阅的当前播放课程
      progress-hydration.tsx 首次渲染后读入本地保存的进度
      progress-sync.tsx      进度同步：打开和回到页面时拉取，改动后和页面隐藏时上传
      home-start.tsx         首页：等进度同步后跳到上次读的课程，期间显示状态；没有就给出「Start the first lesson」
      notice.tsx             阅读区居中的提示：空、未开启、找不到或加载失败，可带一个操作按钮或链接
      stats-entry.tsx        侧栏底部的学习统计入口：今天的时长、连续天数和本周
      logo.tsx               标志（改图形时同步 app/icon.svg）
      theme-toggle.tsx       浅色 / 深色切换按钮
      touch-gestures.tsx     在 iOS Safari 里阻止双指放大页面
    favorites/
      favorites-provider.tsx 收藏的加载、乐观更新和写入队列
      favorites-reader.tsx  收藏页加载、重试和播放列表
      favorites-list.tsx    收藏句子、星标按钮和选中文字后的菜单
      favorites-player.tsx  收藏页播放器、快捷键和解析卡片
      use-favorites-playback.ts 跨课连续播放、循环和位置恢复
    explain/
      explain-panel.tsx      解析面板（宽屏在右侧，其他宽度停在播放栏上方）
      explain-body.tsx       解析内容：译文、词组、语法和加载占位
      explanation-actions.tsx 重新生成、二次确认删除等工具按钮
      explanation-card.tsx   收藏页里展开的解析卡片
      explain-mark.tsx       句末的 ✦ 标记
      use-explanations.ts    课文解析面板和收藏解析卡片的读取、操作与显示状态
      phrase.tsx             词组底纹的样式、词组在原句中的位置和高亮渲染
    lesson/
      lesson-reader.tsx      组合课文、播放栏、收藏与解析面板
      use-lesson-playback.ts 单课播放、循环、进度保存和位置恢复
      sentence-marks.tsx     正文右侧的收藏和解析标记，相近的合并
      transcript.tsx         正文段落、句子和选中文字后的菜单
    stats/
      stats-sync.tsx        读入统计、每分钟和页面隐藏时上传
      stats-view.tsx        统计页：同步状态、年份、数字卡片，组合下面几块
      stats-status.tsx      同步状态按钮和提示
      use-today.ts          跨过午夜和回到页面时更新「今天」
      heatmap.tsx           一年的每日热力图、日期选择与键盘导航
      use-heatmap-scroll.ts 热力图滚动、边界检测和尺寸变化处理
      bars.tsx              每月和每日时段的柱状图
      lesson-list.tsx       按时长排序的课程列表
      card.tsx              统计页的卡片
    player/
      player-shell.tsx      两种播放器共用的播放控制、循环标记和提示
      player-bar.tsx        课文进度条
      segmented-player-bar.tsx 收藏分段进度条
      immersive-overlay.tsx 沉浸模式下的进入提示、按键反馈和退出按钮
      reader-scroll.tsx     课文页和收藏页共用的滚动区和正文版心
      reader-skeleton.tsx   阅读区加载占位
      return-to-current.tsx 当前词离开视野时，回到它的按钮
      selection-actions.tsx 选中句子后的操作菜单
      current-word.ts       当前句订阅的播放词位置
      sentence-text.tsx     逐词高亮、收藏底纹和 AB 标记
      use-audio.ts          音频时钟、播放状态和加载后定位
      use-player.ts         共用的控制类型、循环、自动滚动和快捷键
      use-sentence-selection.ts 拖选和右键都扩成整句，并算出菜单位置
      use-listen-tracker.ts 记录真正播放过的音频片段，交给统计
    ui/
      floating-tip.tsx      播放器和统计图共用的浮动提示
      icon-button.tsx       只有图标的按钮
      spinner.tsx           跟随文字颜色的加载圈
      star-icon.tsx         收藏星标，已收藏时为实心
  lib/
    content.ts               课程资源地址、读取和缓存（server-only）
    schema.ts                课程目录和对齐数据的格式、类型与校验
    favorites/
      client.ts              浏览器端收藏 API
      model.ts               收藏格式、修改规则和按原文重新定位
      playlist.ts            收藏播放列表、句子时间和位置恢复
    explain/
      model.ts               解析格式、清理模型输出、按原文定位和高亮范围
      prompt.ts              提示词、示例和结构化输出的 schema
      gemini.ts              调用 Gemini generateContent（server-only）
      retry.ts               判断 Gemini 请求是否重试、需要等待多久
      client.ts              浏览器端解析 API
      cache.ts               当前会话共享的解析数据、请求状态和同句去重
    stats/
      model.ts               统计格式、合并、去重和分批
      summary.ts             按年汇总、连续天数、时长格式
      recorder.ts            浏览器端：待上传的听力（存在 localStorage）、上传和重试
      storage.ts             每个标签页的待上传队列及其归属，以及拒收记录的存储
      client.ts              浏览器端统计 API
    user-data.ts             user/ 下 JSON 文件的 R2 与开发本地存储、请求口令校验（server-only）
    http.ts                  路由共用的响应：不缓存的 JSON、错误、请求体校验（server-only）
    api-codes.ts             接口错误码，服务端和浏览器端共用
    storage.ts               localStorage 读写、键枚举和跨标签页监听
    snapshot.ts              本地快照的版本、迁移、结构校验和存储降级
    access-lockout.ts        口令输错后的锁定和倒计时
    access.ts                浏览器端口令存取、会话失效和跨标签页同步
    api-client.ts            收藏、进度和统计共用的请求封装，统一处理口令、JSON 请求体和 HTTP 错误
    versioned.ts             带版本的读改写与冲突重试
    playback.ts              循环、预卷和切句规则
    sentence-marks.ts        滚动条旁标记的合并与点击顺序
    sentence-records.ts      把按句子保存的记录对应到当前课文：先看 id，再看原文
    immersive.ts             沉浸模式开关（<html> 上的 data-immersive）
    sidebar.ts               侧栏收起状态（<html> 上的 data-sidebar-collapsed）和首次绘制前的脚本
    progress/
      model.ts               进度格式和合并规则（逐项保留较新的）
      local.ts               本机的进度（zustand + persist）：当前课程、每课位置、收藏页位置
      sync.ts                与服务器的拉取和上传
      client.ts              浏览器端进度 API
    timeline.ts              时间轴与二分查找
    dom.ts                   浏览器小工具：减少动画偏好、事件监听、提示气泡定位
    paths.ts                 页面路径、课程链接和课程路径解析
    site.ts                  站点名称和描述
    plural.ts                英文单复数
    cn.ts                    用 clsx 和 tailwind-merge 合并 class
  styles/                    全局样式，由 layout.tsx 引入 tailwindcss.css
    tailwindcss.css          入口：依次引入 tailwindcss、theme.css、base.css、utilities.css、motion.css，加载 typography 插件
    theme.css                Tailwind 主题：Rosé Pine 颜色、字体、dark 变体
    base.css                 基础层：color-scheme、焦点和选中样式、减少动画、主题切换的圆形展开
    utilities.css            工具类和组件样式：prose-rosepine、进度条、提示气泡、滚动渐隐
    motion.css               入场和循环动画，只在不要求减少动画时播放
  env.ts                     环境变量校验（@t3-oss/env-nextjs + zod）
  prettier.config.mjs        格式化配置，与 zero 项目一致
  scripts/
    serve-assets.mjs         课程资源的本地静态服务器（支持 Range，音频可拖动）
    dev-local.mjs            pnpm dev:local：用它提供 pipeline/library，再启动 next dev
  e2e/                       Playwright 端到端测试，见「端到端测试」
    fixtures.ts              两课假课程和静音音频
    server.ts                提供假课程，构建并启动测试用的应用
    backend.ts               在浏览器里模拟 /api 的内存后端
    *.spec.ts                按流程分组的测试
  playwright.config.ts       Playwright 配置
```

## 4. 高亮规则

- 每一帧（`requestAnimationFrame`）读 `audio.currentTime`，在按开始时间排序的词表里二分查找最后一个已开始的词。这个词一直高亮到下一个词开始，所以停顿时不会闪烁。
- 当前词所在的句子整句加底色。没有时间的词（如 `[start of story]`）不参与。
- 点词从该词前 150ms 开始播放；← / → 跳到上一句 / 下一句，播放超过 1 秒时 ← 先回到本句开头。
- 单句循环（按钮或 R）：播到本句结束就回到本句开头；循环时点词或切换句子，改为循环新的那一句。
- AB 循环：在正文中选中一段文字，点浮出的「Loop」；或点播放栏的 AB 按钮，再依次点起点句和终点句；或边听边按 A、B，把当前句标为起点、终点（只按 B 就是当前这一句）。范围按整句取，从起点句播到终点句结束再回到起点。
  - 点了 AB 按钮或按了 A 之后，点句子只标记，不跳转，正在播放的声音继续；播放栏上方提示下一步选哪一句。两端先点哪个都行，同一句点两次就只循环这一句；点完第二句立即从起点播放（按 B 不跳）。再点 AB 按钮或按 Esc 取消。两种方式可以混用，比如按 A 再点终点句。
  - 用按钮选句时，正文不自动滚动；按 A 之后照常跟随，直到手动滚动。两种情况都保持到选完、取消、切句或点「Back to current」为止。
  - 循环中 ← / → 只在范围内切换，到头回绕；点范围外的词、在进度条上拖到范围外，或按 Esc / 点播放栏的 AB 按钮，都会退出。循环中再按 A 会移动起点。
  - 循环时范围外的句子淡到 40%，范围内的句子不加标记（正在播放的句子无论是否循环都是同一个 overlay 底色）；单句循环同样只留这一句；选句时不淡出；首尾有 A / B 标记（只按了 A 时是描边的 A）；进度条上用半透明的色带标出范围，两端有竖线（收藏页的分段进度条也一样，色带盖在那几段上，分段本身粗细不变）。AB 按钮按当前状态开始选句、取消选句或退出循环。
  - 与单句循环互斥，开启一个会替换另一个。
- 课程播放时，整句在上下各 16px 的渐隐区之间完整可见就不滚动。否则将该句移到距顶部约 24px 处，到文末时以可滚动距离为限。单句超过可读区域高度时改为跟随当前词。手动滚动后 4 秒内不自动跟随。
- 收藏的句子在每行下半部画一道金色荧光笔底纹（背景图），可以和当前句的底色叠在一起。
- 正文区最右侧有一列标记：收藏的句子是金色短刻度，有解析的句子是紫色 ✦（同时收藏和解析的显示 ✦）。高度百分比 = 这句的开始时间 / 整课时长（不是它在正文里的位置）。悬停显示完整的原句（超过约 18rem 宽就换行，不截断；靠近上下两端的标记，提示往远离边缘的方向展开）；点标记跳到这句并把正文滚过去，播放状态不变：在播放就从这句接着播，暂停着就只移过去。
- 屏幕上相距不到 16px（一个点击区域）的标记合并成一个，放在其中第一句的位置；其中有解析的句子就显示 ✦。悬停显示下一次点击要去的句子，下面一行是「+N more nearby」（还有几句）；连续点击依次跳过组里的每一句，到最后一句后回到第一句。按窗口实际高度计算，窗口变矮时合并得更多（`lib/sentence-marks.ts`）。

### 沉浸模式

课文页和收藏页按 Z 进入：只留正文或收藏列表，侧栏、手机顶栏、标题、播放栏和右侧标记列都隐藏。再按 Z 退出；Esc 先退出 AB 循环、再关解析面板，都没有时才退出沉浸模式。

- 快捷键照常可用（空格、← / →、R、A / B、F、E），点词播放、拖选菜单、解析面板和「Back to current」也都保留。⌘B 在沉浸模式中不起作用，侧栏的折叠状态不变，退出后照旧。
- 进入时顶部提示「Immersive mode · Z or Esc to exit」，1.8 秒后消失。播放 / 暂停、单句循环、AB 循环的开关会在屏幕中央闪一下图标，作为隐藏的播放栏的替代；切句不提示，高亮本身就能看出来。
- 鼠标移动时右上角淡入退出按钮，停 2 秒后淡出；键盘聚焦时、不支持悬停的设备上一直显示。
- 状态是 `<html>` 上的 `data-immersive` 属性，配合 `immersive:` 变体用 CSS 隐藏，切换时阅读区不重新渲染。不写入 localStorage，刷新后回到普通模式；离开或隐藏这两个页面时自动退出。

## 5. 收藏

**操作**：按 F 收藏 / 取消收藏当前句（正在播放的那句，未播放时是第一句）；在正文中选中一段，浮出菜单里点「Favorite」，收藏选中的各句；如果这些句子都已收藏，按钮变成「Unfavorite」。按钮上的星标表示现在的状态：空心是还没收藏，实心是已收藏。修改立即显示，请求按顺序发出；保存失败会提示，并从服务器重新读取。

**侧栏**：顶部两个 tab，下面是同一份课程列表。「Lessons」（`/lessons/<slug>`）：点课程打开课文，右侧数字是时长。「Favorites」（`/favorites`）：右侧数字换成每课收藏了几句，没有收藏的课变淡；点课程把收藏列表移到那一课的第一句。两个 tab 记着同一个“当前课程”，切换规则见第 6 节。

**收藏页**：所有收藏的句子按课程顺序排成一个列表，每课前面一条分隔线。点句子从头播放，点单词从该词播放；播完停 0.8 秒再接下一句（单句循环重播、AB 循环回到 A 之前也停这么久），跨课也一样，到最后一句停止。播放栏和课文页相同（单句循环 R、AB 循环、上一句 / 下一句、快捷键），进度条换成每句一段。选中几句可以「Loop」或取消收藏。每句句首有星标按钮（桌面上悬停时淡入，手机上一直显示），点它取消收藏；取消的句子变淡留在原处，星标一直显示，再点可以收回来，下次打开收藏页才消失。

播放只用一个 `<audio>`：换课时换文件，地址带 `#t=`（媒体片段）直接从这句开始加载，到句末由逐帧检查接到下一句。浏览器按 HTTP Range 只取播放到的部分，不会下载整课音频；播完最后一句会清掉地址，停止下载。进入收藏页时由 `FavoritesProvider` 请求 `/api/favorites/sentences`。服务端从同一次读取返回收藏记录和可播放分组，不发送整课的对齐结果。若播放列表加载失败且尚无收藏记录，单独读取 `/api/favorites` 供侧栏使用，播放列表可手动重试。

`FavoritesProvider` 等写入队列完成后才读快照。如果读取期间发生新的本地修改，就丢弃该快照，等写入完成再读。星标和侧栏从这份快照叠加本地操作后计算。顶部总数包括暂时定位不到的收藏，侧栏每课只计可播放且仍被收藏的句子；首次加载分组时先显示存储的收藏数，等可播放分组就绪后才允许跳转。

Next.js 可以隐藏并保留离开的页面。离开时两个播放器都会暂停音频，收藏播放器也会取消句间停顿期间计划的续播。收藏页重新显示时会重新获取列表，列表中的句子变更时会重新建立播放器。加载失败时可在页内重试，口令失效时会回到解锁界面。

**格式**（`lib/favorites/model.ts`）：

```json
{ "schema": 1, "lessons": { "0001-introducing-yourself": [
  { "sentence": 3, "text": "This episode is a story about me, …", "at": "2026-12-11T19:18:24.768Z" }
] } }
```

- 按课程 slug 分组，组内按句子 id 排序。跨次写入时以 `(sentence, text)` 识别记录。同一编号可以保留不同版本的原文。取消收藏使用定位前存储的编号和原文。
- 除了句子 id 还存原文：重新对齐后 id 可能错位，显示时先看原 id 处的原文是否一致，不一致就找原文相同的另一句；原文已不存在的收藏不显示，但仍保留在文件里。
- 接口每次只收一个修改（收藏或取消收藏若干句），在服务端读出、修改、写回。写回用 ETag 做条件写入（`If-Match`，文件不存在时 `If-None-Match: *`），期间别的设备写过就随机等一会儿再重读重试，最多 5 次，所以多台设备同时改也不会互相覆盖。

**访问口令**

- 构建时设置了 `FAVORITES_TOKEN` 就启用全站口令界面。新访客直接输入口令，验证请求同时读取收藏，仅本次解锁创建的会话复用结果。其他标签页收到解锁通知后重新读取收藏，即使口令和上次相同。若验证超时（10 秒）或服务不可用，页面会提示稍后重试。没有配置口令时可以直接阅读。
- 口令保存在 `localStorage` 的 `astra.favorites-token`，沿用原有键名。已保存口令的设备先打开阅读界面，再后台验证。网络异常时仍可阅读已经加载的课程。
- 收藏、进度或统计接口对当前会话返回 401 时清除口令并回到输入框。其他标签页同步解锁或失效，旧会话的响应不会清除新口令。
- 口令框只控制客户端界面。服务端会校验用户数据接口的口令，预渲染的课程数据和音频地址仍可能公开。

服务端对带了错误口令的请求等 1 秒再回 401。浏览器连续输错 3 次会锁住输入框 30 秒，之后每次锁定时间翻倍，最长 5 分钟，提交按钮上的圆环显示剩余时间（`lib/access-lockout.ts`）。浏览器拒绝写入时，当前标签页在内存中继续计数，刷新后可能丢失。服务端的等待与 Vercel Firewall 也适用于自动化请求。

**存在哪**

收藏、进度、统计和解析各自在 `model.ts` 中声明文件路径、校验规则与空值。`lib/user-data.ts` 负责口令校验和存储读写，`lib/versioned.ts` 负责版本冲突重试。

| 环境 | R2 密钥 | 存储 | 口令 |
|---|---|---|---|
| 生产 | 有，且设置了 `FAVORITES_TOKEN` | R2 的 `user/favorites.json` | 必须 |
| 生产 | 未设置 `FAVORITES_TOKEN` | 收藏关闭，接口返回 503 | 公开阅读 |
| 生产 | 已设置口令但缺少 R2 密钥 | 接口返回 503 | 新访客暂时无法验证口令 |
| 开发 | 有 | R2（与线上同一份） | 设置了就要 |
| 开发 | 无 | 本地 `pipeline/library/user/favorites.json` | 设置了就要 |

## 6. 播放进度

页面读写的是本机的一份（`localStorage` 的 `astra.progress`，`lib/progress/local.ts`，用 zustand 的 persist），后台再和服务器的 `user/progress.json` 同步，所以换一台设备也能接着读：

- `lesson`：当前课程，两个 tab 共用。打开一课、主动播放或跳转、读一课时换句、在收藏页点课程或播放到另一课时改变。另一台设备切课后，在本机继续播放同一句也会切回本课。只是切 tab 看一眼不会改变。首页 `/` 有它就直接打开这一课。
- `lessons`：每课读到的句子，存句子的开始时间（毫秒）——重新对齐后句子 id 可能变，时间不会。换句时保存。保留每门课的位置，合并时按课程比较时间戳。
- `favorites`：收藏页的位置，存课程、句子 id 和原文；那句取消收藏了就落到它后面的一句。

打开页面时回到保存的那一句，高亮并滚动到它，处于暂停状态（浏览器不允许刷新后自动出声），播放即从这句开头继续。单句循环和 AB 循环不保存。

切到「Favorites」时：

| 当前课程 | 收藏列表停在 | 侧栏高亮 |
|---|---|---|
| 有收藏 | 上次的位置在这一课里就不动，否则这一课的第一句 | 这一课 |
| 没有收藏 | 上次的位置（没有就在顶部） | 那句所在的课 |

第二种情况当前课程不变，切回「Lessons」还是原来那一课。

保存的进度在首次渲染之后才读入（`skipHydration`，由 `ProgressHydration` 触发），所以服务端渲染的 HTML 与浏览器第一次渲染一致；恢复位置的代码等 `useProgressLoaded()` 为真再执行。

进度和统计共用 `lib/snapshot.ts`，底层读写使用 `lib/storage.ts`。读取本地快照时校验版本与结构，旧进度先迁移。解析失败时尽可能将原值备份到同名键加 `.invalid`，让恢复流程正常结束。读取到更高版本时，暂停写回该键。浏览器禁用存储或配额不足时，当前页面仍可在内存中使用，关闭前未同步的数据可能丢失。

**同步**（`lib/progress/sync.ts`、`components/shell/progress-sync.tsx`）：使用全站口令，解锁并完成本地恢复后即可同步。收藏、统计、进度各自处理网络故障，只有当前会话的 401 会令整个会话失效。三个模块只有在收到 HTTP 503 且响应包含 `code: "NOT_CONFIGURED"` 时才停止当前会话的后台同步。临时 503 按网络故障重试。

- 每一项（`lesson`、每课的位置、`favorites`）都记着改动时间 `at`，合并时逐项保留较新的。同一设备连续操作时保证时间递增。不同设备的时间相同时，用课程 ID、句子开始时间或收藏句子的内容打破平局，保证两边得到相同的结果。
- **同步时机**：页面加载、回到前台和网络恢复时同步。有待上传的改动就 POST 当前课程、收藏位置和待同步课程的进度，否则 GET。每批最多 500 课，服务器确认一批就从本地待同步列表移除这一批，上传期间再次修改过的课程会保留。两种请求都会返回服务器的最新进度。
- **上传**：本机改动后等 15 秒批量上传。上一笔尚未完成时等它结束再发，页面隐藏时用 `keepalive` 优先发送最近修改的进度，只发一批，按 JSON 编码后的字节数限制在 32 KiB 内，其余改动留到下次同步。网络请求失败后从 15 秒开始重试，间隔逐次翻倍，最长 2 分钟。口令失效时停止同步。
- 本地快照版本 3 用 `pendingLessons` 记录待同步的课程 ID。迁移版本 2 时，只有标记为 `dirty` 的旧快照需要补传一次全部课程。打开页面立即恢复位置，不用等网络。服务器确认上传且本机没有后续改动时才清除 `dirty` 标记，上传中刷新也能补传。
- **正在打开的课**：主动拖到首词前时保存 0，避免重新打开时回到旧句。暂停时跟随另一台设备的新位置，切回被 Next.js 保留的课程时也会核对位置。单句循环随之移动，跳到 AB 范围外时退出循环。正在播放时不中断，下一次换句会保存本机进度。
- **收藏页**：主动续播当前句时重新确认本机位置。打开时只恢复位置，使用当前显示的课程高亮侧栏。页面打开期间不跟随远端进度，下次打开时再用新位置。
- 旧版本只存本地的进度（persist 版本 1）在迁移时把改动时间记为 0，所以服务器上已有的进度优先，服务器上没有的项会上传。
- 各设备的时钟有误差，相差几秒内的两次改动先后可能判断错，对进度影响很小。

格式（`user/progress.json`）：

```json
{
  "schema": 1,
  "lesson": { "id": "0002-getting-up", "at": 1797000000000 },
  "lessons": { "0002-getting-up": { "ms": 41250, "at": 1797000000000 } },
  "favorites": { "spot": { "lesson": "0001-introducing-yourself", "sentence": 12, "text": "Nice to meet you." }, "at": 1796990000000 }
}
```

`favorites.spot` 为 `null` 表示收藏列表播放到了最后。存在哪和收藏相同（第 5 节的表），开发时没有 R2 密钥就写本地 `pipeline/library/user/progress.json`。

## 7. 主题

[Rosé Pine](https://rosepinetheme.com/palette/)：Dawn 为浅色，Moon 为深色。

- 由 `next-themes` 管理：默认跟随系统，点按钮切换后记在 `localStorage`，首屏前设置 `data-theme`，不会闪烁。
- `styles/theme.css` 用 HSL 写颜色，与 zero 项目一致；把调色板的 15 个角色和强调色 `accent`（浅色用 love、深色用 rose）注册为 Tailwind 颜色（`bg-surface`、`text-subtle`、`border-highlight-med` 等），并去掉了 Tailwind 默认色板，保证只用这套颜色。
- 每个颜色用 `light-dark(Dawn, Moon)` 写在一处，取哪一个由元素的 `color-scheme` 决定：`<html>` 上的 `data-theme` 为 `light` 或 `dark`，`styles/base.css` 据此设置 `color-scheme`，未设置时跟随系统。
- 字体：正文 Merriweather（`font-sans`），等宽 JetBrains Mono（`font-mono`），都由 `next/font/google` 加载可变字体。中文不在这两款字体里，回落到系统字体。
- `dark:` 变体跟随 `data-theme="dark"`，不跟随系统设置。
- 长文排版用 `@tailwindcss/typography`，写 `prose prose-rosepine`：`prose-rosepine` 把 prose 的各项颜色换成主题色，不需要再加 `dark:prose-invert`。

## 8. 开发与部署

课程资源默认从 R2 读取（`https://assets.astra.shiyu.me`，是 `env.ts` 里 `ASSETS_URL` 的默认值），本地开发和 Vercel 都不用配置：

```bash
cd web && pnpm install && pnpm dev
```

### 代码规范

| 命令 | 作用 |
|---|---|
| `pnpm lint` / `pnpm lint:fix` | ESLint（Next.js 规则，`eslint-config-prettier` 关掉与格式化冲突的规则） |
| `pnpm format` / `pnpm format:check` | Prettier：单引号、无分号，自动排序 import 和 Tailwind class（含 `cn()` 里的） |
| `pnpm type-check` | 生成路由类型后运行 `tsc --noEmit` |
| `pnpm check` | 依次运行 ESLint、类型检查、格式检查和单元测试 |
| `pnpm test:e2e` | Playwright 端到端测试，见下方「端到端测试」 |

- 开启了 React Compiler（`reactCompiler`），组件会自动做记忆化，新代码不必手写 `useMemo` / `useCallback` / `memo`。
- 开启了 `typedRoutes`：`<Link href>` 的字面量路径会做类型检查，拼接出来的路径用 `as Route`。
- 图标用 `@mingcute/react`，按图标单独引入，如 `@mingcute/react/core-filled/play`。
- 条件 class 用 `cn()`，不要手写模板字符串拼接。
- `catalog.json` 和 `alignment.json` 读取后用 zod 校验，结构或 `schema` 版本不符时直接报错。

### 端到端测试

`pnpm test:e2e` 用 Playwright 驱动本机安装的 Google Chrome，覆盖播放、A–B 循环、拖选与右键整句、收藏、讲解、统计和导航这些核心流程。测试完全自给自足，不碰 R2、Gemini，也不碰任何真实数据：

- `e2e/server.ts` 先把 `e2e/fixtures.ts` 里的两课假课程（文本、逐词时间和一段静音 WAV）写进临时目录并在 3101 端口提供，再以 `NEXT_DIST_DIR=.next/e2e` 构建并在 3100 端口启动应用。构建目录和平时的 `.next` 分开，`.env.local` 里的密钥全部置空。
- `e2e/backend.ts` 在浏览器里拦截 `/api/**`，用内存状态模拟收藏、进度、统计和讲解接口，合并逻辑直接复用 `lib/` 里路由用的同一套函数。每个测试拿到全新的后端，可以在打开页面前预置数据，也可以断言页面发出的请求。
- 第一次运行会先构建应用，之后在本地复用已启动的服务。失败时在 `test-results/` 留下 trace，用 `pnpm exec playwright show-trace <trace.zip>` 查看。
- 想改用 Playwright 自带的 Chromium，先运行 `pnpm exec playwright install chromium`，再删掉 `playwright.config.ts` 里的 `channel: 'chrome'`。

### 数据源怎么选

| 场景 | 命令 | 数据源 |
|---|---|---|
| 开发前端功能 | `pnpm dev` | R2（默认） |
| 预览还没同步的课程（改了对齐、加了新课） | `pnpm dev:local` | 本地 `pipeline/library` |

`pnpm dev:local` 运行 `scripts/dev-local.mjs`：在一个随机的本地端口上提供 `pipeline/library`（支持 HTTP Range，否则音频无法拖动），再把这个地址作为 `ASSETS_URL` 启动 `next dev`。只有一个进程，Ctrl-C 一起退出；不需要 `.env.local`，也不需要 Python。参数会传给 `next dev`，例如 `pnpm dev:local --port 3001`。列表来自本地的 `catalog.json`，由 `./build.sh` 生成。

`"use cache"` 的缓存存在开发服务器的内存里，换数据源或同步 R2 后，要重启 `pnpm dev` 才能看到新内容。

未配置 R2 密钥时，开发服务器在 `pipeline/library/user/` 下写入用户数据。若开发进程异常退出后写入持续冲突，请先停止相关开发进程，检查并备份残留的 `.json.tmp` 文件，确认无需恢复后再清理。

### 部署到 Vercel

- Root Directory 设为 `web`。
- 阅读不需要环境变量；如果要指向别的桶或域名，再设置 `ASSETS_URL`，不带结尾斜杠。
- 收藏、进度和统计需要配置访问口令和 R2 密钥。修改口令后重新部署，让预渲染页面与接口使用一致的配置。

  | 变量 | 值 |
  |---|---|
  | `R2_ACCOUNT_ID` | Cloudflare 账户 ID（R2 概览页右侧） |
  | `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | R2 → 管理 API 令牌 → 创建令牌，权限选「对象读和写」，只限 `astra` 桶 |
  | `FAVORITES_TOKEN` | 自己定的口令，至少 16 个字符，例如 `openssl rand -base64 24` 的输出 |
  | `R2_BUCKET` | 可选，默认 `astra` |
  | `GEMINI_KEY` | 可选，Gemini API key；不设置就不提供新的解析，已有的解析照常显示 |
  | `GEMINI_MODEL` | 可选，默认 `gemini-4-hydrogen` |

  本地想直接读写线上的收藏，把同样的变量写进 `web/.env.local`（已被 git 忽略）。
- 构建时会读取 `catalog.json`，所以要先运行 `./sync_r2.sh` 同步。同步后线上列表最多 1 小时内更新，重新部署可以立即生效。

## 9. 学习统计

**入口**：侧栏底部的卡片，显示今天听了多久、连续天数和本周每天是否听过，点开是 `/stats`。统计页不属于两个 tab，打开时两个 tab 都不高亮。统计服务未配置时入口不出现。统计页沿用全站口令。从站内进入统计页后，返回按钮回到上一页。用浏览器前进再次打开统计页，仍可按原路返回。直接访问统计页时，返回按钮通过首页恢复阅读。

**统计页**：可以切换年份（从第一次有记录的那年到今年）。

- 四个数字：累计听力、听力天数、连续天数（角标是这一年里最长的连续天数）、日均时长（只算听过的日子）。
- 热力图：每天一格，按当天分钟数分 5 档（0 / 1–14 / 15–29 / 30–59 / 60+），今天描边；悬停或点击一格，下面显示那天听了多久，方向键可以逐天移动。轻触图例色块显示对应时长，再点其他色块可切换，失焦或按 Esc 关闭。手机上横向滚动，默认停在最近的日期。
- 每月时长、每日时段（按播放时的本地小时）两张柱状图。
- 课程：每课累计听了多久，按时长排序，先显示 10 课。宽屏分两列，从左到右、从上到下排；窄屏一列。每课下方的底线是相对最长一课的时长，不是完成度。重复听会累加。不统计听过的比例和完整遍数：课程很长，常常只循环核心的一段，完成度说明不了什么。

**怎么算**（`components/player/use-listen-tracker.ts`）：课文页和收藏页的播放器都挂了同一个记录器，监听 `<audio>` 的 `timeupdate`。只有连续播放才算：播放位置的前进不能超过实际经过的时间（加 1 秒余量），拖动进度条、切句、单句和 AB 循环跳回、换课都会结束当前片段。一个片段记下课程、时长（毫秒）和结束时的本地日期、小时，最长 15 秒提交一次。时长按音频时间算：0.75 倍速听 10 分钟记 7.5 分钟，记的是听过的内容量。

**上传与确认**（`lib/stats/recorder.ts`）

- 新片段先写入 `pending`。每分钟、恢复联网或页面隐藏时尝试上传。隐藏时使用 `keepalive`，仍可能因网络或浏览器限制失败。
- 发送前把这批数据和 ID 一起存入 `outbox`。上传期间新增的片段留在 `pending`。成功后一次更新服务端快照并清空 `outbox`。当 `pending`、`outbox`、`inherited` 和 `rejected` 都为空时显示「Synced」。
- 只有 HTTP 400 且响应包含 `code: "INVALID_STATS_DELTA"` 才表示服务端确认这批数据不符合格式。客户端记下批次 ID 和错误码，清空对应的 `outbox`，先保存正常队列，再单独保留异常记录。首次加载时遇到拒收会立即读取服务端快照。没有明确错误码的 400 保留原批次重试。
- 若上次回复丢失，先用原 ID 重发，确认后再读取其他快照。否则服务端可能已计入这批数据，展示时再叠加一次就会翻倍。提交写入使之前发出的读取失效。会话结束时，旧请求不能更新新会话。
- 每个页面实例创建一个 UUID，批次 ID 为 `UUID:序号`。同一实例串行发送，上一批确认后才发送下一批。服务端在 `applied` 保存每个 UUID 已确认的最大序号，遇到相同或更小的序号直接复用已存统计。旧客户端的随机 ID 仍按完整字符串判重。去重信息和累计值通过同一次 ETag 条件写入提交。不能按条数淘汰旧 ID，否则长期离线设备重发时可能重复计入。
- 进入统计页时先上传，距上次同步超过 30 秒再重新读取。

**多个标签页**（`lib/stats/storage.ts`）

- 每个标签页把待上传的数据存在自己的键 `astra.stats:<页面 UUID>` 里，和批次 ID 用同一个 UUID，队列空了就删掉这个键。标签页之间不读也不写对方的队列，所以不会重复上传或互相覆盖。
- 页面打开期间一直持有同名的 Web Lock，先拿到锁才开始写。页面关闭或崩溃后，浏览器自动释放锁。
- 打开页面或重新解锁时，只接管能拿到锁的队列，也就是已经关闭的标签页留下的：`pending` 并入自己的，未确认的批次带着原 ID 放进 `inherited`，逐个重发。全部确认之后才采用服务端快照。仍打开的标签页不受影响。

**拒收记录**（`lib/stats/storage.ts`）

- 待上传队列只保存 `pending`、`outbox` 和 `inherited`。拒收批次本身可能不符合统计格式，若与待上传数据一起校验，会导致整份快照无法恢复。恢复时独立读取诊断记录，合并到内存，不触发主快照写回。接管时若浏览器拒绝读取，或那份队列来自更新的版本，就原样留着，下次再试，本页照常记录。无法解析的关闭页队列会尝试备份到同名键加 `.invalid`，无论备份是否成功都保留原键。
- `astra.stats.rejected` 单独保存诊断用的 JSON 数组，不按统计格式校验，不自动重传，也不计入总量，读写都只保留最近 3 批。若序列化后的 JSON 长度超过 131072 个 UTF-16 码元，本次记录只在内存中保留，磁盘上的诊断记录不变。
- 这些键共享浏览器配额。主快照写入遇到配额不足时，先移除本机的拒收记录并重试一次。异常记录写入失败时，当前页面仍可导出。若释放空间后主快照仍写不进去，未上传的数据只能留在内存中。
- 统计页顶部显示当前保留的拒收批次数，可导出 JSON 排查。要清除时，在开发者工具里删除 `astra.stats.rejected` 并刷新页面。

**已知限制**：去重记录随有过上传的页面实例和旧版随机 ID 数量增长。隔离批次只保存在本机，不会自动修复，清除站点数据前应先备份。升级前已经从最近 100 条中淘汰的 ID 无法恢复。关闭的标签页没传完的数据，要等下次打开页面或重新解锁才会接管，其他已打开的标签页不会中途去取。旧版本共用的 `astra.stats` 不再读取，升级后要刷新还开着的页面。浏览器不支持 Web Locks 时，未上传的听力只留在内存里。

**格式**（`lib/stats/model.ts`）：

```json
{
  "schema": 1,
  "days": { "2026-12-12": { "ms": 2040000, "hours": { "21": 1800000, "22": 240000 } } },
  "lessons": { "0001-introducing-yourself": { "ms": 5400000 } },
  "applied": ["<页面 UUID>:12", "<旧版随机 ID>"]
}
```

- `days` 按听的设备的本地日期，`hours` 是当天每个小时听了多少毫秒。
- `lessons[].ms` 是这一课累计听的时长。
- 长期离线时按每批 400 天、500 课拆分，多出的部分留给下一次同步。数量上限只检查每次上传，不检查存下的文件：文件靠合并上传不断变大，给它设一个可能超过的上限，超过后整份文件就读不出来了。
- 存在哪和收藏相同（第 5 节的表），开发时没有 R2 密钥就写本地 `pipeline/library/user/stats.json`。

## 10. 句子解析

**操作**：在正文中选中一句（或句中的几个词），浮出菜单里点「Explain」；或按 E 解析当前句。选中跨了几句时不出现这个按钮。首次解析成功后自动收藏，以便在收藏页复习。请求失败、打开已有解析或重新生成都不会改动收藏。取消收藏不删除解析，重新收藏后解析还在。

**显示**：
- 宽度 ≥ 1280px 时解析面板在阅读区右侧，否则停在播放栏上方（最高半屏），不遮挡播放栏，打开时把这句滚到可见处。面板里有原句（解析出的词组下半部有一道紫色底纹，和词组卡片里的一样）、播放这句（清除已有循环，播完停下；之后开了循环就按循环走）和循环这句，同一行右侧依次是收藏星标、重新生成和删除，悬停有提示，下面是译文、词组卡片和语法说明。重新生成和删除都要点两次：第一次按钮变成「Regenerate?」（紫色）或「Delete?」（红色），再点才执行；移开焦点、按 Esc 或等 4 秒都会取消。删除期间保留原解析，暂时禁用重新生成和删除。删除或重新生成失败时显示错误并保留原解析。删除成功后面板留在这句，可以重新解析。标题栏左边是关闭，右边的 ‹ › 在本课解析过的句子之间切换；切换时面板不动，只有内容淡入。
- 解析过的句子末尾有紫色 ✦，点它打开面板；面板对应的句子加一层淡紫底色。
- 解析过的句子在正文里也给词组加上和面板相同的紫色底纹（样式共用 `components/explain/phrase.tsx`）；句子同时被收藏时，词组处的底纹换成不透明的紫色（和金色收藏底纹一样高），金色底纹在词组处变成紫色、过了词组再变回金色，两种颜色不会叠成混色。
- 收藏页的句子有解析时同样显示 ✦，点开在句子下面展开解析，不带原句和播放按钮。卡片底部左边是解析日期，右边是重新生成和删除，和解析面板一样要点两次确认。收藏页按 E 打开当前播放句的解析，选中一句时浮窗也有「Explain」：已有解析就展开，没有就在句子下面加载新的解析；若这句已被取消收藏（还留在列表里），会重新收藏。

**解析缓存**

同一标签页的课文和收藏共享当前会话的解析缓存。生成、重新生成和删除操作按课程和句子去重。读取期间被本地修改的课程会单独重读一次，其他课程的结果正常保留。会话切换后清空缓存，旧请求完成时不会改写新会话的数据或解除新请求的去重。

**请求**：`GET /api/explain` 在服务端按整课定位，每次最多返回 100 门课的 `[当前句子 id, 原始解析记录]` 列表。收藏页按课程数和编码后的查询长度分批请求，最多同时请求两批，合并后按当前 id 查找，避免重复原文串到另一句。`POST /api/explain` 只带课程 slug 和句子 id，原文和上下文由服务端从对齐结果读取。返回 `{ entry, created }`，仅首次生成成功时 `created` 为真。服务端用同一条规则（`placeRecords`：先按 id，再按原文）找这句的解析，所以重新对齐后搬了 id 的解析也算已有：已有解析直接返回，不调用模型；`regenerate: true` 时重新生成，覆盖的正是页面上显示的那条，不会在旧 id 下留下一条隐藏的旧解析。`DELETE /api/explain` 带课程 slug 和解析保存时的句子 id 与原文，删除这一条，不改动收藏。没有 `GEMINI_KEY` 时新请求返回 503（`code: EXPLAIN_OFF`），选区菜单不出现「Explain」。

**提示词**（`lib/explain/prompt.ts`）：系统指令说明读者（以中文为母语、B1–B2）、只解析目标句、挑什么样的词组、跳过什么，并要求宁缺毋滥；接着是一组完整的示例问答，再是本句：课程标题、前两句和后一句作为上下文、目标句。用结构化输出（`responseJsonSchema`）约束格式：词组最多 4 个，每个正好 2 个例句（`MAX_CHUNKS`、`EXAMPLES_PER_CHUNK`，清理时用的是同两个常量）；`note` 和 `grammar` 没有值得说的就是 `null`。thinking 设为 `low`，`temperature` 0.4。默认模型是 `gemini-4-hydrogen`：同样的提示词下，它比 `gemini-3.8-flash` 更少凑数（简单句会返回空列表），代价是偶尔要等十来秒；用 `GEMINI_MODEL` 可以换别的模型。

Gemini 只强制数组长度，不强制字符串长度，所以服务端再清理一遍（`cleanExplanation`）：去掉首尾空白，词组最多 4 个、例句最多 2 个，`surface` 必须按单词边界匹配原句（大小写和弯直引号可以不同）。匹配不到或与已高亮的词组重叠时保留卡片，跳过该处高亮。

读取解析遇到网络错误或临时服务端错误，在线时等 2 秒重试一次，离线时等恢复联网后重试一次。Gemini 请求每次最多等 25 秒，网络错误、5xx 或返回格式不合格时重试一次。429 按 `Retry-After` 等待，未指定时等 1 秒，超过 5 秒就放弃自动重试。其他 4xx 不重试。

**格式**（`lib/explain/model.ts`）：

```json
{ "schema": 1, "items": [
  { "sentence": 14, "text": "Now it’s back into the kitchen to grab my Thermos on the way out the door.",
    "at": "2026-12-13T14:49:02.000Z", "model": "gemini-4-hydrogen", "prompt": 1,
    "result": {
      "translation": "现在得回厨房拿上保温杯，顺便就出门了。",
      "chunks": [{ "phrase": "on the way out the door", "surface": "on the way out the door",
                   "meaning": "在出门的时候", "note": "口语极常见……",
                   "examples": [{ "en": "Grab your keys on the way out the door.", "zh": "出门顺便拿上钥匙。" }] }],
      "grammar": null } }
] }
```

- 每课一个文件，按句子 id 排序。和收藏一样以 `(sentence, text)` 识别，重新对齐后先看原 id 处的原文，不一致就找原文相同的另一句。
- `prompt` 是提示词的版本号，改了提示词或格式的含义就加一，以后可以找出旧版本生成的解析。
- 写入用 ETag 条件写入和重试，和收藏相同；存在哪也和收藏相同（第 5 节的表），开发时没有 R2 密钥就写本地 `pipeline/library/user/explanations/`。
