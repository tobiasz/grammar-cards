// Stand-ins for the Home Assistant elements the cards use, for every demo page: <ha-card> (the card's box, styled by
// the same theme variables) and <ha-icon> (an `mdi:` icon, its path fetched from the Material Design Icons package on
// jsDelivr and drawn in the current colour; nothing is drawn when the fetch fails).

class HaCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = `<style>
      :host {
        display: block; position: relative; box-sizing: border-box;
        background: var(--ha-card-background, var(--card-background-color, #fff));
        color: var(--primary-text-color);
        border-radius: var(--ha-card-border-radius, 12px);
        border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
        box-shadow: var(--ha-card-box-shadow, none);
        padding: var(--ha-card-padding, 0);
      }
    </style><slot></slot>`;
  }
}

const ICONS = 'https://cdn.jsdelivr.net/npm/@mdi/svg@7.4.47/svg/';
const paths = new Map();

// The icon's path from the package's SVG file (only the path is kept), fetched once per name.
function iconPath(name) {
  if (!paths.has(name)) {
    paths.set(
      name,
      fetch(`${ICONS}${encodeURIComponent(name)}.svg`)
        .then((r) => (r.ok ? r.text() : ''))
        .then(
          (text) =>
            new DOMParser().parseFromString(text, 'image/svg+xml').querySelector('path')?.getAttribute('d') ?? '',
        )
        .catch(() => ''),
    );
  }
  return paths.get(name);
}

class HaIcon extends HTMLElement {
  static observedAttributes = ['icon'];

  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = `<style>
      :host { display: inline-flex; width: var(--mdc-icon-size, 24px); height: var(--mdc-icon-size, 24px); }
      svg { width: 100%; height: 100%; fill: currentColor; }
    </style><svg viewBox="0 0 24 24" aria-hidden="true"><path></path></svg>`;
  }

  attributeChangedCallback() {
    const icon = this.getAttribute('icon') || '';
    this.title = icon;
    const path = this.shadowRoot.querySelector('path');
    path.removeAttribute('d');
    if (!icon.startsWith('mdi:')) return;
    void iconPath(icon.slice(4)).then((d) => {
      if (d && this.getAttribute('icon') === icon) path.setAttribute('d', d);
    });
  }

  set icon(value) {
    this.setAttribute('icon', value || '');
  }

  get icon() {
    return this.getAttribute('icon') || '';
  }
}

if (!customElements.get('ha-card')) customElements.define('ha-card', HaCard);
if (!customElements.get('ha-icon')) customElements.define('ha-icon', HaIcon);
