/*
 * <emerald-logo> — Emerald Flow animated, interactive logo.
 * Framework-free Web Component, registered on import; used by <Logo />.
 *
 * Attributes:
 *   size      — logo mark size in px (default 160)
 *   wordmark  — show "Emerald Flow" text next to the mark
 *
 * Interactions: intro assembly, flowing light on the ribbon, periodic shine,
 * twinkling sparkles, 3D tilt that follows the pointer, facet highlight on
 * hover, and a burst + reassemble on click. Honors prefers-reduced-motion.
 */
(() => {
  if (typeof customElements === 'undefined' || customElements.get('emerald-logo')) return;

  const C: [number, number] = [100, 100]; // centre used for burst directions
  const FACETS: [string, string][] = [
    // crown
    ['30,80 70,50 65,80', '#6EE7B7'],
    ['70,50 65,80 100,80', '#34D399'],
    ['70,50 100,50 100,80', '#A7F3D0'],
    ['100,50 130,50 100,80', '#6EE7B7'],
    ['130,50 100,80 135,80', '#10B981'],
    ['130,50 135,80 170,80', '#059669'],
    // pavilion
    ['30,80 65,80 100,170', '#10B981'],
    ['65,80 100,80 100,170', '#34D399'],
    ['100,80 135,80 100,170', '#059669'],
    ['135,80 170,80 100,170', '#065F46'],
  ];

  const facetSvg = FACETS.map(([pts, fill], i) => {
    const p = pts.split(' ').map(s => s.split(',').map(Number));
    const cx = p.reduce((a, v) => a + v[0], 0) / 3;
    const cy = p.reduce((a, v) => a + v[1], 0) / 3;
    const dx = ((cx - C[0]) * 0.9).toFixed(1);
    const dy = ((cy - C[1]) * 0.9).toFixed(1);
    const r = ((i % 2 ? 1 : -1) * (12 + i * 3));
    return `<polygon class="facet" points="${pts}" fill="${fill}"
      style="--i:${i};--dx:${dx}px;--dy:${dy}px;--r:${r}deg"/>`;
  }).join('');

  const RIB = 'rotate(-14 100 118)';
  const BACK = 'M8,118 A92,24 0 0 1 192,118';
  const FRONT = 'M192,118 A92,24 0 0 1 8,118';
  const STAR = (x: number, y: number, s: number) =>
    `M${x},${y - s} Q${x + s * .15},${y - s * .15} ${x + s},${y} Q${x + s * .15},${y + s * .15} ${x},${y + s} Q${x - s * .15},${y + s * .15} ${x - s},${y} Q${x - s * .15},${y - s * .15} ${x},${y - s}Z`;

  const tpl = document.createElement('template');
  tpl.innerHTML = `
<style>
  :host{display:inline-block;--size:160px;color:inherit;-webkit-tap-highlight-color:transparent}
  .wrap{display:inline-flex;align-items:center;gap:calc(var(--size)*.12);cursor:pointer;user-select:none}
  .tilt{width:var(--size);height:var(--size);transition:transform .25s ease-out;transform-style:preserve-3d;will-change:transform}
  svg{width:100%;height:100%;overflow:visible;filter:drop-shadow(0 calc(var(--size)*.06) calc(var(--size)*.1) rgba(16,185,129,.35));transition:filter .3s}
  .wrap:hover svg{filter:drop-shadow(0 calc(var(--size)*.08) calc(var(--size)*.14) rgba(16,185,129,.6))}

  .facet{transform-box:fill-box;transform-origin:center;stroke:#ECFDF5;stroke-opacity:.35;stroke-width:.8;stroke-linejoin:round;
         transition:transform .6s cubic-bezier(.34,1.56,.64,1),filter .2s;
         animation:fin .8s cubic-bezier(.34,1.56,.64,1) calc(var(--i)*55ms) both}
  .ready .facet{animation:none}
  .facet:hover{filter:brightness(1.25) saturate(1.1)}
  .burst .facet{transition:transform .35s cubic-bezier(.2,.8,.3,1);transform:translate(var(--dx),var(--dy)) rotate(var(--r)) scale(.9)}
  @keyframes fin{from{opacity:0;transform:translate(calc(var(--dx)*1.6),calc(var(--dy)*1.6)) rotate(var(--r)) scale(.5)}}

  .rib{fill:none;stroke-linecap:round}
  .rib-base{stroke:url(#ef-rib);stroke-width:7}
  .back .rib-base{opacity:.45}
  .rib-light{stroke:#F0FDF4;stroke-width:4;stroke-dasharray:14 200;stroke-dashoffset:14;filter:url(#ef-glow)}
  .back .rib-light{opacity:.6;animation:lb var(--flow,3s) linear infinite}
  .front .rib-light{animation:lf var(--flow,3s) linear infinite}
  @keyframes lb{0%{stroke-dashoffset:14}50%,100%{stroke-dashoffset:-100}}
  @keyframes lf{0%,50%{stroke-dashoffset:14}100%{stroke-dashoffset:-100}}
  .draw{stroke-dasharray:100;animation:draw 1s ease-out .45s both}
  .ready .draw{animation:none;stroke-dasharray:none}
  @keyframes draw{from{stroke-dashoffset:100}to{stroke-dashoffset:0}}

  .shine{animation:shine 5s ease-in-out 1.2s infinite}
  @keyframes shine{0%{transform:translateX(0)}28%,100%{transform:translateX(280px)}}

  .star{fill:#fff;transform-box:fill-box;transform-origin:center;animation:tw 2.6s ease-in-out infinite}
  .star.s2{animation-delay:1.3s}
  @keyframes tw{0%,100%{opacity:0;transform:scale(.2) rotate(0)}45%{opacity:1;transform:scale(1) rotate(45deg)}70%{opacity:0;transform:scale(.3) rotate(90deg)}}

  .word{font:800 calc(var(--size)*.3)/1 Inter,'Segoe UI',system-ui,-apple-system,Helvetica,Arial,sans-serif;letter-spacing:-.03em;white-space:nowrap;display:none}
  :host([wordmark]) .word{display:inline-flex;gap:.25em}
  .word span{display:inline-block;animation:up .7s cubic-bezier(.2,.8,.2,1) both}
  .word .w2{animation-delay:.12s;background:linear-gradient(100deg,#047857 0%,#10B981 35%,#A7F3D0 50%,#10B981 65%,#047857 100%);
            background-size:250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;
            animation:up .7s cubic-bezier(.2,.8,.2,1) .12s both,sheen 5s ease-in-out 1.2s infinite}
  .w1{animation-delay:.05s}
  @keyframes up{from{opacity:0;transform:translateY(.35em)}}
  @keyframes sheen{0%{background-position:100% 0}28%,100%{background-position:0% 0}}

  :host([still]) *{animation:none!important;transition:none!important}
  :host([still]) .rib-light,:host([still]) .star,:host([still]) .shine{display:none}
  @media (prefers-reduced-motion:reduce){
    *{animation:none!important;transition:none!important}
    .rib-light,.star,.shine{display:none}
  }
</style>
<div class="wrap" part="wrap">
  <div class="tilt">
    <svg viewBox="0 0 200 200" role="img" aria-label="Emerald Flow">
      <defs>
        <linearGradient id="ef-rib" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#047857"/><stop offset=".5" stop-color="#34D399"/><stop offset="1" stop-color="#065F46"/>
        </linearGradient>
        <linearGradient id="ef-shine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <clipPath id="ef-clip"><polygon points="30,80 70,50 130,50 170,80 100,170"/></clipPath>
        <filter id="ef-glow" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="1.2"/></filter>
      </defs>
      <g class="back" transform="${RIB}">
        <path class="rib rib-base draw" pathLength="100" d="${BACK}"/>
        <path class="rib rib-light" pathLength="100" d="${BACK}"/>
      </g>
      <g class="gem">${facetSvg}</g>
      <g clip-path="url(#ef-clip)" style="pointer-events:none">
        <rect class="shine" x="-90" y="30" width="44" height="160" fill="url(#ef-shine)" transform="skewX(-20)"/>
      </g>
      <g class="front" transform="${RIB}" style="pointer-events:none">
        <path class="rib rib-base draw" pathLength="100" d="${FRONT}"/>
        <path class="rib rib-light" pathLength="100" d="${FRONT}"/>
      </g>
      <path class="star" d="${STAR(160, 46, 9)}"/>
      <path class="star s2" d="${STAR(42, 60, 6)}"/>
    </svg>
  </div>
  <div class="word" part="wordmark"><span class="w1">Emerald</span><span class="w2">Flow</span></div>
</div>`;

  class EmeraldLogo extends HTMLElement {
    $wrap: HTMLElement;
    $tilt: HTMLElement;
    $svg: SVGSVGElement;
    _t?: number;
    _busy = false;
    _mo?: MutationObserver;
    static get observedAttributes() { return ['size']; }
    constructor() {
      super();
      const root = this.attachShadow({ mode: 'open' });
      root.appendChild(tpl.content.cloneNode(true));
      this.$wrap = root.querySelector('.wrap') as HTMLElement;
      this.$tilt = root.querySelector('.tilt') as HTMLElement;
      this.$svg = root.querySelector('svg') as SVGSVGElement;
      this._move = this._move.bind(this);
      this._leave = this._leave.bind(this);
      this._click = this._click.bind(this);
    }
    connectedCallback() {
      this._applySize();
      // Respect the app's own "reduce motion" setting (a .reduce-motion class on an ancestor).
      const still = () => this.toggleAttribute('still', !!this.closest('.reduce-motion'));
      still();
      this._mo = new MutationObserver(still);
      this._mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'], subtree: false });
      this.$wrap.addEventListener('pointermove', this._move);
      this.$wrap.addEventListener('pointerleave', this._leave);
      this.$wrap.addEventListener('click', this._click);
      this._t = window.setTimeout(() => this.$svg.classList.add('ready'), 1700);
    }
    disconnectedCallback() {
      this.$wrap.removeEventListener('pointermove', this._move);
      this.$wrap.removeEventListener('pointerleave', this._leave);
      this.$wrap.removeEventListener('click', this._click);
      clearTimeout(this._t);
      this._mo?.disconnect();
    }
    attributeChangedCallback() { this._applySize(); }
    _applySize() {
      const s = parseFloat(this.getAttribute('size') ?? '') || 160;
      this.style.setProperty('--size', s + 'px');
    }
    _move(e: PointerEvent) {
      if (this.hasAttribute('still')) return;
      const r = this.$tilt.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      const k = 22;
      this.$tilt.style.transform =
        `perspective(700px) rotateY(${(x * k).toFixed(1)}deg) rotateX(${(-y * k).toFixed(1)}deg) scale(1.04)`;
    }
    _leave() { this.$tilt.style.transform = ''; }
    _click() {
      if (this._busy || this.hasAttribute('still')) return;
      this._busy = true;
      this.$svg.classList.add('ready', 'burst');
      this.$svg.style.setProperty('--flow', '0.9s');
      setTimeout(() => this.$svg.classList.remove('burst'), 320);
      setTimeout(() => { this.$svg.style.removeProperty('--flow'); this._busy = false; }, 1600);
      this.dispatchEvent(new CustomEvent('logo-click', { bubbles: true, composed: true }));
    }
  }
  customElements.define('emerald-logo', EmeraldLogo);
})();

export {};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'emerald-logo': import('react').DetailedHTMLProps<import('react').HTMLAttributes<HTMLElement>, HTMLElement> & {
        size?: number | string;
        wordmark?: boolean | '';
      };
    }
  }
}
