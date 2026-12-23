import { page, type Handler } from './page';

/** A help desk: every click loads a new page from the server. */
export const desk: Handler = ({ path, form }) => {
  switch (path) {
    case '/':
      return {
        body: page('Desk', 0, `<h1>Desk</h1><a class="b" href="/login">Sign in</a>`),
      };
    case '/login':
      return {
        body: page(
          'Sign in - Desk',
          1,
          `<h1>Sign in</h1><form method="post" action="/session">
           <label>Work email <input name="email" type="email" autocomplete="username"></label>
           <label>Password <input name="password" type="password"></label>
           <button>Continue</button></form>`,
        ),
      };
    case '/session':
      return { body: '', redirect: '/inbox' };
    case '/inbox':
      return {
        body: page(
          'Inbox (2) - Desk',
          2,
          `<h1>Inbox</h1><p>Signed in as ada.agent@desk.example</p>
           <ul><li><a href="/ticket">Printer is on fire</a> from maya.lind@customer.example</li></ul>
           <a class="b" href="/reports">Reports</a>`,
        ),
      };
    case '/ticket':
      return {
        body: page(
          'Printer is on fire - Desk',
          3,
          `<h1>Printer is on fire</h1><p>Call me on +44 20 7946 0958.</p>
           <form method="post" action="/reply"><label>Your reply <textarea name="reply"></textarea></label>
           <label><input type="checkbox" name="close"> Close the ticket</label>
           <button>Send reply</button></form>`,
        ),
      };
    case '/reply':
      // Repeats what was typed, as real products do.
      return {
        body: page(
          'Reply sent - Desk',
          4,
          `<h1>Reply sent</h1><p>You wrote: <a href="/inbox2">${(form.get('reply') ?? '').replace(/[<>&"]/g, '')}</a></p>
           <a class="b" href="/inbox2">Back to inbox</a>`,
        ),
      };
    case '/inbox2':
      return {
        body: page(
          'Inbox (0) - Desk',
          5,
          `<h1>All done</h1><a class="b" href="/reports">Reports</a>`,
        ),
      };
    default:
      return { body: page('Reports - Desk', 6, `<h1>Reports</h1><a class="b" href="/">Home</a>`) };
  }
};
