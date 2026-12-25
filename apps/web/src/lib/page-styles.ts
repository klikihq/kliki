/** Styles for showcases, hubs and routing pages. Colours come from the theme (see public-page.ts). */
export const pageCss = `
*{box-sizing:border-box}
body{margin:0;font:16px/1.5 var(--font);color:#17161c;background:#fff}
main{max-width:1040px;margin:0 auto;padding:40px 20px 64px}
.widget main{padding:16px 16px 32px}
h1{font-size:2rem;line-height:1.2;margin:0}
.widget h1{font-size:1.25rem}
h2{font-size:1.25rem;margin:36px 0 0}
.logo{height:36px;width:auto;margin-bottom:20px;display:block}
.intro{color:#5b5a66;max-width:640px;margin:10px 0 0;white-space:pre-wrap}
a{color:inherit}
:focus-visible{outline:3px solid #2f6bff;outline-offset:2px}
.demos{list-style:none;padding:0;margin:16px 0 0;display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(min(100%,260px),1fr))}
.demos a{display:block;height:100%;border:1px solid #e4e4e9;border-radius:var(--radius);overflow:hidden;text-decoration:none;font-weight:600}
.demos a:hover span{text-decoration:underline}
.demos img,.demos i{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top;background:#f2f2f5}
.demos span{display:block;padding:14px 16px;overflow-wrap:anywhere}
.find{display:flex;gap:8px;margin-top:20px;max-width:480px}
input[type=search]{flex:1;min-width:0;min-height:44px;padding:0 12px;font:inherit;border:1px solid #8c8b96;border-radius:8px}
button,.button{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border:0;border-radius:var(--radius);background:var(--color);color:var(--on);font:inherit;font-weight:600;cursor:pointer;text-decoration:none}
fieldset{border:0;padding:0;margin:28px 0 0}
legend{font-size:1.125rem;font-weight:600;padding:0;margin-bottom:10px}
.option{display:flex;gap:12px;align-items:center;min-height:48px;padding:10px 16px;margin-top:8px;border:1px solid #8c8b96;border-radius:var(--radius);cursor:pointer;max-width:560px}
.option:has(:checked){border-color:#17161c;box-shadow:0 0 0 1px #17161c}
.option input{width:18px;height:18px;margin:0;accent-color:#17161c}
form button{margin-top:0}
.ask button{margin-top:28px}
.answers{color:#5b5a66;margin:8px 0 0}
.top{display:flex;align-items:center;min-height:48px;padding:0 16px;border-bottom:1px solid #e4e4e9}
.frame{display:block;width:100%;height:calc(100vh - 49px);border:0}
input[type=text],input[type=email],textarea{display:block;width:100%;min-height:44px;padding:10px 12px;font:inherit;border:1px solid #8c8b96;border-radius:8px;resize:vertical}
label{display:block;font-weight:600;margin-bottom:6px}
.chat{max-width:680px}
.turns{list-style:none;padding:0;margin:28px 0 0;display:flex;flex-direction:column;gap:20px}
.turns .q{font-weight:600;overflow-wrap:anywhere}
.turns .a{margin-top:6px;white-space:pre-wrap;overflow-wrap:anywhere}
.turns .from{margin:8px 0 0;font-size:.875rem;color:#5b5a66}
.question,.person{margin-top:28px;display:flex;flex-direction:column;gap:14px;align-items:flex-start}
.question>div,.person>div{width:100%}
.person{padding:20px;border:1px solid #e4e4e9;border-radius:var(--radius)}
.person h2{margin:0}.person p{margin:0;color:#5b5a66}
.note{font-size:.875rem;color:#5b5a66;margin-top:24px}
.said{margin-top:24px;padding:14px 16px;border:1px solid #e4e4e9;border-radius:var(--radius);background:#f7f7f9}
.none{color:#5b5a66;margin-top:28px}
`;
