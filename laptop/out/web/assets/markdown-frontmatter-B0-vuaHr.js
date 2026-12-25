import{a as e,i as t,r as n}from"./markdown-code-highlight-Cmkxy2ET.js";var r=/^\uFEFF?(---|\+\+\+)\r?\n(?:[\s\S]*?\r?\n)?\1(?:\r?\n|$)/,i=[`yaml`,`toml`];function a(e){let t=e.match(r);if(!t)return null;let n=t[0];return{raw:n,body:e.slice(n.length)}}function o(r){let{raw:i,body:a}=r;if(c(i)!==`\r
`||a.includes(`
`)&&n(a)!==`\r
`)return{body:a,join:e=>s(i,e)};let o=e(a);return{body:o,join:n=>n===o?`${i}${a}`:s(i,t(e(n),`\r
`))}}function s(e,t){return`${!t||e.endsWith(`
`)?e:`${e}${c(e)}`}${t}`}function c(e){return/^[^\n]*\r\n/.test(e)?`\r
`:`
`}function l(e){return e?.raw.replace(/^\uFEFF?(?:---|\+\+\+)\r?\n/,``).replace(/\r?\n(?:---|\+\+\+)\r?\n?$/,``).trim()??``}export{l as i,a as n,o as r,i as t};