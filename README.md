# 赛博精神状态仪表盘

输入 GitHub ID，即可生成一张匿名化的“赛博精神状态”调侃卡片。

它会根据 GitHub 公开行为信号，分析一个开发者近期的提交节奏、深夜活动、仓库痕迹、Issue/PR 动态和语言栈倾向，并用赛博朋克风格展示一份幽默、辛辣、但不当真的娱乐评价。

> 想知道自己的精神状态嘛？不信试试。

## 在线体验

[https://cyber-psyche.vercel.app](https://cyber-psyche.vercel.app)

## 项目亮点

- 匿名化分析 GitHub 公开行为，不展示用户身份和原始记录
- 输出 0-100 的 JSON 评分
- 生成五个维度的趣味分析：
  - 格子纯度 / 肝度
  - 代码焦虑感
  - 润学 / 摸鱼指数
  - 深夜修仙值
  - 语言花哨度
- 使用 DeepSeek 生成更有梗的毒舌评价
- 赛博朋克暗黑视觉风格
- Glassmorphism 卡片、ANON 匿名核心、雷达图可视化

## 分析依据

项目只基于 GitHub 公开信息进行娱乐化分析，例如：

- 最近公开动态
- 公开仓库更新节奏
- 公开 Commit Message 风格
- Issue / PR 相关活动
- 深夜提交或深夜活动痕迹
- 仓库命名和语言栈分布

不会读取私有仓库，也不需要用户登录 GitHub。

## 隐私与匿名化

页面不会展示用户名、头像、Bio、仓库名或 Commit 原文。

服务端会把抓取到的公开数据转换成匿名化评分、维度解释和调侃文案，再返回给前端展示。这个项目关注的是“公开行为模式带来的娱乐效果”，不是展示个人资料。

## 技术架构

```text
public/
  index.html      页面结构
  styles.css      赛博朋克 UI 样式
  script.js       前端交互、API 请求、雷达图渲染

api/
  analyze.js      Vercel Serverless Function

server.js         本地开发预览服务
vercel.json       Vercel 部署配置
```

整体架构：

```text
静态前端 + Serverless API 代理
```

前端负责页面展示和交互。后端 API 负责请求 GitHub API、调用 DeepSeek、处理匿名化结果，并避免把 Token 暴露到浏览器。

## 环境变量

生产环境需要在部署平台配置：

```text
GITHUB_TOKEN=你的 GitHub Token
DEEPSEEK_API_KEY=你的 DeepSeek API Key
DEEPSEEK_MODEL=deepseek-v4-flash
```

可选备用：

```text
OPENAI_API_KEY=你的 OpenAI API Key
OPENAI_MODEL=gpt-5.4-mini
```

不要把真实 Token 或 API Key 写进代码，也不要提交到 GitHub。只放在 Vercel 等部署平台的 Environment Variables 中。

## 部署到 Vercel

1. Fork 或克隆本项目。
2. 将代码推送到自己的 GitHub 仓库。
3. 登录 Vercel，选择 `Add New Project`。
4. 导入该 GitHub 仓库。
5. Framework Preset 选择 `Other`。
6. Build Command 留空。
7. Output Directory 留空。
8. 在 Environment Variables 中添加：
   - `GITHUB_TOKEN`
   - `DEEPSEEK_API_KEY`
   - `DEEPSEEK_MODEL`
9. 点击 Deploy。
10. 部署完成后，使用 Vercel 生成的公网域名访问项目。

## 本地开发

```powershell
Set-Location F:\Github
$env:GITHUB_TOKEN="你的 GitHub Token"
$env:DEEPSEEK_API_KEY="你的 DeepSeek API Key"
node server.js
```

然后访问本地服务地址进行调试。

也可以运行：

```powershell
F:\Github\start-local.ps1
```

## 视觉风格

整体采用深色黑底、荧光绿主色和终端命令行质感，结合磨砂玻璃卡片、渐变玫红虚线环、ANON 匿名核心、荧光雷达图和赛博科技背景，形成一种“认真胡说八道”的仪式感。

## 安全说明

- GitHub Token 只用于服务端请求 GitHub API，提升请求额度。
- DeepSeek API Key 只用于服务端生成调侃文案。
- 前端不会包含任何密钥。
- API 返回结果已经做匿名化处理，不返回仓库名、Commit 原文等原始记录。

## 免责声明

本项目仅供娱乐。

所有评分、标签和评语都不代表真实心理状态，不构成心理健康判断，也不应用于评价个人能力、职业表现或人格特征。
