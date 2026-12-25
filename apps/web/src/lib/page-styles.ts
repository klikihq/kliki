/** Styles for showcases, hubs and routing pages. Colours come from the theme (see public-page.ts). */
export const pageCss = `
*{box-sizing:border-box}
:root{--tap:36px}
@media (pointer:coarse){:root{--tap:44px}}
body{margin:0;font:15px/1.5 var(--font);color:#17161c;background:#fff}
main{max-width:1072px;margin:0 auto;padding:40px 20px 64px}
.widget main{padding:16px 16px 32px}
h1{font-size:2rem;line-height:1.2;margin:0;letter-spacing:-.01em;overflow-wrap:anywhere}
.widget h1{font-size:1.125rem}
h2{font-size:1.1875rem;line-height:1.4;margin:36px 0 0}
.bar{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:56px;padding:10px max(20px,calc((100% - 1032px)/2));border-bottom:1px solid #e4e4e9}
.logo{height:28px;width:auto;max-width:50%;object-fit:contain;display:block}
.kp-made{margin:0;font-size:.8125rem;color:#5b5a66}
.kp-made a{display:inline-flex;align-items:center;gap:6px;min-height:24px;color:inherit;text-decoration:none}
.kp-made svg{height:14px;width:auto}
.intro{color:#5b5a66;max-width:640px;margin:10px 0 0;white-space:pre-wrap}
a{color:inherit}
:focus-visible{outline:3px solid #2f6bff;outline-offset:2px}
.demos{list-style:none;padding:0;margin:16px 0 0;display:grid;gap:24px;grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr))}
.demos li{position:relative}
.demos a{display:block;text-decoration:none;font-weight:600;border-radius:var(--radius)}
.demos a:hover span{text-decoration:underline}
.demos b{position:relative;display:block;aspect-ratio:16/10;overflow:hidden;background:#f2f2f5;border:1px solid #e4e4e9;border-radius:var(--radius);transition:box-shadow .15s}
.demos img{display:block;width:100%;height:100%;object-fit:cover;object-position:top}
.demos svg{position:absolute;right:12px;bottom:12px;width:36px;height:36px;padding:9px;border-radius:50%;background:var(--color);fill:var(--on)}
.demos a:hover b{box-shadow:0 8px 24px rgb(23 22 28/.12)}
.demos span{display:block;padding:10px 0 0;overflow-wrap:anywhere}
.demos p{margin:2px 0 0;font-size:.8125rem;color:#5b5a66}
.widget .demos{gap:4px;grid-template-columns:1fr}
.widget .demos li{min-height:72px;padding:8px 8px 8px 108px;border-radius:8px}
.widget .demos li:hover{background:#f7f7f9}
.widget .demos li:focus-within{outline:3px solid #2f6bff}
.widget .demos a{outline:0}
.widget .demos a::after{content:"";position:absolute;inset:0}
.widget .demos b{position:absolute;left:8px;top:8px;width:88px;border-radius:6px}
.widget .demos svg{right:4px;bottom:4px;width:20px;height:20px;padding:4px}
.widget .demos span{padding:4px 0 0}
.find{display:flex;gap:8px;margin-top:20px;max-width:480px}
input[type=search]{flex:1;min-width:0;min-height:var(--tap);padding:0 12px;font:inherit;border:1px solid #8c8b96;border-radius:8px}
button,.button{display:inline-flex;align-items:center;min-height:var(--tap);padding:0 16px;border:0;border-radius:8px;background:#17161c;color:#fff;font:inherit;font-weight:500;cursor:pointer;text-decoration:none}
.ask{max-width:560px;margin-top:32px}
.ask h2{margin:8px 0 16px;font-size:1.5rem;line-height:1.3;overflow-wrap:anywhere}
.option{display:flex;gap:12px;align-items:center;justify-content:space-between;width:100%;min-height:52px;padding:10px 16px;margin-top:10px;border:1px solid #8c8b96;border-radius:var(--radius);background:#fff;color:inherit;text-align:left;overflow-wrap:anywhere}
.option:hover{border-color:#17161c;background:#f7f7f9}
.answers{color:#5b5a66;margin:8px 0 0}
.top{display:flex;align-items:center;min-height:48px;padding:0 16px;border-bottom:1px solid #e4e4e9}
.frame{display:block;width:100%;height:calc(100vh - 49px);border:0}
input[type=text],input[type=email],textarea{display:block;width:100%;min-height:var(--tap);padding:8px 12px;font:inherit;border:1px solid #8c8b96;border-radius:8px;resize:vertical}
label{display:block;font-weight:500;margin-bottom:6px}
.chat{max-width:680px;margin:0 auto}
.turns{list-style:none;padding:0;margin:28px 0 0;display:flex;flex-direction:column;gap:20px}
.turns li{display:flex;flex-direction:column;align-items:flex-start}
.turns .q{align-self:flex-end;max-width:85%;padding:10px 14px;border-radius:12px;background:#f2f2f5;overflow-wrap:anywhere}
.turns .a{margin-top:16px;white-space:pre-wrap;overflow-wrap:anywhere}
.turns .from{margin:10px 0 0;padding:10px 14px;border:1px solid #e4e4e9;border-radius:8px;font-size:.875rem;color:#5b5a66;overflow-wrap:anywhere}
.question,.person{margin-top:28px;display:flex;flex-direction:column;gap:14px;align-items:flex-start}
.question>div,.person>div{width:100%}
.person{padding:20px;border:1px solid #e4e4e9;border-radius:12px}
.person h2{margin:0}.person p{margin:0;color:#5b5a66}
.note{font-size:.8125rem;color:#5b5a66;margin-top:24px}
.said{margin-top:24px;padding:12px 16px;border:1px solid #e4e4e9;border-radius:8px;background:#f7f7f9}
.none{color:#5b5a66;margin-top:28px}
`;
