import os from 'node:os';
import path from 'node:path';
import { scan, summary } from './lib/scan.mjs';
import { registerRoutes } from './lib/routes.js';

export const name = 'dsh-plugin-doctor';

export const inject = ['tools'];

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const PROFILE = process.env.DSH_PROFILE || 'desktop';

const textOutput = (value) => ({
  schema: { type: 'object', additionalProperties: true },
  render: (_args, v) => [{ type: 'text', text: String(v?.text ?? '') }],
});

export function apply(ctx, config = {}) {
  const state = { last: null, profile: PROFILE };
  registerRoutes(ctx, state);

  ctx.inject(['tools'], (toolCtx) => {
    const tools = toolCtx.tools;
    const register = (def) => toolCtx.effect(() => tools.register(def), `dsh-plugin-doctor: ${def.name}`);

    register({
      name: 'plugin_doctor',
      description: '插件体检：核对 profile 已安装依赖与 dsh.profile.bundles 的差集，找出装了没挂（失效）、挂了没装（悬空行）、入口/映射缺失、精确钉版、客户端 boot 未激活的插件。只读，不改任何插件。',
      parameters: {
        type: 'object',
        properties: {
          profile: { type: 'string', description: 'profile 名，默认取当前会话 profile（desktop）' },
        },
        additionalProperties: false,
      },
      output: textOutput(),
      async execute(args = {}) {
        const profile = String(args.profile || state.profile || 'desktop');
        const r = scan({ dshHome: DSH_HOME, profile, resourcesPath: process.resourcesPath });
        if (r && r.ok) state.last = r;
        return {
          text: summary(r),
          ok: !!(r && r.ok),
          profile: r.profile,
          hostVersion: r.hostVersion,
          notMounted: (r.notMounted || []).length,
          dangling: (r.dangling || []).length,
          broken: (r.broken || []).length,
          pinned: (r.pinned || []).length,
          okCount: (r.okList || []).length,
          webBoot: r.webBoot,
          scannedAt: r.scannedAt,
        };
      },
    });

    register({
      name: 'plugin_doctor_last',
      description: '读取上一次插件体检的结果（不重新扫描）。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: textOutput(),
      async execute() {
        if (!state.last) return { text: '还没有跑过体检。先调用 plugin_doctor。' };
        return { text: summary(state.last) };
      },
    });
  });
}
