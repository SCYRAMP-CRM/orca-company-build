import{m$ as e,mZ as t,xZ as n}from"./web-index-HnmlaLP0.js";import{n as r}from"./monaco-content-sync-s58-pCF3.js";import{n as i,t as a}from"./monaco-programmatic-sync-BpU6HIXn.js";function o(e){return e!==``&&!e.endsWith(`
`)&&!e.endsWith(`\r`)}function s(e,t){let n=e.lastIndexOf(`
`);return n===-1?t===`\r
`?`\r
`:`
`:e[n-1]===`\r`?`\r
`:`
`}function c(e,t){return t===`
`?!e.includes(`\r`):!/\r(?!\n)|(?<!\r)\n/.test(e)}function l(l,u,d,f){let p=o(d),m=l.editorDrafts[u.id],h=d!==f&&m===void 0&&l.openFiles.find(e=>e.id===u.id)?.isDirty===!1;if(!p&&!h)return d;let g=t.get(),_=n(l,u),v=g?.editor.getModel(g.Uri.parse(_)),y=v&&!v.isDisposed()?v.getValue():void 0,b=s(d,v?.isDisposed()?void 0:v?.getEOL()),x=p?`${d}${b}`:d,S=v&&y!==void 0&&r(d,v,y)!==y&&r(f,v,y)!==y;if(m!==void 0&&m!==d||e(l,u.id)||S)return x;if(g&&v&&y!==void 0){let e=c(x,b),t=e?x:r(x,v,y),n=e?b:v.getEOL(),o=g.editor.getEditors().filter(e=>e.getModel()===v).map(e=>({editor:e,viewState:e.saveViewState(),selections:e.getSelections()})),s=v.getFullModelRange(),l=t.startsWith(y),u=s.getEndPosition();a(_);try{v.pushStackElement(),v.getEOL()!==n&&v.pushEOL(n===`\r
`?g.editor.EndOfLineSequence.CRLF:g.editor.EndOfLineSequence.LF),v.pushEditOperations([],[{range:l?{startLineNumber:u.lineNumber,startColumn:u.column,endLineNumber:u.lineNumber,endColumn:u.column}:s,text:l?t.slice(y.length):t}],()=>null),v.pushStackElement()}finally{i(_)}for(let{editor:e,viewState:t,selections:n}of o)t?e.restoreViewState(t):n&&e.setSelections(n)}return l.setEditorDraft(u.id,x),l.markFileDirty(u.id,!0),x}export{o as n,l as t};