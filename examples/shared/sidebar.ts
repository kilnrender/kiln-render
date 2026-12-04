/**
 * Sidebar: a rail of tool icons at the top left and one sheet beside it. Each tool (Render,
 * Labels, Scene, Settings, …) is a tab; clicking its icon opens its sheet, clicking again
 * closes it. One sheet at a time, so panels never stack up over the canvas.
 */

const icon = (body: string, filled = false) =>
  `<svg viewBox="0 0 16 16" aria-hidden="true" ${filled
    ? 'fill="currentColor" fill-rule="evenodd"'
    : 'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"'}>${body}</svg>`;

export const SIDEBAR_ICONS = {
  render: icon('<path d="M2 4h7M13 4h1M2 8h2M8 8h6M2 12h9M14 12h0"/><circle cx="11" cy="4" r="1.6"/><circle cx="6" cy="8" r="1.6"/><circle cx="12.5" cy="12" r="1.6"/>'),
  labels: icon('<rect x="7.4" y="1.8" width="6.8" height="6.8" rx="1.6"/><circle cx="6" cy="10" r="4.2"/>'),
  diagnostics: icon('<path d="M1.5 8.5h3l2-5 3 9 2-4.5h3"/>'),
  scene: icon('<path d="M8 1.8 14 5v6l-6 3.2L2 11V5zM2 5l6 3.2L14 5M8 8.2v6"/>'),
  settings: icon('<path d="M13.01 6.26 14.84 6.5v3l-1.83.24-.24.57 1.13 1.46-2.13 2.13-1.46-1.13-.57.24-.24 1.83h-3l-.24-1.83-.57-.24-1.46 1.13-2.13-2.13 1.13-1.46-.24-.57-1.83-.24v-3l1.83-.24.24-.57-1.13-1.46 2.13-2.13 1.46 1.13.57-.24.24-1.83h3l.24 1.83.57.24 1.46-1.13 2.13 2.13-1.13 1.46zM10.3 8a2.3 2.3 0 1 0-4.6 0 2.3 2.3 0 1 0 4.6 0z"/>', true),
};

export interface SidebarTab {
  /** The sheet's content; filled by the tool */
  readonly body: HTMLElement;
  /** Small count on the icon (e.g. layers shown); null or 0 hides it */
  setBadge(count: number | null): void;
}

export interface Sidebar {
  /**
   * Add a tool. Icons are ordered by `order` (ties keep insertion order); `bottom` puts the
   * icon in the group at the end of the rail (Settings).
   */
  addTab(opts: { id: string; title: string; icon: string; order: number; bottom?: boolean }): SidebarTab;
  /** Open a tool's sheet, or close the sheet (null) */
  open(id: string | null): void;
  /** Open a tool's sheet, or close it if it is open */
  toggle(id: string): void;
}

export function mountSidebar(): Sidebar {
  const el = document.createElement('div');
  el.className = 'ctl-sidebar';

  const rail = document.createElement('nav');
  rail.className = 'ctl-rail';
  rail.setAttribute('aria-label', 'Tools');
  const top = document.createElement('div');
  top.className = 'ctl-rail-group';
  const bottom = document.createElement('div');
  bottom.className = 'ctl-rail-group ctl-rail-bottom';
  rail.append(top, bottom);

  const sheet = document.createElement('section');
  sheet.className = 'ctl-panel ctl-sheet';
  sheet.hidden = true;
  const title = document.createElement('div');
  title.className = 'ctl-sheet-title';
  sheet.append(title);

  el.append(rail, sheet);
  document.body.appendChild(el);

  const tabs = new Map<string, { button: HTMLButtonElement; body: HTMLElement; title: string; order: number }>();
  let openId: string | null = null;

  const open = (id: string | null) => {
    openId = id !== null && tabs.has(id) ? id : null;
    for (const [tabId, tab] of tabs) {
      const active = tabId === openId;
      tab.button.setAttribute('aria-expanded', String(active));
      tab.body.hidden = !active;
    }
    sheet.hidden = openId === null;
    if (openId !== null) title.textContent = tabs.get(openId)!.title;
  };

  return {
    addTab({ id, title: tabTitle, icon: svg, order, bottom: inBottom = false }) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ctl-rail-btn';
      button.title = tabTitle;
      button.setAttribute('aria-label', tabTitle);
      button.setAttribute('aria-expanded', 'false');
      button.innerHTML = svg;
      const badge = document.createElement('span');
      badge.className = 'ctl-rail-badge';
      badge.hidden = true;
      button.append(badge);
      button.addEventListener('click', () => open(openId === id ? null : id));

      const group = inBottom ? bottom : top;
      const next = [...tabs.values()].find(t => t.order > order && t.button.parentElement === group);
      group.insertBefore(button, next?.button ?? null);

      const body = document.createElement('div');
      body.className = 'ctl-panel-body';
      body.hidden = true;
      sheet.append(body);
      tabs.set(id, { button, body, title: tabTitle, order });

      return {
        body,
        setBadge(count) {
          badge.hidden = !count;
          badge.textContent = count ? String(count) : '';
        },
      };
    },
    open,
    toggle: (id) => open(openId === id ? null : id),
  };
}
