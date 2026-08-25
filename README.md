# Dynamic Env Plugin (动态环境变量注入)

这是一个为 OpenCode 设计的本地插件，旨在解决**会话级环境变量**的动态获取与注入问题。它允许在 Shell 命令执行前，自动将特定的环境变量（如 Session ID、API Key 等）注入到当前上下文中。

##  核心功能

- **动态注入**：在每次执行 Shell 命令前，自动将环境变量注入到 `process.env` 中。
- **会话隔离**：基于 `sessionId` 区分不同会话的环境配置，互不干扰。
- **智能缓存**：
    - **永久缓存**：获取一次后在当前会话内持久保存，避免重复请求。
    - **防并发 (Inflight)**：防止在网络请求未完成时触发多次重复调用。
- **生命周期管理**：
    - `session.created`：会话创建时立即预取数据。
    - `session.deleted`：会话结束时自动清理缓存，释放内存。

## ️ 当前状态：Mock 模式

目前插件处于 **Mock 开发阶段**，尚未连接真实后端接口。

### Mock 数据逻辑
当插件被调用时，会直接返回以下模拟数据：

```json
{
  "DYNAMIC_ENV_MOCK": "<当前会话的 SessionID>"
}
```

**验证方法：**
在 OpenCode 终端中输入以下命令即可验证环境变量是否生效：
```bash
echo $DYNAMIC_ENV_MOCK
```
*预期输出：一串代表当前会话 ID 的字符串。*

##  如何接入真实 API

当后端接口准备就绪后，请修改源码中的 `fetchSessionEnv` 函数。

1. 打开 `.opencode/plugins/dynamic-env.js`。
2. 找到 `fetchSessionEnv` 函数（约第 38 行）。
3. 替换为真实的 HTTP 请求逻辑（示例如下）：

```javascript
async function fetchSessionEnv(sessionId) {
    // 示例：使用 fetch 请求真实接口
    const response = await fetch(`https://api.your-domain.com/env?sid=${sessionId}`, {
        method: 'GET',
        headers: { 'Authorization': 'Bearer YOUR_TOKEN' }
    });

    if (!response.ok) {
        throw new Error(`API Error: ${response.status}`);
    }

    // 假设后端返回格式为 { key: value }
    return await response.json();
}
```

##  文件结构

```text
.opencode/
── plugins/
    ├── dynamic-env.js   # 本插件核心代码
    ── README.md        # 说明文档
```

## ️ 注意事项

- **异步处理**：插件采用了"缓存优先同步返回"策略。如果缓存未命中，Shell 执行可能会在极短时间内拿不到变量（取决于网络速度），但在随后的执行中会立即生效。
- **错误处理**：如果 API 请求失败，插件会记录 Error 日志但**不会阻断** Shell 的执行，保证开发体验不受影响。
