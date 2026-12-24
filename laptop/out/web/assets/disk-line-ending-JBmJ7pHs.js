function e(e,t){let n=0;for(let r=e.indexOf(t);r!==-1;r=e.indexOf(t,r+t.length))n++;return n}function t(t){if(!t.includes(`\r`))return t.includes(`
`)?`
`:null;let n=e(t,`\r`);return n>(n+e(t,`
`)-e(t,`\r
`))/2?`\r
`:`
`}var n=new WeakMap;function r(e,r){let i=n.get(e);if(i?.content===r)return i.eol;let a=t(r);return n.set(e,{content:r,eol:a}),a}function i(e,t){let i=r(e,t);return!i||e.getEOL()===i?!1:(n.delete(e),e.pushStackElement(),e.pushEOL(+(i===`\r
`)),e.pushStackElement(),!0)}export{i as t};