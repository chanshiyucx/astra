# 跟读网页（web/）

## 1. 架构

```
pipeline ──▶ pipeline/library/ ──同步──▶ R2（自定义域名）
                                                  ▲
                         Vercel 上的 Next.js ──读取─┘   浏览器 <audio> 直接从 R2 播放
```

- **收藏的句子**、**播放进度**和**学习统计**是仅有的由网页写入的数据：同一个桶里的 `user/favorites.json`、`user/progress.json` 和 `user/stats.json`，由 `/api/favorites`、`/api/progress`、`/api/stats` 在服务端通过 R2 的 S3 接口读写，所以每台设备看到的是同一份（见第 5、6、9 节）。
- **代码和内容分开发布**。新增一课只需跑完流程，再运行 `./sync_r2.sh` 同步到 R2，不用改代码。
- 页面在服务端读取 `catalog.json` 和 `alignment.json`，用 `"use cache"` 缓存：课程列表 `minutes`，单课 `days`。浏览器只直接请求音频，`<audio>` 播放跨域文件不需要 CORS，所以 R2 不用配置 CORS 规则。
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
    stats/page.tsx           学习统计：听力时长、天数、热力图和每课投入
    api/favorites/route.ts   收藏接口：GET 读全部，POST 改一处，都要口令
    api/favorites/sentences/route.ts  收藏页的数据：每句的原文、单词时间和音频地址
    api/stats/route.ts       统计接口：GET 读全部，POST 加一次上传，都要口令。后台同步用 ?compact 跳过句数计算
    api/progress/route.ts    进度接口：GET 读，POST 合并一台设备的进度并返回结果，都要口令
    lessons/[id]/page.tsx    按 slug 查 catalog，读取数据并渲染 LessonReader
  components/
    shell/
      access-gate.tsx        根据站点配置和本机会话显示口令框或阅读界面
      token-unlock.tsx       访问口令输入框和输错后的锁定倒计时
      lesson-list.tsx        读取 catalog（服务端组件），交给 lesson-nav
      lesson-nav.tsx         侧栏的两个 tab（全部课程 / 我的收藏）和共用的课程列表
      nav.tsx                侧栏、手机顶栏和抽屉开关
      progress-hydration.tsx 首次渲染后读入本地保存的进度
      progress-sync.tsx      进度同步：打开和回到页面时拉取，改动后和页面隐藏时上传
      home-start.tsx         首页：等进度同步后跳到上次读的课程，期间显示状态；没有就给出「Start the first lesson」
      notice.tsx             阅读区居中的提示：空、未开启或加载失败，可带一个操作按钮
      stats-entry.tsx        侧栏底部的学习统计入口：今天的时长、连续天数和本周
      logo.tsx               标志（改图形时同步 app/icon.svg）
      theme-toggle.tsx       浅色 / 深色切换按钮
    favorites/
      favorites-provider.tsx 收藏的加载、乐观更新和写入队列
      favorites-reader.tsx  收藏页加载、重试和播放列表
      favorites-list.tsx    收藏句子、星标按钮和选中文字后的菜单
      favorites-player.tsx  跨课连续播放、循环、分段进度条和位置恢复
    lesson/
      lesson-reader.tsx      单课播放、循环和位置恢复
      favorite-marks.tsx     正文右侧的收藏刻度
      transcript.tsx         正文段落、句子和选中文字后的菜单
    stats/
      stats-sync.tsx        读入统计、每分钟和页面隐藏时上传
      stats-view.tsx        统计页：同步状态、年份、数字卡片，组合下面几块
      heatmap.tsx           一年的每日热力图
      bars.tsx              每月和每日时段的柱状图
      lesson-table.tsx      课程投入表
      card.tsx              统计页的卡片
    player/
      player-bar.tsx        共用的播放控制栏、课文进度条和收藏分段进度条
      reader-skeleton.tsx   阅读区加载占位
      selection-actions.tsx 文字选区和操作菜单
      sentence-text.tsx     逐词高亮、收藏底纹和 AB 标记
      use-player.ts         共用的音频时钟、循环、自动滚动和快捷键
      use-listen-tracker.ts 记录真正播放过的音频片段，交给统计
  lib/
    content.ts               课程资源地址、读取和缓存（server-only）
    schema.ts                课程目录和对齐数据的格式、类型与校验
    favorites/
      client.ts              浏览器端收藏 API
      lockout.ts             连续输错后的锁定计时，存在 localStorage
      model.ts               收藏格式、修改规则和按原文重新定位
      playlist.ts            收藏播放列表、句子时间和位置恢复
      store.ts               打开 user/favorites.json（server-only）
    stats/
      model.ts               统计格式、合并、区间和整遍判定
      summary.ts             按年汇总、连续天数、时长格式
      recorder.ts            浏览器端：待上传的听力（存在 localStorage）、上传和重试
      storage.ts             统计主快照与拒收记录的独立存储
      client.ts              浏览器端统计 API
      store.ts               打开 user/stats.json（server-only）
    user-data.ts             user/ 下 JSON 文件的 R2 与开发本地存储、请求口令校验（server-only）
    storage.ts               本地快照的版本、结构校验和存储降级
    access.ts                浏览器端口令存取、会话失效和跨标签页同步
    api-client.ts            收藏、进度和统计共用的请求封装，统一处理口令和 HTTP 错误
    versioned.ts             带版本的读改写与冲突重试
    playback.ts              循环、预卷和切句规则
    progress/
      model.ts               进度格式和合并规则（逐项保留较新的）
      local.ts               本机的进度（zustand + persist）：当前课程、每课位置、收藏页位置
      sync.ts                与服务器的拉取和上传
      client.ts              浏览器端进度 API
      store.ts               打开 user/progress.json（server-only）
    timeline.ts              时间轴与二分查找
    cn.ts                    用 clsx 和 tailwind-merge 合并 class
  styles/                    全局样式，由 layout.tsx 引入 tailwindcss.css
    tailwindcss.css          入口：依次引入 tailwindcss、theme.css、base.css、utilities.css，加载 typography 插件
    theme.css                Tailwind 主题：Rosé Pine 颜色、字体、dark 变体
    base.css                 基础层：color-scheme、选中文字底色
    utilities.css            自定义工具类：prose-rosepine
  env.ts                     环境变量校验（@t3-oss/env-nextjs + zod）
  prettier.config.mjs        格式化配置，与 zero 项目一致
  scripts/
    dev-local.mjs            pnpm dev:local：本地静态服务器（支持 Range）+ next dev
```

## 4. 高亮规则

- 每一帧（`requestAnimationFrame`）读 `audio.currentTime`，在按开始时间排序的词表里二分查找最后一个已开始的词。这个词一直高亮到下一个词开始，所以停顿时不会闪烁。
- 当前词所在的句子整句加底色。没有时间的词（如 `[start of story]`）不参与。
- 点词从该词前 150ms 开始播放；← / → 跳到上一句 / 下一句，播放超过 1 秒时 ← 先回到本句开头。
- 单句循环（按钮或 R）：播到本句结束就回到本句开头；循环时点词或切换句子，改为循环新的那一句。
- AB 循环：在正文中选中一段文字，点浮出的「Loop」；或按 A 标起点、B 标终点（只按 B 就是当前这一句）。范围按整句取，从起点句播到终点句结束再回到起点。
  - 循环中 ← / → 只在范围内切换，到头回绕；点范围外的词、在进度条上拖到范围外，或按 Esc / 点播放栏的 AB 按钮，都会退出。循环中再按 A 会移动起点。
  - 循环时范围外的句子淡到 40%，范围内的句子不加标记（正在播放的句子无论是否循环都是同一个 overlay 底色）；单句循环同样只留这一句；只按了 A 时不淡出；首尾有 A / B 标记（只按了 A 时是描边的 A）；进度条上用半透明的色带标出范围，两端有竖线（收藏页的分段进度条也一样，色带盖在那几段上，分段本身粗细不变）。AB 按钮只用来退出，不在 AB 循环时禁用。
  - 与单句循环互斥，开启一个会替换另一个。
- 当前词离开视野中部时自动滚动；手动滚动后 4 秒内不自动跟随。
- 收藏的句子在每行下半部画一道金色荧光笔底纹（背景图），可以和当前句的底色叠在一起。
- 正文区最右侧有一列金色短刻度，一条对应一句收藏，高度百分比 = 这句的开始时间 / 整课时长（不是它在正文里的位置）。悬停显示原句；点刻度跳到这句并把正文滚过去，播放状态不变：在播放就从这句接着播，暂停着就只移过去。

## 5. 收藏

**操作**：按 F 收藏 / 取消收藏当前句（正在播放的那句，未播放时是第一句）；在正文中选中一段，浮出菜单里点「Favorite」，收藏选中的各句；如果这些句子都已收藏，按钮变成「Unfavorite」。按钮上的星标表示现在的状态：空心是还没收藏，实心是已收藏。修改立即显示，请求按顺序发出；保存失败会提示，并从服务器重新读取。

**侧栏**：顶部两个 tab，下面是同一份课程列表。「Lessons」（`/lessons/<slug>`）：点课程打开课文，右侧数字是时长。「Favorites」（`/favorites`）：右侧数字换成每课收藏了几句，没有收藏的课变淡；点课程把收藏列表移到那一课的第一句。两个 tab 记着同一个“当前课程”，切换规则见第 6 节。

**收藏页**：所有收藏的句子按课程顺序排成一个列表，每课前面一条分隔线。点句子从头播放，点单词从该词播放；播完停 0.8 秒再接下一句（单句循环重播、AB 循环回到 A 之前也停这么久），跨课也一样，到最后一句停止。播放栏和课文页相同（单句循环 R、AB 循环、上一句 / 下一句、快捷键），进度条换成每句一段。选中几句可以「Loop」或取消收藏。每句句首有星标按钮（桌面上悬停时淡入，手机上一直显示），点它取消收藏；取消的句子变淡留在原处，星标一直显示，再点可以收回来，下次打开收藏页才消失。

播放只用一个 `<audio>`：换课时换文件，地址带 `#t=`（媒体片段）直接从这句开始加载，到句末由逐帧检查接到下一句。浏览器按 HTTP Range 只取播放到的部分，不会下载整课音频；播完最后一句会清掉地址，停止下载。收藏页请求 `/api/favorites/sentences?snapshot`。服务端从同一次读取返回收藏记录和可播放分组，不发送整课的对齐结果。旧客户端不带参数时仍只返回分组。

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

- 构建时设置了 `FAVORITES_TOKEN` 就启用全站口令界面。新访客直接输入口令，验证请求同时读取收藏，成功后复用结果。若验证超时（10 秒）或服务不可用，页面会提示稍后重试。没有配置口令时可以直接阅读。
- 口令保存在 `localStorage` 的 `astra.favorites-token`，沿用原有键名。已保存口令的设备先打开阅读界面，再后台验证。网络异常时仍可阅读已经加载的课程。
- 收藏、进度或统计接口对当前会话返回 401 时清除口令并回到输入框。其他标签页同步解锁或失效，旧会话的响应不会清除新口令。
- 口令框只控制客户端界面。服务端会校验用户数据接口的口令，预渲染的课程数据和音频地址仍可能公开。

服务端对带了错误口令的请求等 1 秒再回 401。浏览器连续输错 3 次会锁住输入框 30 秒，之后每次锁定时间翻倍，最长 5 分钟，提交按钮上的圆环显示剩余时间（`lib/favorites/lockout.ts`）。服务端的等待与 Vercel Firewall 也适用于自动化请求。

**存在哪**（`lib/favorites/store.ts`）：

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
- `lessons`：每课读到的句子，存句子的开始时间（毫秒）——重新对齐后句子 id 可能变，时间不会。换句时保存；最多记 100 课，最久没读的先删。
- `favorites`：收藏页的位置，存课程、句子 id 和原文；那句取消收藏了就落到它后面的一句。

打开页面时回到保存的那一句，高亮并滚动到它，处于暂停状态（浏览器不允许刷新后自动出声），播放即从这句开头继续。单句循环和 AB 循环不保存。

切到「Favorites」时：

| 当前课程 | 收藏列表停在 | 侧栏高亮 |
|---|---|---|
| 有收藏 | 上次的位置在这一课里就不动，否则这一课的第一句 | 这一课 |
| 没有收藏 | 上次的位置（没有就在顶部） | 那句所在的课 |

第二种情况当前课程不变，切回「Lessons」还是原来那一课。

保存的进度在首次渲染之后才读入（`skipHydration`，由 `ProgressHydration` 触发），所以服务端渲染的 HTML 与浏览器第一次渲染一致；恢复位置的代码等 `useProgressLoaded()` 为真再执行。

进度和统计共用 `lib/storage.ts`。读取本地快照时校验版本与结构，旧进度先迁移。解析失败时尽可能将原值备份到同名键加 `.invalid`，让恢复流程正常结束。读取到更高版本时，暂停写回该键。浏览器禁用存储或配额不足时，当前页面仍可在内存中使用，关闭前未同步的数据可能丢失。

**同步**（`lib/progress/sync.ts`、`components/shell/progress-sync.tsx`）：使用全站口令，解锁并完成本地恢复后即可同步。收藏、统计、进度各自处理网络故障，只有当前会话的 401 会令整个会话失效。三个模块只有在收到 HTTP 503 且响应包含 `code: "NOT_CONFIGURED"` 时才停止当前会话的后台同步。临时 503 按网络故障重试。

- 每一项（`lesson`、每课的位置、`favorites`）都记着改动时间 `at`，合并时逐项保留较新的。同一设备连续操作时保证时间递增。不同设备的时间相同时，用课程 ID、句子开始时间或收藏句子的内容打破平局，保证两边得到相同的结果。
- **同步时机**：页面加载、回到前台和网络恢复时同步。有待上传的改动就直接 POST 整份进度（最多 100 课），否则 GET。两种请求都会返回服务器的最新进度。
- **上传**：本机改动后等 15 秒批量上传。上一笔尚未完成时等它结束再发，页面隐藏时立即用 `keepalive` 发送最新进度。网络请求失败后从 15 秒开始重试，间隔逐次翻倍，最长 2 分钟。口令失效时停止同步。
- 本地存储仍然是主数据，打开页面立即恢复位置，不用等网络。服务器确认上传且本机没有后续改动时才清除 `dirty` 标记，上传中刷新也能补传。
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

- 开启了 React Compiler（`reactCompiler`），组件会自动做记忆化，新代码不必手写 `useMemo` / `useCallback` / `memo`。
- 开启了 `typedRoutes`：`<Link href>` 的字面量路径会做类型检查，拼接出来的路径用 `as Route`。
- 图标用 `@mingcute/react`，按图标单独引入，如 `@mingcute/react/core-filled/play`。
- 条件 class 用 `cn()`，不要手写模板字符串拼接。
- `catalog.json` 和 `alignment.json` 读取后用 zod 校验，结构或 `schema` 版本不符时直接报错。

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

  本地想直接读写线上的收藏，把同样的变量写进 `web/.env.local`（已被 git 忽略）。
- 构建时会读取 `catalog.json`，所以要先运行 `./sync_r2.sh` 同步。同步后线上列表最多 1 小时内更新，重新部署可以立即生效。

## 9. 学习统计

**入口**：侧栏底部的卡片，显示今天听了多久、连续天数和本周每天是否听过，点开是 `/stats`。统计页不属于两个 tab，打开时两个 tab 都不高亮。统计服务未配置时入口不出现。统计页沿用全站口令。

**统计页**：可以切换年份（从第一次有记录的那年到今年）。

- 四个数字：累计听力、听力天数、连续天数（角标是这一年里最长的连续天数）、日均时长（只算听过的日子）。
- 热力图：每天一格，按当天分钟数分 5 档（0 / 1–14 / 15–29 / 30–59 / 60+），今天描边；悬停或点击一格，下面显示那天听了多久，方向键可以逐天移动。手机上横向滚动，默认停在最近的日期。
- 每月时长、每日时段（按播放时的本地小时）两张柱状图。
- 课程投入：每课的听过的句子（至少播了一半的句子占全部的比例）、完整听完的遍数和时长，按时长排序，先显示 6 课。

**怎么算**（`components/player/use-listen-tracker.ts`）：课文页和收藏页的播放器都挂了同一个记录器，监听 `<audio>` 的 `timeupdate`。只有连续播放才算：播放位置的前进不能超过实际经过的时间（加 1 秒余量），拖动进度条、切句、单句和 AB 循环跳回、换课都会结束当前片段。一个片段记下课程、起止时间（毫秒，和阅读位置一样不受重新对齐影响）和结束时的本地日期、小时，最长 15 秒提交一次。时长按音频时间算：0.75 倍速听 10 分钟记 7.5 分钟，记的是听过的内容量。

**完整听完**：每台设备各自记着从上一遍以来听过的片段；播到一课结尾（最后 1.5 秒内）且这些片段覆盖了全课 90% 以上，就记一遍并清空。只在一台设备上算，跨设备拼起来不算。

**上传与确认**（`lib/stats/recorder.ts`）

- 新片段先写入 `pending`。每分钟、恢复联网或页面隐藏时尝试上传。隐藏时使用 `keepalive`，仍可能因网络或浏览器限制失败。
- 发送前把这批数据和 ID 一起存入 `outbox`。上传期间新增的片段留在 `pending`。成功后一次更新服务端快照并清空 `outbox`。当 `pending`、`outbox` 和 `rejected` 都为空时显示「Synced」。
- 只有 HTTP 400 且响应包含 `code: "INVALID_STATS_DELTA"` 才表示服务端确认这批数据不符合格式。客户端记下批次 ID 和错误码，清空对应的 `outbox`，先保存正常队列，再单独保留异常记录。首次加载时遇到拒收会立即读取服务端快照。没有明确错误码的 400 保留原批次重试。
- 若上次回复丢失，先用原 ID 重发，确认后再读取其他快照。否则服务端可能已计入这批数据，展示时再叠加一次就会翻倍。提交写入使之前发出的读取失效。会话结束时，旧请求不能更新新会话。
- 每个页面实例创建一个 UUID，批次 ID 为 `UUID:序号`。同一实例串行发送，上一批确认后才发送下一批。服务端在 `applied` 保存每个 UUID 已确认的最大序号，遇到相同或更小的序号直接复用已存统计。旧客户端的随机 ID 仍按完整字符串判重。去重信息和累计值通过同一次 ETag 条件写入提交。不能按条数淘汰旧 ID，否则长期离线设备重发时可能重复计入。
- 后台读写用 `/api/stats?compact`，跳过课程对齐数据。直接打开统计页且没有待发批次时，首次请求就读取完整结果。有待发批次时先上传，再按需读取句数。上传成功后保留已有句数并标记过期，统计页补取新值。进入统计页时，距上次同步超过 30 秒也会刷新。旧客户端不带参数时仍收到完整结果。

**拒收记录**（`lib/stats/storage.ts`）

- `astra.stats` 只保存 `pending`、`outbox` 和 `passes`。拒收批次本身可能不符合统计格式，若与待上传数据一起校验，会导致整份快照无法恢复。恢复时独立读取诊断记录，合并到内存，不触发主快照写回。浏览器拒绝读取或快照版本过高时，保留内存中的听力，暂停写入该键，直到下次能够正常读取。
- `astra.stats.rejected` 单独保存诊断用的 JSON 数组，不按统计格式校验，不自动重传，也不计入总量，读写都只保留最近 3 批。若序列化后的 JSON 长度超过 131072 个 UTF-16 码元，本次记录只在内存中保留，磁盘上的诊断记录不变。
- 两个键共享浏览器配额。主快照写入遇到配额不足时，先移除本机的拒收记录并重试一次。异常记录写入失败时，当前页面仍可导出。若释放空间后主快照仍写不进去，未上传的数据只能留在内存中。
- 统计页顶部显示当前保留的拒收批次数，可导出 JSON 排查。要清除时，在开发者工具里删除 `astra.stats.rejected` 并刷新页面。

**已知限制**：去重记录随有过上传的页面实例和旧版随机 ID 数量增长。隔离批次只保存在本机，不会自动修复，清除站点数据前应先备份。升级前已经从最近 100 条中淘汰的 ID 无法恢复。同一浏览器的多个标签页仍可能读到同一份未分配 ID 的 `pending` 并分别上传，也可能互相覆盖本地快照。跨标签页的写入协调需要单独处理。

**格式**（`lib/stats/model.ts`）：

```json
{
  "schema": 1,
  "days": { "2026-12-12": { "ms": 2040000, "hours": { "21": 1800000, "22": 240000 } } },
  "lessons": { "0001-introducing-yourself": { "ms": 5400000, "heard": [[0, 1294000]], "passes": 2 } },
  "applied": ["<页面 UUID>:12", "<旧版随机 ID>"]
}
```

- `days` 按听的设备的本地日期，`hours` 是当天每个小时听了多少毫秒。
- `lessons[].heard` 是听过的时间区间，合并重叠（间隔 250 毫秒以内也合并），所以一遍听完只剩一段。听过的句数由接口按当前的对齐结果现算，不存。
- 长期离线时按每批 400 天、500 课、每课 2000 段拆分，多出的部分留给下一次同步。拆分同一课时，时长和遍数只在首批计入。数量上限只检查每次上传，不检查存下的文件：文件靠合并上传不断变大，给它设一个可能超过的上限，超过后整份文件就读不出来了。
- 存在哪和收藏相同（第 5 节的表），开发时没有 R2 密钥就写本地 `pipeline/library/user/stats.json`。
