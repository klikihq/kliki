# Saved web pages

A step can hold a copy of a web page instead of a picture of it. Its text stays text: change a name or number,
hide a part, replace a picture, or make things links. How to edit them is in the [guide](guide.md#saved-web-pages).

## Make them

1. Open the [browser recorder](extension.md) and tick **Save the web pages themselves**. The browser asks for access
   to all sites, because pages load pictures and fonts from many places.
2. Record as usual. Every step keeps its picture too, so you can switch with **Use the picture instead** and
   **Go back to the web page**.

[Record with AI](prompt-recording.md) always saves the pages, beside the pictures. The desktop recorder and uploads
make pictures; in those you can [change words](guide.md#change-words-in-a-screenshot) too.

## What is in a copy

What the page showed at that moment: texts, pictures, fonts, styles, open menus, scroll positions, web components, and
pages embedded in it. Its scripts are left out, so nothing on it does anything until you make it a link.

- **The whole page is saved, also what isn't in view.** Look through it with **Find on this page** and hide what
  others shouldn't see.
- What you typed and what you covered while recording are saved as dots. "Record with AI" keeps the texts of the
  approved plan in fields; everything else in fields is left out.
- A copy is always laid out at the window size it was recorded in and scaled to fit, also on phones.

## How close copies are

Tested on 25 December 2026 with the real recorder in Chromium, signed out, in a window of about 1280 × 800. The number is
the share of pixels in the visible part that clearly differ from the page itself. These sites change all the time, so
expect other numbers on another day.

| Site                     | Differs | What is different                                         |
| ------------------------ | ------- | --------------------------------------------------------- |
| Wikipedia                | 0.0%    |                                                           |
| GitHub, a project        | 0.0%    |                                                           |
| MDN                      | 0.2%    | Some links lack their underline                           |
| Hacker News              | 0.0%    |                                                           |
| Stripe                   | 27.3%   | The moving 3D wave is missing                             |
| BBC News                 | 0.0%    | Its consent window, a page of another site, is copied too |
| OpenStreetMap            | 70.5%   | The map tiles say "Access blocked"                        |
| GOV.UK                   | 0.0%    |                                                           |
| Shoelace, web components | 0.2%    |                                                           |
| Tailwind CSS             | 0.0%    |                                                           |
| Grafana Play             | 1.8%    | It was still loading                                      |
| YouTube, search results  | 0.3%    |                                                           |
| Ant Design, a table      | 0.0%    |                                                           |
| Allbirds, a Shopify shop | 0.0%    |                                                           |
| Excalidraw               | 1.1%    | The handwriting is an ordinary font                       |

**Known failures**

- **3D and film-like drawings (WebGL)** are left out, such as the coloured wave on Stripe. Ordinary drawings and charts are
  kept as a picture, unless they show pictures from another site.
- **Films** become a still picture. Those from another site may stay empty.
- **Pictures a site gives only to its own pages.** The recorder fetches files once more for the copy. The map tiles of
  OpenStreetMap then say "Access blocked". The same can happen with pictures whose address works only once.
- **Fonts a script loads** without a style sheet, such as the handwriting in Excalidraw, become an ordinary font.
- **Movement** stands still at the moment of the click. What was half faded in stays so.
- **Embedded pages the recorder may not look into**, such as card forms, stay empty.
- **Very big pages:** over 60,000 elements, 20 MB or 400 pictures and fonts, or files over 8 MB. A page that is too big keeps
  its picture; files over the limits are missing.

The editor says which of these it noticed. It can't notice all of them, so compare the copy with the page.

Not tested: Safari and Firefox as viewers, pages in right-to-left languages, and sites behind a sign-in.

To repeat the test, run `pnpm --filter @kliki/e2e run test:sites` with an internet connection. It writes the table and puts
the page and its copy side by side in `e2e/test-results-sites/pictures`.

## Why it is safe

A copied page comes from somewhere else, so Kliki treats it as hostile:

- The **server** cleans it when it arrives, and again on every import. Only known elements, attributes and styles stay.
  Scripts, event handlers, forms that send, `javascript:` addresses and everything on other sites are dropped. Files must
  really be pictures or fonts.
- It is **shown in a closed frame**: `sandbox="allow-scripts"` without `allow-same-origin`. The browser gives the frame
  an origin of its own that shares nothing with Kliki: no cookies, no sign-in, no access to the page around it.
- The frame's own **content security policy** allows one script, ours, and only files from this server through signed links.
  It can't send anything anywhere.
- Kliki's page and the frame talk through a private message channel, and every answer is checked.

Serving copies from a separate domain, as a second wall, isn't built yet.
