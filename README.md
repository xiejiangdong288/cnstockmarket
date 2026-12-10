# cnstockmarket

用来看 A 股大盘趋势的精简月度信号面板：把美联储利率、汇率、估值与国内基本面信号放在同一个响应式页面里。

> 当前是 **PRD + Demo** 阶段。Demo 数据用于确认信息架构与交互，不作为真实行情或投资建议。

## 线上地址

GitHub Pages 启用后访问：

<https://xiejiangdong288.github.io/cnstockmarket/>

## 快速开始

```bash
npm install
npm run dev
```

浏览器打开 <http://localhost:7100/>。

## 更新数据

手动更新 FRED 利率字段并写入 `data/data.json`：

```bash
npm run update:data
```

当前脚本真实更新：

- `fed_funds_rate`：FRED `DFF` 月度均值
- `us10y`：FRED `DGS10` 月度均值

其余 A 股与宏观字段在 demo 阶段保留为占位值，接入真实源前页面会持续显示“演示数据”。

## 自动更新与自动 push

`.github/workflows/monthly-data-update.yml` 默认在北京时间每月 10 日 09:00 运行：

1. 拉取最新 FRED 数据；
2. 更新当月快照；
3. 如有变化自动 commit；
4. 自动 push 到 `main`。

也可以在 GitHub 仓库的 **Actions → Monthly data update → Run workflow** 手动触发。定时任务运行在 GitHub，不依赖你的电脑保持开机。

## 发布

仓库 push 后由 GitHub Pages 发布。首次需要在仓库设置中启用：

**Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**

保存后，后续每次 push 都会自动重新部署。

## 项目结构

```text
index.html                 # 单页面板
src/main.js                # 数据读取、指标卡与 ECharts 图表
data/data.json             # 月度时间序列（文件即数据库）
scripts/update_data.py     # 数据更新脚本
docs/PRD.md                # 产品需求文档
.github/workflows/         # 月度自动更新与自动 push
```

## Git 远程

本机已通过 SSH 连接：

```bash
git remote add origin git@github.com:xiejiangdong288/cnstockmarket.git
git push -u origin main
```

如果远程已有初始提交，先 `git pull origin main --allow-unrelated-histories --no-rebase` 合并，再正常 push。

## 免责声明

本项目只提供公开数据整理与规则提示，不构成投资建议。市场有风险，投资需谨慎。
