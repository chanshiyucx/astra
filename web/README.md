# web

跟读网页：左侧课程列表，右侧播放与逐词高亮。架构、目录结构和部署见 [docs/web.md](../docs/web.md)。

```bash
pnpm install
pnpm dev         # http://localhost:3000，课程资源读自 R2（https://assets.astra.shiyu.me）
pnpm dev:local   # 同上，但读本地的 pipeline/library，用来预览还没同步的课程
```

- `pnpm lint`：ESLint
- `pnpm test:e2e`：Playwright 端到端测试，用假课程和模拟接口，不碰真实数据
- `pnpm build`：生产构建，会读取 R2 上的 `catalog.json`
