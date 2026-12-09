# EdgePage

EdgeRelay 同源控制面板静态前端，基于纯函数 Core + 单向数据流构建，通过 GitHub Actions 内联构建为单文件 `dist/index.html` 发布至 GitHub Pages。

## 目录结构

- `src/core/`：纯 JS 核心（地址/IPv6 解析校验、节点与 Feed 编译器、ISO 18004 QR 编码器、不可变状态机），零 DOM/I/O 依赖。
- `src/ui/`：被动渲染视图层、系统自适应浅/深色样式与内联 HTML 骨架。
- `test/`：`node --test` 单元测试。
- `scripts/build.mjs`：使用 `esbuild` 内联打包产出 `dist/index.html`。
- `.github/workflows/deploy.yml`：推入 `main` 后自动执行测试、构建并通过 `actions/deploy-pages` 发布。

## 本地验证

```bash
npm test
npm run build
```

> 请在 GitHub 仓库 `Settings → Pages → Build and deployment → Source` 中选择 **`GitHub Actions`**。
