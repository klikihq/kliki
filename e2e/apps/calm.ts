import { page, type Handler } from './page';

/**
 * Changes with every click, has an embedded page that can't be opened (so nothing can mask
 * it), and shows its two "pages" in the same elements, as many apps do.
 */
export const calm: Handler = () => ({
  body: page(
    'Calm',
    0,
    `<iframe id="closed" src="http://127.0.0.1:1/" style="width:300px;height:120px;border:0"></iframe>
     <p><button id="more">Load more</button> <span id="n">0</span></p>
     <label>Search <input id="q"></label>
     <p><button>Marketing plan</button> <button id="echo">Nothing yet</button></p>
     <p class="part">Quarterly figures, 2025-2026</p>
     <p><button id="go">Other page</button></p>
     <script>
       let n = 0;
       more.onclick = () => { window.n.textContent = String(++n); };
       q.oninput = () => { echo.textContent = 'About ' + q.value; };
       go.onclick = () => { history.pushState({}, '', '/other'); document.querySelector(".part").textContent = 'Opening hours'; };
     </script>`,
  ),
});
