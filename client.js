/** DSH Bridge plugin detail form: native settings service, no HTTP routes. */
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
      buttonDisabled: { opacity: 0.55, cursor: 'default' },
      status: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)' },
      error: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-error-primary, #c62828)' },
      note: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)' },
    };

    function BridgeConfigPage(props) {
      const form = props && props.form;
      const snapshot = form && form.state;
      const [key, setKey] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [message, setMessage] = React.useState('');
      const [error, setError] = React.useState('');

      React.useEffect(function () {
        if (!snapshot || !snapshot.value) return;
        const value = snapshot.value.apiKey;
        if (typeof value === 'string' && value.length > 0) setKey(value);
      }, [snapshot && snapshot.value]);

      if (!form) return null;
      if (snapshot.status === 'loading') return h('div', { style: styles.note }, '正在读取原生设置…');
      if (snapshot.status === 'unavailable') return h('div', { style: styles.note }, '原生设置服务不可用。');

      async function save() {
        const value = key.trim();
        if (!value) { setError('请先填写 API Key'); return; }
        setBusy(true); setError(''); setMessage('');
        try {
          const accepted = await form.set('apiKey', value);
          if (accepted === false) throw new Error('设置服务拒绝写入');
          setMessage('已保存到 DSH 原生设置');
        } catch (cause) {
          setError(String((cause && cause.message) || cause));
        } finally {
          setBusy(false);
        }
      }

      return h('section', { style: styles.section, 'data-plugin-config': 'dsh-bridge' },
        h('h3', { style: styles.title }, 'DSH Bridge'),
        h('p', { style: styles.desc }, '配置对端 headless 使用的 DeepSeek API Key。值由 DSH 设置服务保存，不写入本插件仓库。'),
        h('label', { style: styles.label, htmlFor: 'dsh-bridge-api-key' }, 'DEEPSEEK_API_KEY'),
        h('input', {
          id: 'dsh-bridge-api-key',
          type: 'password',
          value: key,
          autoComplete: 'off',
          spellCheck: false,
          placeholder: 'sk-...',
          style: styles.input,
          onChange: function (event) { setKey(event.target.value); },
        }),
        h('div', { style: styles.row },
          h('button', {
            type: 'button',
            style: busy || !snapshot.writable ? { ...styles.button, ...styles.buttonDisabled } : styles.button,
            disabled: busy || !snapshot.writable,
            onClick: save,
          }, busy ? '保存中…' : '保存'),
          h('span', { style: styles.status }, '当前状态：' + (snapshot.writable ? '可写' : '不可写')),
        ),
        message ? h('div', { style: styles.status }, message) : null,
        error ? h('div', { style: styles.error }, error) : null,
        h('p', { style: styles.note }, '保存后 bridge_run 会通过 SSH stdin 把 key 发送到对端，仅注入本次子进程。其他连接字段可以在插件配置中继续编辑。'),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          ctx.slots.inject('plugins.bundle.config', function () {
            return ctx.slots.register({
              name: 'plugins.bundle.config',
              key: 'dsh-bridge',
              order: 20,
            }, BridgeConfigPage);
          });
        } catch {}
      },
    };
  },
});
