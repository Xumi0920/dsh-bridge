/** DSH Bridge: native settings tab inside DSH. */
window.__ModuleLoader__.load({
  id: 'dsh-bridge',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const SETTINGS_SLOT = 'settings.plugins.tab';
    const SETTINGS_ID = 'dsh-bridge-settings';

    const styles = {
      page: { padding: '4px 0 20px', maxWidth: 720, color: 'var(--dsw-alias-label-primary)' },
      title: { fontSize: 16, fontWeight: 600, lineHeight: '26px', margin: '6px 0 4px' },
      sub: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', margin: '0 0 18px' },
      card: { border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 10, padding: 16, marginBottom: 14 },
      label: { display: 'block', fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 },
      input: { width: '100%', boxSizing: 'border-box', border: 0, borderRadius: 8, padding: '8px 12px', fontSize: 14, lineHeight: '20px', color: 'var(--dsw-alias-label-primary)', background: 'color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent)', outline: 'none' },
      row: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 },
      button: { border: 0, borderRadius: 8, padding: '8px 16px', fontSize: 14, lineHeight: '20px', cursor: 'pointer', background: 'color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent)', color: 'var(--dsw-alias-label-primary)' },
      buttonPrimary: { border: 0, borderRadius: 8, padding: '8px 16px', fontSize: 14, lineHeight: '20px', cursor: 'pointer', background: 'var(--dsw-alias-brand-primary, #4d6bfe)', color: '#fff' },
      message: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', margin: '10px 0 0' },
      error: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-error-primary, #c62828)', margin: '10px 0 0' },
      pre: { margin: 0, padding: 12, borderRadius: 8, background: 'color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent)', overflow: 'auto', minHeight: 60, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)' },
    };

    function BridgeSettingsPage() {
      const [status, setStatus] = React.useState(null);
      const [key, setKey] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [message, setMessage] = React.useState('');
      const [error, setError] = React.useState('');
      const [test, setTest] = React.useState(null);

      async function refresh() {
        try {
          const response = await fetch('/dsh-bridge/api/status', { credentials: 'same-origin', cache: 'no-store' });
          const data = await response.json();
          if (!response.ok || !data.ok) throw new Error(data.error || '状态读取失败');
          setStatus(data);
        } catch (cause) {
          setError(String(cause && cause.message || cause));
        }
      }

      React.useEffect(function () { refresh(); }, []);

      async function save() {
        const value = key.trim();
        if (!value) { setError('请先粘贴 key'); return; }
        setBusy(true); setError(''); setMessage('');
        try {
          const response = await fetch('/dsh-bridge/api/key', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ key: value }),
          });
          const data = await response.json();
          if (!response.ok || !data.ok) throw new Error(data.error || '保存失败');
          setKey('');
          setMessage('已保存到本机');
          await refresh();
        } catch (cause) {
          setError(String(cause && cause.message || cause));
        } finally { setBusy(false); }
      }

      async function clear() {
        setBusy(true); setError(''); setMessage('');
        try {
          const response = await fetch('/dsh-bridge/api/key', { method: 'DELETE', credentials: 'same-origin' });
          const data = await response.json();
          if (!response.ok || !data.ok) throw new Error(data.error || '清除失败');
          setKey('');
          setMessage('已清除本机 key');
          await refresh();
        } catch (cause) {
          setError(String(cause && cause.message || cause));
        } finally { setBusy(false); }
      }

      async function runTest() {
        setBusy(true); setError(''); setMessage(''); setTest(null);
        try {
          const response = await fetch('/dsh-bridge/api/test', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}' });
          const data = await response.json();
          setTest(data);
        } catch (cause) {
          setError(String(cause && cause.message || cause));
        } finally { setBusy(false); }
      }

      const peer = status && status.peer ? status.peer : '...';
      const hasKey = Boolean(status && status.hasKey);
      return h('div', { style: styles.page },
        h('div', { style: styles.title }, 'DSH Bridge'),
        h('div', { style: styles.sub }, 'Peer: ' + peer + ' · Key 只保存在本机，不写入 Git、config 或日志。'),
        h('div', { style: styles.card },
          h('label', { style: styles.label }, 'DEEPSEEK_API_KEY'),
          h('input', {
            type: 'password',
            value: key,
            autoComplete: 'off',
            spellCheck: false,
            placeholder: hasKey ? '已保存；输入新值可替换' : 'sk-...',
            style: styles.input,
            onChange: function (event) { setKey(event.target.value); },
          }),
          h('div', { style: styles.row },
            h('button', { type: 'button', style: styles.buttonPrimary, disabled: busy, onClick: save }, busy ? '处理中...' : '保存'),
            h('button', { type: 'button', style: styles.button, disabled: busy, onClick: clear }, '清除'),
            h('button', { type: 'button', style: styles.button, disabled: busy, onClick: runTest }, '测试连接'),
          ),
          message ? h('div', { style: styles.message }, message) : null,
          error ? h('div', { style: styles.error }, error) : null,
          h('div', { style: styles.message }, '本机 key：' + (hasKey ? '已保存' : '未保存') + ' · peer：' + peer),
        ),
        h('div', { style: styles.card },
          h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginBottom: 8 } }, '最近测试'),
          h('pre', { style: styles.pre }, test ? JSON.stringify(test, null, 2) : '（未测试）'),
        ),
        h('div', { style: styles.sub }, '保存后，bridge_run 会通过 SSH stdin 把 key 发送到对端，仅注入本次子进程。'),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          ctx.slots.inject(SETTINGS_SLOT, function () {
            return ctx.slots.register({
              name: SETTINGS_SLOT,
              id: SETTINGS_ID,
              order: 61,
              label: 'DSH Bridge',
            }, BridgeSettingsPage);
          });
        } catch {}
      },
    };
  },
});
