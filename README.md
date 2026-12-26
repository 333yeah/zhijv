<p align="center">
  <img src="docs/readme/hero-95e9a6b4.png" width="100%" alt="智居 · AI 家具布局与生活模拟助手，三居室样板房的 3D 鸟瞰图">
</p>

<p align="center">
  <strong>家具搬动前，先在户型图里过一天。</strong><br>
  用中文告诉智居你想怎么摆，在 2D 和 3D 里预览，再沿着家人的日常路线检查哪里会堵。
</p>

<p align="center">
  <a href="#快速开始">快速开始</a>　·　<a href="#试摆一张餐桌">试摆一张餐桌</a>　·　<a href="docs/guide.md">使用指南</a>　·　<a href="docs/guide.md#登录与部署">部署说明</a>
</p>

## 试摆一张餐桌

> 把餐桌往上挪 25 厘米，去厨房的路会好走些吗？

在三居室样板房里，餐桌与橱柜的净距从 **54.5 cm** 增至 **79.5 cm**。用「日常起居」的 8 条路线复测，原先过不去的两条路线在 65 cm 档都能走通了。

| [移动前](docs/readme/before-26f32dac.png) | [餐桌上移 25 cm 后](docs/readme/after-08c0d612.png) |
| :---: | :---: |
| ![原布局的通行压力图](docs/readme/before-26f32dac.png) | ![调整后的通行压力图](docs/readme/after-08c0d612.png) |
| 65 cm 档 · **6 / 8** 条可达 | 65 cm 档 · **8 / 8** 条可达 |

如果要求净距至少 80 cm，这次试摆还差 **5 mm**。智居会标出未满足的条件，保留原图。把通行测试也调到 80 cm，调整前后仍然都只有 4 条路线可达。

[查看复测方法](docs/round-2.md) · [下载原始布局](docs/before.zhijv.json) · [下载优化示例](docs/recommended.zhijv.json)

## 快速开始

准备 **Node.js 24.5+** 和 npm。在终端运行以下命令。

```bash
git clone https://github.com/333yeah/zhijv.git
cd zhijv
npm ci
cp .env.example .env
```

在 `.env` 中设置登录名 `AUTH_USER` 和至少 12 位的密码 `AUTH_PASSWORD`，然后启动服务。

```bash
npm run build
npm start
```

打开 [localhost:3000](http://localhost:3000) 登录。选择三居室示例，点击 **生活模拟 → 家庭的一天 → 使用三口之家示例 → 开始模拟**。切到「动态回放」，拖动时间轴，看看早上谁在等卫生间。

手动摆放、测距和生活模拟无需模型密钥。要用中文对话，请在 `.env` 填写 `DEEPSEEK_API_KEY` 并重启服务。对话会将输入、近期对话和简化布局发送给 DeepSeek，可能产生 API 费用。

## 从一句话到一套方案

| 试着这样说 | 在图上看什么 |
| --- | --- |
| 沙发右移 50 厘米，再在它前面加一张茶几，间距 30 厘米，最后测距。 | 展开任务记录，逐步检查位置、碰撞和间距。 |
| 它离橱柜还有多远？ | 在餐桌试摆方案上追问，再问一次「原图呢」，比较两次测量。 |
| 家里有老人，帮我优化一下。 | 查看重点路线、家具搬动量和通行复测结果，再决定采用哪个方案。 |

![候选方案中的家具位置与原布局对比](docs/readme/compare-2c8c8736.png)

**确认应用前，可以继续试摆或放弃方案。** 也可以直接拖动家具，在 2D 里量距离，切到 3D 看空间关系。保存为智居 JSON 后，可以重新载入并继续调整。

<details>
<summary><strong>开发、测试与数据来源</strong></summary>

- [Vue 与 Three.js 界面](src/) · [Node.js 服务与 AI 工具](server/) · [布局规划](shared/planning/) · [生活模拟](shared/simulation/)
- 运行 `npm test` 执行[离线回归测试](tests/)。修改前端后需重新构建，修改服务端后需重启。
- [样板房](data/house.opencalque) 来自 [OpenCalque](https://github.com/laurent512/opencalque/blob/7254a6fbdcd6054a68e2e011008f31421cf8cacb/examples/house.opencalque)，保留[上游 MIT 许可](LICENSE-OpenCalque)。
- 通行测试用圆形模型近似人体占用空间，3D 高度与材质为示意。结果仅供比较布局，不能作为建筑或无障碍验收依据。

[实现细节](docs/guide.md#实现) · [导入范围](docs/round-2.md) · [开发计划](todo.md)

</details>

---

<p align="center">
  第九届传智杯全国大学生数智创新与 AI 应用大赛<br>
  <strong>AI WEB 网页开发挑战赛</strong> · 西安交通大学 · 研究生组 · 不想起队名
</p>
