/**
 * DSH Bridge plugin-detail configuration form.
 *
 * The Plugins page renders `plugins.bundle.config` with only `view`; unlike a
 * row or official-plugin page it passes no `form` prop. The component therefore
 * owns its `configForms` scope and writes through the DSH native settings
 * service (`set`/`unset`), never through an HTTP route.
 */
window.__ModuleLoader__.load({
  id: 'dsh-bridge',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const styles = {
      section: { display: 'grid', gap: 10, padding: '4px 0 18px', maxWidth: 760 },
      title: { fontSize: 15, fontWeight: 600, lineHeight: '22px', margin: 0 },
      desc: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', margin: 0 },
      group: { display: 'grid', gap: 8, borderTop: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.22))', paddingTop: 10 },
      groupTitle: { fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-secondary)', margin: 0 },
      field: { display: 'grid', gap: 4 },
      label: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', lineHeight: '18px' },
      input: { width: '100%', boxSizing: 'border-box', border: 0, borderRadius: 8, padding: '8px 12px', fontSize: 14, lineHeight: '20px', color: 'var(--dsw-alias-label-primary)', background: 'color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent)', outline: 'none' },
      row: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
      button: { border: 0, borderRadius: 8, padding: '8px 16px', fontSize: 14, lineHeight: '20px', cursor: 'pointer', background: 'var(--dsw-alias-brand-primary, #4d6bfe)', color: '#fff' },
      buttonGhost: { border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: 8, padding: '7px 14px', fontSize: 13, lineHeight: '18px', cursor: 'pointer', background: 'transparent', color: 'inherit' },
      buttonDisabled: { opacity: 0.55, cursor: 'default' },
      status: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)' },
      error: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-error-primary, #c62828)' },
      note: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', margin: 0 },
    };

    const FIELDS = [
      { key: 'peer', label: '对端名称', kind: 'text', hint: '仅用于显示，例如 g16 / as78。' },
      { key: 'sshHost', label: 'SSH 主机', kind: 'text', hint: '主机名、MagicDNS 名或 IP；留空无法连接。' },
      { key: 'sshUser', label: 'SSH 用户', kind: 'text', hint: '留空则使用 ssh config。' },
      { key: 'sshIdentityFile', label: 'SSH 私钥路径', kind: 'text', hint: '留空则使用 ssh config / 默认密钥。' },
      { key: 'remoteWrapper', label: '对端 wrapper 路径', kind: 'text', hint: '对端的 run-headless.ps1。' },
      { key: 'remoteRepo', label: '对端工作目录', kind: 'text', hint: '对端 DSH headless 的 cwd。' },
      { key: 'timeoutMs', label: '任务超时（毫秒）', kind: 'number', min: 5000, max: 600000 },
      { key: 'maxOutputBytes', label: '输出上限（字节）', kind: 'number', min: 1024, max: 1048576 },
      { key: 'settingsPort', label: '本地设置页端口（0=关闭，重启生效）', kind: 'number', min: 0, max: 65535 },
    ];

    function toText(value) {
      return value === undefined || value === null ? '' : String(value);
    }

    function readScope(ctx) {
      try {
        const forms = typeof ctx.get === 'function' ? ctx.get('configForms') : undefined;
        if (!forms || typeof forms.get !== 'function') return undefined;
        return forms.get('dsh-bridge');
      } catch {
        return undefined;
      }
    }

    function Unavailable() {
      return h('section', { style: styles.section, 'data-plugin-config': 'dsh-bridge' },
        h('h3', { style: styles.title }, 'DSH Bridge'),
        h('p', { style: styles.note }, 'DSH 原生设置服务当前不可用。请确认设置插件已启用后重新打开本页。'),
        h('p', { style: styles.note }, '本地兜底设置页：http://127.0.0.1:8797/dsh-bridge/settings'),
      );
    }

    function BridgeForm(props) {
      const scope = props.scope;
      const snapshot = React.useSyncExternalStore(
        function (listener) { return scope.subscribe(listener); },
        function () { return scope.getSnapshot(); },
      );
      const values = snapshot.value || {};
      const writable = snapshot.writable === true;
      const [draft, setDraft] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [message, setMessage] = React.useState('');
      const [error, setError] = React.useState('');

      React.useEffect(function () {
        if (snapshot.status !== 'ready' || draft !== null) return;
        const next = {};
        for (const field of FIELDS) next[field.key] = toText(values[field.key]);
        // Secrets are write-only: never seed an input from the snapshot.
        next.apiKey = '';
        setDraft(next);
      }, [snapshot.status]);

      function edit(field, value) {
        setDraft(function (current) {
          const next = { ...(current || {}) };
          next[field] = value;
          return next;
        });
      }

      async function save() {
        if (!draft || !writable) return;
        setBusy(true); setError(''); setMessage('');
        try {
          let changed = 0;
          const apiKey = String(draft.apiKey || '').trim();
          if (apiKey) {
            countOrThrow(await scope.set('apiKey', apiKey), 'apiKey');
            changed += 1;
          }
          for (const field of FIELDS) {
            const raw = draft[field.key];
            if (field.kind === 'number') {
              const value = Number(raw);
              if (!Number.isFinite(value)) throw new Error(field.label + ' 必须是数字');
              if (value < field.min || value > field.max) throw new Error(field.label + ' 超出范围 ' + field.min + '-' + field.max);
              if (value === Number(values[field.key])) continue;
              countOrThrow(await scope.set(field.key, value), field.key);
            } else {
              if (toText(raw) === toText(values[field.key])) continue;
              countOrThrow(await scope.set(field.key, toText(raw)), field.key);
            }
            changed += 1;
          }
          setDraft(function (current) { return current ? { ...current, apiKey: '' } : current; });
          setMessage(changed > 0 ? '已保存 ' + changed + ' 项到 DSH 原生设置' : '没有改动');
        } catch (cause) {
          setError(String((cause && cause.message) || cause));
        } finally {
          setBusy(false);
        }
      }

      function countOrThrow(accepted, name) {
        if (accepted !== true) throw new Error('设置服务拒绝写入 ' + name);
      }

      async function clearKey() {
        if (!writable) return;
        setBusy(true); setError(''); setMessage('');
        try {
          countOrThrow(await scope.unset('apiKey'), 'apiKey');
          setDraft(function (current) { return current ? { ...current, apiKey: '' } : current; });
          setMessage('已清除原生 key；bridge 将回退到本地 secret.json（如果存在）。');
        } catch (cause) {
          setError(String((cause && cause.message) || cause));
        } finally {
          setBusy(false);
        }
      }

      if (snapshot.status === 'loading') {
        return h('section', { style: styles.section, 'data-plugin-config': 'dsh-bridge' },
          h('h3', { style: styles.title }, 'DSH Bridge'),
          h('p', { style: styles.note }, '正在读取 DSH 原生设置…'));
      }
      if (snapshot.status === 'unavailable') return h(Unavailable);

      const controlsDisabled = busy || !writable;

      return h('section', { style: styles.section, 'data-plugin-config': 'dsh-bridge' },
        h('h3', { style: styles.title }, 'DSH Bridge'),
        h('p', { style: styles.desc }, '此处写入 DSH 原生设置服务；bridge_status / bridge_run 每次调用都会读取最新值。'),
        !writable ? h('p', { style: styles.error }, '当前设置文档为只读，无法保存。') : null,

        h('div', { style: styles.field },
          h('label', { style: styles.label, htmlFor: 'dsh-bridge-api-key' }, 'DEEPSEEK_API_KEY（secret，写入后不回显）'),
          h('input', {
            id: 'dsh-bridge-api-key',
            type: 'password',
            value: draft ? draft.apiKey : '',
            autoComplete: 'off',
            spellCheck: false,
            placeholder: '留空 = 保持现有 key；输入新 key 覆盖',
            disabled: controlsDisabled,
            style: styles.input,
            onChange: function (event) { edit('apiKey', event.target.value); },
          }),
          h('span', { style: styles.note }, 'bridge_run 通过 SSH stdin 把 key 注入对端 headless 子进程，不写入对端文件。')),
        h('div', { style: styles.row },
          h('button', {
            type: 'button',
            style: controlsDisabled ? { ...styles.button, ...styles.buttonDisabled } : styles.button,
            disabled: controlsDisabled,
            onClick: save,
          }, busy ? '保存中…' : '保存'),
          h('button', {
            type: 'button',
            style: controlsDisabled ? { ...styles.buttonGhost, ...styles.buttonDisabled } : styles.buttonGhost,
            disabled: controlsDisabled,
            onClick: clearKey,
          }, '清除原生 key')),

        h('details', { style: styles.group },
          h('summary', { style: { cursor: 'pointer', fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-secondary)' } }, '连接设置（保存后立即生效，settingsPort 除外）'),
          h('div', { style: styles.group },
            FIELDS.map(function (field) {
              return h('div', { key: field.key, style: styles.field },
                h('label', { style: styles.label, htmlFor: 'dsh-bridge-' + field.key }, field.label),
                h('input', {
                  id: 'dsh-bridge-' + field.key,
                  type: field.kind === 'number' ? 'number' : 'text',
                  value: draft ? draft[field.key] : '',
                  min: field.min,
                  max: field.max,
                  disabled: controlsDisabled,
                  style: styles.input,
                  onChange: function (event) { edit(field.key, event.target.value); },
                }),
                field.hint ? h('span', { style: styles.note }, field.hint) : null,
              );
            }))),

        message ? h('div', { style: styles.status }, message) : null,
        error ? h('div', { style: styles.error }, error) : null,
      );
    }

    function BridgeConfigPage(props) {
      if (!props || !props.scope) return h(Unavailable);
      return h(BridgeForm, { scope: props.scope });
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const scope = readScope(ctx);
        ctx.slots.inject('plugins.bundle.config', function () {
          return ctx.slots.register({
            name: 'plugins.bundle.config',
            key: 'dsh-bridge',
            inject: function () { return { scope: readScope(ctx) || scope }; },
          }, BridgeConfigPage);
        });
      },
    };
  },
});
