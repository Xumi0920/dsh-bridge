/** Client half: sidebar entry that opens the local DSH Bridge settings page. */
window.__ModuleLoader__.load({
  id: 'dsh-bridge',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const SETTINGS_URL = 'http://127.0.0.1:8797/dsh-bridge/settings';

    function BridgeIcon() {
      return h('svg', {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M4 7h7a4 4 0 0 1 0 8H4' }),
      h('path', { d: 'M20 17h-7a4 4 0 0 1 0-8h7' }),
      h('circle', { cx: 4, cy: 7, r: 1.4 }),
      h('circle', { cx: 20, cy: 17, r: 1.4 }));
    }

    function BridgeAction({ wide }) {
      return h('button', {
        type: 'button',
        title: 'DSH Bridge 设置',
        'aria-label': '打开 DSH Bridge 设置',
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '7px',
          minHeight: '28px',
          padding: '3px 7px',
          border: 0,
          borderRadius: '7px',
          background: 'transparent',
          color: 'var(--dsw-alias-label-secondary)',
          cursor: 'pointer',
          font: 'inherit',
        },
        onClick: function () { window.open(SETTINGS_URL, '_blank', 'noopener,noreferrer'); },
      }, h(BridgeIcon), wide ? h('span', { style: { fontSize: '12px', whiteSpace: 'nowrap' } }, 'DSH Bridge') : null);
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          ctx.slots.inject('sidebar.footer.action', function () {
            return ctx.slots.register({
              name: 'sidebar.footer.action',
              id: 'dsh-bridge',
              order: 21,
              label: 'DSH Bridge',
            }, BridgeAction);
          });
        } catch {}
      },
    };
  },
});
