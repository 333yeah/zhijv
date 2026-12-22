# 智居 · AI 家具布局工作台

用中文描述需求，DeepSeek 读取三居室的结构化布局并调用工具调整家具。可以点选一件家具，用“它”提出要求，也可以直接描述希望达到的效果。支持撤销、重置和导出 OpenCalque 图纸。

![智居工作台](docs/workspace.png)

## 本地启动

使用 Node.js 24.5 或更高版本、npm 和支持现代 Web API 的浏览器。建议使用 Node.js 24 LTS。

```sh
npm ci
cp .env.example .env
# 在 .env 中填写自己的 DEEPSEEK_API_KEY
npm run build
npm start
```

打开 http://localhost:3000 。修改页面后重新构建，修改服务端或环境变量后重启。运行 `npm test` 做离线回归测试，无须模型密钥。

| 环境变量 | 用途 |
| --- | --- |
| DEEPSEEK_API_KEY | 仅由后端读取。未配置时仍可查看和导出样板房 |
| DEEPSEEK_MODEL | 默认 deepseek-flash，需支持工具调用和非思考模式 |
| PORT | 默认 3000 |
| HOST | 示例文件绑定 127.0.0.1。容器预览可设为 0.0.0.0 |
| HTTPS_PROXY | 可选。受限网络下为 Node 配置 HTTPS 出站代理 |

真实对话会向 DeepSeek 发送输入、近期对话和简化布局，产生 API 费用。服务用于个人演示，有频率限制，未内置账户鉴权。对外开放前请添加身份验证和费用限额。勿将 .env 放到静态资源目录或提交到仓库。

## 演示顺序

1. 选中客厅转角沙发，输入“把它向右移动50厘米，再将餐桌旋转90度，在沙发前放一个茶几”。
2. 展开工具调用，核对参数和高亮家具。接着说“把茶几向右挪20厘米”，再说“移除这张茶几”。
3. 点击撤销，下载 .opencalque 文件，用 OpenCalque 打开继续编辑。
4. 重置后试试“客厅有点挤，帮我重新摆放沙发和餐桌，尽量让中间空一点，不增删家具”。

## 实现

- Vue 3、Vite 和 SVG 构建工作台。App.vue 处理对话流、状态与下载，Plan.vue 处理选择、缩放和平移。
- symbols.js 从样板房和家具目录调用 OpenCalque CLI 生成矢量图层。drawing.js 在导出时把会话中的变化转换为原生 add_node、update_node、remove_node 操作并调用 CLI apply。
- server.js 在内存中隔离会话，闲置约 4 小时清理。页面刷新可恢复同一标签页的状态，服务重启后丢失。需要保留的布局请导出。
- agent.js 通过 DeepSeek Chat Completions 驱动 get_layout 和 edit_layout。模型决定目标、动作和参数。每轮最多请求模型 5 次，工具执行过程通过 NDJSON 发送到前端。
- layout.js 把原始图元锚点转换为中心坐标，单位为毫米，右、下为正，顺时针为正角度。支持相对定位，例如按移动后的沙发计算前方留出 300 mm 的茶几中心。批量操作在副本上校验，失败时向模型返回原因，成功时整批提交为一次可撤销的修改。

## 范围和来源

当前仅支持内置 108 m² 样板房及预设家具目录。移动、旋转、新增和删除限于活动家具，墙、门窗、卫浴和固定橱柜不可编辑。茶几导出为具名矩形。房间边界、门口预留区按样板房配置，校验使用保守的轴对齐包围盒，仅检查本次改动。不能据此判断实际通行安全。未实现任意图纸导入、路径模拟和人流热力图。

样板文件 house.opencalque 来自 [OpenCalque](https://github.com/laurent512/opencalque/blob/7254a6fbdcd6054a68e2e011008f31421cf8cacb/examples/house.opencalque)，保留 [MIT 许可](LICENSE-OpenCalque)。图形生成和导出使用官方 npm 包 opencalque 2.27.1。上游已有通用 AI 绘图助手。这里独立实现了中文交互界面、家具专用工具、相对摆放和批量校验流程。
