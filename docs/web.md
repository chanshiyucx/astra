# 跟读网页（web/）

## 1. 架构

```
pipeline ──▶ pipeline/library/ ──同步──▶ R2（自定义域名）
                                                  ▲
                         Vercel 上的 Next.js ──读取─┘   浏览器 <audio> 直接从 R2 播放
```

- **代码和内容分开发布**。新增一课只需跑完流程，再运行 `./sync_r2.sh` 同步到 R2，不用改代码。
- 页面在服务端读取 `catalog.json` 和 `alignment.json`，用 `"use cache"` 缓存：课程列表 `hours`，单课 `days`。浏览器只直接请求音频，`<audio>` 播放跨域文件不需要 CORS，所以 R2 不用配置 CORS 规则。
- 构建时 `generateStaticParams` 会把已有课程预渲染成静态页。之后新增的课程第一次访问时按需渲染并缓存，同时列表在 1 小时内更新。想立即生效就在 Vercel 重新部署。读取 R2 的 `fetch` 都加了 `cache: "no-store"`，缓存只由 `"use cache"` 管理；否则 `fetch` 的结果会另外存进 `.next/cache`，而 Vercel 会在两次构建之间保留它，重新部署后仍可能读到旧内容。

## 2. 网页读取的文件（R2 根目录 = `pipeline/library/`）

```
catalog.json                    {"schema": 1, "lessons": [{"id", "dir", "title", "duration", "sentences"}]}
lessons/<dir>/alignment.json    对齐结果（格式见 alignment-pipeline.md 第 4 节），带 "schema": 1
lessons/<dir>/audio.mp3         与对齐时使用的音频为同一文件
```

同目录下的 `transcript.txt` 网页不读，放在 R2 上是作为备份。

网页地址用 catalog 里的 slug，如 `/lessons/0016-attending-an-exs-wedding`。页面通过 catalog 找到对应的 `dir`，再到 R2 取文件，路径中的每一段都做 URL 编码，因为目录名可能带空格和 `’`。列表和标题栏显示目录名开头的编号和 `title`。命名规则见 alignment-pipeline.md 的“课程目录命名”。

`schema` 是 pipeline 与网页之间的接口版本，格式不兼容地变化时递增。

## 3. 项目结构

由 `pnpm create next-app@latest`（Next.js 16，App Router、TypeScript、Tailwind CSS v4、ESLint，默认开启 Cache Components）生成，在此基础上增加：

```
web/
  app/
    icon.svg                 favicon，与 logo.tsx 同一图形，跟随系统明暗切换配色
    layout.tsx               左侧栏（手机上是抽屉）+ 右侧阅读区，ThemeProvider
    page.tsx                 首页（未选课程）
    lessons/[id]/page.tsx    单课：按 slug 查 catalog，读取数据，渲染 Reader
  components/
    lesson-list.tsx          读取 catalog（服务端组件），交给 lesson-nav
    lesson-nav.tsx           课程搜索（/ 聚焦）和单行课程列表，当前课程高亮
    nav.tsx                  侧栏 / 手机抽屉、手机顶栏，以及控制抽屉开关的 context
    logo.tsx                 标志（改图形时同步 app/icon.svg）
    theme.tsx                浅色 / 深色切换按钮
    reader/
      reader.tsx             播放状态、逐帧查找当前词、自动滚动、循环、快捷键
      transcript.tsx         文本渲染，句子和单词高亮，循环范围标记，选中文字设 AB 循环
      player-bar.tsx         进度条（含 AB 色带）、播放、上一句/下一句、AB 与单句循环按钮
  lib/
    content.ts               数据读取与 zod 校验，类型由 schema 推导（server-only）
    lesson-id.ts             取目录名开头的编号
    timeline.ts              时间轴与二分查找
    utils/style.ts           cn()：clsx + tailwind-merge 合并 class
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
- AB 循环：在正文中选中一段文字，点浮出的「循环这段」；或按 A 标起点、B 标终点（只按 B 就是当前这一句）。范围按整句取，从起点句播到终点句结束再回到起点。
  - 循环中 ← / → 只在范围内切换，到头回绕；点范围外的词、在进度条上拖到范围外，或按 Esc / 点播放栏的 AB 按钮，都会退出。循环中再按 A 会移动起点。
  - 正文里范围内的句子带浅 accent 底色，首尾有 A / B 标记（只按了 A 时是描边的 A）；进度条上用色带标出范围。AB 按钮只用来退出，不在 AB 循环时禁用。
  - 与单句循环互斥，开启一个会替换另一个。
- 当前词离开视野中部时自动滚动；手动滚动后 4 秒内不自动跟随。

## 5. 主题

[Rosé Pine](https://rosepinetheme.com/palette/)：Dawn 为浅色，Moon 为深色。

- 由 `next-themes` 管理：默认跟随系统，点按钮切换后记在 `localStorage`，首屏前设置 `data-theme`，不会闪烁。
- `styles/theme.css` 用 HSL 写颜色，与 zero 项目一致；把调色板的 15 个角色和强调色 `accent`（浅色用 love、深色用 rose）注册为 Tailwind 颜色（`bg-surface`、`text-subtle`、`border-highlight-med` 等），并去掉了 Tailwind 默认色板，保证只用这套颜色。
- 每个颜色用 `light-dark(Dawn, Moon)` 写在一处，取哪一个由元素的 `color-scheme` 决定：`<html>` 上的 `data-theme` 为 `light` 或 `dark`，`styles/base.css` 据此设置 `color-scheme`，未设置时跟随系统。
- 字体：正文 Merriweather（`font-sans`），等宽 JetBrains Mono（`font-mono`），都由 `next/font/google` 加载可变字体。中文不在这两款字体里，回落到系统字体。
- `dark:` 变体跟随 `data-theme="dark"`，不跟随系统设置。
- 长文排版用 `@tailwindcss/typography`，写 `prose prose-rosepine`：`prose-rosepine` 把 prose 的各项颜色换成主题色，不需要再加 `dark:prose-invert`。

## 6. 开发与部署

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
| `pnpm check` | 依次运行上面三项检查 |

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

### 部署到 Vercel

- Root Directory 设为 `web`。
- 不需要环境变量；如果要指向别的桶或域名，再设置 `ASSETS_URL`，不带结尾斜杠。
- 构建时会读取 `catalog.json`，所以要先运行 `./sync_r2.sh` 同步。同步后线上列表最多 1 小时内更新，重新部署可以立即生效。
