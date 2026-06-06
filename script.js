const form = document.querySelector("#scan-form");
const button = document.querySelector("#scan-button");
const statusText = document.querySelector("#scan-status");
const dashboard = document.querySelector("#dashboard");
const matrix = document.querySelector("#matrix");

const directGithubBase = "https://api.github.com";
const suspiciousNamePattern = /^(test|demo|aaaa+|asdf+|tmp|temp|new|untitled|fuck|shit|bug|fix|草|随便|垃圾)$/i;
const lazyCommitPattern = /^(fix|bug|update|test|wip|todo|temp|tmp|change|changes|111+|222+|aaa+|asdf+|\.)$|草|艹|裂开|崩|服了|寄|随便|修一下/i;

function buildMatrix() {
  for (let i = 0; i < 180; i += 1) {
    const cell = document.createElement("span");
    cell.className = "cell";
    matrix.appendChild(cell);
  }

  window.setInterval(() => {
    const cells = [...document.querySelectorAll(".cell")];
    cells.forEach((cell) => cell.classList.toggle("hot", Math.random() > 0.86));
  }, 520);
}

function apiBase() {
  if (window.CYBER_ANALYSIS_API_BASE) {
    return window.CYBER_ANALYSIS_API_BASE.replace(/\/$/, "");
  }
  return window.location.protocol === "file:" ? "http://localhost:8787" : "";
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      ...options.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const message = await response.text().catch(() => "");
    throw new Error(message || `请求失败：${response.status}`);
  }

  return response.json();
}

async function loadFromBackend(username) {
  const base = apiBase();
  const endpoint = `${base}/api/analyze?username=${encodeURIComponent(username)}`;
  return fetchJson(endpoint);
}

async function loadFromGithub(username) {
  const encoded = encodeURIComponent(username);
  const [user, events, repos] = await Promise.all([
    fetchJson(`${directGithubBase}/users/${encoded}`, {
      headers: { Accept: "application/vnd.github+json" },
    }),
    fetchJson(`${directGithubBase}/users/${encoded}/events?per_page=100`, {
      headers: { Accept: "application/vnd.github+json" },
    }).catch(() => []),
    fetchJson(`${directGithubBase}/users/${encoded}/repos?sort=updated&per_page=100`, {
      headers: { Accept: "application/vnd.github+json" },
    }),
  ]);

  return {
    source: "browser-github-api",
    user,
    events,
    repos,
    analysis: analyzePublicTrace({ user, events, repos }),
  };
}

async function loadAnalysis(username) {
  try {
    return await loadFromBackend(username);
  } catch (backendError) {
    if (window.location.protocol === "file:") {
      throw new Error("LOCAL_PROXY_REQUIRED");
    }
    if (apiBase()) throw backendError;
    statusText.textContent = "后端代理不可用，切换浏览器直连模式...";
    return loadFromGithub(username);
  }
}

function analyzePublicTrace({ user, events, repos }) {
  const pushEvents = events.filter((event) => event.type === "PushEvent");
  const issueEvents = events.filter((event) => event.type.includes("Issues"));
  const prEvents = events.filter((event) => event.type.includes("PullRequest"));
  const commitMessages = extractCommitMessages(pushEvents);
  const lazyMessages = commitMessages.filter((item) => lazyCommitPattern.test(item.message));
  const nightEvents = events.filter(isNightEvent);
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

  const persona = choosePersona({
    scores,
    languages,
  });

  return {
    persona,
    roast: buildRoast({ scores, commitMessages, lazyMessages, issueEvents, prEvents, nightEvents, suspiciousRepos, languages }),
    scores,
    dimensions: buildDimensions({ scores, commitMessages, lazyMessages, issueEvents, prEvents, nightEvents, suspiciousRepos, recentlyUpdated, languages }),
    summary: buildSummary({
      user,
      events,
      repos,
      commitMessages,
      lazyMessages,
      issueEvents,
      prEvents,
      nightEvents,
      suspiciousRepos,
      languages,
    }),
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

function extractCommitMessages(pushEvents) {
  return pushEvents.flatMap((event) => {
    const commits = event.payload?.commits || [];
    return commits.map((commit) => ({
      message: commit.message || "",
      repo: event.repo?.name || "unknown/repo",
      createdAt: event.created_at,
      suspicious: lazyCommitPattern.test(commit.message || ""),
    }));
  });
}

function isNightEvent(event) {
  const hour = new Date(event.created_at).getHours();
  return hour <= 5 || hour >= 23;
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

function buildDimensions({ scores, commitMessages, lazyMessages, issueEvents, prEvents, nightEvents, suspiciousRepos, recentlyUpdated, languages }) {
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
          : `提交信息暂时没露出明显糊弄味，但也可能是样本太少，证据还在装睡。`,
    },
    anxiety: {
      score: scores.codeAnxiety,
      text:
        issueEvents.length + prEvents.length > 0
          ? `近期 Issue/PR 相关动作 ${issueEvents.length + prEvents.length} 次，像是在和 Bug 进行拉扯式恋爱。`
          : `Issue/PR 动作较少，可能很稳，也可能把焦虑都藏进私有仓库。`,
    },
    slack: {
      score: scores.slackingIndex,
      text:
        suspiciousRepos.length > 0
          ? `有 ${suspiciousRepos.length} 个仓库名命中随手起名信号，命名现场略显“先跑再说”。`
          : `项目命名没有明显摆烂信号，摸鱼指数主要看提交话术发挥。`,
    },
    language: {
      score: scores.languageFlashiness,
      text:
        languages.length > 4
          ? `语言栈 ${languages.length} 种起步，像把技能树点成了霓虹灯牌。`
          : `语言栈相对集中，花哨程度适中，没有把简历写成调色盘。`,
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

function daysSince(dateString) {
  if (!dateString) return Number.POSITIVE_INFINITY;
  return (Date.now() - new Date(dateString).getTime()) / 86400000;
}

function choosePersona({ scores, languages }) {
  const language = languages[0]?.name || "Unknown";

  if (scores.nightOwl >= 75) return `凌晨在线型 ${language} 修仙选手`;
  if (scores.slackingIndex >= 72) return "提交信息省电模式代言人";
  if (scores.codeAnxiety >= 72) return "Bug 拉扯型高压锅人格";
  if (scores.languageFlashiness >= 72) return "语言栈霓虹灯收藏家";
  return `以 ${language} 为主线的稳定型赛博打工人`;
}

function buildRoast({ scores, commitMessages, lazyMessages, issueEvents, prEvents, nightEvents, suspiciousRepos, languages }) {
  const topLanguage = languages[0]?.name || "未知语言";
  const parts = [
    `主语言看起来是 ${topLanguage}`,
    nightEvents.length ? `还顺手点亮了 ${nightEvents.length} 次深夜施工` : "作息暂时没有完全投降",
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

function buildSummary({ user, events, repos, commitMessages, lazyMessages, issueEvents, prEvents, nightEvents, suspiciousRepos, languages }) {
  const topLanguage = languages[0]?.name || "Unknown";
  const messageTone =
    lazyMessages.length > 0
      ? `最近 ${commitMessages.length} 条 commit message 里，有 ${lazyMessages.length} 条带有 fix、update、test 或明显情绪词。`
      : `最近 commit message 暂时没有明显摆烂关键词。`;
  const issueTone =
    issueEvents.length + prEvents.length > 0
      ? `Issue/PR 相关动态 ${issueEvents.length + prEvents.length} 条，说明此人仍在和现实世界交互。`
      : "Issue/PR 轨迹较少，可能偏向独自施工或公开动态样本不足。";

  return `这位匿名开发者公开仓库样本 ${repos.length} 个，近期主语言是 ${topLanguage}。${messageTone}${issueTone}深夜动态 ${nightEvents.length} 条，可疑项目名 ${suspiciousRepos.length} 个。`;
}

function formatTime(dateString) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(dateString));
}

function render(result) {
  const { analysis } = result;
  const scores = analysis.scores || {};
  const dimensions = analysis.dimensions || {};

  document.querySelector("#dashboard-title").textContent = "匿名赛博精神切片";
  document.querySelector("#source-pill").textContent = sourceLabel(result.source);
  document.querySelector("#persona-tag").textContent = analysis.persona;
  document.querySelector("#roast-comment").textContent = analysis.roast || analysis.summary;
  document.querySelector("#json-output").textContent = JSON.stringify(scores, null, 2);
  document.querySelector("#overall-score").textContent = `${averageScore(scores)} / 100`;
  document.querySelector("#madness-score").textContent = scoreLabel(dimensions.madness?.score);
  document.querySelector("#madness-text").textContent = dimensions.madness?.text || "";
  document.querySelector("#sloppy-score").textContent = scoreLabel(dimensions.sloppy?.score);
  document.querySelector("#sloppy-text").textContent = dimensions.sloppy?.text || "";
  document.querySelector("#anxiety-score").textContent = scoreLabel(dimensions.anxiety?.score);
  document.querySelector("#anxiety-text").textContent = dimensions.anxiety?.text || "";
  document.querySelector("#slack-score").textContent = scoreLabel(dimensions.slack?.score);
  document.querySelector("#slack-text").textContent = dimensions.slack?.text || "";
  document.querySelector("#language-score").textContent = scoreLabel(dimensions.language?.score);
  document.querySelector("#language-text").textContent = dimensions.language?.text || "";
  updateRadar(scores);

  dashboard.hidden = false;
  dashboard.scrollIntoView({ behavior: "smooth", block: "start" });
}

function updateRadar(scores) {
  const values = [
    scores.gridPurity || 0,
    scores.codeAnxiety || 0,
    scores.slackingIndex || 0,
    scores.nightOwl || 0,
    scores.languageFlashiness || 0,
  ];
  const points = values.map((value, index) => {
    const angle = -90 + index * 72;
    const radius = (clamp(value) / 100) * 168;
    const x = 210 + Math.cos((angle * Math.PI) / 180) * radius;
    const y = 210 + Math.sin((angle * Math.PI) / 180) * radius;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  document.querySelector("#radar-shape").setAttribute("points", points.join(" "));
}

function scoreLabel(value) {
  return `${clamp(value || 0)} / 100`;
}

function averageScore(scores) {
  const values = Object.values(scores || {});
  if (!values.length) return "--";
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function sourceLabel(source) {
  if (source === "server-deepseek") return "DeepSeek API proxy";
  if (source === "server-openai") return "OpenAI API proxy";
  if (source === "server-rules") return "Local rules";
  return source || "Local rules";
}

function showError(message) {
  const existing = document.querySelector(".error-box");
  existing?.remove();
  const template = document.querySelector("#error-template");
  const box = template.content.cloneNode(true);
  box.querySelector("p").textContent = message;
  dashboard.after(box);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  document.querySelector(".error-box")?.remove();

  const username = new FormData(form).get("username").toString().trim().replace(/^@/, "");
  if (!username) return;

  button.disabled = true;
  statusText.textContent = "读取公开资料、Events 和 Repos...";

  try {
    const result = await loadAnalysis(username);
    statusText.textContent = "分析完成";
    render(result);
  } catch (error) {
    statusText.textContent = "扫描失败";
    showError(normalizeError(error));
  } finally {
    button.disabled = false;
  }
});

function normalizeError(error) {
  const message = error?.message || "未知错误";
  if (message === "LOCAL_PROXY_REQUIRED") {
    return "你现在是用 file:// 直接打开页面，本地代理没有启动。请运行 node server.js 后访问 http://localhost:8787，这样才能用 GITHUB_TOKEN 走认证请求，避免 GitHub 匿名限流。";
  }
  if (message.includes("404")) return "没有找到这个 GitHub 用户。";
  if (message.includes("rate limit") || message.includes("403")) {
    return "GitHub API 已限流。这个站点上线后必须跑在 Vercel/Netlify/Cloudflare 这类 serverless 平台，并在环境变量里配置 GITHUB_TOKEN；localhost 只适合你自己本地预览，别人打不开。";
  }
  return message;
}

buildMatrix();
