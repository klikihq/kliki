# Video studio prototype

A 26-second film made from saved web pages, to judge the look before building the real feature. It
isn't part of Kliki and nothing uses it.

The screens in `screens.ts` are samples. `pieces.ts` takes a saved page apart, `stage.ts` draws the
pieces in 3D, `story.ts` says what happens when, and `main.ts` makes the MP4.

    node render.mjs <fonts> <out> stills 1.2,9.4,19
    node render.mjs <fonts> <out> film 60,1

`<fonts>` holds `BricolageGrotesque.woff2` and `Manrope.woff2` (both under the Open Font License).
The last numbers are stills per second, and moments per still. More than one moment was meant as
motion blur, but with only a few it shows as double pictures, so 60 stills a second look better.
