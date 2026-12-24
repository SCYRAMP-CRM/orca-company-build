import{cPt as e,nut as t}from"./web-index-COL4wstJ.js";function n(n,r=1/0){let i=[],a=0;for(let o of n){if(a>=r)break;if(!t(o)||o.text.length===0)continue;if(i.length>0){let e=`

`.slice(0,r-a);i.push(e),a+=e.length}let n=e(o.text,r-a);if(i.push(n),a+=n.length,n.length<o.text.length)break}return i.join(``)}export{n as t};