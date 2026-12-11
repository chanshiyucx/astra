# 跟读网页（web/）

## 1. 架构

```
pipeline ──publish──▶ pipeline/dist/ ──同步──▶ R2（自定义域名）
                                                  ▲
                         Vercel 上的 Next.js ──读取─┘   浏览器 <audio> 直接从 R2 播放
```

- **代码和内容分开发布**。新增一课只需 publish 并同步到 R2，不用改代码。
- 页面在服务端读取 `catalog.json` 和 `alignment.json`，用 `"use cache"` 缓存：课程列表 `hours`，单课 `days`。浏览器只直接请求音频，`<audio>` 播放跨域文件不需要 CORS，所以 R2 不用配置 CORS 规则。
- 构建时 `generateStaticParams` 会把已有课程预渲染成静态页。之后新增的课程第一次访问时按需渲染并缓存，同时列表在 1 小时内更新。想立即生效就在 Vercel 重新部署。

## 2. 发布目录（R2 根目录）

`python -m align publish` 生成：

```
catalog.json                    {"schema": 1, "lessons": [{"id", "title", "duration", "sentences"}]}
lessons/<id>/alignment.json     对齐结果（格式见 alignment-pipeline.md 第 4 节），带 "schema": 1
lessons/<id>/audio.mp3          与对齐时使用的音频为同一文件
```

`schema` 是 pipeline 与网页之间的接口版本，格式不兼容地变化时递增。

## 3. 项目结构

由 `pnpm create next-app@latest`（Next.js 16，App Router、TypeScript、Tailwind CSS v4、ESLint，默认开启 Cache Components）生成，在此基础上增加：

```
web/
  app/
    layout.tsx               左侧课程列表 + 右侧内容，主题脚本
    page.tsx                 首页（未选课程）
    lessons/[id]/page.tsx    单课：读取数据，渲染 Reader
    globals.css              Rosé Pine 配色
  components/
    lesson-list.tsx          课程列表（服务端组件）
    lesson-link.tsx          当前课程高亮（usePathname）
    theme.tsx                Dawn / Moon 切换按钮
    reader/
      reader.tsx             播放状态、逐帧查找当前词、自动滚动、快捷键
      transcript.tsx         文本渲染，句子和单词高亮
      player-bar.tsx         进度条、播放、上一句/下一句、速度
  lib/
    content.ts               数据类型与读取（server-only）
    timeline.ts              时间轴与二分查找
    theme-script.ts          首屏前设置主题，避免闪烁
```

## 4. 高亮规则

与复核页一致：

- 每一帧（`requestAnimationFrame`）读 `audio.currentTime`，在按开始时间排序的词表里二分查找最后一个已开始的词。这个词一直高亮到下一个词开始，所以停顿时不会闪烁。
- 当前词所在的句子整句加底色。没有时间的词（如 `[start of story]`）不参与。
- 点词从该词前 150ms 开始播放；← / → 跳到上一句 / 下一句，播放超过 1 秒时 ← 先回到本句开头。
- 当前词离开视野中部时自动滚动；手动滚动后 4 秒内不自动跟随。

## 5. 主题

[Rosé Pine](https://rosepinetheme.com/palette/)：Dawn 为浅色，Moon 为深色。

- 默认跟随系统，点按钮切换后记在 `localStorage`。
- `globals.css` 把调色板的 15 个角色注册为 Tailwind 颜色（`bg-surface`、`text-subtle`、`border-highlight-med` 等），并去掉了 Tailwind 默认色板，保证只用这套颜色。
- `dark:` 变体跟随 `data-theme="moon"`，不跟随系统设置。

## 6. 开发与部署

本地开发需要先启动资源服务器，它把 `pipeline/` 目录按 R2 的路径提供出来，并支持 Range：

```bash
python3 pipeline/review/serve.py
```

```bash
cd web && cp .env.example .env.local && pnpm install && pnpm dev
```

部署到 Vercel：

- Root Directory 设为 `web`。
- 环境变量 `ASSETS_URL` 设为 R2 自定义域名，例如 `https://assets.example.com`，不带结尾斜杠。
- 构建时会读取 `catalog.json`，所以 R2 上要先有内容。
