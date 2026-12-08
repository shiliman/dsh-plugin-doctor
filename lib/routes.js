/**
 * HTTP 路由：插件体检页的数据接口。
 * 约束同 dsh-plugin-usage：webServer 晚于插件就绪用 ctx.inject 等；disposer 交给 ctx.effect。
 */
import os from 'node:os';
import path from 'node:path';
import { scan } from './scan.mjs';

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const SCAN_TIMEOUT_MS = 60_000;

function json(res, code, body) {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

export function registerRoutes(ctx, state) {
  const whenWebServer = (route) => {
    try {
      ctx.inject(['webServer'], (webCtx) => {
        const server = webCtx.webServer;
        if (!server || typeof server.register !== 'function') return;
        try {
          webCtx.effect(() => server.register(route), 'dsh-plugin-doctor: ' + route.path);
        } catch (err) {
          console.error('[dsh-plugin-doctor] 路由注册失败 ' + route.path, err);
        }
      });
    } catch {
      /* 没有 webServer 就静默：工具仍可用 */
    }
  };

  whenWebServer({
    kind: 'exact',
    path: '/plugin-doctor/last',
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { ok: false, message: '只接受 GET' });
      return json(res, 200, { ok: true, empty: !state.last, data: state.last || null });
    },
  });

  whenWebServer({
    kind: 'exact',
    path: '/plugin-doctor/scan',
    handler: async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { ok: false, message: '只接受 POST' });
      try {
        const r = await Promise.race([
          Promise.resolve().then(() => scan({ dshHome: DSH_HOME, profile: state.profile, resourcesPath: process.resourcesPath })),
          new Promise((_, reject) => setTimeout(() => reject(new Error('扫描超时（超过 60 秒）')), SCAN_TIMEOUT_MS)),
        ]);
        if (r && r.ok) state.last = r;
        return json(res, 200, { ok: true, data: r });
      } catch (err) {
        return json(res, 500, { ok: false, message: String((err && err.message) || err) });
      }
    },
  });
}
