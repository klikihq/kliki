# Assistant for visitors

A page where visitors ask questions about your product. AI answers from the demos and facts you choose. It has its own
address and can be put into your site as a frame. An admin sets it up under **Assistant**; AI has to be set up under
**Settings → AI** first.

## What it may use

- **Demos you tick**, and only what is published: titles, captions and spoken words. Pictures aren't read. Demos with a
  password, a list of approved addresses or an end date that has passed are never used.
- **Facts you write**, such as prices or support hours. The assistant may tell visitors everything in them.

Up to about 40,000 characters go with a question. If you have more, those that share the most words with it are used.

## How answers are checked

The AI must quote what its answer rests on. Before a visitor sees the answer, the server checks that:

1. each quote really stands in one of your texts,
2. each number, currency and link in the answer does too,
3. a second AI question confirms that the answer adds nothing.

If any of that fails, the visitor reads that it doesn't know, and can leave an address for a person.

**This makes invented answers unlikely, not impossible.** Read the questions now and then. The checks were tested with a
stand-in that lies on purpose; how often a real model answers well was not measured.

## Cost

Each answer takes up to two AI calls. You set the most answers in a day, and the monthly AI limit counts too. One
address can ask 6 questions a minute and 60 a day.

## Privacy

The page says that AI answers and that questions are stored. Questions, and your chosen texts, go to the AI provider you
set up. The server stores questions and answers without the visitor's IP address, and sets no cookies. Members who can
see leads can read them. Questions are deleted with visits, those with an email address with answers to forms, by the
times under **Settings → Viewer privacy**. Deleting a person deletes their questions with an address too.
