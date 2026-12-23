import { page, type Handler } from './page';

/**
 * One of each kind of private text, all in a monospace font, so two texts of
 * the same length take the same space. `v` picks between two sets of values:
 * if hiding works, both look identical in a picture.
 */
export const masks: Handler = ({ query }) => {
  const b = query.get('v') === 'b';
  const v = {
    text: b ? 'Zebra Quill 77' : 'Harbour Moon 4',
    email: b ? 'oskar.vinter@zz.example' : 'maria.jensen@qq.example',
    phone: b ? '+44 20 7946 0911' : '+44 20 7946 0588',
    number: b ? '918273' : '304455',
    date: b ? '2031-11-28' : '2027-04-06',
  };
  const area = (id: string, html: string) =>
    `<div id="${id}" style="height:44px;overflow:hidden">${html}</div>`;
  return {
    body: page(
      'Masks',
      0,
      `<style>*{font-family:monospace!important;caret-color:transparent}</style>
       ${area('text', `<input value="${v.text}">`)}
       ${area('password', `<input type="password" value="${v.text}">`)}
       ${area('number', `<input type="number" value="${v.number}">`)}
       ${area('date', `<input type="date" value="${v.date}">`)}
       ${area('area', `<textarea rows="1">${v.text}</textarea>`)}
       ${area('editable', `<div contenteditable="true">${v.text}</div>`)}
       ${area('email', `<p style="margin:0">Mail <b>${v.email}</b> now</p>`)}
       ${area('phone', `<p style="margin:0">Phone ${v.phone}</p>`)}
       ${area('shadow', '<x-private></x-private>')}
       ${area('svg', `<svg width="400" height="40"><text x="0" y="20">${v.email}</text></svg>`)}
       ${area('picked', `<p style="margin:0">Plan ${v.text}</p>`)}
       ${area('visible', `<p style="margin:0">Plan ${v.text}</p>`)}
       <button>Save</button>
       <script>customElements.define('x-private', class extends HTMLElement { constructor(){ super(); this.attachShadow({mode:'closed'}).innerHTML = '<p style="margin:0">Mail ${v.email}</p>'; } })</script>`,
    ),
  };
};
