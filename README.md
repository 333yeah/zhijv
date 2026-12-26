<p align="center">
  <img src="docs/readme/hero-95e9a6b4.png" width="100%" alt="智居 · AI 家具布局与生活模拟助手，三居室样板房的 3D 鸟瞰图">
</p>

<p align="center">
  <strong>把家装进浏览器，搬家前就能试住。</strong><br>
  智居是一款 AI 家具布局与生活模拟助手，支持中文对话设计、2D 与 3D 编辑、家庭作息模拟和多方案优化。
</p>

<p align="center">
  <a href="#核心功能">核心功能</a>　·　<a href="#界面预览">界面预览</a>　·　<a href="#快速开始">快速开始</a>　·　<a href="docs/guide.md">使用指南</a>　·　<a href="docs/guide.md#登录与部署">部署说明</a>
</p>

## 核心功能

### AI 布局设计

- **中文对话**　用自然语言描述需求，AI 可连续完成家具添置、移动、旋转、移除和测距。
- **整屋布置**　根据户型、家庭成员和生活偏好生成家具清单与布局方案。
- **多轮试摆**　选择候选方案继续调整，支持回退与放弃试摆，确认后再应用到图纸。

### 2D 与 3D 编辑

- **户型管理**　从预设户型开始，或导入智居 JSON 和支持的 OpenCalque 图纸。
- **双视图联动**　在 2D 平面图和 3D 空间中直接拖动家具，旋转视角、缩放查看布局细节。
- **空间检查**　测量家具间距，检测碰撞，标出通行瓶颈和使用空间受限的位置。

### 家庭生活模拟

- **全天模拟**　自定义家庭成员与作息，模拟一天中的活动、出行路线和等待时间。
- **动态回放**　拖动时间轴，在 2D 或 3D 视图中回看家人的活动轨迹，观察多人通行时的避让与等待。
- **动线分析**　通过人流热力图、分时统计和多档通行宽度测试，查看高频活动区域与拥堵位置。

### 智能优化与方案对比

- **自动优化**　指定可移动的家具和调整范围，自动搜索布局，复测通行状况与家庭活动。
- **偏好排序**　按通行、留白和搬动量等偏好排列候选方案，也可开启本机习惯学习。
- **方案对比**　并排查看家具变化、空间质量和路线可达性，保存、导出或重新载入方案。

## 界面预览

| 通行压力分析 · 原布局 | 通行压力分析 · 调整后 |
| :---: | :---: |
| ![原布局的通行压力图](docs/readme/before-26f32dac.png) | ![调整后的通行压力图](docs/readme/after-08c0d612.png) |

<p align="center"><strong>布局对比 · 家具变化与空间质量</strong></p>

![修改前后的家具布局与空间指标对比](docs/readme/compare-2c8c8736.png)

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

打开 [localhost:3000](http://localhost:3000) 登录。

手动摆放、测距和生活模拟无需模型密钥。要用中文对话，请在 `.env` 填写 `DEEPSEEK_API_KEY` 并重启服务。对话会将输入、近期对话和简化布局发送给 DeepSeek，可能产生 API 费用。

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
