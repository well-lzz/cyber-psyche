# 赛博精神状态仪表盘

输入 GitHub ID，基于公开资料、最近 Events 和公开 Repos 展示一个匿名化的娱乐调侃卡片。

页面会展示：

- 0-100 的 JSON 评分
- 格子纯度、代码焦虑感、润学/摸鱼指数、深夜修仙值、语言花哨度
- DeepSeek / OpenAI 毒舌神回复
- 赛博朋克 / Glassmorphism 风格卡片
- 雷达图

## 本地预览

推荐本地代理预览，避免 GitHub 匿名 API 限流：

```powershell
$env:GITHUB_TOKEN="你的 GitHub Token"
$env:DEEPSEEK_API_KEY="你的 DeepSeek Key"
node server.js
```

然后访问 `http://localhost:8787`。不要直接打开 `file:///F:/Github/index.html`，那样会绕过代理并触发匿名限流。

如果终端当前不在项目目录，先执行：

```powershell
Set-Location F:\Github
```

PowerShell 里也可以直接运行：

```powershell
F:\Github\start-local.ps1
```

没有 Token 时也能启动服务，但 GitHub 仍可能返回 rate limit。

## 稳定上线方案

`localhost` 只能在你自己的电脑上打开，别人访问不了。GitHub Pages 也只能托管静态页面，不能安全保存 OpenAI API Key 或 GitHub Token。

推荐生产方案：GitHub 托管代码，Vercel 托管网站和 `/api/analyze` serverless function。

本项目已包含 `api/analyze.js`：

- 配置 `GITHUB_TOKEN` 后，服务端请求 GitHub API，额度比匿名请求稳定很多。
- 配置 `DEEPSEEK_API_KEY` 后，服务端会调用 DeepSeek Chat Completions API 生成匿名毒舌评语。
- 可选配置 `DEEPSEEK_MODEL`，默认使用 `deepseek-v4-flash`。
- 如果没有 DeepSeek Key，也可以配置 `OPENAI_API_KEY` 作为备用。

静态页面放在 `public/`，Vercel 会把它作为网站根路径发布。前端会先请求 `/api/analyze?username=xxx`。如果没有这个后端接口，会自动回落到浏览器直连 GitHub API。

服务端不会把抓取到的原始用户资料返回给页面；页面也不会展示用户名、头像、Bio、仓库名或 commit 原文。

## GitHub 账号上线

把代码推到自己的 GitHub 仓库，再用 Vercel 导入该仓库：

1. 新建 GitHub 仓库，例如 `cyber-psyche-dashboard`。
2. 推送本目录代码。
3. 在 Vercel 导入这个 GitHub 仓库。
4. 在 Vercel 项目环境变量里添加 `GITHUB_TOKEN`，这是稳定访问 GitHub API 的关键。
5. 如果要 AI 润色，再添加 `DEEPSEEK_API_KEY`。
6. 可选添加 `DEEPSEEK_MODEL`，默认是 `deepseek-v4-flash`。
7. 也可以添加 `OPENAI_API_KEY` 作为备用。
8. 部署完成后，把 Vercel 给出的域名发给别人，而不是 `localhost`。

环境变量可参考 `.env.example`。

## 为什么别人打不开 localhost

`http://localhost:8787` 指的是“访问者自己的电脑”。你电脑上启动了服务，不代表别人电脑上也有这个服务。公开访问必须使用 Vercel 这类线上域名，例如：

```text
https://your-project.vercel.app
```

## 注意

结果只基于公开数据，且是娱乐化表达，不构成心理健康判断。

不要把 GitHub Token、DeepSeek Key 或 OpenAI Key 写进代码，也不要提交到 GitHub。只放在本地环境变量或 Vercel 环境变量里。
