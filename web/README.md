# web

跟读网页：左侧课程列表，右侧播放与逐词高亮。架构、目录结构和部署见 [docs/web.md](../docs/web.md)。

```bash
python3 ../pipeline/review/serve.py   # 本地课程资源，另开一个终端
cp .env.example .env.local
pnpm install
pnpm dev                              # http://localhost:3000
```

- `pnpm lint`：ESLint
- `pnpm build`：生产构建，需要 `ASSETS_URL` 可访问
