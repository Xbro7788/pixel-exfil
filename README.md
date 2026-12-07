# 像素撤离

等距视角的像素风「搜打撤」单机游戏（PvE）。进图搜刮、打敌人，把值钱的东西带出来；阵亡或超时只保住保险箱，其余全丢。

手机和电脑浏览器都能玩。零依赖、无构建步骤：纯 HTML + Canvas 2D + 原生 JS，像素美术和音效全部由代码生成，没有图片和音频文件。

![战局画面](screenshots/desktop-raid.png)

## 怎么玩

- **电脑**：双击 `打开游戏.bat`（或直接双击 `index.html`）。
- **手机**：运行 `手机试玩.bat`，手机连同一个 Wi-Fi，浏览器打开它打印的局域网地址。横屏游玩。

### 操作

| | 电脑 | 手机 |
|---|---|---|
| 移动 | WASD | 左半屏拖动 |
| 冲刺 | Shift | 左摇杆推到最外圈 |
| 瞄准 / 开火 | 鼠标瞄准，左键开火 | 右半屏拖动瞄准并开火，轻点自动瞄准最近的敌人 |
| 换弹 | R | 「换弹」按钮 |
| 切枪 | Q | 「切枪」按钮 |
| 搜索 | E | 「搜索」按钮 |
| 背包 | Tab | 「背包」按钮 |
| 绷带 / 急救包 | 4 / 5 | 底部快捷按钮 |
| 暂停 | Esc | 右上角 II |

### 规则

- 在倒计时结束前走到绿色撤离点，站满 5 秒才算撤离成功。
- 阵亡、超时或放弃战局：只保住保险箱里的东西，其余全丢。
- 负重超过 18 kg 会变慢，超过 34 kg 无法冲刺。
- 存档在浏览器的 localStorage 里。

## 目录

```
index.html            页面骨架
css/style.css         界面样式
js/core.js            工具函数、事件、存档
js/data.js            物品、武器、敌人、数值
js/inv.js             背包网格
js/iso.js             等距投影、视线、寻路
js/mapgen.js          地图生成
js/art.js             程序化像素美术
js/raid.js            战局逻辑：移动、射击、敌人 AI、搜刮、撤离、结算
js/render.js          世界渲染
js/audio.js           程序化音效
js/input.js           键鼠与触屏输入
js/ui.js              HUD、仓库、背包、结算
js/main.js            启动与主循环
serve.js              零依赖静态服务器（手机试玩用）
tools/                开发工具：逻辑自检、浏览器自动化测试、出图
screenshots/          截图
```

## 开发

需要 Node.js。

```
node tools/selftest.js                 # 逻辑自检（无头运行全部规则）
node serve.js                          # 本地服务器，默认 8766 端口
node tools/phone.js 844 390 full 101   # 无头浏览器 + 真实触摸跑完整流程
node tools/phone.js 1280 720 desk 101  # 桌面键鼠全流程
```

难度旋钮集中在 `js/data.js`：`G.P.enemyDmg`（敌人打玩家的伤害系数）、`G.enemies`（敌人属性）、地图的 `scavs` / `guards`（敌人数量）。

## 后续计划

商人、藏身处、技能、任务，更多地图和敌人。
