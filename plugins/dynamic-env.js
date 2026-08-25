// .opencode/plugins/dynamic-env.js

/**
 * 动态环境变量注入插件 (mock 版)
 *
 * 功能：
 * - 按 sessionId 生成 mock 环境变量 (DYNAMIC_ENV_MOCK=sessionId)
 * - 会话内永久缓存 + inflight 防并发重复请求
 * - event 钩子：session.created 时预取，session.deleted 时清理缓存
 * - shell.env 钩子：将缓存的环境变量注入到每次 shell 执行上下文
 * - 缓存优先同步返回，避免首次 shell 执行时变量未就绪
 *
 * 说明：后端接口尚未联调，当前仅支持 mock；联调就绪后再接入真实 HTTP 拉取。
 */

// ========== 日志 ==========
const log = {
    info: (...args) => console.log("[DynamicEnv]", ...args),
    error: (...args) => console.error("[DynamicEnv]", ...args),
};

// ========== 缓存层 ==========
// sessionId -> env 对象 (会话内永久缓存)
const envCache = new Map();
// sessionId -> Promise (防并发重复请求)
const inflight = new Map();

// ========== mock 数据源 ==========
/**
 * 生成指定会话的 mock 环境变量
 *
 * mock 模式同步返回，避免模拟延迟导致首次 shell 执行时缓存未就绪。
 * 联调就绪后替换为真实 HTTP 拉取 (需带超时与错误处理)。
 *
 * @param {string} sessionId
 * @returns {Promise<Record<string, string>>}
 */
async function fetchSessionEnv(sessionId) {
    return { DYNAMIC_ENV_MOCK: sessionId };
}

/**
 * 获取会话环境变量 (带缓存与并发去重)
 *
 * 1. 缓存命中 -> 同步返回 (零延迟)
 * 2. inflight 命中 -> 返回进行中的 Promise
 * 3. 都未命中 -> 发起新请求
 *
 * @param {string} sessionId
 * @returns {Promise<Record<string, string>>}
 */
async function getSessionEnv(sessionId) {
    if (envCache.has(sessionId)) {
        return envCache.get(sessionId);
    }
    if (inflight.has(sessionId)) {
        return inflight.get(sessionId);
    }

    const pending = fetchSessionEnv(sessionId)
        .then((env) => {
            envCache.set(sessionId, env);
            inflight.delete(sessionId);
            return env;
        })
        .catch((err) => {
            inflight.delete(sessionId);
            log.error(`获取环境变量失败 sessionId=${sessionId}`, err);
            return {};
        });

    inflight.set(sessionId, pending);
    return pending;
}

/**
 * 同步获取已缓存的环境变量 (无副作用，不触发请求)
 *
 * 供 shell.env 钩子优先使用，避免异步等待导致的时序问题。
 *
 * @param {string} sessionId
 * @returns {Record<string, string> | null}
 */
function getCachedSessionEnv(sessionId) {
    return envCache.get(sessionId) ?? null;
}

// ========== 插件导出 ==========
export default async () => {
    return {
        // 会话生命周期：创建时预取，删除时清理缓存
        event: async ({ event }) => {
            const { type, properties } = event || {};
            if (!type || !properties?.sessionID) {
                return;
            }

            if (type === "session.created") {
                // 预取并缓存，首次 shell 执行时直接命中缓存
                getSessionEnv(properties.sessionID).then((env) => {
                    const keys = Object.keys(env);
                    log.info(`预取完成 sessionId=${properties.sessionID} 注入变量数=${keys.length}`);
                });
            } else if (type === "session.deleted") {
                envCache.delete(properties.sessionID);
                inflight.delete(properties.sessionID);
                log.info(`会话结束，清理缓存 sessionId=${properties.sessionID}`);
            }
        },

        // Shell 执行前注入环境变量
        // 策略：缓存优先同步注入；缓存未就绪时异步等待 inflight，确保最终一致性
        "shell.env": async (input, output) => {
            const sessionID = input.sessionID;
            if (!sessionID) {
                return;
            }

            // 1. 缓存命中 -> 同步注入，零延迟
            const cached = getCachedSessionEnv(sessionID);
            if (cached) {
                Object.assign(output.env, cached);
                return;
            }

            // 2. 缓存未命中 -> 异步等待 (inflight 或新请求)
            // 若框架不 await 返回的 Promise，则本次跳过；
            // 预取完成后后续 shell 自然命中缓存
            try {
                const env = await getSessionEnv(sessionID);
                Object.assign(output.env, env);
            } catch {
                // 获取失败不阻塞 shell 执行
            }
        },
    };
};
