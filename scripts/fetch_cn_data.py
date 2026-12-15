"""拉取 A 股真实数据（周度聚合），写入 data/data.json。

数据源（均免费、无需 token）：
- 上证指数日线：新浪财经（ak.index_zh_daily_sina）
- 沪深两市成交额：东方财富（ak.index_zh_hist_em，上证+深证成交金额求和）
- 上证50 PE(TTM)：乐咕乐股（ak.stock_index_pe_lg），分位用可得历史做扩展窗口
- PPI 同比：东方财富宏观（ak.macro_china_ppi）
- M1 同比：新浪货币供应（ak.macro_china_money_supply_sina）
- 中债10年：中国货币网（ak.bond_zh_close_yield_cm）
- USDCNY：央行中间价（ak.fx_boc_rate_sina）

某个源失败时保留旧值并在报告中标注，不中断整体更新。
"""
import datetime as dt
import json
import sys
from pathlib import Path

import akshare as ak

ROOT = Path(__file__).resolve().parents[1]
DATA_PATH = ROOT / "data" / "data.json"
MIN_PCT_OBS = 60  # 计算 PE 分位的最少历史观测数（扩展窗口）

report = {"updated": [], "failed": []}


def log(group, ok, note=""):
    (report["updated"] if ok else report["failed"]).append(f"{group}{':' + note if note else ''}")


def week_id(d):
    iso = d.isocalendar()
    return f"{iso[0]}-W{iso[1]:02d}"


def load():
    return json.loads(DATA_PATH.read_text(encoding="utf-8"))


def save(data):
    data["series"].sort(key=lambda r: r["date"])
    DATA_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def upsert(data, week, fields):
    rec = next((r for r in data["series"] if r["date"] == week), None)
    if rec is None:
        rec = {"date": week}
        data["series"].append(rec)
    changed = False
    for key, value in fields.items():
        if value is None or value != value:  # 跳过 None 与 NaN
            continue
        if isinstance(value, float):
            value = round(value, 4)
        if rec.get(key) != value:
            rec[key] = value
            changed = True
    return changed


def weekly_last(rows, start):
    """rows: [(date, value)] -> {week: value of last trading day in week}"""
    out = {}
    for d, v in rows:
        if d < start or v is None:
            continue
        out[week_id(d)] = v
    return out


_SSE_DAILY_CACHE = None


def sse_daily():
    """新浪上证指数日线，带进程内缓存（close 取数和交易日统计共用）"""
    global _SSE_DAILY_CACHE
    if _SSE_DAILY_CACHE is None:
        df = ak.index_zh_daily_sina(symbol="sh000001")
        _SSE_DAILY_CACHE = [
            (r["date"], float(r["close"]) if r.get("close") is not None else None)
            for r in df.to_dict("records")
        ]
    return _SSE_DAILY_CACHE


def fetch_sse_close(data, start):
    rows = [(d, c) for d, c in sse_daily() if c is not None]
    changed = False
    for week, close in weekly_last(rows, start).items():
        changed |= upsert(data, week, {"sse_close": close})
    log("sse_close", True, f"{len(rows)} 交易日")


def fetch_turnover(data):
    """两市日均成交额：东财全国股票交易统计表（月度）÷ 新浪日线统计的实际交易日数。"""
    import re

    import requests

    r = requests.get(
        "https://datacenter-web.eastmoney.com/api/data/v1/get",
        params={
            "reportName": "RPT_ECONOMY_STOCK_STATISTICS",
            "columns": "ALL", "pageSize": 40,
            "sortColumns": "REPORT_DATE", "sortTypes": -1,
        },
        headers={"User-Agent": "Mozilla/5.0"}, timeout=30,
    )
    months = {}
    for row in r.json().get("result", {}).get("data") or []:
        t = str(row.get("TIME", ""))
        mm = re.search(r"年(\d{1,2})月", t)
        sh, sz = row.get("DEAL_AMOUNT_SH"), row.get("DEAL_AMOUNT_SZ")
        if not mm or sh is None or sz is None:
            continue
        months[(int(t[:4]), int(mm.group(1)))] = float(sh) + float(sz)  # 亿元（沪+深月度总成交）
    tdays = {}
    for d, _ in sse_daily():
        tdays[(d.year, d.month)] = tdays.get((d.year, d.month), 0) + 1
    changed = False
    for rec in data["series"]:
        try:
            iso = dt.datetime.strptime(rec["date"] + "-1", "%G-W%V-%u").isocalendar()
            week_end = dt.date.fromisocalendar(iso[0], iso[1], 7)
        except ValueError:
            continue
        total = months.get((week_end.year, week_end.month))
        if not total:
            continue
        days = tdays.get((week_end.year, week_end.month), 21)
        changed |= upsert(data, rec["date"], {"turnover_avg_daily_100m": round(total / days)})
    log("turnover", True, f"{len(months)} 个月度样本")


def fetch_sz50_pe(data, start):
    df = ak.stock_index_pe_lg(symbol="上证50")
    recs = [(r["日期"], float(r["滚动市盈率"])) for r in df.to_dict("records") if r.get("滚动市盈率")]
    recs.sort()
    dates = [r[0] for r in recs]
    pes = [r[1] for r in recs]
    week_pe = weekly_last([(d, p) for d, p in recs], start)
    changed = False
    for week, pe in week_pe.items():
        idx = max(i for i, d in enumerate(dates) if week_id(d) == week and dates[i] <= max(dates))
        history = pes[: idx + 1]
        pct = None
        if len(history) >= MIN_PCT_OBS:
            pct = round(100.0 * sum(1 for h in history if h <= pe) / len(history), 1)
        changed |= upsert(data, week, {"sz50_pe_ttm": pe, "sse_pe_percentile_10y": pct})
    log("sz50_pe", True, f"窗口 {dates[0] if dates else '?'} 起 {len(recs)} 条")


def fetch_ppi(data):
    df = ak.macro_china_ppi()
    months = []
    for r in df.to_dict("records"):
        yoy = r.get("当月同比增长")
        if yoy is None:
            continue
        m = str(r.get("月份", ""))
        try:
            y, mo = int(m[:4]), int(m.replace("月份", "")[5:].replace("月", "")[:2])
            months.append((dt.date(y, mo, 1), float(yoy)))
        except (ValueError, IndexError):
            continue
    months.sort()
    apply_monthly(data, months, "ppi_yoy", "ppi")


def fetch_m1(data):
    df = ak.macro_china_money_supply_sina()
    months = []
    for r in df.to_dict("records"):
        yoy = r.get("货币(狭义货币M1)同比增长")
        if yoy is None:
            continue
        try:
            y, mo = str(r.get("统计时间", "")).split(".")[:2]
            months.append((dt.date(int(y), int(mo), 1), float(yoy)))
        except (ValueError, AttributeError):
            continue
    months.sort()
    apply_monthly(data, months, "m1_yoy", "m1")


def apply_monthly(data, months, key, group):
    changed = False
    for rec in data["series"]:
        try:
            iso = dt.datetime.strptime(rec["date"] + "-1", "%G-W%V-%u").isocalendar()
            week_end = dt.date.fromisocalendar(iso[0], iso[1], 7)
        except ValueError:
            continue
        prior = [m for m in months if m[0] <= week_end.replace(day=1)]
        if not prior:
            continue
        changed |= upsert(data, rec["date"], {key: prior[-1][1]})
    log(group, True)


def fetch_cn10y(data, start):
    # 优先东财中美国债长历史；失败时退回中国货币网近3个月曲线
    rows = []
    try:
        df = ak.bond_zh_us_yield_em(start_date=start.isoformat().replace("-", ""), end_date=dt.date.today().isoformat().replace("-", ""))
        for r in df.to_dict("records"):
            v = r.get("中国国债收益率10年")
            d = r.get("日期")
            if v is None or d is None:
                continue
            rows.append((d.date() if hasattr(d, "date") else dt.datetime.strptime(str(d)[:10], "%Y-%m-%d").date(), float(v)))
    except Exception:
        rows = []
    if not rows:
        df = ak.bond_zh_close_yield_cm(symbol="国债", period="1", start_date=(dt.date.today() - dt.timedelta(days=90)).isoformat().replace("-", ""), end_date=dt.date.today().isoformat().replace("-", ""))
        for r in df.to_dict("records"):
            if r.get("期限") == 10.0 and r.get("到期收益率") is not None:
                d = r["日期"]
                rows.append((d.date() if hasattr(d, "date") else dt.datetime.strptime(str(d)[:10], "%Y-%m-%d").date(), float(r["到期收益率"])))
    changed = False
    for week, val in weekly_last(rows, start).items():
        changed |= upsert(data, week, {"cn10y": val})
    log("cn10y", True, f"{len(rows)} 条")


def fetch_a_profit(data):
    """全部A股归母净利润合计同比（东财业绩报表聚合，季度，滞后45天发布）"""
    import time
    import urllib.request

    import requests

    today = dt.date.today()
    qs = []
    y, q = today.year, (today.month - 1) // 3 + 1
    for _ in range(8):
        qs.append((y, q))
        q -= 1
        if q == 0:
            q, y = 4, y - 1
    qend_day = {3: 31, 6: 30, 9: 30, 12: 31}
    sums = {}
    headers = {"User-Agent": "Mozilla/5.0", "Referer": "https://data.eastmoney.com/"}
    for (qy, qq) in qs:
        rd = dt.date(qy, qq * 3, qend_day[qq * 3]).isoformat()
        page, total, s = 1, 1, 0.0
        while page <= total:
            r = requests.get(
                "https://datacenter-web.eastmoney.com/api/data/v1/get",
                params={
                    "reportName": "RPT_LICO_FN_CPD",
                    "columns": "SECURITY_CODE,PARENT_NETPROFIT,REPORTDATE",
                    "filter": f"(REPORTDATE='{rd}')",
                    "pageNumber": page, "pageSize": 500,
                    "sortColumns": "UPDATE_DATE", "sortTypes": -1,
                    "source": "WEB", "client": "WEB",
                },
                headers=headers, timeout=30,
            )
            res = r.json().get("result") or {}
            total = res.get("pages") or 0
            for row in res.get("data") or []:
                v = row.get("PARENT_NETPROFIT")
                if v is not None:
                    s += float(v)
            page += 1
            time.sleep(0.25)
        sums[(qy, qq)] = s
    yoy = {}
    for (qy, qq), s in sums.items():
        prev = sums.get((qy - 1, qq))
        if prev:
            yoy[(qy, qq)] = round((s / prev - 1) * 100, 1)
    changed = False
    for rec in data["series"]:
        try:
            iso = dt.datetime.strptime(rec["date"] + "-1", "%G-W%V-%u").isocalendar()
            week_end = dt.date.fromisocalendar(iso[0], iso[1], 7)
        except ValueError:
            continue
        best = None
        for (qy, qq), v in yoy.items():
            qend = dt.date(qy, qq * 3, qend_day[qq * 3])
            if qend + dt.timedelta(days=45) <= week_end and (best is None or qend > best[0]):
                best = (qend, v)
        if best:
            changed |= upsert(data, rec["date"], {"industrial_profit_yoy": best[1]})
    log("a_profit", True, f"{len(yoy)} 个季度同比")


def fetch_fred_history(data, start):
    """补齐联邦基金利率与美债10年的周度历史（fredgraph CSV 无需 key）"""
    import io
    import urllib.request

    import pandas as pd

    weekly = {}
    for series_id, key in (("DFF", "fed_funds_rate"), ("DGS10", "us10y")):
        url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}"
        df = pd.read_csv(io.StringIO(urllib.request.urlopen(url, timeout=30).read().decode()))
        col = df.columns[1]
        df[col] = pd.to_numeric(df[col], errors="coerce")
        df["d"] = pd.to_datetime(df.iloc[:, 0])
        df = df.dropna(subset=[col])
        df["week"] = df["d"].map(lambda x: week_id(x.date()))
        means = df.groupby("week")[col].mean()
        for w, m in means.items():
            weekly.setdefault(w, {})[key] = round(float(m), 4)
    changed = False
    for w, fields in weekly.items():
        if w >= week_id(start):
            changed |= upsert(data, w, fields)
    log("fred_hist", True)


def fetch_usdcny(data, start):
    end = dt.date.today()
    df = ak.fx_boc_rate_sina(symbol="美元", start_date=start.isoformat().replace("-", ""), end_date=end.isoformat().replace("-", ""))
    rows = []
    for r in df.to_dict("records"):
        mid = r.get("央行中间价")
        if mid is None:
            continue
        d = r["日期"]
        rows.append((d.date() if hasattr(d, "date") else dt.datetime.strptime(str(d)[:10], "%Y-%m-%d").date(), float(mid) / 100.0))
    changed = False
    for week, val in weekly_last(rows, start).items():
        changed |= upsert(data, week, {"usdcny": val})
    log("usdcny", True, f"{len(rows)} 条")


def trim(data, start):
    data["series"] = [r for r in data["series"] if r["date"] >= week_id(start)]


def main():
    data = load()
    # 保留最近约一年的窗口：更早的周无法获得真实估值分位
    today = dt.date.today()
    start = today - dt.timedelta(weeks=52)
    trim(data, start)

    tasks = [
        ("上证指数收盘", fetch_sse_close, (data, start)),
        ("两市成交额", fetch_turnover, (data,)),
        ("上证50估值", fetch_sz50_pe, (data, start)),
        ("PPI", fetch_ppi, (data,)),
        ("M1", fetch_m1, (data,)),
        ("中债10年", fetch_cn10y, (data, start - dt.timedelta(days=10))),
        ("USDCNY", fetch_usdcny, (data, start - dt.timedelta(days=10))),
        ("A股净利润", fetch_a_profit, (data,)),
        ("FRED历史", fetch_fred_history, (data, start)),
    ]
    for name, fn, args in tasks:
        try:
            fn(*args)
        except Exception as exc:  # noqa: BLE001 - 单源失败不应中断整体更新
            log(name, False, str(exc)[:120])

    # 丢弃覆盖不全的周（缺核心字段的记录，无论位于何处）
    core = ("sse_close", "sz50_pe_ttm", "ppi_yoy", "m1_yoy")
    data["series"] = [r for r in data["series"] if all(r.get(k) is not None for k in core)]
    # 前向填充：利率/汇率/成交额等短期缺口用上期值（周度口径下可接受）
    fill_keys = ("fed_funds_rate", "us10y", "cn10y", "usdcny", "turnover_avg_daily_100m", "industrial_profit_yoy")
    prev = {}
    for rec in sorted(data["series"], key=lambda r: r["date"]):
        for k in fill_keys:
            if rec.get(k) is None and prev.get(k) is not None:
                rec[k] = prev[k]
            if rec.get(k) is not None:
                prev[k] = rec[k]
    # 成交额若仍是演示占位值（东财限流等情况），置空避免误导
    if "两市成交额" in [f.split(":")[0] for f in report["failed"]]:
        for rec in data["series"]:
            rec["turnover_avg_daily_100m"] = None
    save(data)

    data = load()
    real_keys = ["sse_close", "sse_pe_percentile_10y", "sz50_pe_ttm", "turnover_avg_daily_100m", "ppi_yoy", "m1_yoy", "industrial_profit_yoy", "cn10y", "usdcny", "fed_funds_rate", "us10y"]
    missing = [k for k in real_keys if k not in data["series"][-1] or data["series"][-1][k] is None]
    data["demo"] = bool(missing)
    data["generated_at"] = dt.datetime.now().astimezone().isoformat(timespec="seconds")
    data["cadence"] = "weekly"
    data["data_quality"] = (
        "全部为真实公开数据：FRED（美国利率）、新浪财经（上证指数/货币供应）、"
        "东方财富（成交额/PPI）、乐咕乐股（上证50 PE）、中国货币网（国债收益率）、央行中间价（汇率）。"
        "PE分位基于乐咕可得历史（约近一年）的扩展窗口计算，样本较短。"
        if not missing
        else f"部分字段仍缺数据：{', '.join(missing)}"
    )
    save(data)
    print(json.dumps({"failed": report["failed"], "records": len(data["series"]), "demo": data["demo"], "missing": missing}, ensure_ascii=False))
    sys.exit(0 if not report["failed"] else 2)


if __name__ == "__main__":
    main()
