# The browser recorder

An extension for Chrome and Edge. You click through your product; it takes a picture before each click,
places a hotspot where you clicked, suggests a caption, and makes a draft demo you can edit.

## Install it

It isn't in the Chrome Web Store yet, so it is loaded by hand once.

1. Open **Recorder** from the menu under your name and download the file.
2. Unzip it into a folder you will keep. The browser reads it from there.
3. Go to `chrome://extensions` (or `edge://extensions`) and switch on **Developer mode**.
4. Choose **Load unpacked** and pick the `recorder` folder from the zip.
5. Pin the recorder to the toolbar, open it, enter your server's address and choose **Connect**.
   A page on your server asks you to approve it.

Your server must use `https://`. Only `http://localhost` is allowed without it.

To disconnect a browser, use **Recorder** in the menu, or **Disconnect** in the extension. A connected
recorder can only make new demos as you. It can't read or change anything else.

## Record

1. Open the page to start from, open the recorder and choose **Start recording**.
2. Click through your product. The toolbar button counts the steps. The recorder's control stays out of your
   way: rest the mouse in the **bottom left corner** of the page to see it.
3. Choose **Finish**. The recording is uploaded and opens in the editor.

- **Wait a moment between clicks.** The browser allows two pictures a second. If you were too quick, the
  toolbar button turns amber for a moment. The step is kept and listed after the upload, so you can check the
  picture.
- **Menus that close when you move away:** press **Alt+Shift+S** to save the screen without clicking.
  Change the keys at `chrome://extensions/shortcuts`.
- **Save the web pages themselves** keeps each page besides its picture, so you can change words and pictures
  later. It needs access to all sites, to fetch the pictures and fonts pages use. See
  [web-pages.md](web-pages.md).
- **Hide parts**, in the control and in the toolbar button's window, leaves out anything you click, on this page and when you come back to it.
- **When a page shows a pop-up window** that blocks the rest of the page, the on-page control may not be
  reachable. Use the toolbar button instead.
- **Another site:** without the "other sites and new tabs" option, recording pauses when you leave the
  site, and the toolbar button shows **!**. Open it and choose **Record this page too**.
- **If the browser crashes,** open the recorder again. It offers to upload what you had.

## What is never recorded

- What you type. Fields show dots while recording, so the text isn't in the pictures. It isn't
  saved anywhere else either: not on your disk, not on the server. (It is held in memory until you
  finish, to recognise it when a page repeats it.)
- The same text where a page repeats it, such as "Hello Maya" after you typed Maya (from three
  characters, option on by default). A short word is only covered where it stands alone, and words that were
  on the page before you typed stay readable.
- Emails, phone numbers and card numbers shown on pages (option on by default). Dates, times, amounts, and
  order and invoice numbers stay readable.
- Forms embedded from another site that the recorder may not look into, such as card forms. They are
  painted over in the pictures; on your screen they stay as they are.
- Page addresses, because they often hold private codes.

**When web pages are saved,** covered details are saved as dots, and fields without what was typed. But the
**whole page** is saved, also the parts further down that no picture shows. Look through it before you publish.

**Always check your demo before you publish.** The recorder can't recognise:

- names, amounts and other private text that you didn't type: use **Hide parts**, or blur in the editor;
- text inside images, videos and drawings (`<canvas>`), such as some charts, maps and spreadsheets;
- private text split over several elements, such as an email where each half is styled differently.

## Permissions

| Permission               | Why                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `activeTab`              | See the current tab, only after you open the recorder on it                                                   |
| `scripting`              | Put the control on the page, hide private text, and notice clicks                                             |
| `storage`                | Keep your connection and choices                                                                              |
| `identity`               | Open the approval page on your server                                                                         |
| All sites (**optional**) | Asked for only if you tick "Keep recording on other sites and in new tabs" or "Save the web pages themselves" |

Recordings stay in the browser until they are uploaded, then they are deleted there. Nothing is sent
anywhere except your own server.

## For developers

```sh
pnpm build:extension                      # apps/extension/.output/recorder and recorder.zip
pnpm --filter @kliki/extension dev        # rebuilds as you edit
```

`pnpm build:web` builds the extension too, so every server offers the version that matches it. The
browser tests use a separate build that starts with access to all sites, because tests can't press the
browser's own permission buttons.
