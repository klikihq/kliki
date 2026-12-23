import { page, type Handler } from './page';

const set = (n: number) =>
  `m=document.getElementById('mark');m.dataset.n=${n};m.style.background='rgb(${20 + n * 20},60,${240 - n * 20})'`;

/** A shop: long scrolling page, a new tab, a hover menu and a card form from another site. */
export const shop: Handler = ({ path }, hosts) => {
  switch (path) {
    case '/':
      return {
        body: page(
          'Shop',
          0,
          `<style>#sub{display:none}#nav:hover #sub{display:block}</style>
           <div id="nav" style="width:200px">Categories<div id="sub"><a href="/lamps">Lamps</a></div></div>
           <label>Sort by <select id="sort" onchange="${set(1)}"><option>Newest</option><option>Price</option></select></label>
           <div style="height:1500px">Scroll down</div>
           <button id="more" onclick="${set(2)}">Show more lamps</button>
           <p><a href="/lamp" target="_blank">Desk lamp</a></p><div style="height:400px"></div>`,
        ),
      };
    case '/lamp':
      return {
        body: page(
          'Desk lamp - Shop',
          3,
          `<h1>Desk lamp</h1>
           <fieldset><legend>Colour</legend><label><input type="radio" name="c" onchange="${set(4)}"> Yellow</label></fieldset>
           <button onclick="${set(5)}">Add to basket</button> <a class="b" href="/pay">Checkout</a>`,
        ),
      };
    case '/pay':
      return {
        body: page(
          'Checkout - Shop',
          6,
          `<h1>Checkout</h1>
           <iframe src="${hosts['card']}/" style="width:420px;height:190px;border:4px solid #888;margin-left:80px"></iframe>
           <p><label>Voucher <input id="v" onfocus="${set(8)}"></label></p>
           <button onclick="${set(9)}">Review order</button>
           <script>addEventListener('message', (e) => { if (e.data === 'saved') { ${set(7)} } })</script>`,
        ),
      };
    default:
      return { body: page('Lamps - Shop', 10, '<h1>Lamps</h1>') };
  }
};

/** The card form, on its own site inside the shop's page. */
export const card: Handler = () => ({
  body: `<!doctype html><title>Card</title><body style="font:16px sans-serif;margin:16px">
    <label>Card number <input id="n" autocomplete="cc-number" inputmode="numeric"></label><br><br>
    <button onclick="parent.postMessage('saved','*')">Save card</button></body>`,
});
