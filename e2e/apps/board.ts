import { markColour, page, type Handler } from './page';

const script = `
const colours = ${JSON.stringify(Array.from({ length: 11 }, (_, n) => markColour(n)))};
let n = 0;
const step = (to) => { n = to; const m = document.getElementById('mark'); m.dataset.n = n; m.style.background = 'rgb(' + colours[n].join() + ')'; };
const view = document.getElementById('view');

// A custom element with a shadow root nobody else can open.
customElements.define('board-button', class extends HTMLElement {
  connectedCallback() {
    if (this.done) return; this.done = true;
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>button{font:16px sans-serif;padding:10px 14px}</style><button><span>' + this.getAttribute('text') + '</span></button>';
  }
});

const views = {
  boards() { view.innerHTML = '<h1>Boards</h1><board-button id="new" text="New board"></board-button>';
    document.getElementById('new').onclick = () => { step(1); document.getElementById('dialog').showModal(); }; },
  board(name) { view.innerHTML = '<h1></h1><div role="tablist"><button role="tab" id="t1">Tasks</button><button role="tab" id="t2">People</button></div><div id="panel"></div><button id="menu" aria-haspopup="menu">More</button><div id="items" role="menu" hidden><button role="menuitem" id="arch">Archive done tasks</button></div>';
    view.querySelector('h1').textContent = name;
    const panel = document.getElementById('panel');
    panel.innerHTML = '<button id="add" aria-label="Add a task"><svg width="20" height="20"><path d="M10 2v16M2 10h16" stroke="black"/></svg></button><ul id="list"></ul>';
    document.getElementById('add').onclick = () => { step(4); const li = document.createElement('li'); li.innerHTML = '<div contenteditable="true" aria-label="Task name" style="border:1px solid #999;padding:8px"></div>'; document.getElementById('list').append(li); li.firstChild.onpointerdown = () => setTimeout(() => step(5)); };
    document.getElementById('t2').onclick = () => { step(6); history.pushState({}, '', '/board/people'); document.title = 'People - Board'; panel.innerHTML = '<p>Owner: noor.haddad@board.example</p><label><input type="checkbox" id="notify"> Notify everyone</label>'; document.getElementById('notify').onchange = () => step(7); };
    // Opens as the button goes down, before any click event.
    document.getElementById('menu').onpointerdown = () => { document.getElementById('items').hidden = false; step(8); };
    document.getElementById('arch').onclick = () => { step(9); document.getElementById('items').hidden = true; };
  },
};
document.getElementById('create').onclick = () => {
  const name = document.getElementById('name').value;
  document.getElementById('dialog').close(); step(3);
  history.pushState({}, '', '/board/1'); document.title = name + ' - Board'; views.board(name);
};
document.getElementById('name').onpointerdown = () => setTimeout(() => step(2));
views.boards();
`;

/** A task board: one page that rewrites itself. */
export const board: Handler = () => ({
  body: page(
    'Boards',
    0,
    `<div id="view"></div>
     <dialog id="dialog"><h2>New board</h2><label for="name">Board name</label><input id="name">
     <button id="create">Create board</button></dialog><script>${script}</script>`,
    // The usual grey behind a dialog would change the colour of the square.
    '<style>dialog::backdrop{background:transparent}</style>',
  ),
});
