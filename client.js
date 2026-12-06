/**
 * DSH Bridge plugin-detail configuration form.
 *
 * Only the secret API key is a native setting. Connection fields are
 * deployment configuration and stay in the bundle/profile `cordis.patch.yml`;
 * the Plugins page renders `plugins.bundle.config` with only `view`, so this
 * component owns its `configForms` scope and writes the key through it.
 */
window.__ModuleLoader__.load({
  id: 'dsh-bridge',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const styles = {
      section: { display: 'grid', gap: 10, padding: '4px 0 18px', maxWidth: 720 },
      title: { fontSize: 15, fontWeight: 600, lineHeight: '22px', margin: 0 },
      desc: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', margin: 0 },
      label: { display: 'block', fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 },
      input: { width: '100%', boxSizing: 'border-box', border: 0, borderRadius: 8, padding: '8px 12px', fontSize: 14, lineHeight: '20px', color: 'var(--dsw-alias-label-primary)', background: 'color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent)', outline: 'none' },
      row: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
      button: { border: 0, borderRadius: 8, padding: '8px 16px', fontSize: 14, lineHeight: '20px', cursor: 'pointer', background: 'var(--dsw-alias-brand-primary, #4d6bfe)', color: '#fff' },
      buttonGhost: { border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: 8, padding: '7px 14px', fontSize: 13, lineHeight: '18px', cursor: 'pointer', background: 'transparent', color: 'inherit' },
      buttonDisabled: { opacity: 0.55, cursor: 'default' },
      status: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)' },
      error: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-error-primary, #c62828)' },
      note: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', margin: 0 },
    };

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
      const [key, setKey] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [message, setMessage] = React.useState('');
      const [error, setError] = React.useState('');

      if (snapshot.status === 'loading') {
        return h('section', { style: styles.section, 'data-plugin-config': 'dsh-bridge' },
          h('h3', { style: styles.title }, 'DSH Bridge'),
          h('p', { style: styles.note }, '正在读取 DSH 原生设置…'));
      }
      if (snapshot.status === 'unavailable') return h(Unavailable);

      const writable = snapshot.writable === true;
      const disabled = busy || !writable;

      async function save() {
        const value = key.trim();
        if (!value) { setError('请先填写 API Key'); return; }
        setBusy(true); setError(''); setMessage('');
        try {
          const accepted = await scope.set('apiKey', value);
          if (accepted !== true) throw new Error('设置服务拒绝写入');
          setKey('');
          setMessage('已保存到 DSH 原生设置');
        } catch (cause) {
          setError(String((cause && cause.message) || cause));
        } finally {
          setBusy(false);
        }
      }

      async function clearKey() {
        setBusy(true); setError(''); setMessage('');
        try {
          const accepted = await scope.unset('apiKey');
          if (accepted !== true) throw new Error('设置服务拒绝清除');
          setKey('');
          setMessage('已清除原生 key；将回退到本地 secret.json（如果存在）。');
        } catch (cause) {
          setError(String((cause && cause.message) || cause));
        } finally {
          setBusy(false);
        }
      }

      return h('section', { style: styles.section, 'data-plugin-config': 'dsh-bridge' },
        h('h3', { style: styles.title }, 'DSH Bridge'),
        h('p', { style: styles.desc }, 'API Key 存入 DSH 原生设置服务；bridge_run 每次调用都会读取最新值。'),
        h('label', { style: styles.label, htmlFor: 'dsh-bridge-api-key' }, 'DEEPSEEK_API_KEY（secret，写入后不回显）'),
        h('input', {
          id: 'dsh-bridge-api-key',
          type: 'password',
          value: key,
          autoComplete: 'off',
          spellCheck: false,
          placeholder: '留空 = 保持现有 key；输入新 key 覆盖',
          disabled,
          style: styles.input,
          onChange: function (event) { setKey(event.target.value); },
        }),
        h('div', { style: styles.row },
          h('button', {
            type: 'button',
            style: disabled ? { ...styles.button, ...styles.buttonDisabled } : styles.button,
            disabled,
            onClick: save,
          }, busy ? '保存中…' : '保存'),
          h('button', {
            type: 'button',
            style: disabled ? { ...styles.buttonGhost, ...styles.buttonDisabled } : styles.buttonGhost,
            disabled,
            onClick: clearKey,
          }, '清除原生 key'),
          h('span', { style: styles.status }, writable ? '可写' : '不可写'),
        ),
        message ? h('div', { style: styles.status }, message) : null,
        error ? h('div', { style: styles.error }, error) : null,
        h('p', { style: styles.note }, 'peer / sshHost / sshUser / sshIdentityFile / remoteWrapper / remoteRepo / timeoutMs / maxOutputBytes / settingsPort 属于部署配置，在插件包的 cordis.patch.yml（或 profile 覆盖层）中维护。'),
        h('p', { style: styles.note }, 'key 仅通过 SSH stdin 注入对端 headless 子进程，不写入对端文件。'),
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
