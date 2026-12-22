// A same-origin, framework-free custom element. One browsing context per editor:
// no CSS bleed, shared history, global keyboard capture or model cancellation.
// The portable builder supplies the same editor as an inline document.
const packed = null;
const entry = new URL('./index.html', import.meta.url);
export class PeelRoom extends HTMLElement {
  #frame;
  #api;
  #done;
  #fail;
  #makePromise() {
    this.ready = new Promise((ok, fail) => {
      this.#done = ok;
      this.#fail = fail;
    });
    this.ready.catch(() => {});
  }
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.#makePromise();
  }
  connectedCallback() {
    if (this.#frame) return;
    const frame = (this.#frame = document.createElement('iframe'));
    const options = new URLSearchParams({ embed: '1' });
    for (const key of ['example', 'collapse']) if (this.hasAttribute(key)) options.set(key, '1');
    const name = this.getAttribute('storage');
    if (name) options.set('store', name);
    frame.title = this.getAttribute('label') || 'Peelroom image editor';
    frame.allow = 'clipboard-read; clipboard-write';
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0;color-scheme:dark';
    frame.addEventListener(
      'load',
      () => {
        if (this.#frame !== frame) return;
        try {
          const win = frame.contentWindow;
          const connect = () => {
            if (this.#frame !== frame) return;
            this.#api = win.peelroom;
            win.document.getElementById('peelroom').addEventListener('peelroom:change', (event) => {
              this.dispatchEvent(
                new CustomEvent('peelroom:change', { detail: { ...event.detail }, bubbles: true })
              );
            });
            this.#done(this.#api);
            this.dispatchEvent(new CustomEvent('peelroom:ready', { bubbles: true }));
          };
          if (win.peelroom?.inspect) connect();
          else if (win.Peel?.mount) win.addEventListener('peelroom:ready', connect, { once: true });
          else this.#fail(new Error('The embedded editor failed to load.'));
        } catch {
          this.#fail(new Error('Serve the Peelroom files from the host page’s origin.'));
        }
      },
      { once: true }
    );
    if (packed) {
      // Only URLSearchParams-encoded data goes in the attribute.
      frame.srcdoc = packed.replace(
        '<main id="peelroom"',
        '<main id="peelroom" data-options="' + options + '"'
      );
    } else {
      const url = new URL(entry);
      url.search = options.toString();
      frame.src = url.href;
    }
    this.shadowRoot.replaceChildren(frame);
  }
  disconnectedCallback() {
    this.#fail(new DOMException('Editor detached', 'AbortError'));
    this.#api?.destroy();
    this.#frame?.remove();
    this.#frame = this.#api = null;
    this.#makePromise();
  }
}
if (!customElements.get('peel-room')) customElements.define('peel-room', PeelRoom);
