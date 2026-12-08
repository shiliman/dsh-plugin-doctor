/**
 * Client 半：在「插件」页的 Installed / Discover 之后加一个「插件体检」标签。
 * 约定：
 *   - id 必须等于 package.json 的 name；
 *   - factory 体内任何 throw 都会判 entry failed，整体包 try/catch；
 *   - 只依赖 slots + fetch。
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-doctor',
  factory(require) {
    try {
      const React = require('react');
      const h = React.createElement;
      const { useState, useEffect, useCallback } = React;

      const C = {
        text: 'var(--dsh-text-primary, #e9edec)',
        sub: 'var(--dsh-text-secondary, #98a2a2)',
        weak: 'var(--dsh-text-tertiary, #6b7575)',
        line: 'var(--dsh-border-subtle, rgba(255,255,255,0.09))',
        card: 'var(--dsh-surface-raised, rgba(255,255,255,0.035))',
        accent: 'var(--dsh-accent, #3dd6c4)',
        bad: '#f08a8a',
        warn: '#e0b15a',
      };

      function Stat(props) {
        return h('div', {
          style: {
            display: 'flex', flexDirection: 'column', gap: 2,
            padding: '10px 14px', borderRadius: 10,
            border: '1px solid ' + C.line, background: C.card, minWidth: 92,
          },
        }, [
          h('div', { key: 'v', style: { fontSize: 20, fontWeight: 600, color: props.color || C.text } }, String(props.value)),
          h('div', { key: 'k', style: { fontSize: 11, color: C.weak } }, props.label),
        ]);
      }

      function Table(props) {
        const items = props.items || [];
        return h('div', { style: { marginTop: 16 } }, [
          h('div', { key: 'h', style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 } }, [
            h('span', { key: 't', style: { fontSize: 13, fontWeight: 600, color: props.titleColor || C.text } }, props.title),
            h('span', { key: 'c', style: { fontSize: 11, color: C.weak } }, '共 ' + items.length + ' 个'),
            props.hint ? h('span', { key: 'hint', style: { fontSize: 11, color: C.weak } }, props.hint) : null,
          ]),
          items.length
            ? h('div', { key: 'l' }, items.map((x, i) => h('div', {
                key: i,
                style: {
                  display: 'flex', alignItems: 'baseline', gap: 10,
                  padding: '7px 10px', borderBottom: '1px solid ' + C.line,
                },
              }, [
                h('span', { key: 'n', style: { flex: '0 0 40%', minWidth: 0, fontSize: 13, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, x.name),
                x.version ? h('span', { key: 'v', style: { fontSize: 11, color: C.weak, minWidth: 64 } }, x.version) : null,
                h('span', { key: 'w', style: { flex: 1, minWidth: 0, fontSize: 11, color: C.sub, wordBreak: 'break-word' } }, x.why || ''),
              ])))
            : h('div', { key: 'e', style: { fontSize: 12, color: C.weak, padding: '4px 10px' } }, '· 无'),
        ]);
      }

      class Boundary extends React.Component {
        constructor(props) { super(props); this.state = { err: null }; }
        static getDerivedStateFromError(err) { return { err }; }
        componentDidCatch(err) { try { console.error('[plugin-doctor]', err); } catch { /* ignore */ } }
        render() {
          if (this.state.err) {
            return h('div', { style: { padding: 24, color: C.bad, fontSize: 12 } },
              (this.props.label || '页面') + '渲染失败：' + String(this.state.err.message || this.state.err));
          }
          return this.props.children;
        }
      }

      function DoctorTab() {
        const [data, setData] = useState(null);
        const [loading, setLoading] = useState(true);
        const [scanning, setScanning] = useState(false);
        const [error, setError] = useState('');

        const scan = useCallback(async () => {
          setLoading(true);
          setScanning(true);
          setError('');
          try {
            const res = await fetch('/plugin-doctor/scan', { method: 'POST' });
            const body = await res.json();
            if (!body.ok) throw new Error(body.message || '扫描失败');
            const d = body.data || null;
            if (d && d.ok === false) throw new Error(d.error || '扫描失败');
            setData(d);
          } catch (e) {
            setError(String((e && e.message) || e));
          } finally {
            setScanning(false);
            setLoading(false);
          }
        }, []);

        // 打开标签页即自动扫描一次：不显示上次的旧结果。
        useEffect(() => { scan(); }, [scan]);

        const btn = (label, onClick, busy) => h('button', {
          onClick,
          disabled: busy,
          style: {
            padding: '6px 14px', borderRadius: 8, cursor: busy ? 'default' : 'pointer',
            border: '1px solid ' + C.line, background: C.card,
            color: busy ? C.weak : C.text, fontSize: 12,
          },
        }, busy ? '扫描中…' : label);

        const wb = data && data.webBoot;
        const wbOk = wb && wb.ok === true;
        const wbUnknown = wb && wb.ok !== true && wb.ok !== false;

        return h('div', { style: { padding: '18px 22px 28px', maxWidth: 900 } }, [
          h('div', { key: 'head', style: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 } }, [
            h('div', { key: 't', style: { fontSize: 15, fontWeight: 600, color: C.text } },
              '插件体检' + (data && data.profile ? ' · ' + data.profile + (data.hostVersion ? ' · 宿主 ' + data.hostVersion : '') : '')),
            h('div', { key: 's', style: { flex: 1 } }),
            btn('重新扫描', scan, scanning),
          ]),
          h('div', { key: 'hint', style: { fontSize: 11, color: C.weak, marginBottom: 14, lineHeight: 1.7 } },
            '只读：核对 profile 的 dependencies 与 dsh.profile.bundles，检查入口/映射文件、精确钉版、本次启动的 web-boot 日志。不改任何插件、不装不卸。'),

          error ? h('div', { key: 'err', style: { fontSize: 12, color: C.bad, margin: '10px 0' } }, error) : null,
          loading && !data ? h('div', { key: 'load', style: { fontSize: 12, color: C.weak, padding: '24px 0' } }, '读取中…') : null,
          !loading && !data && !error
            ? h('div', { key: 'empty', style: { fontSize: 12, color: C.weak, padding: '24px 0' } }, '还没有体检记录。点右上角「重新扫描」跑一次。')
            : null,

          data ? h('div', { key: 'stats', style: { display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 4 } }, [
            h(Stat, { key: 'a', value: (data.notMounted || []).length, label: '装了没挂（失效）', color: C.bad }),
            h(Stat, { key: 'b', value: (data.dangling || []).length, label: '悬空行', color: C.warn }),
            h(Stat, { key: 'c', value: (data.broken || []).length, label: '形状坏', color: C.warn }),
            h(Stat, { key: 'd', value: (data.pinned || []).length, label: '精确钉版' }),
            h(Stat, { key: 'e', value: (data.okList || []).length, label: '正常挂载', color: C.accent }),
          ]) : null,

          data ? h(Table, { key: 'nm', title: '装了但没挂载（失效）', items: data.notMounted, titleColor: C.bad, hint: 'dependencies 有、dsh.profile.bundles 没有' }) : null,
          data ? h(Table, { key: 'dg', title: '挂了但没安装（悬空行）', items: data.dangling, titleColor: C.warn, hint: 'pnpm reconcile 会连行带包清掉' }) : null,
          data ? h(Table, { key: 'br', title: '挂了但形状坏（入口/映射缺失）', items: data.broken, titleColor: C.warn, hint: 'main / bundle patch / exports["./client"] / client id' }) : null,
          data ? h(Table, { key: 'pn', title: '版本门风险（精确钉版）', items: data.pinned, hint: 'engines.dsh / peer 写成完整 x.y.z 会拒绝新宿主' }) : null,
          data ? h(Table, { key: 'ok', title: '正常挂载', items: data.okList, titleColor: C.accent, hint: '装了、挂了、入口与映射都在' }) : null,

          wb ? h('div', { key: 'wb', style: { marginTop: 18, padding: '10px 12px', borderRadius: 10, border: '1px solid ' + C.line, background: C.card, fontSize: 12, color: wbOk ? C.sub : (wbUnknown ? C.weak : C.bad), lineHeight: 1.7 } }, [
            h('div', { key: 't', style: { fontWeight: 600, color: wbOk ? C.accent : (wbUnknown ? C.warn : C.bad) } },
              '客户端 boot：' + (wbOk ? '正常' : wbUnknown ? '无法判定' : '异常')),
            h('div', { key: 'm' }, wb.message || ''),
            wb.logFile ? h('div', { key: 'f', style: { fontSize: 11, color: C.weak, wordBreak: 'break-all' } }, wb.logFile) : null,
          ]) : null,

          data && data.notes && data.notes.length
            ? h('div', { key: 'notes', style: { marginTop: 14 } }, [
                h('div', { key: 't', style: { fontSize: 12, fontWeight: 600, color: C.weak, marginBottom: 4 } }, '备注'),
                ...data.notes.map((n, i) => h('div', { key: 'n' + i, style: { fontSize: 11, color: C.weak, lineHeight: 1.6 } }, '· ' + n)),
              ])
            : null,
        ]);
      }

      return {
        inject: ['slots'],
        apply(ctx) {
          try {
            if (ctx.slots && typeof ctx.slots.inject === 'function') {
              ctx.slots.inject('plugins.tab', () => ctx.slots.register({
                name: 'plugins.tab',
                id: 'plugin-doctor',
                order: 30,
                label: '插件体检',
              }, (props) => h(Boundary, { label: '插件体检' }, h(DoctorTab, props))));
            }
          } catch (err) {
            /* 注册失败只影响界面，不能影响 web boot */
          }
        },
      };
    } catch (err) {
      return { apply() {} };
    }
  },
});
