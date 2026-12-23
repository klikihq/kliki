# Making a demo

A demo is a series of screenshots. Each screenshot is a step, with a caption and, if you like, a
hotspot that shows the viewer where to click. Viewers click through it in their browser.

## 1. Start a demo

On your workspace's page, choose **New demo**. You need to be an editor, admin or owner.

To bring in a demo someone exported, choose **Import file** and pick the `.html` file. It becomes a
new draft in your workspace and takes your workspace's theme.

**The quickest way is to record.** With the [browser recorder](extension.md) you click through your
product and get a draft with a picture, hotspot and caption for each click. The rest of this page
works the same for recorded demos.

## 2. Add screenshots

Drop images onto the editor, paste one from the clipboard, or choose **Add screenshots**. PNG,
JPEG and WebP are accepted, up to 20 MB each. Each image becomes a step.

Reorder steps by dragging them in the list on the left, or select one and press **Alt + ↑/↓**.

## 3. Captions and hotspots

Select a step, then:

- type a **caption** on the right: what the viewer should do or notice;
- **click** the screenshot where the viewer should click, or **drag** to draw the hotspot. Drag the
  hotspot or its corners to adjust it. With the hotspot selected, arrow keys move it and
  Shift + arrow keys resize it;
- pick the hotspot **style** and where the caption sits, or keep the workspace default.

A step without a hotspot shows a **Next** button instead. You can change that button's text.

## 4. Hide private details

Under **Hide sensitive information**, choose **Mark areas** and drag over names, emails or anything
else private. Then choose **Blur** or **Cover with a box**.

This changes the stored image for good. The original is deleted and can't be brought back by undo,
by restoring a version, or by anyone else. Every step, version and published demo that uses the
screenshot shows the changed image.

## 5. The end screen

Select **End screen** at the bottom of the step list to write a closing message and, optionally, a
button that links to your site (links must start with `https://`). Here you can also turn on
**autoplay**, which moves to the next step after a few seconds.

## Saving and undo

Changes save by themselves; the top bar shows whether they are saved. If you lose your connection,
keep working: changes are sent when you're back. Don't close the tab while it says
"Unsaved changes".

**⌘Z / Ctrl+Z** undoes and **⇧⌘Z / Ctrl+Y** redoes. Press **?** to see every shortcut.

## Ask questions with a form

Any step, and the end screen, can have a form: select it, then **Add a form**. Questions can be text,
email, phone, a choice or a consent tick box. Tick **Viewers must send it to go on** to hold people at
that step. Answers appear under **Leads**.

## Use people's own details

Write `{{first_name}}` (or any name you like) in a caption, button or end message. The value comes
from a tracked link, or from an answer when a question's **Use the answer as** has the same name. Give
each one a fallback under **Variables**; it is shown to everyone else.

## 6. Preview and publish

**Preview** shows the demo exactly as viewers will see it. Only members of your workspace can open
the preview.

**Publish** creates a link. Until you publish, nobody outside your workspace can see the demo. Each
time you publish, a fixed copy is kept; later edits don't change what viewers see until you choose
**Publish changes**.

In **Share → Link settings** you can:

- keep it **only for people with the link** (the default) or make it **public**, so search engines
  may list it;
- set a **password** viewers must enter;
- choose a date when the link **expires**;
- limit it to certain **email addresses**. Viewers get a code by email to prove an address is theirs.
  This needs email to be set up on the server.

**Tracked links**, further down, are links for one person or place. Each can carry its own values for
your variables, and Results shows who came by it. The link's name is never visible to viewers.

**Unpublish** stops the link and every embed. Your draft and versions are kept.

## Versions

**Versions** lists every published copy. **Restore into editor** puts an old version back into your
draft (undo brings back what you had). **Make live** shows an old version at the link without
changing your draft.

## 7. Put it on your website

**Share → Embed** gives you code for any website, React, WordPress, Shopify or Webflow, in three
forms: in the page, a pop-up from your own button, or a floating button.

By default any website can show your demos. To allow only your own sites, an admin adds them in
**Settings → Embedding**.

## 8. Download a file

**Share → Download HTML file** gives you one file that plays offline in any browser, without this
server. It holds your latest saved draft, and anyone can import it again. The file format is
described in [demo-format.md](demo-format.md). Forms are left out, and the file reports nothing back.

## 9. See the results

**Results**, on each demo, shows views, visitors, how many finished, where people stop, and single
visits step by step. Your own visits don't count while you're signed in. What each number means and
what is stored is in [analytics.md](analytics.md).

**Leads** lists every form answer. Both can be downloaded as CSV. To send answers to another tool as
they come in, an admin adds a [webhook](webhooks.md) in Settings.

## The look of your demos

Admins choose the colour, font, corner roundness, default hotspot style and logo in
**Settings → Demo appearance**. They apply to every demo in the workspace, including ones already published.

## On phones

Published demos and embeds work on phones and tablets: viewers tap the hotspot or the Next button.
The editor is made for a computer.
