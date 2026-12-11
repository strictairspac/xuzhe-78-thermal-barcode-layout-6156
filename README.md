# 白签制标·条码点阵校样

白签制标的 3 位标签制版员为展架标识输出热转印尺寸样。他们过去直接按毫米缩放，送到低 DPI 打印头后要么细条由半点凑出，要么把两端静区挤出可印区域。制版员录入数据、纸面和设备留边，截版员拿点阵结果核对样张。

## 业务模块

1. 制标首页
2. 标签底稿
3. 点阵校样
4. 送印交接

核心数据包括 标签纸型、窄条点阵、制版尺寸单。

## 浏览器计算

仅校核基本 Code 39 横向点阵。按选定 DPI 把可印宽度向下、最小窄宽和静区向上取整。每字符宽度是六窄加三宽，起止符和可选校验字符计入符号数，邻字符间隔为一个窄元素，两侧静区至少各为十个窄元素。按 2.5 倍就近求等宽整点宽元素。

预置方案和演示资料由 `src/domain/` 提供。记录、演算快照和交接凭证存入当前站点的浏览器存储。每次演算保存输入名称、参数和结果，已有签发记录可随结果导出 JSON。首次打开时装载样例，刷新时保留浏览器状态。

### 送印签注的并发与幂等

复核签注不与工作区主状态放在同一个存储键里，而是按「校样 + 复核员」各占一个独立键
（`<slug>:endorsement:<runId>:<reviewerId>`）：

- 单条 `setItem` 是原子写，不经过「读全量→改→覆盖写全量」。两名复核员在同一台机器的两个
  窗口同时给同一份校样签注，写入的是两个不同的键，互不覆盖，重开页面能同时读到两条原签注。
- 键中带复核员身份，同一人用同一句签注重试会命中同一键，内容未变即判为重复，名下不重复记账；
  改主意则只覆盖本人那一条，另一人的签注保留在原单上。
- 当前窗口的复核员身份放在 `sessionStorage`，两个窗口各自独立、关窗即清。
- 其他窗口写入时通过 `storage` 事件实时刷新本窗口，无需手动重载。
- 今晚准印张数由全部签注汇总：全票「试印一张」才放行 1 张；只要有一人「等实扫」即准印 0 张，
  把纸留到明早凭实物扫读整批开印，避免试印张扫不出而报废。
- 旧版整单 `handoffs`（一单仅一条、会互相覆盖）在首次加载时一次性迁移为独立签注键并清空旧字段。

## 测试

```sh
npm run test:unit   # 签注存储、幂等、准印张数与 120 份校样规模下的读取耗时
npm run test:e2e    # 需先 npm run preview 并以 --remote-debugging-port=9222 启动 Chromium 的双窗口端到端用例
```

## 使用方式

```sh
docker compose up -d --build --wait
```

访问 http://localhost:18862。可在命令前添加 `FRONTEND_PORT=其他端口`。容器运行生产版静态页面，NGINX 对前端路由做回落。结束使用后执行 `docker compose down`。

本地开发使用 Node.js 22.23.4。执行 `npm ci` 和 `npm run dev`，生产构建执行 `npm run build`。

| 演示身份 | 录入记录 | 运行演算 | 签发 | 导出签发凭证 |
|---|---|---|---|---|
| 录入员 | 是 | 是 | 否 | 是 |
| 复核员 | 否 | 是 | 是 | 是 |
| 访客 | 否 | 否 | 否 | 否 |

这些身份用于离线演示流程和页面权限。同一浏览器站点上的人可通过页面切换身份，生产部署需要另行引入身份验证才能强制实施访问控制。

## 业务演练

1. 10:05 输入墙面索引的 A12-03 样码和 65 mm 纸宽。
2. 逐款核对静区至少各留 3 mm。
3. 先跑 300 DPI，确认窄条和两端静区都落在整点。
4. 切换 203 DPI 工位，检查可印宽和实际条码宽。
5. 将设备留边各加 7 mm，复核较窄的标签纸型。
6. 把各款点宽、静区与缺口交给截版员。

## 技术栈

Vue 3.5.47, Vue Router 5.6.1, Pinia 4.1.0, Element Plus 2.14.9, Vite 8.4.1, TypeScript 6.0.3, Node.js 22.23.4, Web Storage, NGINX, Docker Compose

## 目录结构

```text
src/                         浏览器端应用
  main.ts                    挂载 Vue、Pinia、路由和 Element Plus 组件
  Shell.vue                  全局导航与演示身份切换
  router.ts                  四个业务页面的路由与默认跳转
  store.ts                   Pinia 工作区状态与更新订阅
  library.ts                 Element Plus 按钮与状态标签封装
  library-components.d.ts    全局组件的模板类型声明
  domain/                    本项目的业务数据和计算
    records.ts               「标签底稿」的录入字段与初始样例
    controls.ts              「点阵校样」的参数与对比方案
    analysis.ts              按打印 DPI 和完整点宽验证模块尺寸、留白及标签可打印宽度
  pages/                     路由页面
    Overview.vue             「制标首页」的示例图与当前进度
    Records.vue              「标签底稿」的维护、检索和分组筛选
    Workbench.vue            「点阵校样」的参数调整、选样与复核结果
    Handoff.vue              「送印交接」的历史、签发与凭证下载
  components/                跨页面的界面组件
    FieldInput.vue           按字段类型显示数值、文本或选项输入
    MetricsStrip.vue         显示关键指标及读数口径
    PlotPanel.vue            把计算结果绘制成条形图或几何图
    RecordEditor.vue         编辑记录与确认删除
    RecordTable.vue          显示业务明细并进入编辑
    ResultPanel.vue          组织计算结论、指标、图表与逐项发现
    ScenarioPicker.vue       切换业务预设
    SectionHead.vue          统一页面标题与操作区
  core/                      共享数据模型与本地工作流
    types.ts                 录入记录、计算结果、快照和身份类型
    workspace.ts             项目信息、路由路径、角色权限与数字显示
    state.ts                 协调记录更新、演算与交接签发
    endorsements.ts          复核签注的独立键原子写、幂等去重、准印张数汇总与旧数据迁移
    storage.ts               站点隔离存储、窗口复核员会话、样例装载与读写保护
    validation.ts            字段范围、选项和输入转换规则
    records.ts               记录查找、分组与选样
    exports.ts               创建和下载交接 JSON
  styles/                    界面样式
    base.css                 配色、字体、表单元素与通用样式
    layout.css               导航、页面栅格和响应式布局
    results.css              指标、分析图和复核结果的样式
brief.json                   场景信息、页面标题、主题色与演示流程
index.html                   Vite 应用入口文档
package.json                 运行脚本与锁定的直接依赖
package-lock.json            npm ci 使用的完整依赖锁
vite.config.ts               Vue 插件及生产构建配置
tsconfig.json                TypeScript 和 Vue 模板类型检查配置
Dockerfile                   Node.js 构建与 NGINX 静态发布
compose.yaml                 前端服务、监听端口与健康检查
nginx.conf                   静态资源缓存、健康检查和前端路由回落
.env.example                 前端端口 FRONTEND_PORT 的配置样例
.dockerignore                排除依赖、日志和本地构建目录
.gitignore                   排除本地开发产物与环境文件
```
