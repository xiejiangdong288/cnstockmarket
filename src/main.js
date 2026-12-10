const DATA_URL = new URL("../data/data.json", import.meta.url).href;

const CARD_KEYS = [
  "hs300_close",
  "hs300_pe_percentile_10y",
  "dividend_yield",
  "turnover_avg_100m",
  "ppi_yoy",
  "m1_yoy",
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

const $ = (selector) => document.querySelector(selector);

function formatNumber(value, decimals = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number(value));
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
    hs300_pe_percentile_10y: [
      [30, "低位区间", "status-good"],
      [70, "中性区间", "status-watch"],
      [Infinity, "高位区间", "status-risk"],
    ],
    dividend_yield: [
      [2.7, "有安全边际", "status-good"],
      [2.4, "中性", "status-watch"],
      [Infinity, "偏低", "status-risk"],
    ],
    turnover_avg_100m: [
      [180, "活跃", "status-good"],
      [120, "温和", "status-watch"],
      [Infinity, "清淡", "status-risk"],
    ],
    ppi_yoy: [
      [0, "改善", "status-good"],
      [-1, "磨底", "status-watch"],
      [Infinity, "承压", "status-risk"],
    ],
    m1_yoy: [
      [3, "修复", "status-good"],
      [0, "中性", "status-watch"],
      [Infinity, "偏弱", "status-risk"],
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
  $("#updatedAt").textContent = latest?.date ?? "暂无数据";
  $("#snapshotSource").textContent = `更新：${new Date(data.generated_at).toLocaleString("zh-CN", { hour12: false })}`;
  $("#qualityBadge").textContent = data.demo ? "演示数据" : "真实数据";
  $("#qualityNotice").hidden = !data.demo;
  $("#qualityNotice").textContent = data.data_quality ?? "演示数据";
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
  const latest = state.data.series.at(-1);
  const fragment = document.createDocumentFragment();

  for (const key of CARD_KEYS) {
    const meta = metricMeta(key);
    const value = latest?.[key];
    const [statusText, statusClass] = statusFor(key, Number(value));
    const article = document.createElement("article");
    article.className = `metric ${statusClass}`;
    article.innerHTML = `
      <div class="label">${meta.label}</div>
      <div class="value">${formatMetric(key, latest)}</div>
      <div class="source">${statusText} · ${meta.source}</div>
    `;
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
    xAxis: { type: "category", data: rows.map((row) => row.date), axisLabel: chartTextStyle(), axisLine: { lineStyle: { color: COLORS.line } } },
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
    xAxis: { type: "category", data: rows.map((row) => row.date), axisLabel: chartTextStyle(), axisLine: { lineStyle: { color: COLORS.line } } },
    yAxis: { type: "value", min: 0, max: 100, axisLabel: chartTextStyle(), splitLine: { lineStyle: { color: COLORS.line } } },
    series: [
      { name: "PE十年分位", type: "line", smooth: true, showSymbol: false, data: rows.map((row) => row.hs300_pe_percentile_10y), markLine: { silent: true, symbol: "none", lineStyle: { type: "dashed", color: COLORS.muted }, data: [{ yAxis: 30 }, { yAxis: 70 }] } },
      { name: "PB十年分位", type: "line", smooth: true, showSymbol: false, data: rows.map((row) => row.hs300_pb_percentile_10y) },
    ],
  });
}

function renderMomentumChart() {
  const rows = seriesSlice();
  makeChart("#momentumChart", {
    color: [COLORS.amber, COLORS.green],
    tooltip: { ...baseTooltip(), valueFormatter: (value) => `${formatNumber(value, 1)}%` },
    legend: { top: 0, textStyle: chartTextStyle() },
    grid: baseGrid(),
    xAxis: { type: "category", data: rows.map((row) => row.date), axisLabel: chartTextStyle(), axisLine: { lineStyle: { color: COLORS.line } } },
    yAxis: { type: "value", scale: true, axisLabel: chartTextStyle(), splitLine: { lineStyle: { color: COLORS.line } } },
    series: [
      { name: "PPI同比", type: "bar", barWidth: "42%", data: rows.map((row) => row.ppi_yoy) },
      { name: "M1同比", type: "line", smooth: true, showSymbol: false, data: rows.map((row) => row.m1_yoy) },
    ],
  });
}

function renderCharts() {
  state.charts.forEach((chart) => chart.dispose());
  state.charts = [];
  renderRatesChart();
  renderValuationChart();
  renderMomentumChart();
}

function renderTable() {
  const rows = state.data.series.slice(-12).reverse();
  $("#historyBody").replaceChildren(
    ...rows.map((row) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${row.date}</td>
        <td>${formatMetric("hs300_close", row)}</td>
        <td>${formatMetric("hs300_pe_percentile_10y", row)}</td>
        <td>${formatMetric("turnover_avg_100m", row)}</td>
        <td>${formatMetric("ppi_yoy", row)}</td>
        <td>${formatMetric("m1_yoy", row)}</td>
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

async function init() {
  document.body.classList.add("loading");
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
