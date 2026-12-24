/**
 * Embed script for other websites.
 *
 *   <script src="https://YOUR-SERVER/embed.js" async></script>
 *   Inline:  <div data-demo-inline="https://YOUR-SERVER/embed/ID"></div>
 *   Pop-up:  <button data-demo-popup="https://YOUR-SERVER/embed/ID">See how</button>
 *   Button:  <div data-demo-button="https://YOUR-SERVER/embed/ID" data-label="Watch the demo"></div>
 *
 * The address of a showcase (…/embed/p/ID) works in all three as well, as a demo hub.
 *
 * Only demos from the server the script came from are opened. Styles are set
 * through element.style, so a strict content security policy on the host page
 * doesn't break it.
 */
import { HEIGHT_MESSAGE } from './types';

type Style = Partial<Record<keyof CSSStyleDeclaration, string>>;

(() => {
  const script = document.currentScript as HTMLScriptElement | null;
  if (!script?.src) return;
  const origin = new URL(script.src).origin;
  const marker = '__demoEmbed';
  const w = window as unknown as Record<string, boolean>;
  if (w[marker]) return;
  w[marker] = true;

  const style = (node: HTMLElement, values: Style) => Object.assign(node.style, values);

  function demoUrl(value: string | null): string | null {
    if (!value) return null;
    try {
      const url = new URL(value, origin);
      return url.origin === origin && url.pathname.startsWith('/embed/') ? url.href : null;
    } catch {
      return null;
    }
  }

  /** A page with several demos scrolls by itself, so it gets a fixed, larger size. */
  const isHub = (src: string) => new URL(src).pathname.startsWith('/embed/p/');

  function frame(src: string, title: string): HTMLIFrameElement {
    const iframe = document.createElement('iframe');
    iframe.src = src;
    iframe.title = title;
    iframe.loading = 'lazy';
    iframe.allow = 'fullscreen';
    iframe.setAttribute('allowfullscreen', '');
    style(iframe, {
      display: 'block',
      width: '100%',
      height: isHub(src) ? '80vh' : '480px',
      border: '0',
      colorScheme: 'normal',
    });
    return iframe;
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== origin) return;
    const data = event.data as { type?: unknown; height?: unknown } | null;
    if (!data || data.type !== HEIGHT_MESSAGE || typeof data.height !== 'number') return;
    const height = Math.max(120, Math.min(5000, Math.round(data.height)));
    for (const iframe of document.querySelectorAll('iframe')) {
      if (iframe.contentWindow === event.source) iframe.style.height = `${height}px`;
    }
  });

  function title(node: Element): string {
    return node.getAttribute('data-title') || node.textContent?.trim() || 'Interactive demo';
  }

  function openDialog(src: string, label: string, opener: HTMLElement) {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label', label);
    style(dialog, {
      width: 'min(1100px, 94vw)',
      maxWidth: '94vw',
      maxHeight: '92vh',
      padding: '0',
      border: '0',
      borderRadius: '14px',
      overflow: 'auto',
      background: '#fff',
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close');
    style(close, {
      position: 'sticky',
      top: '0',
      float: 'right',
      zIndex: '1',
      width: '44px',
      height: '44px',
      border: '0',
      borderRadius: '50%',
      background: 'rgba(255,255,255,0.9)',
      font: '28px/1 sans-serif',
      cursor: 'pointer',
    });
    close.addEventListener('click', () => dialog.close());
    dialog.append(close, frame(src, label));
    dialog.addEventListener('close', () => {
      dialog.remove();
      opener.focus();
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    document.body.append(dialog);
    dialog.showModal();
  }

  function setup() {
    for (const node of document.querySelectorAll<HTMLElement>('[data-demo-inline]')) {
      const src = demoUrl(node.getAttribute('data-demo-inline'));
      if (!src || node.querySelector('iframe')) continue;
      node.append(frame(src, title(node) || 'Interactive demo'));
    }
    for (const node of document.querySelectorAll<HTMLElement>('[data-demo-popup]')) {
      const src = demoUrl(node.getAttribute('data-demo-popup'));
      if (!src || node.dataset['demoReady']) continue;
      node.dataset['demoReady'] = '1';
      node.addEventListener('click', (event) => {
        event.preventDefault();
        openDialog(src, title(node), node);
      });
    }
    for (const node of document.querySelectorAll<HTMLElement>('[data-demo-button]')) {
      const src = demoUrl(node.getAttribute('data-demo-button'));
      if (!src || node.dataset['demoReady']) continue;
      node.dataset['demoReady'] = '1';
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = node.getAttribute('data-label') || 'Watch the demo';
      style(button, {
        position: 'fixed',
        right: '20px',
        bottom: '20px',
        zIndex: '2147483000',
        minHeight: '48px',
        padding: '0 20px',
        border: '0',
        borderRadius: '24px',
        background: node.getAttribute('data-color') || '#17161c',
        color: node.getAttribute('data-text-color') || '#fff',
        font: '600 15px/1 system-ui, sans-serif',
        boxShadow: '0 6px 20px rgba(0,0,0,0.25)',
        cursor: 'pointer',
      });
      button.addEventListener('click', () =>
        openDialog(src, button.textContent || 'Interactive demo', button),
      );
      node.append(button);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup);
  else setup();
})();
