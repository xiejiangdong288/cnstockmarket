const DATA_URL = new URL("../data/data.json", import.meta.url).href;

const CARD_KEYS = [
  "sse_close",
  "sse_pe_percentile_10y",
  "sz50_pe_ttm",
  "turnover_avg_daily_100m",
  "ppi_yoy",
  "m1_yoy",
  "industrial_profit_yoy",
  "fed_funds_rate",
  "us10y",
  "usdcny",
];

const COLORS = {
  ink: "#2f3542",
  muted: "#78808f",
  line: "#dde2e8",
  red: "#b6423c",
  green: "#2d7d68",
  amber: "#b47718",
  blue: "#315f8c",
};

const state = {
  data: null,
  period: 12,
  charts: [],
};

const HELP_TEXT = {
  week: "格式 1201-1207 表示该周周一到周日的日期区间。对照基准：先看最新一周，再比较近4周均值相对近52周均值的方向，单周波动噪音大，不宜据单周下结论。",
  sse_close: "点位没有绝对高低，基准是“点位÷盈利”：同样3,500点，盈利上行就是变便宜，盈利下行就是变贵。参考区间：上证指数近十年主要在2,500–3,700点宽幅震荡（2015年极端行情除外）。所以必须配合估值分位一起看。",
  sse_pe_ttm: "参考区间：上证指数 PE(TTM) 近十年多数时间在11–17倍之间，约13倍为中枢。高于17倍进入偏贵区，低于11倍进入偏低估区。",
  sse_pe_percentile_10y: "表示上证50 PE(TTM)在可得历史中的位置，50%为中枢。低于30%通常偏低估，高于70%进入偏贵区。注意：当前历史窗口约近一年，样本较短，与十年分位相比更容易出现极端读数，不预测短期涨跌。",
  sz50_pe_ttm: "上证50的滚动市盈率。参考区间：近十年多数时间在8–13倍之间，约10.5倍为中枢。高于13倍偏贵，低于9倍偏低估。适合与PE分位互相印证。",
  turnover_avg_daily_100m: "参考基准（沪深两市日均成交额，即常说的“两市成交”）：低于6,000亿元为地量清淡，6,000–12,000亿元为温和，持续高于15,000亿元要警惕交易拥挤。",
  margin_balance_trn: "两融余额历史区间约0.9–2.3万亿元。温和上升代表风险偏好，快速上升往往出现在行情后段，提示拥挤和波动风险。",
  ppi_yoy: "0%是荣枯线：高于0表示工业品价格改善，-1%到0为磨底区间，低于-3%为深度通缩。它是基本面信号，不是即时买卖信号。",
  m1_yoy: "参考基准：5%以上说明企业资金活化良好，0%–5%为偏弱修复，低于0罕见，说明资金淤积。需和PPI、成交一起确认。",
  industrial_profit_yoy: "全部A股上市公司归母净利润合计的同比增速（季度数据，按发布滞后约45天处理）。它是验证PPI涨价能否兑现成盈利的直接证据：PPI与利润同比双正=需求拉动型改善；PPI为正利润为负=成本推动，涨价没变成利润。基准：>0盈利扩张，>15%高增长，<0收缩。",
  cn10y: "参考区间：中债10年近年大致在2%–3.2%之间，它是国内的估值分母：下行通常利好估值，上行则压制估值。",
  fed_funds_rate: "参考区间：近20年在0–5.5%之间。低于3.5%通常不再构成估值压制，高于4.5%为明显紧缩。它影响外部环境，但不单独决定买卖。",
  us10y: "参考区间：近十年在0.5%–5%之间。4%以上对高估值资产持续压制，低于3%为明显宽松，是全球风险资产的重要分母。",
  usdcny: "7.0是重要心理关口：低于7人民币偏强，7.0–7.2中性，高于7.3汇率压力明显。人民币企稳利于外资风险偏好。",
  ratesChart: "先看三条利率的方向，再看绝对水平的基准：美债10年高于4%偏紧、低于3%宽松；联邦基金高于4.5%紧缩、低于3.5%友好。外部利率上行时估值扩张更困难。",
  valuationChart: "基准线是图中两条虚线：30%以下为低估区、70%以上为偏贵区，50%为历史中枢。先看当前位置，再看变化方向；从低位持续上行比单周变化更重要。",
  momentumChart: "基准：PPI以0为荣枯线，M1以5%为资金活化管理线。两者同时站上基准，基本面共振才算成立；成交放大但盈利跟不上时要警惕拥挤。",
};

let activeHelpButton = null;
let helpPinned = false;

const $ = (selector) => document.querySelector(selector);
const helpPopover = () => $("#helpPopover");

function helpButtonElement(key) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "help-button";
  button.dataset.helpKey = key;
  button.textContent = "?";
  button.setAttribute("aria-label", "如何看：查看指标说明");
  button.setAttribute("aria-expanded", "false");
  return button;
}

function placeHelp(button) {
  const popover = helpPopover();
  const rect = button.getBoundingClientRect();
  popover.style.left = "0px";
  popover.style.top = "0px";
  const popRect = popover.getBoundingClientRect();
  const margin = 8;
  let left = rect.left + rect.width / 2 - popRect.width / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - popRect.width - margin));
  let top = rect.bottom + margin;
  if (top + popRect.height > window.innerHeight - margin) {
    top = rect.top - popRect.height - margin;
  }
  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(Math.max(margin, top))}px`;
}

function showHelp(button, pinned) {
  const key = button.dataset.helpKey;
  const text = HELP_TEXT[key];
  if (!text) return;
  const popover = helpPopover();
  popover.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = "如何看";
  const body = document.createElement("span");
  body.textContent = text;
  popover.append(title, body);
  popover.hidden = false;
  activeHelpButton = button;
  helpPinned = pinned;
  button.setAttribute("aria-expanded", "true");
  placeHelp(button);
}

function hideHelp() {
  const popover = helpPopover();
  popover.hidden = true;
  helpPinned = false;
  if (activeHelpButton) {
    activeHelpButton.setAttribute("aria-expanded", "false");
    activeHelpButton = null;
  }
}

function decorateStaticHelp() {
  document.querySelectorAll("h3[data-help-key], th[data-help-key]").forEach((node) => {
    const key = node.dataset.helpKey;
    const label = document.createElement("span");
    label.className = node.tagName === "TH" ? "th-content" : "label-text";
    label.textContent = node.textContent;
    node.textContent = "";
    node.append(label, helpButtonElement(key));
  });
}

function bindHelpControls() {
  document.addEventListener("mouseover", (event) => {
    const button = event.target.closest?.(".help-button");
    if (button && button !== activeHelpButton) showHelp(button, false);
  });
  document.addEventListener("mouseout", (event) => {
    if (helpPinned) return;
    const button = event.target.closest?.(".help-button");
    if (button && button === activeHelpButton && !button.contains(event.relatedTarget)) hideHelp();
  });
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.(".help-button");
    if (button) {
      if (button === activeHelpButton && helpPinned) {
        hideHelp();
      } else {
        showHelp(button, true);
      }
      return;
    }
    if (helpPinned) hideHelp();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideHelp();
  });
  window.addEventListener("resize", () => {
    if (activeHelpButton && !helpPopover().hidden) placeHelp(activeHelpButton);
  });
  window.addEventListener("scroll", () => {
    if (activeHelpButton && !helpPopover().hidden) placeHelp(activeHelpButton);
  }, true);
}

function formatNumber(value, decimals = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number(value));
}

function formatWeek(period) {
  const match = /^(\d{4})-W(\d{1,2})$/.exec(period ?? "");
  if (!match) return period ?? "—";
  const jan4 = new Date(Date.UTC(Number(match[1]), 0, 4));
  const daysSinceMonday = (jan4.getUTCDay() + 6) % 7;
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - daysSinceMonday + (Number(match[2]) - 1) * 7);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const mmdd = (d) => `${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  return `${mmdd(monday)}-${mmdd(sunday)}`;
}

function metricMeta(key) {
  return state.data?.metadata?.[key] ?? { label: key, unit: "", decimals: 0, source: "" };
}

function formatMetric(key, record) {
  const meta = metricMeta(key);
  return `${formatNumber(record?.[key], meta.decimals)}${meta.unit ? ` ${meta.unit}` : ""}`;
}

function statusFor(key, value) {
  const rules = {
    sse_pe_percentile_10y: [
      [30, "低位区间", "status-good"],
      [70, "中性区间", "status-watch"],
      [Infinity, "高位区间", "status-risk"],
    ],
    sz50_pe_ttm: [
      [9, "偏低估", "status-good"],
      [13, "中性", "status-watch"],
      [Infinity, "偏贵", "status-risk"],
    ],
    turnover_avg_daily_100m: [
      [6000, "清淡", "status-risk"],
      [12000, "温和", "status-good"],
      [Infinity, "活跃", "status-watch"],
    ],
    ppi_yoy: [
      [-1, "承压", "status-risk"],
      [0, "磨底", "status-watch"],
      [Infinity, "改善", "status-good"],
    ],
    m1_yoy: [
      [0, "偏弱", "status-risk"],
      [5, "中性", "status-watch"],
      [Infinity, "修复", "status-good"],
    ],
    industrial_profit_yoy: [
      [0, "收缩", "status-risk"],
      [15, "温和增长", "status-watch"],
      [Infinity, "高增长", "status-good"],
    ],
    fed_funds_rate: [
      [3.5, "约束减弱", "status-good"],
      [4, "仍偏紧", "status-watch"],
      [Infinity, "高息平台", "status-risk"],
    ],
    us10y: [
      [4, "分母缓和", "status-good"],
      [4.5, "中性", "status-watch"],
      [Infinity, "分母偏紧", "status-risk"],
    ],
    usdcny: [
      [7, "人民币偏强", "status-good"],
      [7.2, "中性", "status-watch"],
      [Infinity, "汇率承压", "status-risk"],
    ],
  };
  const fallback = [[Infinity, "快照", "status-watch"]];
  return (rules[key] ?? fallback).find(([limit]) => value < limit)?.slice(1) ?? ["快照", "status-watch"];
}

function renderHeader() {
  const { data } = state;
  const latest = data.series.at(-1);
  $("#updatedAt").textContent = latest ? `${latest.date}（${formatWeek(latest.date)}）` : "暂无数据";
  $("#snapshotSource").textContent = `更新：${new Date(data.generated_at).toLocaleString("zh-CN", { hour12: false })}`;
  $("#qualityBadge").textContent = data.demo ? "部分字段待接入" : "真实数据";
  $("#qualityNotice").hidden = !data.demo;
  $("#qualityNotice").textContent = data.data_quality ?? "";
  $("#headline").textContent = data.summary?.headline ?? "暂无摘要";
  $("#summaryNotes").replaceChildren(
    ...(data.summary?.notes ?? []).map((note) => {
      const li = document.createElement("li");
      li.textContent = note;
      return li;
    }),
  );
}

function renderCards() {
  hideHelp();
  const latest = state.data.series.at(-1);
  const fragment = document.createDocumentFragment();

  for (const key of CARD_KEYS) {
    const meta = metricMeta(key);
    const value = latest?.[key];
    const [statusText, statusClass] = statusFor(key, Number(value));
    const article = document.createElement("article");
    article.className = `metric ${statusClass}`;
    const label = document.createElement("div");
    label.className = "label";
    const labelText = document.createElement("span");
    labelText.className = "label-text";
    labelText.textContent = meta.label;
    label.append(labelText, helpButtonElement(key));
    const valueNode = document.createElement("div");
    valueNode.className = "value";
    valueNode.textContent = formatMetric(key, latest);
    const source = document.createElement("div");
    source.className = "source";
    source.textContent = `${statusText} · ${meta.source}`;
    article.append(label, valueNode, source);
    fragment.append(article);
  }
  $("#metrics").replaceChildren(fragment);
}

function seriesSlice() {
  const series = state.data.series;
  return state.period >= series.length ? series : series.slice(-state.period);
}

function chartTextStyle() {
  return { color: COLORS.muted, fontFamily: "Avenir Next, PingFang SC, sans-serif" };
}

function baseGrid() {
  return { left: 44, right: 18, top: 34, bottom: 32, containLabel: true };
}

function baseTooltip() {
  return {
    trigger: "axis",
    backgroundColor: "rgba(255,255,255,.96)",
    borderColor: COLORS.line,
    textStyle: { color: COLORS.ink, fontSize: 12 },
  };
}

function makeChart(id, option) {
  const node = $(id);
  const chart = window.echarts.init(node, null, { renderer: "canvas" });
  chart.setOption(option, true);
  state.charts.push(chart);
}

function renderRatesChart() {
  const rows = seriesSlice();
  makeChart("#ratesChart", {
    color: [COLORS.red, COLORS.blue, COLORS.green],
    tooltip: baseTooltip(),
    legend: { top: 0, textStyle: chartTextStyle() },
    grid: baseGrid(),
    xAxis: { type: "category", data: rows.map((row) => formatWeek(row.date)), axisLabel: chartTextStyle(), axisLine: { lineStyle: { color: COLORS.line } } },
    yAxis: { type: "value", scale: true, axisLabel: chartTextStyle(), splitLine: { lineStyle: { color: COLORS.line } } },
    series: [
      { name: "联邦基金有效利率", type: "line", smooth: true, showSymbol: false, data: rows.map((row) => row.fed_funds_rate) },
      { name: "美债10年", type: "line", smooth: true, showSymbol: false, data: rows.map((row) => row.us10y) },
      { name: "中债10年", type: "line", smooth: true, showSymbol: false, data: rows.map((row) => row.cn10y) },
    ],
  });
}

function renderValuationChart() {
  const rows = seriesSlice();
  makeChart("#valuationChart", {
    color: [COLORS.red, COLORS.blue],
    tooltip: { ...baseTooltip(), valueFormatter: (value) => `${formatNumber(value, 1)}%` },
    legend: { top: 0, textStyle: chartTextStyle() },
    grid: baseGrid(),
    xAxis: { type: "category", data: rows.map((row) => formatWeek(row.date)), axisLabel: chartTextStyle(), axisLine: { lineStyle: { color: COLORS.line } } },
    yAxis: { type: "value", min: 0, max: 100, axisLabel: chartTextStyle(), splitLine: { lineStyle: { color: COLORS.line } } },
    series: [
      { name: "上证50 PE分位", type: "line", smooth: true, showSymbol: false, data: rows.map((row) => row.sse_pe_percentile_10y), markLine: { silent: true, symbol: "none", lineStyle: { type: "dashed", color: COLORS.muted }, data: [{ yAxis: 30 }, { yAxis: 70 }] } },
    ],
  });
}

function renderMomentumChart() {
  const rows = seriesSlice();
  makeChart("#momentumChart", {
    color: [COLORS.amber, COLORS.green, COLORS.blue],
    tooltip: { ...baseTooltip(), valueFormatter: (value) => `${formatNumber(value, 1)}%` },
    legend: { top: 0, textStyle: chartTextStyle() },
    grid: baseGrid(),
    xAxis: { type: "category", data: rows.map((row) => formatWeek(row.date)), axisLabel: chartTextStyle(), axisLine: { lineStyle: { color: COLORS.line } } },
    yAxis: { type: "value", scale: true, axisLabel: chartTextStyle(), splitLine: { lineStyle: { color: COLORS.line } } },
    series: [
      { name: "PPI同比", type: "bar", barWidth: "42%", data: rows.map((row) => row.ppi_yoy) },
      { name: "M1同比", type: "line", smooth: true, showSymbol: false, data: rows.map((row) => row.m1_yoy) },
      { name: "A股净利润同比", type: "line", smooth: true, showSymbol: false, data: rows.map((row) => row.industrial_profit_yoy) },
    ],
  });
}

function renderCharts() {
  hideHelp();
  state.charts.forEach((chart) => chart.dispose());
  state.charts = [];
  renderRatesChart();
  renderValuationChart();
  renderMomentumChart();
}

function chipElement(key, record) {
  const [text, cls] = statusFor(key, Number(record?.[key]));
  const chip = document.createElement("span");
  chip.className = `chip ${cls.replace("status-", "chip-")}`;
  chip.textContent = `${metricMeta(key).label} ${formatMetric(key, record)}（${text}）`;
  return chip;
}

function insightText(kind, latest) {
  const pe = Number(latest.sse_pe_percentile_10y);
  const peTtm = Number(latest.sz50_pe_ttm);
  const fed = Number(latest.fed_funds_rate);
  const us10 = Number(latest.us10y);
  const ppi = Number(latest.ppi_yoy);
  const m1 = Number(latest.m1_yoy);
  const profit = Number(latest.industrial_profit_yoy);
  if (kind === "ratesChart") {
    if (us10 >= 4.5 || fed >= 4.5) {
      return "外部利率分母仍偏紧：估值扩张受限，高估值资产承压。仓位上不加杠杆、不追高，把决策重心放回国内盈利与流动性。";
    }
    if (us10 < 3 && fed < 3.5) {
      return "外部利率进入友好区间：估值分母压力明显缓解，对维持和新增定投都更有利。";
    }
    return "外部利率处于中性区间：分母不构成主要矛盾，加息或降息的方向变化比当前绝对水平更重要。";
  }
  if (kind === "valuationChart") {
    if (pe < 30) {
      return `PE分位低于30%：估值处于历史低估区，是聪明定投加码区，而非减仓区。当前PE(TTM) ${peTtm} 倍可作交叉验证。`;
    }
    if (pe > 70) {
      return `PE分位高于70%：进入历史偏贵区，新增定投应减速，并按纪律评估分批卖出。当前PE(TTM) ${peTtm} 倍可作交叉验证。`;
    }
    return `PE分位处于30%–70%中性区间：不贵也不便宜，定投维持基准节奏即可，赚业绩和流动性的钱。当前PE(TTM) ${peTtm} 倍。`;
  }
  if (ppi >= 0 && profit > 0 && m1 >= 5) {
    return `PPI、A股净利润同比（${profit}%）双双为正且M1高于5%：盈利改善已被利润数据确认，流动性也过线，基本面共振，定投可以积极。`;
  }
  if (ppi >= 0 && profit > 0) {
    return `PPI与A股净利润同比（${profit}%）双正：涨价兑现成了利润，是需求拉动型改善（排除了纯成本推动）；只待M1过线即可共振。`;
  }
  if (ppi >= 0 && Number.isNaN(profit)) {
    return "PPI已转正，盈利改善的方向初现，等待上市公司利润数据确认后再上调积极度。";
  }
  if (ppi >= 0) {
    return `PPI为正但A股净利润同比（${profit}%）未确认：涨价更像成本推动，没有变成企业利润，维持基准定投节奏。`;
  }
  if (ppi >= 0 || m1 >= 5) {
    return "仅单边改善：盈利或流动性只有一项过基准，等待共振确认前维持基准定投节奏。";
  }
  return "PPI与M1均未过基准：基本面仍在磨底。这个阶段估值低位比盈利改善更关键，坚持纪律定投、不追热点。";
}

function renderInsights() {
  const latest = state.data.series.at(-1);
  const configs = {
    ratesInsight: { keys: ["fed_funds_rate", "us10y", "cn10y"], kind: "ratesChart" },
    valuationInsight: { keys: ["sse_pe_percentile_10y", "sz50_pe_ttm"], kind: "valuationChart" },
    momentumInsight: { keys: ["ppi_yoy", "industrial_profit_yoy", "m1_yoy", "turnover_avg_daily_100m"], kind: "momentumChart" },
  };
  for (const [id, config] of Object.entries(configs)) {
    const box = document.getElementById(id);
    if (!box) continue;
    const chips = document.createElement("div");
    chips.className = "chips";
    chips.append(...config.keys.map((key) => chipElement(key, latest)));
    const line = document.createElement("p");
    line.className = "insight-line";
    line.textContent = insightText(config.kind, latest);
    box.replaceChildren(chips, line);
  }
}

function renderTable() {
  const rows = state.data.series.slice(-12).reverse();
  $("#historyBody").replaceChildren(
    ...rows.map((row) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${formatWeek(row.date)}</td>
        <td>${formatMetric("sse_close", row)}</td>
        <td>${formatMetric("sse_pe_percentile_10y", row)}</td>
        <td>${formatMetric("turnover_avg_daily_100m", row)}</td>
        <td>${formatMetric("ppi_yoy", row)}</td>
        <td>${formatMetric("m1_yoy", row)}</td>
        <td>${formatMetric("industrial_profit_yoy", row)}</td>
        <td>${formatMetric("fed_funds_rate", row)}</td>
        <td>${formatMetric("usdcny", row)}</td>
      `;
      return tr;
    }),
  );
}

function bindControls() {
  document.querySelectorAll("[data-period]").forEach((button) => {
    button.addEventListener("click", () => {
      state.period = Number(button.dataset.period);
      document.querySelectorAll("[data-period]").forEach((item) => {
        item.setAttribute("aria-pressed", String(item === button));
      });
      renderCharts();
    });
  });

  const resizeObserver = new ResizeObserver(() => {
    state.charts.forEach((chart) => chart.resize());
  });
  state.charts.forEach((chart) => resizeObserver.observe(chart.getDom()));
}

function showError(error) {
  console.error(error);
  const box = $("#errorBox");
  box.textContent = `数据加载失败：${error.message}`;
  box.classList.add("is-visible");
  $("#headline").textContent = "数据暂时不可用。";
}

const DECISION_KEY = "cnstockmarket.decision.inputs";

function loadDecisionInputs() {
  try {
    return { ...{ pos: 700000, inv: 1150000 }, ...JSON.parse(localStorage.getItem(DECISION_KEY) || "{}") };
  } catch {
    return { pos: 700000, inv: 1150000 };
  }
}

function decide(position, investable, latest) {
  const ratio = investable > 0 ? (position / investable) * 100 : 0;
  const pe = Number(latest.sse_pe_percentile_10y);
  const ppi = Number(latest.ppi_yoy);
  const m1 = Number(latest.m1_yoy);
  const us10 = Number(latest.us10y);
  const fed = Number(latest.fed_funds_rate);
  const reasons = [
    `风险仓位 ${ratio.toFixed(1)}%（目标区间 50%–65%，中性 60%）`,
    `上证50 PE分位 ${Number.isNaN(pe) ? "—" : pe + "%"}（30% 以下低估，70% 以上偏贵）`,
  ];
  let action;
  let cls;
  if (ratio >= 70) {
    let pct = pe > 70 ? 15 : 10;
    const externalTight = us10 >= 4.5 || fed >= 4.5;
    if (externalTight) {
      pct = Math.min(20, pct + 5);
      reasons.push(`外部利率仍偏紧（美债10年 ${us10}% / 联邦基金 ${fed}%），减仓档上调`);
    }
    if (pe > 70) reasons.push("PE 分位高于 70%，估值进入偏贵区，触发减仓评估");
    reasons.push("风险仓位高于 70% 上限，进入减仓评估");
    action = `分批卖出持仓的 ${pct}%（约 ${Math.round((position * pct) / 100 / 10000)} 万元）`;
    cls = "act-sell";
  } else if (ratio >= 65) {
    reasons.push("风险仓位高于 65%，偏高区间：原则上暂停新增，等待估值或比例回到安全区");
    action = "暂停新增";
    cls = "act-pause";
  } else if (ratio >= 60) {
    reasons.push("风险仓位处于 60%–65%：接近上限，降低新增速度，不再加码");
    action = "降低定投金额";
    cls = "act-reduce";
  } else {
    reasons.push("风险仓位低于 60%：维持聪明定投纪律");
    if (!Number.isNaN(pe) && pe < 30) {
      reasons.push("PE 分位低于 30%，处于低估区：可按聪明定投规则增加定投额");
      action = "继续聪明定投（低估区，可增加定投额）";
    } else if (!Number.isNaN(pe) && pe > 70) {
      reasons.push("但 PE 分位高于 70%：即使比例不高，也不宜增加定投额");
      action = "继续聪明定投（不增加定投额）";
    } else {
      if (ppi >= 0 || m1 >= 3) reasons.push(`基本面有支撑（PPI ${ppi}% / M1 ${m1}%）`);
      action = "继续聪明定投";
    }
    cls = "act-continue";
  }
  return { action, cls, reasons, ratio };
}

function renderDecision() {
  const box = $("#decisionResult");
  if (!box || !state.data) return;
  const latest = state.data.series.at(-1);
  const posInput = $("#posInput");
  const invInput = $("#invInput");
  const saved = loadDecisionInputs();
  if (posInput && document.activeElement !== posInput) posInput.value = saved.pos;
  if (invInput && document.activeElement !== invInput) invInput.value = saved.inv;
  const position = Number(posInput?.value) || 0;
  const investable = Number(invInput?.value) || 0;
  const { action, cls, reasons, ratio } = decide(position, investable, latest);

  const title = document.createElement("p");
  title.className = `decision-action ${cls}`;
  title.textContent = action;
  const meta = document.createElement("p");
  meta.className = "decision-meta";
  meta.textContent = `当前风险仓位 ${ratio.toFixed(1)}% · 目标区间 50%–65% · 动作每周一数据更新后重算`;
  const ul = document.createElement("ul");
  ul.className = "decision-reasons";
  ul.replaceChildren(...reasons.map((r) => {
    const li = document.createElement("li");
    li.textContent = r;
    return li;
  }));
  box.replaceChildren(title, meta, ul);
}

function bindDecision() {
  for (const id of ["#posInput", "#invInput"]) {
    const el = $(id);
    if (!el) continue;
    el.addEventListener("input", () => {
      localStorage.setItem(DECISION_KEY, JSON.stringify({ pos: Number($("#posInput").value) || 0, inv: Number($("#invInput").value) || 0 }));
      renderDecision();
    });
  }
}

async function init() {
  document.body.classList.add("loading");
  decorateStaticHelp();
  bindHelpControls();
  try {
    if (!window.echarts) throw new Error("ECharts 加载失败，请检查网络");
    const response = await fetch(DATA_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data = await response.json();
    if (!Array.isArray(state.data.series) || state.data.series.length === 0) {
      throw new Error("data.json 中没有可用时间序列");
    }
    renderHeader();
    renderCards();
    renderCharts();
    renderInsights();
    renderDecision();
    bindDecision();
    renderTable();
    bindControls();
  } catch (error) {
    showError(error);
  } finally {
    document.body.classList.remove("loading");
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
