const githubBase = "https://api.github.com";
const suspiciousNamePattern = /^(test|demo|aaaa+|asdf+|tmp|temp|new|untitled|fuck|shit|bug|fix|草|随便|垃圾)$/i;
const lazyCommitPattern = /^(fix|bug|update|test|wip|todo|temp|tmp|change|changes|111+|222+|aaa+|asdf+|\.)$|草|艹|裂开|崩|服了|寄|随便|修一下/i;

export default async function handler(request, response) {
  const username = String(request.query.username || "").trim().replace(/^@/, "");

  if (!username) {
    response.status(400).json({ error: "缺少 username" });
    return;
  }

  try {
    const data = await loadGithubData(username);
    const localAnalysis = analyzePublicTrace(data);
    const aiAnalysis = await refineWithAI(data, localAnalysis).catch(() => null);

    response.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=1800");
    response.status(200).json({
      source: aiAnalysis?.provider || "server-rules",
      analysis: sanitizeAnalysis(aiAnalysis || localAnalysis),
    });
  } catch (error) {
    response.status(error.status || 500).json({
      error: formatPublicError(error),
      setupRequired: error.status === 403,
    });
  }
}

async function loadGithubData(username) {
  const encoded = encodeURIComponent(username);
  const [user, events, repos] = await Promise.all([
    githubJson(`/users/${encoded}`),
    githubJson(`/users/${encoded}/events?per_page=100`).catch(() => []),
    githubJson(`/users/${encoded}/repos?sort=updated&per_page=100`),
  ]);

  return { user, events, repos };
}

async function githubJson(path) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "cyber-psyche-dashboard",
  };

  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const response = await fetch(`${githubBase}${path}`, { headers });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const rateLimited = response.status === 403 && String(body.message || "").toLowerCase().includes("rate limit");
    const error = new Error(
      response.status === 404
        ? "没有找到这个 GitHub 用户"
        : rateLimited
          ? "GitHub API 已限流。线上部署必须配置 GITHUB_TOKEN 环境变量。"
          : `GitHub API 返回 ${response.status}`,
    );
    error.status = response.status;
    error.githubMessage = body.message;
    throw error;
  }

  return response.json();
}

function formatPublicError(error) {
  if (error.status === 403) {
    return "GitHub API 已限流。请在 Vercel/线上平台环境变量里配置 GITHUB_TOKEN；本地预览也需要先设置 GITHUB_TOKEN 再启动 node server.js。";
  }
  return error.message || "分析失败";
}

async function refineWithAI(data, localAnalysis) {
  if (process.env.DEEPSEEK_API_KEY) {
    return refineWithDeepSeek(data, localAnalysis);
  }
  if (process.env.OPENAI_API_KEY) {
    return refineWithOpenAI(data, localAnalysis);
  }
  return null;
}

function buildAiMessages(data, localAnalysis) {
  return [
    {
      role: "system",
      content:
        "你是一个娱乐化的 GitHub 公开行为吐槽器。不要做真实心理诊断，不要输出用户名、仓库名、Bio、commit 原文等可识别信息。请只基于给定公开数据，输出 JSON，字段必须与 localAnalysis 兼容：persona、roast、scores、dimensions、summary、metrics、commitMessages、issueEvents、nightEvents、languages、repoSignals。scores 的数字必须保持不变；roast 是中文毒舌神回复，辛辣、幽默、不过度冒犯，字数不做硬性限制。",
    },
    {
      role: "user",
      content: JSON.stringify({
        user: pickUser(data.user),
        events: summarizeEvents(data.events),
        repos: summarizeRepos(data.repos),
        localAnalysis,
        requiredOutput:
          "必须返回 persona、roast、dimensions。dimensions 必须包含 madness、sloppy、anxiety、slack、language 五项，每项必须包含 score 和 text。score 必须照抄 localAnalysis.dimensions 对应分数，不要改数字。text 要根据 GitHub Events、Commit 样本、提交时间、Issue/PR、仓库命名、语言栈做实时评价，风格辛辣幽默、像朋友吐槽，不要泛泛而谈，不要输出任何可识别个人信息或原始记录。",
      }),
    },
  ];
}

async function refineWithDeepSeek(data, localAnalysis) {
  const payload = {
    model: process.env.DEEPSEEK_MODEL || "deepseek-v4-flash",
    messages: buildAiMessages(data, localAnalysis),
    thinking: { type: "disabled" },
    response_format: { type: "json_object" },
    stream: false,
  };

  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) return null;
  const result = await response.json();
  const text = result.choices?.[0]?.message?.content;
  if (!text) return null;

  return mergeAiAnalysis(localAnalysis, JSON.parse(text), "server-deepseek");
}

async function refineWithOpenAI(data, localAnalysis) {
  if (!process.env.OPENAI_API_KEY) return null;

  const payload = {
    model: process.env.OPENAI_MODEL || "gpt-5.4-mini",
    input: buildAiMessages(data, localAnalysis).map((message) => ({
      role: message.role === "system" ? "developer" : message.role,
      content: message.content,
    })),
    text: {
      format: {
        type: "json_object",
      },
    },
  };

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) return null;
  const result = await response.json();
  const text = result.output_text || result.output?.flatMap((item) => item.content || []).find((item) => item.text)?.text;
  if (!text) return null;

  return mergeAiAnalysis(localAnalysis, JSON.parse(text), "server-openai");
}

function mergeAiAnalysis(localAnalysis, parsed, provider) {
  return {
    ...localAnalysis,
    ...parsed,
    provider,
    scores: localAnalysis.scores,
    dimensions: mergeDimensions(localAnalysis.dimensions, parsed.dimensions || {}),
  };
}

function mergeDimensions(localDimensions, aiDimensions) {
  return Object.fromEntries(
    Object.entries(localDimensions).map(([key, value]) => [
      key,
      {
        ...value,
        ...(aiDimensions[key] || {}),
        score: value.score,
      },
    ]),
  );
}

function sanitizeAnalysis(analysis) {
  return {
    persona: analysis.persona,
    roast: analysis.roast,
    scores: analysis.scores,
    dimensions: analysis.dimensions,
    summary: analysis.summary,
    metrics: analysis.metrics,
    languages: analysis.languages,
    provider: analysis.provider,
  };
}

function pickUser(user) {
  return {
    login: user.login,
    name: user.name,
    followers: user.followers,
    public_repos: user.public_repos,
    bio: user.bio,
    created_at: user.created_at,
  };
}

function summarizeEvents(events) {
  return events.slice(0, 50).map((event) => ({
    type: event.type,
    repo: event.repo?.name,
    created_at: event.created_at,
    action: event.payload?.action,
    commits: (event.payload?.commits || []).slice(0, 5).map((commit) => commit.message),
  }));
}

function summarizeRepos(repos) {
  return repos.slice(0, 80).map((repo) => ({
    name: repo.name,
    language: repo.language,
    description: repo.description,
    pushed_at: repo.pushed_at,
    stargazers_count: repo.stargazers_count,
    fork: repo.fork,
  }));
}

function analyzePublicTrace({ user, events, repos }) {
  const pushEvents = events.filter((event) => event.type === "PushEvent");
  const issueEvents = events.filter((event) => event.type.includes("Issues"));
  const prEvents = events.filter((event) => event.type.includes("PullRequest"));
  const commitMessages = pushEvents.flatMap((event) => {
    const commits = event.payload?.commits || [];
    return commits.map((commit) => ({
      message: commit.message || "",
      repo: event.repo?.name || "unknown/repo",
      createdAt: event.created_at,
      suspicious: lazyCommitPattern.test(commit.message || ""),
    }));
  });
  const lazyMessages = commitMessages.filter((item) => item.suspicious);
  const nightEvents = events.filter((event) => {
    const hour = new Date(event.created_at).getHours();
    return hour <= 5 || hour >= 23;
  });
  const exactNightEvents = nightEvents.filter((event) => new Date(event.created_at).getMinutes() === 0);
  const languages = rankLanguages(repos);
  const suspiciousRepos = repos.filter((repo) => suspiciousNamePattern.test(repo.name));
  const recentlyUpdated = repos.filter((repo) => daysSince(repo.pushed_at) <= 30);
  const scores = buildScores({
    events,
    repos,
    commitMessages,
    lazyMessages,
    issueEvents,
    prEvents,
    nightEvents,
    exactNightEvents,
    languages,
    suspiciousRepos,
    recentlyUpdated,
  });
  const persona = choosePersona({ scores, languages });

  return {
    persona,
    roast: buildRoast({ scores, commitMessages, lazyMessages, issueEvents, prEvents, nightEvents, suspiciousRepos, languages }),
    scores,
    dimensions: buildDimensions({ scores, commitMessages, lazyMessages, issueEvents, prEvents, nightEvents, suspiciousRepos, recentlyUpdated, languages }),
    summary: `这位匿名开发者公开仓库样本 ${repos.length} 个，近期主语言是 ${languages[0]?.name || "Unknown"}。最近抓到 ${commitMessages.length} 条 commit message，其中 ${lazyMessages.length} 条命中省略/修复/情绪关键词。Issue/PR 动态 ${issueEvents.length + prEvents.length} 条，深夜动态 ${nightEvents.length} 条，可疑项目名 ${suspiciousRepos.length} 个。`,
    metrics: {
      commits: commitMessages.length,
      lazyCommits: lazyMessages.length,
      issueEvents: issueEvents.length,
      prEvents: prEvents.length,
      nightEvents: nightEvents.length,
      exactNightEvents: exactNightEvents.length,
      suspiciousRepos: suspiciousRepos.length,
      activeRepos30d: recentlyUpdated.length,
    },
    commitMessages: commitMessages.slice(0, 8),
    issueEvents: [...issueEvents, ...prEvents].slice(0, 8).map((event) => ({
      type: event.type,
      repo: event.repo?.name || "unknown/repo",
      createdAt: event.created_at,
      action: event.payload?.action || "activity",
    })),
    nightEvents: nightEvents.slice(0, 8).map((event) => ({
      type: event.type,
      repo: event.repo?.name || "unknown/repo",
      createdAt: event.created_at,
      exactHour: new Date(event.created_at).getMinutes() === 0,
    })),
    languages,
    repoSignals: repos.slice(0, 100).map((repo) => ({
      name: repo.name,
      language: repo.language || "Unknown",
      updatedAt: repo.pushed_at || repo.updated_at,
      suspicious: suspiciousNamePattern.test(repo.name),
      description: repo.description || "",
    })),
  };
}

function buildScores({ events, repos, commitMessages, lazyMessages, issueEvents, prEvents, nightEvents, exactNightEvents, languages, suspiciousRepos, recentlyUpdated }) {
  const commitCount = commitMessages.length;
  const lazyRatio = commitCount ? lazyMessages.length / commitCount : 0;
  const issuePressure = issueEvents.length + prEvents.length;
  const nightRatio = events.length ? nightEvents.length / events.length : 0;
  const activeRatio = repos.length ? recentlyUpdated.length / repos.length : 0;
  const suspiciousRatio = repos.length ? suspiciousRepos.length / repos.length : 0;

  return {
    gridPurity: clamp(activeRatio * 70 + commitCount * 1.8 + nightEvents.length * 2.4),
    codeAnxiety: clamp(issuePressure * 10 + lazyMessages.length * 4 + suspiciousRepos.length * 5),
    slackingIndex: clamp(lazyRatio * 78 + suspiciousRatio * 90 + Math.max(0, 6 - languages.length) * 3),
    nightOwl: clamp(nightRatio * 100 + exactNightEvents.length * 12 + nightEvents.length * 4),
    languageFlashiness: clamp(languages.length * 14 + Math.max(0, languages.length - 3) * 8),
  };
}

function clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function buildDimensions({ scores, commitMessages, lazyMessages, issueEvents, prEvents, nightEvents, suspiciousRepos, languages }) {
  return {
    madness: {
      score: scores.nightOwl,
      text:
        scores.nightOwl > 72
          ? `深夜活动 ${nightEvents.length} 次，疑似把作息表部署到了另一个时区。`
          : `深夜活动 ${nightEvents.length} 次，修仙值还没爆表，暂时像个人类。`,
    },
    sloppy: {
      score: scores.slackingIndex,
      text:
        lazyMessages.length > 0
          ? `${commitMessages.length} 条提交样本里有 ${lazyMessages.length} 条疑似“fix/update/1111”式糊弄文学。`
          : "提交信息暂时没露出明显糊弄味，但也可能是样本太少，证据还在装睡。",
    },
    anxiety: {
      score: scores.codeAnxiety,
      text:
        issueEvents.length + prEvents.length > 0
          ? `近期 Issue/PR 相关动作 ${issueEvents.length + prEvents.length} 次，像是在和 Bug 进行拉扯式恋爱。`
          : "Issue/PR 动作较少，可能很稳，也可能把焦虑都藏进私有仓库。",
    },
    slack: {
      score: scores.slackingIndex,
      text:
        suspiciousRepos.length > 0
          ? `有 ${suspiciousRepos.length} 个仓库名命中随手起名信号，命名现场略显“先跑再说”。`
          : "项目命名没有明显摆烂信号，摸鱼指数主要看提交话术发挥。",
    },
    language: {
      score: scores.languageFlashiness,
      text:
        languages.length > 4
          ? `语言栈 ${languages.length} 种起步，像把技能树点成了霓虹灯牌。`
          : "语言栈相对集中，花哨程度适中，没有把简历写成调色盘。",
    },
  };
}

function rankLanguages(repos) {
  const counts = new Map();
  repos.forEach((repo) => {
    const language = repo.language || "Unknown";
    counts.set(language, (counts.get(language) || 0) + 1);
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({ name, count }));
}

function choosePersona({ scores, languages }) {
  const language = languages[0]?.name || "Unknown";

  if (scores.nightOwl >= 75) return `凌晨在线型 ${language} 修仙选手`;
  if (scores.slackingIndex >= 72) return "提交信息省电模式代言人";
  if (scores.codeAnxiety >= 72) return "Bug 拉扯型高压锅人格";
  if (scores.languageFlashiness >= 72) return "语言栈霓虹灯收藏家";
  return `以 ${language} 为主线的稳定型赛博打工人`;
}

function buildRoast({ scores, lazyMessages, issueEvents, prEvents, nightEvents, suspiciousRepos, languages }) {
  const topLanguage = languages[0]?.name || "未知语言";
  const parts = [
    `主语言看起来是 ${topLanguage}`,
    nightEvents.length ? `顺手点亮了 ${nightEvents.length} 次深夜施工` : "作息暂时没有完全投降",
    lazyMessages.length ? `${lazyMessages.length} 条提交信息像在跟键盘冷战` : "提交文案还没彻底摆烂",
    issueEvents.length + prEvents.length ? `Issue/PR 拉扯感 ${issueEvents.length + prEvents.length} 次` : "公开焦虑藏得挺深",
    suspiciousRepos.length ? `仓库命名有 ${suspiciousRepos.length} 次随缘暴露` : "项目命名尚未翻车",
  ];
  const ending =
    Math.max(...Object.values(scores)) > 80
      ? "总体建议：先睡觉，再提交。"
      : "总体评价：还没疯透，但已经有点赛博入味。";

  return `${parts.join("，")}。${ending}`;
}

function daysSince(dateString) {
  if (!dateString) return Number.POSITIVE_INFINITY;
  return (Date.now() - new Date(dateString).getTime()) / 86400000;
}
