# WebSocket Inspector V2.3

独立 Edge / Chrome Manifest V3 扩展。V2.3 的目标是**协议消息格式化阅读**，不是业务统计面板。

## 展示重点
- 原始 WebSocket Payload：保留原文，可复制。
- 自动识别 `a["..."]` 包装并还原内部字符串。
- STOMP 帧：命令行、Header 键值、Body 分区显示。
- JSON Body：缩进格式化、语法高亮、树形展开/折叠。
- 普通文本 / 非 JSON Body：原样展示，不做业务字段推断。
- 搜索消息、按格式筛选、暂停/继续、导出捕获记录。

不包含告警数量统计、业务摘要卡片或按 topic 推断业务含义。

## 安装
1. 解压 ZIP。
2. Edge 打开 `edge://extensions`，Chrome 打开 `chrome://extensions`。
3. 开启开发人员模式。
4. 选择“加载解压缩的扩展”，选中本文件夹。
5. 回到业务系统刷新页面，再打开扩展侧边栏。

## 重要说明
- 必须在 WebSocket 建立前注入，因此首次安装/启用后需要刷新业务页面。
- 只读捕获，不主动建立业务 WebSocket、不发送或修改业务帧。
- 页面主 frame 的 WebSocket 可捕获；浏览器隔离页面、扩展页、部分跨域 iframe、Worker 内部连接可能无法捕获。
- 当前缓存最多 2,000 条消息。

## 本地解析测试
需要 Node.js：
```bash
node test-parser.js
```
测试覆盖包装帧、STOMP Header/Body、UTF-8 content-length、NUL 结束符、CRLF、JSON、普通文本和转义引号。


## V2.3 界面更新
- 全局亮色主题。
- 页面本身固定在视口内，禁止整体滚动。
- 消息列表与右侧详情内容分别在各自区域内滚动，标签栏支持横向滚动。
