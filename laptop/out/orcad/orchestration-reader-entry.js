var __orcadModuleUrl = require("node:url").pathToFileURL(__filename).href;
var ie=Object.defineProperty;var un=Object.getOwnPropertyDescriptor;var pn=Object.getOwnPropertyNames;var _n=Object.prototype.hasOwnProperty;var fn=(e,t)=>{for(var n in t)ie(e,n,{get:t[n],enumerable:!0})},gn=(e,t,n,r)=>{if(t&&typeof t=="object"||typeof t=="function")for(let o of pn(t))!_n.call(e,o)&&o!==n&&ie(e,o,{get:()=>t[o],enumerable:!(r=un(t,o))||r.enumerable});return e};var hn=e=>gn(ie({},"__esModule",{value:!0}),e);var Bo={};fn(Bo,{closeOrchestrationReader:()=>oe,handleOrchestrationRead:()=>cn});module.exports=hn(Bo);var dn=require("node:worker_threads");var pe=require("node:fs"),tt=require("node:path");var mn=/SQLITE_(?:BUSY|LOCKED)|database (?:is )?(?:busy|locked)/i;function Fe(e){if(!e||typeof e!="object")return null;let t="errcode"in e?e.errcode:void 0;return typeof t=="number"&&Number.isFinite(t)?t&255:null}function Sn(e){return e instanceof Error?e.message:String(e)}function En(e){let t=Fe(e);return t===5||t===6?!0:mn.test(Sn(e))}function Pe(e){return En(e.error)?"contended":Fe(e.error)===14&&e.databaseFileExists?"wal-index-unavailable":"unreadable"}var K=class{readBigInts=!1;row(t){if(!this.readBigInts)for(let n in t){if(!Object.hasOwn(t,n))continue;let r=t[n];typeof r=="bigint"&&(t[n]=this.integer(r))}return t}result(t){return{changes:this.integer(t.changes,!1),lastInsertRowid:this.integer(t.lastInsertRowid,!1)}}integer(t,n=!0){if(this.readBigInts)return BigInt(t);let r=Number(t);if(!Number.isSafeInteger(r)){if(!n)return BigInt(t);throw new RangeError("SQLite integer cannot be represented safely as a JavaScript number")}return r}};var q=0,$e=8,Ke=16,qe=32,Ge=Ke+qe,Je=224,Go=Ge+Je,M,He,Ue,Be,G=0;function je(e,t,n,r,o){let i=Math.min(r.length,n-1),s=o?r.length-i:0;for(let c=0;c<i;c+=1){let u=r.charCodeAt(s+c);e[t+c]=u>126||u<32?63:u}e[t+i]=0}function Xe(){return M!==void 0}function se(e,t,n,r){if(!M)return;let{sequence:o,view:i,bytes:s}=M;Atomics.store(o,q,++G),i.setFloat64($e,n,!0),e!==He&&(je(s,Ke,qe,e,!1),He=e),(t!==Ue||r!==Be)&&(je(s,Ge,Je,t,r),Ue=t,Be=r),Atomics.store(o,q,++G)}function Ye(){if(!M)return;let{sequence:e,view:t}=M;Atomics.store(e,q,++G),t.setFloat64($e,0,!0),Atomics.store(e,q,++G)}var kn=performance.timeOrigin,ae=!1,w=8,de=Array.from({length:w},()=>""),ce=Array.from({length:w},()=>""),ze=Array.from({length:w},()=>0),Ve=Array.from({length:w},()=>-1),k=0,An="",Rn="",Tn=0,yn=-1,le=0,wn,Qe=0;function Ze(){if(typeof process.threadCpuUsage!="function")return-1;let{user:e,system:t}=process.threadCpuUsage();return(e+t)/1e3}var et=-2,On="fd";function O(e,t){if(!ae&&!Xe())return et;let n=performance.now();if(k<w){let r=k-1,o=t===On&&r>=0&&ue(de[r])?ce[r]:t,i=kn+n;de[k]=e,ce[k]=o,ze[k]=i,Ve[k]=ae?Ze():-1,se(e,o,i,ue(e))}return k+=1,n}function b(e,t,n){if(e===et)return;k-=1;let r=k>=0&&k<w?Ve[k]:-1;if(k===0)Ye();else if(k<w){let o=k-1,i=de[o];se(i,ce[o],ze[o],ue(i))}if(ae){let o=performance.now(),i=o-Math.max(e,Qe);if(i>0&&i>le){let s=r>=0?Ze():-1,c=r>=0&&s>=0?Math.max(0,s-r):void 0;bn(t,n,e,o,c)}}}function bn(e,t,n,r,o){let i=r-Math.max(n,Qe);i>0&&i>le&&(An=e,Rn=t,Tn=n,yn=r-n,le=i,wn=o)}function ue(e){return e==="fsync"||e.startsWith("fs.")}var In=64*1024;function Nn(e){let t=0;for(let n=0;n<e.length;n+=1){let r=e[n];if(t+=typeof r=="string"?r.length:ArrayBuffer.isView(r)?r.byteLength:0,t>In)return!0}return!1}var J=class{constructor(t,n="",r=""){this.prepare=t;this.database=n;this.sql=r;this.statement=this.prepareStatement()}prepare;database;sql;integers=new K;statement;prepareStatement(){let t=this.prepare();return t.setReadBigInts(!0),t}execution(t){return Nn(t)?this.prepareStatement():this.statement}all(...t){let n=O(this.database,this.sql),r;try{r=this.execution(t).all(...t)}finally{b(n,this.database,this.sql)}if(!this.integers.readBigInts)for(let o=0;o<r.length;o+=1)this.integers.row(r[o]);return r}get(...t){let n=O(this.database,this.sql),r;try{r=this.execution(t).get(...t)}finally{b(n,this.database,this.sql)}return r===void 0?void 0:this.integers.row(r)}run(...t){let n=O(this.database,this.sql);try{return this.integers.result(this.execution(t).run(...t))}finally{b(n,this.database,this.sql)}}*iterate(...t){let n,r=!1;try{for(n=this.execution(t).iterate(...t),t.length=0;;){let o=O(this.database,this.sql),i;try{i=n.next()}finally{b(o,this.database,this.sql)}if(i.done){r=!0;break}yield this.integers.row(i.value)}}finally{r||n?.return?.(),n=void 0,t.length=0}}setReadBigInts(t){this.integers.readBigInts=t}};var Cn=256,xn=/\(\s*\*\s*\)/g,Ln=/^\s*PRAGMA\b/i,Wn=/\b(?:ALTER|CREATE|DROP|REINDEX|VACUUM|ATTACH|DETACH)\b/i;function vn(e){return!Ln.test(e)&&!e.replace(xn,"").includes("*")}function Dn(){if(typeof process.getBuiltinModule!="function")throw new Error("node:sqlite is unavailable in this Node.js runtime");let e=process.getBuiltinModule("node:sqlite");if(!Mn(e))throw new Error("node:sqlite is unavailable in this Node.js runtime");return e.DatabaseSync}function Mn(e){return typeof e=="object"&&e!==null&&"DatabaseSync"in e&&typeof e.DatabaseSync=="function"}function Fn(e){return typeof e=="object"&&e!==null&&"backup"in e&&typeof e.backup=="function"}var _e=class{db;readOnly;statementCache=new Map;lastPreparedSql;lastPreparedStmt;label;constructor(t,n={}){if(this.label=(0,tt.basename)(String(t)),this.readOnly=n.readonly===!0,n.fileMustExist&&t!==":memory:"&&!(0,pe.existsSync)(t))throw new Error(`SQLite database does not exist: ${String(t)}`);let r=Dn(),o=i=>new r(t,{readOnly:i,timeout:n.timeout});if(this.db=o(n.readonly),"bun"in process.versions&&n.readonly===!0&&this.isWalIndexMissing()&&(0,pe.existsSync)(t)){let i;try{i=o(!1),i.exec("PRAGMA schema_version"),this.readHeader()}catch{}finally{i?.close()}}}readHeader(){this.applyPragma("schema_version")}isWalIndexMissing(){try{return this.readHeader(),!1}catch(t){return Pe({error:t,databaseFileExists:!0})==="wal-index-unavailable"}}exec(t){Wn.test(t)&&(this.statementCache.clear(),this.lastPreparedSql=void 0,this.lastPreparedStmt=void 0);let n=O(this.label,t);try{this.db.exec(t)}finally{b(n,this.label,t)}}function(t,n){this.db.function(t,n)}prepare(t){if(t===this.lastPreparedSql&&this.lastPreparedStmt!==void 0)return this.lastPreparedStmt;let n=this.statementCache.get(t);if(n)return this.statementCache.delete(t),this.statementCache.set(t,n),this.lastPreparedSql=t,this.lastPreparedStmt=n,n;let r=new J(()=>this.db.prepare(t),this.label,t);if(vn(t)){if(this.statementCache.size>=Cn){let o=this.statementCache.keys().next().value;o!==void 0&&this.statementCache.delete(o)}this.statementCache.set(t,r),this.lastPreparedSql=t,this.lastPreparedStmt=r}return r}pragma(t,n){return this.applyPragma(t,n)}applyPragma(t,n){let r=this.prepare(`PRAGMA ${t}`);if(n?.simple){let o=r.get();return o?Object.values(o)[0]:void 0}return r.all()}get isTransaction(){return this.db.isTransaction}async backup(t,n){if(this.db.isTransaction)throw new Error("SQLite backup requires an idle database connection");let r=typeof process.getBuiltinModule=="function"?process.getBuiltinModule("node:sqlite"):void 0;if(!Fn(r))throw new Error("Asynchronous SQLite backup is unavailable in this Node.js runtime");await r.backup(this.db,t,n??{})}close(){if(this.statementCache.clear(),this.lastPreparedSql=void 0,this.lastPreparedStmt=void 0,"bun"in process.versions&&!this.readOnly)try{this.applyPragma("busy_timeout = 0"),this.applyPragma("wal_checkpoint(TRUNCATE)")}catch{}"bun"in process.versions&&Hn(),this.db.close()}};function Pn(e){if(typeof e!="object"||e===null||!("Bun"in e))return!1;let t=e.Bun;return typeof t=="object"&&t!==null&&"gc"in t&&typeof t.gc=="function"}function Hn(){let e=globalThis;Pn(e)&&e.Bun.gc(!0)}var nt=_e;function Un(e){typeof e!="number"&&e.unref?.()}var X=class{constructor(t=3e4){this.delayMs=t;this.quietWindowMs=t}delayMs;timer=null;lastActivityAt=0;scheduledFireAt=0;quietWindowMs;getDb=null;clear(){this.getDb=null,this.scheduledFireAt=0,this.timer!==null&&(clearTimeout(this.timer),this.timer=null)}schedule(t,n=this.delayMs){let r=Date.now();this.getDb=t,this.lastActivityAt=r;let o=Math.max(0,n),i=this.timer===null||o<=0||this.quietWindowMs<=0&&o>0||r+o<this.scheduledFireAt;this.quietWindowMs=o,i&&(this.timer!==null&&(clearTimeout(this.timer),this.timer=null),this.arm(o,r))}arm(t,n=Date.now()){this.scheduledFireAt=n+t,this.timer=setTimeout(()=>{this.timer=null,this.scheduledFireAt=0;let r=this.getDb;if(!r)return;let o=Date.now(),i=this.quietWindowMs-(o-this.lastActivityAt);if(i>0){this.arm(Math.min(i,this.quietWindowMs),o);return}this.getDb=null;let s=r();if(!(!s||s.isTransaction))try{s.pragma("shrink_memory")}catch{}},t),Un(this.timer)}};var he=require("node:v8"),S=require("node:worker_threads");var L=require("node:fs"),Bn=256*1024;function rt(e,t){((0,L.statSync)(e,{throwIfNoEntry:!1})?.size??0)>Bn&&(0,L.renameSync)(e,`${e}.1`),(0,L.appendFileSync)(e,`${JSON.stringify(t)}
`)}var jn=Object.getOwnPropertyDescriptor(Map.prototype,"size")?.get,$n=Object.getOwnPropertyDescriptor(Set.prototype,"size")?.get,Kn=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,"byteLength")?.get,qn=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),"byteLength")?.get,Gn=Object.getOwnPropertyDescriptor(DataView.prototype,"byteLength")?.get,Jn=Map.prototype.entries,Xn=Set.prototype.values;function ot(e){let t=0,n=0,r=0,o=0,i=0,s=!1,c=new Set,u=[[e,1]],l=(a,d)=>u.length>=2048||++i>16384?(s=!0,!1):(u.push([a,d]),!0);for(;u.length>0;){if(o>=2048){s=!0;break}o+=1;let[a,d]=u.pop();if(r=Math.max(r,d),typeof a=="string"){n+=a.length;continue}if(a===null||typeof a!="object"){n+=8;continue}if(c.has(a))continue;if(c.add(a),a instanceof ArrayBuffer){n+=Number(Kn?.call(a)??0);continue}if(ArrayBuffer.isView(a)){n+=Number((a instanceof DataView?Gn:qn)?.call(a)??0);continue}if(a instanceof Map){t+=Number(jn?.call(a)??0);for(let[h,f]of Jn.call(a))if(!l(h,d+1)||!l(f,d+1))break;continue}if(a instanceof Set){t+=Number($n?.call(a)??0);for(let h of Xn.call(a))if(!l(h,d+1))break;continue}if(Array.isArray(a)){t+=a.length,s||=a.length>2048;for(let h=0;h<Math.min(a.length,2048);h+=1){let f=Object.getOwnPropertyDescriptor(a,h);if(f&&"value"in f&&!l(f.value,d+1))break}continue}let _=Object.keys(a);_.length>64&&(t+=_.length,s||=_.length>2048);for(let h of _){let f=Object.getOwnPropertyDescriptor(a,h);if(f&&"value"in f&&(n+=h.length,!l(f.value,d+1)))break}}return{kind:Yn(e),items:t,bytes:n,depth:r,truncated:s}}function it(e){return e.bytes>=16777216||e.items>=5e4||e.depth>=100||e.truncated&&(e.bytes>=4194304||e.items>=1e4)}function Yn(e){if(e===null||typeof e!="object")return typeof e;for(let t of["type","kind","command","op"]){let n=Object.getOwnPropertyDescriptor(e,t)?.value;if(typeof n=="string")return n.slice(0,64)}return"object"}var zn="orca.worker-send-ledger.v1",Vn="orca.worker-large-send-log.v1",Qn=48,fe=192,F=40,Zn=0,er=4,st=8,tr=16,nr=24,rr=32,at=40,or=48,ir=56,ct=64,lt=ct+F,ut=lt+F,dt=ut+F,pt=process.versions.bun!==void 0;function sr(){let e=(0,S.getEnvironmentData)(zn);return e instanceof SharedArrayBuffer?e:void 0}function ar(e){return(e*fe+Zn)/4}function ge(e,t,n){for(let r=0;r<F;r+=1){let o=r<F-1&&r<n.length?n.charCodeAt(r):0;e.setUint8(t+r,o>126||o<32&&o!==0?63:o)}}function dr(e,t){let n=new Int32Array(e);for(let r=0;r<Qn;r+=1)if(Atomics.compareExchange(n,ar(r),0,t)===0)return r}function _t(e){let t=S.parentPort,n=sr();if(S.isMainThread||!t||!n)return;let r=dr(n,S.threadId);if(r===void 0)return;let o=new DataView(n,r*fe,fe),i=cr(e);ge(o,ct,i);let s=(0,S.getEnvironmentData)(Vn),c=t.postMessage;Object.defineProperty(t,"postMessage",{configurable:!0,writable:!0,value:(...u)=>{try{let l=ot(u[0]);lr(o,l),typeof s=="string"&&it(l)&&ur(s,i,l)}catch{}c.call(t,...u)}})}function cr(e){return typeof S.threadName=="string"&&S.threadName.startsWith("orca")?S.threadName:e}function lr(e,t){e.setFloat64(st,e.getFloat64(st,!0)+1,!0),e.setFloat64(tr,Date.now(),!0),e.setFloat64(nr,t.bytes,!0),e.setFloat64(dt,e.getFloat64(dt,!0)+t.bytes,!0),e.setFloat64(rr,t.items,!0),e.setInt32(er,t.depth,!0),e.setInt32(ir,t.truncated?1:0,!0),ge(e,lt,t.kind),t.bytes>e.getFloat64(at,!0)&&(e.setFloat64(at,t.bytes,!0),ge(e,ut,t.kind)),pt||e.setFloat64(or,(0,he.getHeapStatistics)().used_heap_size,!0)}function ur(e,t,n){rt(e,{at:new Date().toISOString(),pid:process.pid,role:t,threadId:S.threadId,...n,heapUsedMB:pt?0:Math.round((0,he.getHeapStatistics)().used_heap_size/2**20)})}function me(e,t){if(t<=0)return"";if(e.length<=t)return e;let n=pr(e.charCodeAt(t-1))?t-1:t;return e.slice(0,n)}function pr(e){return e>=55296&&e<=56319}var fr=280,ft=50;function gt(e){let t=e;try{let r=JSON.parse(e);if(r&&typeof r=="object"){let o="subject"in r?r.subject:null,i="body"in r?r.body:null;t=typeof i=="string"&&i.trim()?i:typeof o=="string"?o:""}}catch{}return me(t.trim(),fr)||null}function gr(e){return e==null||e==="unsupervised"}function Se(e){let{attemptOutcome:t,workerState:n,dispatchStatus:r}=e;return n==="stopped"&&t!=="succeeded"&&t!=="failed"?"stopped":t&&t!=="outcome_unknown"?t:n==="succeeded"?"succeeded":n==="failed"||r==="failed"||r==="circuit_broken"?"failed":r==="completed"&&gr(n)?"succeeded":r==="pending"||r==="dispatched"?"in_progress":t??"in_progress"}function hr(e){let t=new Map;for(let n of e){let r=t.get(n.facet);(!r||r.sequence<n.sequence)&&t.set(n.facet,n)}return t}function mr(e){return e.authorityClock==="execution"?e.executionReceivedAt??null:e.homeReceivedAt}function Sr(e,t,n){if(!e)return{status:"never"};let r=mr(e),o=e.authorityClock==="execution"?t.execution:t.home;if(r===null||o===void 0)return{status:"unverifiable",clock:e.authorityClock};if(r-o>5e3)return{status:"future",clock:e.authorityClock,observedAt:r};let i=Math.max(0,o-r);return{status:i<=n?"fresh":"stale",clock:e.authorityClock,observedAt:r,ageMs:i}}function Er(e,t,n){let r=Sr(e,t,n);if(!e)return{status:"unverifiable",reason:"never observed",freshness:r};let o=e.payload;return o.status==="exited"?{status:"exited",freshness:r}:o.status==="unverifiable"?{...o,freshness:r}:r.status!=="fresh"?{status:"unverifiable",reason:`live observation is ${r.status}`,freshness:r}:{...o,freshness:r}}function kr(e){return e.processTurn?.turn==="finished"||e.processTurn?.process==="stopped"||e.liveness.status==="exited"?{outcome:"finished_unverified",source:"observation",reason:"execution finished without an accepted worker report"}:e.liveness.status==="live"?{outcome:"in_progress",source:"observation",reason:null}:{outcome:"outcome_unknown",source:"none",reason:"execution outcome is unverified"}}function Ar(e){return e?.status==="accepted"?e.outcome:null}function ht(e){let t=hr(e.facts),n=t.get("process_turn")?.payload,r=t.get("artifact_git")?.payload,o=t.get("worker_report")?.payload,i=t.get("coordinator_ack")?.payload,s=Er(t.get("liveness"),e.authorityNow,e.freshAfterMs??6e4),c=Ar(o??null),u=t.get("outcome")?.payload,l=kr({processTurn:n??null,liveness:s}),a=c??u?.outcome??l.outcome,d=c?"worker_report":u?"additive_fact":l.source,_=c?null:u?.reason??l.reason,h=e.activeSibling??!1;return{dispatchId:e.dispatchId,taskId:e.taskId,outcome:a,taskOutcome:h&&a!=="in_progress"?"outcome_unknown":a,outcomeSource:d,outcomeReason:_,activeSibling:h,processTurn:n??null,artifactGit:r??null,workerReport:o??null,coordinatorAcknowledgment:i??null,liveness:s}}var T=class extends Error{code;data;constructor(t,n,r){super(n),this.name="OrchestrationError",this.code=t,this.data=r}};function mt(e){return{id:e.id,dispatchId:e.dispatch_id,taskId:e.task_id,sequence:e.sequence,authorityId:e.authority_id,authorityClock:e.authority_clock,facet:e.facet,payload:JSON.parse(e.payload),sourceObservedAt:e.source_observed_at,executionReceivedAt:e.execution_received_at,homeReceivedAt:e.home_received_at,createdAt:e.created_at}}function St(e,t){return`SELECT 1 FROM dispatch_contexts active
     JOIN worker_dispatches sibling ON sibling.dispatch_id = active.id
     WHERE active.task_id = ${e} AND active.id != ${t}
       AND active.status IN ('pending', 'dispatched')
       AND sibling.state NOT IN ('failed', 'succeeded', 'stopped', 'abandoned')`}var Rr=["id","objective","home_database","coordinator_handle","coordinator_pane_key","coordinator_orca_session_id","coordinator_orca_session_id_generation","consumer_generation","legacy","created_at","updated_at"],Ee=["id","run_id","parent_id","created_by_terminal_handle","created_by_pane_key","created_by_process_incarnation","created_by_run_generation","task_title","display_name","spec","status","deps","result","created_at","completed_at"],Tr=["id","run_id","task_id","contract_version","launch_token_hash","assignee_handle","assignee_pane_key","assignee_orca_session_id","capability_hash","process_incarnation","capability_revoked_at","retry_of_dispatch_id","creator_dispatch_id","creator_handle","creator_pane_key","creator_orca_session_id","host_scope","status","failure_count","last_failure","termination_reason","depth","consumer_generation","dispatched_at","completed_at","created_at","last_heartbeat_at","progress_note","progress_updated_at","follow_up_of_dispatch_id","follow_up_mail_at","creator_turn_source","origin_ref","for_message_id","chat_lineage","brief_fetched_at","brief_context","acts_for","starter_person"],yr=["dispatch_id","runtime_epoch","state","stage","worktree_id","agent_terminal_handle","setup_state","effects","residual_resources","start_options","last_error","created_at","updated_at"],ke=["id","origin_dispatch_id","owner_dispatch_id","prior_owner_dispatch_ids","worktree_id","terminal_handle","pane_key","process_incarnation","endpoint_id","endpoint_incarnation","host_scope","ownership_state","release_state","retained_reason","release_requested_at","release_completed_at","release_error","recovery_attempt_count","last_recovery_at","archive_source","archive_status","auto_release_at","auto_release_dispatch_id","created_at","updated_at","resume_session"],wr=["id","dispatch_id","task_id","sequence","authority_id","authority_clock","facet","payload","source_observed_at","execution_received_at","home_received_at","created_at"],Or=["home_run_id","dispatch_id","task_id","home_peer_fingerprint","protocol_version","runtime_epoch","capability_hash","pane_key","process_incarnation","state","stage","worktree_id","terminal_handle","setup_state","effects","residual_resources","to_worker_imported_sequence","depth","consumer_generation","last_error","created_at","updated_at"];function A(e,t){return e.map(n=>t?`${t}.${n}`:n).join(", ")}var Si=A(Rr),Ae=A(Tr),Et=A(yr),I=A(ke),kt=A(wr),Ei=A(Or);function P(){return e=>A(e)}var ki=P()(["id","run_id","delivery_contract","from_handle","to_handle","subject","body","type","priority","thread_id","payload","read","sequence","created_at","delivered_at","sender_pane_key","answer_sender_snapshot","reply_to","whole_offer_operation_id","pointer_enter_pending","pointer_pty_id","pointer_process_incarnation"]),Ai=P()(["id","run_id","mailbox_handle","consumer_generation","message_ids","status","created_at","acknowledged_at"]),Ri=P()(["caller_fingerprint","request_id","method","payload_hash","state","receipt","created_at","updated_at"]),Ti=P()(["source_run_id","adopted_run_id","scheduler_state_lost","adopted_at"]),Re=P()(["dispatch_id","environment_id","environment_name","peer_fingerprint","remote_runtime_epoch","protocol_version","remote_worktree_id","remote_terminal_handle","to_home_imported_sequence","to_home_acknowledged_sequence","home_auto_release_at","home_auto_release_state","created_at","updated_at"]);function W(e,t){let n=[...new Set(t)];if(n.length===0)return new Map;let r=JSON.stringify(n),o=e.db.prepare(`SELECT d.id AS dispatch_id, d.task_id, d.status AS dispatch_status,
              d.termination_reason, w.state AS worker_state, w.stage AS worker_stage,
              t.parent_id AS parent_task_id,
              r.id AS resource_id, r.host_scope, r.release_state,
              EXISTS (
                SELECT 1 FROM question_threads q
                 WHERE q.dispatch_id = d.id AND q.status = 'pending'
              ) AS pending_input,
              EXISTS (
                SELECT 1 FROM decision_gates g
                 WHERE g.task_id = d.task_id AND g.status = 'pending'
              ) AS pending_approval,
              EXISTS (
                SELECT 1 FROM messages m
                 WHERE m.run_id = d.run_id AND m.to_handle = 'dispatch:' || d.id
                   AND m.read = 0 AND m.delivery_contract = 'current_delivery'
              ) AS pending_guidance,
              EXISTS (${St("d.task_id","d.id")}) AS active_sibling
         FROM dispatch_contexts d
         LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
         LEFT JOIN tasks t ON t.id = d.task_id AND t.run_id = d.run_id
         LEFT JOIN worker_terminal_resources r ON r.owner_dispatch_id = d.id
        WHERE d.id IN (SELECT value FROM json_each(?))`).all(r),i=e.db.prepare(`SELECT ${kt} FROM attempt_observation_facts
        WHERE rowid IN (
          SELECT (SELECT rowid FROM attempt_observation_facts
            WHERE dispatch_id = requested.value AND facet = facets.value
            ORDER BY sequence DESC LIMIT 1)
          FROM json_each(?) requested, json_each('["process_turn","artifact_git","worker_report","coordinator_ack","liveness","outcome"]') facets
        )
        ORDER BY dispatch_id, sequence, rowid`).all(r),s=new Map;for(let c of i){let u=s.get(c.dispatch_id)??[];u.push(mt(c)),s.set(c.dispatch_id,u)}return new Map(o.map(c=>{let u=new Map;for(let l of s.get(c.dispatch_id)??[]){let a=u.get(l.facet);(!a||a.sequence<l.sequence)&&u.set(l.facet,l)}return[c.dispatch_id,{row:c,observations:[...u.values()]}]}))}function Te(e,t){let{row:n,observations:r}=e;return{outcome:ht({dispatchId:n.dispatch_id,taskId:n.task_id,facts:r,activeSibling:n.active_sibling===1,authorityNow:{home:t}}).taskOutcome,pendingInput:n.pending_input===1,pendingGuidance:n.pending_guidance===1,pendingApproval:n.pending_approval===1,terminationReason:n.termination_reason,isRoot:n.parent_task_id===null,workerState:n.worker_state,workerStage:n.worker_stage,dispatchStatus:n.dispatch_status,...n.resource_id===null?{}:{hostScope:n.host_scope,releaseState:n.release_state}}}function At(e,t){return new Map([...e].map(([n,r])=>[n,Te(r,t)]))}var Y=["succeeded","failed","stopped","abandoned"],ye=["succeeded","failed"];function Tt(e){let{resource:t}=e;return t?t.release_state==="released"?"released":t.release_state==="unknown"?"release_unknown":t.release_state==="requested"||t.release_state==="releasing"?"release_pending":t.ownership_state!=="owned"||t.release_state==="retained"?"retained":e.workerState!=="unsupervised"&&ye.includes(e.workerState)?"reclaimable":e.workerState!=="unsupervised"&&Y.includes(e.workerState)?"retained":"active":e.agentTerminalHandle?"retained":null}var we="release_state = 'retained' AND retained_reason = 'user_kept'";var yt="auto_release_at IS NOT NULL AND auto_release_dispatch_id = owner_dispatch_id AND ownership_state = 'owned' AND release_state = 'not_requested'";function br(e){let t="COALESCE(w.created_at, d.created_at)",n=[],r=[];return e.runId&&(n.push("d.run_id = ?"),r.push(e.runId)),e.snapshot&&("databaseId"in e.snapshot?(n.push("d.rowid <= ?"),r.push(e.snapshot.databaseId)):(n.push(`(${t} < ? OR (${t} = ? AND d.id <= ?))`),r.push(e.snapshot.createdAt,e.snapshot.createdAt,e.snapshot.dispatchId))),{where:n,values:r}}var Oe=`(SELECT f.id FROM dispatch_contexts f
   WHERE r.id IS NULL AND f.follow_up_of_dispatch_id = d.id
     AND f.process_incarnation = d.process_incarnation AND f.host_scope IS d.host_scope)`,H=`${Oe} IS NOT NULL`,Ir=`CASE
  WHEN r.id IS NULL THEN
    CASE
      WHEN NULLIF(COALESCE(w.agent_terminal_handle, d.assignee_handle), '') IS NOT NULL
        AND NOT (${H})
      THEN 'retained'
      ELSE NULL
    END
  WHEN r.release_state = 'released' THEN 'released'
  WHEN r.release_state = 'unknown' THEN 'release_unknown'
  WHEN r.release_state IN ('requested', 'releasing') THEN 'release_pending'
  WHEN r.ownership_state <> 'owned' OR r.release_state = 'retained' THEN 'retained'
  WHEN w.state IN ('succeeded', 'failed') THEN 'reclaimable'
  WHEN w.state IN ('stopped', 'abandoned') THEN 'retained'
  ELSE 'active'
END`,Nr={released:"r.release_state = 'released'",release_unknown:"r.release_state = 'unknown'",release_pending:"r.release_state IN ('requested', 'releasing')",reclaimable:"r.release_state = 'not_requested' AND r.ownership_state = 'owned' AND w.state IN ('succeeded', 'failed')",active:"r.release_state = 'not_requested' AND r.ownership_state = 'owned' AND COALESCE(w.state, 'unsupervised') NOT IN ('succeeded', 'failed', 'stopped', 'abandoned')"},Cr=`(
  (r.id IS NULL AND NULLIF(COALESCE(w.agent_terminal_handle, d.assignee_handle), '') IS NOT NULL AND NOT (${H}))
  OR (
    r.id IS NOT NULL
    AND r.release_state NOT IN ('released', 'unknown', 'requested', 'releasing')
    AND (
      r.ownership_state <> 'owned'
      OR r.release_state = 'retained'
      OR w.state IN ('stopped', 'abandoned')
    )
  )
)`;function wt(e,t,n,r){let o=r===void 0?"":" LIMIT ?",i=r===void 0?t:[...t,r];if(n!=="retained"){let u=[Nr[n],...e];return this.db.prepare(`SELECT d.rowid AS database_id
           FROM worker_terminal_resources r
           JOIN dispatch_contexts d ON d.id = r.owner_dispatch_id
           LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
          WHERE ${u.join(" AND ")}
          ORDER BY d.rowid DESC${o}`).all(...i).map(a=>a.database_id)}let s=[Cr,...e];return this.db.prepare(`SELECT d.rowid AS database_id
         FROM dispatch_contexts d
         LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
         LEFT JOIN worker_terminal_resources r ON r.owner_dispatch_id = d.id
        WHERE ${s.join(" AND ")}
        ORDER BY d.rowid DESC${o}`).all(...i).map(u=>u.database_id)}function z(e={}){let{where:t,values:n}=br(e),r=this.db.prepare(`SELECT ${Ir} AS terminal_state, COUNT(*) AS row_count
         FROM dispatch_contexts d
         LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
         LEFT JOIN worker_terminal_resources r ON r.owner_dispatch_id = d.id
        ${t.length>0?`WHERE ${t.join(" AND ")}`:""}
        GROUP BY terminal_state`).all(...n),o={},i=0;for(let s of r)i+=s.row_count,s.terminal_state&&(o[s.terminal_state]=s.row_count);return{total:e.terminalState?o[e.terminalState]??0:i,counts:o}}function Ot(e){if(e.length===0)return new Map;let t=this.db.prepare(`SELECT p.dispatch_id, p.resource_id FROM worker_terminal_resource_prior_owners p
         JOIN worker_terminal_resources r ON r.id = p.resource_id
        WHERE p.dispatch_id IN (SELECT value FROM json_each(?))
        ORDER BY r.updated_at ASC`).all(JSON.stringify(e)),n=[...new Set(t.map(s=>s.resource_id))];if(n.length===0)return new Map;let r=this.db.prepare(`SELECT ${I} FROM worker_terminal_resources
        WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(n)),o=new Map(r.map(s=>[s.id,s])),i=new Map;for(let s of t){let c=o.get(s.resource_id);c&&i.set(s.dispatch_id,c)}return i}function bt(e){if(e.length===0)return new Map;let t=this.db.prepare(`SELECT ${I} FROM worker_terminal_resources
         WHERE owner_dispatch_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(e));return new Map(t.map(n=>[n.owner_dispatch_id,n]))}function V(e){let t=this.db.prepare(`SELECT MAX(d.rowid) AS database_id
         FROM dispatch_contexts d
        ${e?"WHERE d.run_id = ?":""}`).get(...e?[e]:[]);return t.database_id===null?null:{databaseId:t.database_id}}function be(e){let t=this.db.prepare(`SELECT d.id AS dispatch_id, d.rowid AS database_id,
              COALESCE(w.created_at, d.created_at) AS created_at
         FROM dispatch_contexts d
         LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
        WHERE d.id = ?`).get(e);return t?{createdAt:t.created_at,dispatchId:t.dispatch_id,databaseId:t.database_id}:null}function It(e){try{let t=JSON.parse(e);return Array.isArray(t)&&t.every(n=>typeof n=="string")?t:null}catch{return null}}var xr=`CREATE TABLE IF NOT EXISTS worker_terminal_release_attempts (
  resource_id TEXT PRIMARY KEY,
  attempt     INTEGER NOT NULL
)`,Nt="trg_worker_terminal_release_attempts_delete",Lr=`CREATE TRIGGER ${Nt}
AFTER DELETE ON worker_terminal_resources
BEGIN
  DELETE FROM worker_terminal_release_attempts WHERE resource_id = OLD.id;
END`,Hi=`
${xr};
DROP TRIGGER IF EXISTS ${Nt};
${Lr};
DELETE FROM worker_terminal_release_attempts
 WHERE resource_id NOT IN (SELECT id FROM worker_terminal_resources);
`;var Ct=2*6e4;var xt=ye.map(e=>`'${e}'`).join(", "),vr=`(
  EXISTS (
    SELECT 1 FROM worker_dispatches w
     WHERE w.dispatch_id = worker_terminal_resources.owner_dispatch_id
       AND w.state IN (${xt})
  )
  OR EXISTS (
    SELECT 1 FROM remote_dispatch_attachments a
     WHERE a.dispatch_id = worker_terminal_resources.owner_dispatch_id
       AND a.state IN (${xt})
  )
)`;var zi=`SELECT MIN(at) AS at FROM (
  SELECT MIN(auto_release_at) AS at FROM worker_terminal_resources INDEXED BY idx_worker_terminal_resources_auto_release
   WHERE ${yt}
  UNION ALL
  SELECT MIN(home_auto_release_at) FROM federated_dispatches
   WHERE home_auto_release_state = 'armed' AND home_auto_release_at IS NOT NULL
)`;var ls=`ownership_state = 'owned' AND ${we}`;function Lt(e){return e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}var Mr='"${ORCA_CLI_COMMAND:-orca}"',Fr=String.raw`(?:^|[;&|(\n])(?:[ \t]*(?:(?:if|then|elif|else|do|while|until|!|\{)(?=[ \t])|[A-Za-z_]\w*=(?:[^\s;&|()'"\\]|\\.|'[^']*'|"(?:\\[\s\S]|[^"\\])*")*(?=[ \t])|timeout[ \t]+[^\s;&|()'"]+(?=[ \t])))*[ \t]*`,Ds=new RegExp(String.raw`(${Fr})${Lt(Mr)}|'[^']*(?:'|$)|"(?:\\[\s\S]|[^"\\])*(?:"|$)|\\[\s\S]`,"g");var Pr=["success","failure","cancellation","superseded"],ma=[...Pr,"interruption","unconfirmed"];function Ie(e){return e.agentTerminalHandle?e.paneKey?{kind:"pane_and_terminal",paneKey:e.paneKey,terminalHandle:e.agentTerminalHandle}:{kind:"terminal_only",terminalHandle:e.agentTerminalHandle}:{kind:"unidentifiable"}}function N(e){if(!e)return{kind:"absent"};let t;try{t=JSON.parse(e)}catch{return e.startsWith("local:")?{kind:"local",id:"local",scope:null}:{kind:"unreadable"}}if(!t||typeof t!="object")return{kind:"unreadable"};let n=t,r=typeof n.hostId=="string"?n.hostId:null,o=typeof n.targetId=="string"&&n.targetId.length>0?n.targetId:null;if(n.kind==="local")return{kind:"local",id:r??"local",scope:r==="local"?{kind:"local",hostId:"local"}:null};if(n.kind==="wsl"&&r==="local"){let i=typeof n.distro=="string"&&n.distro.length>0?n.distro:null;return{kind:"local",id:"local",scope:i?{kind:"wsl",hostId:"local",distro:i}:null}}return n.kind==="ssh"&&o?{kind:"remote",id:o,targetId:o,scope:{kind:"ssh",targetId:o}}:typeof n.kind=="string"?{kind:"remote",id:o??r??n.kind,targetId:o,scope:null}:{kind:"unreadable"}}var Ne=new Set(["succeeded","failed","stopped","abandoned"]);var U=100;var Br=[...Ne].map(e=>`'${e}'`).join(", "),Wt=`d.id AS dispatch_id, d.rowid AS database_id,
    CASE WHEN ${H} THEN NULL
      ELSE COALESCE(w.agent_terminal_handle, d.assignee_handle) END AS agent_terminal_handle,
    CASE WHEN ${H} THEN NULL
      ELSE COALESCE(r.pane_key, d.assignee_pane_key) END AS pane_key,
    (d.status IN ('pending', 'dispatched')
      OR EXISTS (SELECT 1 FROM attempt_observation_facts f
                  WHERE f.dispatch_id = d.id AND f.facet = 'liveness')) AS may_run,
    ((COALESCE(w.state, 'unsupervised') NOT IN (${Br})
       AND w.stage IS NOT 'released' AND r.release_state IS NOT 'released'
       AND NOT (d.status = 'completed' AND w.dispatch_id IS NULL AND r.id IS NULL))
     OR (r.ownership_state = 'owned' AND r.release_state IS NOT 'released'
         AND r.release_state IS NOT 'retained')) AS may_owe_action`,vt=`LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
    LEFT JOIN worker_terminal_resources r ON r.owner_dispatch_id = d.id`,jr=`WITH seed(id) AS (
    SELECT id FROM dispatch_contexts
     WHERE run_id = ?1 AND status IN ('pending', 'dispatched', 'failed', 'circuit_broken')
    UNION ALL SELECT dispatch_id FROM worker_dispatches
     WHERE state IN ('starting', 'ready', 'start_unknown', 'stopping', 'stop_unknown')
    UNION ALL SELECT owner_dispatch_id FROM worker_terminal_resources
     WHERE release_state IN ('not_requested', 'requested', 'releasing', 'unknown')
       AND ownership_state = 'owned'
    UNION ALL SELECT r.owner_dispatch_id FROM worker_terminal_resources r
     WHERE r.release_state IN ('not_requested', 'requested', 'releasing', 'unknown', 'retained')
       AND NOT EXISTS (SELECT 1 FROM worker_dispatches w WHERE w.dispatch_id = r.owner_dispatch_id)
    UNION ALL SELECT dispatch_id FROM attempt_observation_facts WHERE facet = 'liveness')
  SELECT ${Wt}
    FROM seed CROSS JOIN dispatch_contexts d ON d.id = seed.id AND d.run_id = ?1
    ${vt}`,$r=`WITH ranked AS (
    SELECT rowid AS database_id, ROW_NUMBER() OVER (ORDER BY rowid DESC) - 1 AS position
      FROM dispatch_contexts WHERE run_id = ?2 AND rowid >= ?3)
  SELECT database_id, position FROM ranked
   WHERE database_id IN (SELECT value FROM json_each(?1))`,Kr=`SELECT rowid AS database_id FROM dispatch_contexts
  WHERE run_id = ? AND rowid >= ? ORDER BY rowid ASC LIMIT 1 OFFSET ?`,qr=`SELECT rowid AS database_id FROM dispatch_contexts
  WHERE run_id = ? AND rowid <= ? ORDER BY rowid DESC LIMIT 1 OFFSET ?`,Gr=`WITH seed(id) AS (
    SELECT id FROM dispatch_contexts
     WHERE assignee_handle IN (SELECT value FROM json_each(?1)) AND rowid BETWEEN ?4 AND ?5
    UNION SELECT dispatch_id FROM worker_dispatches
     WHERE agent_terminal_handle IN (SELECT value FROM json_each(?1))
    UNION SELECT owner_dispatch_id FROM worker_terminal_resources
     WHERE pane_key IN (SELECT value FROM json_each(?2))
    UNION SELECT id FROM dispatch_contexts
     WHERE assignee_pane_key IN (SELECT value FROM json_each(?2)) AND rowid BETWEEN ?4 AND ?5)
  SELECT ${Wt}
    FROM seed CROSS JOIN dispatch_contexts d
      ON d.id = seed.id AND d.run_id = ?3 AND d.rowid BETWEEN ?4 AND ?5
    ${vt}`;function Q(e){let t=Ie({agentTerminalHandle:e.agent_terminal_handle,paneKey:e.pane_key});if(t.kind==="unidentifiable")return[];let n=`handle:${t.terminalHandle}`;return t.kind==="pane_and_terminal"?[n,`pane:${t.paneKey}`]:[n]}var Ce=e=>e.may_run===1||e.may_owe_action===1;function xe(e){let t=this.db.prepare(jr).all(e),n=[...new Map(t.map(u=>[u.dispatch_id,u])).values()];if(!n.some(u=>u.may_run===1))return[];let r=n.filter(Ce),o=this.db.prepare($r).all(JSON.stringify(r.map(u=>u.database_id)),e,r.reduce((u,l)=>Math.min(u,l.database_id),1/0)),i=new Map(o.map(u=>[u.database_id,u.position])),s=new Map;for(let u of r){let l=i.get(u.database_id)??0,a=Math.floor(l/U),d=s.get(a)??{anchor:u,position:l,rows:[]};d.rows.push(u),s.set(a,d)}let c=[...s.entries()].map(([u,{anchor:l,position:a,rows:d}])=>{let _=new Set(d.flatMap(Q));if(_.size===0)return d;let h=(E,C,x)=>this.db.prepare(E).get(e,C,x)?.database_id,f=h(Kr,l.database_id,a-u*U),g=f===void 0?void 0:h(qr,f,U-1),p=E=>JSON.stringify([..._].flatMap(C=>C.startsWith(E)?[C.slice(E.length)]:[])),m=this.db.prepare(Gr).all(p("handle:"),p("pane:"),e,g??0,f??l.database_id),j=new Set(d.map(E=>E.dispatch_id));return Xr([...d,...m.filter(E=>!j.has(E.dispatch_id))])});return Jr(c)}function Jr(e){let t=[];for(let n of e){let r=new Set(n.flatMap(Q)),o=t.find(i=>i.rows.length+n.length<=U&&![...r].some(s=>i.keys.has(s)));o?(o.rows.push(...n),r.forEach(i=>o.keys.add(i))):t.push({rows:n,keys:r})}return t.map(n=>n.rows.map(r=>r.dispatch_id))}function Xr(e){let t=e.filter(Ce),n=new Set(t.flatMap(Q));for(let r of e){let o=Ce(r)?[]:Q(r).filter(i=>n.has(i));o.length>0&&(o.forEach(i=>n.delete(i)),t.push(r))}return t}var Le="The worker inventory changed destructively while paging. Restart without --cursor.";function Yr(e,t){let n=["id = ?"],r=[e.dispatchId];t&&(n.push("run_id = ?"),r.push(t)),e.databaseId!==void 0&&(n.push("rowid = ?"),r.push(e.databaseId));let o=this.db.prepare(`SELECT rowid AS rowid FROM dispatch_contexts WHERE ${n.join(" AND ")}`).get(...r);if(!o)throw new T("worker_list_cursor_expired",Le);return o.rowid}function R(e={}){let t="COALESCE(w.created_at, d.created_at)",n=[],r=[];if(e.runId&&(n.push("d.run_id = ?"),r.push(e.runId)),e.dispatchIds){if(e.dispatchIds.length===0)return[];n.push("d.id IN (SELECT value FROM json_each(?))"),r.push(JSON.stringify(e.dispatchIds))}e.snapshot&&("databaseId"in e.snapshot?(n.push("d.rowid <= ?"),r.push(e.snapshot.databaseId)):(n.push(`(${t} < ? OR (${t} = ? AND d.id <= ?))`),r.push(e.snapshot.createdAt,e.snapshot.createdAt,e.snapshot.dispatchId))),e.after&&(n.push("d.rowid < ?"),r.push(Yr.call(this,e.after,e.runId)));let o=n,i=r,s=e.limit;if(e.terminalState){let d=wt.call(this,n,r,e.terminalState,s);if(d.length===0)return[];o=["d.rowid IN (SELECT value FROM json_each(?))"],i=[JSON.stringify(d)],s=void 0}let c=s===void 0?"":" LIMIT ?";s!==void 0&&i.push(s);let u=this.db.prepare(`SELECT d.id AS dispatch_id,
              d.rowid AS database_id,
              ${t} AS created_at,
              COALESCE(w.state, 'unsupervised') AS worker_state,
              COALESCE(w.agent_terminal_handle, d.assignee_handle) AS raw_agent_terminal_handle,
              COALESCE(r.pane_key, d.assignee_pane_key) AS raw_pane_key,
              COALESCE(w.worktree_id, r.worktree_id) AS worktree_id,
              w.stage AS worker_stage,
              ${Oe} AS handed_on_to,
              t.parent_id AS parent_task_id,
              d.task_id, d.run_id, d.status AS dispatch_status,
              d.termination_reason,
              (SELECT home_label FROM peer_runs WHERE run_id = d.run_id) AS coordinated_from,
              EXISTS (
                SELECT 1 FROM question_threads q
                 WHERE q.dispatch_id = d.id AND q.status = 'pending'
              ) AS pending_input,
              EXISTS (
                SELECT 1 FROM decision_gates g
                 WHERE g.task_id = d.task_id AND g.status = 'pending'
              ) AS pending_approval
         FROM dispatch_contexts d
         LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
         LEFT JOIN tasks t ON t.id = d.task_id AND t.run_id = d.run_id
         LEFT JOIN worker_terminal_resources r ON r.owner_dispatch_id = d.id
        ${o.length>0?`WHERE ${o.join(" AND ")}`:""}
        ORDER BY d.rowid DESC${c}`).all(...i),l=bt.call(this,u.map(d=>d.dispatch_id)),a=Ot.call(this,u.filter(d=>d.handed_on_to).map(d=>d.dispatch_id));return u.map(d=>{let _=l.get(d.dispatch_id)??null,h=d.handed_on_to?null:d.raw_agent_terminal_handle,f=d.handed_on_to?null:d.raw_pane_key;return{dispatchId:d.dispatch_id,taskId:d.task_id,runId:d.run_id,parentTaskId:d.parent_task_id,workerState:d.worker_state,dispatchStatus:d.dispatch_status,workerStage:d.worker_stage,agentTerminalHandle:h,paneKey:f,worktreeId:d.worktree_id,terminalState:Tt({workerState:d.worker_state,agentTerminalHandle:h,resource:_}),pendingInput:d.pending_input===1,pendingApproval:d.pending_approval===1,terminationReason:d.termination_reason,resource:_,handedOn:d.handed_on_to?{toDispatchId:d.handed_on_to,resource:a.get(d.dispatch_id)??null}:null,coordinatedFrom:d.coordinated_from,createdAt:d.created_at,databaseId:d.database_id}})}function Z(e){return e.length===0?[]:this.db.prepare(`SELECT * FROM federated_dispatches
        WHERE dispatch_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify([...e]))}var zr="structured:";function Dt(e){return`${zr}${e}`}var Vr=`
  SELECT json_extract(s.value, '$[0]') AS session_id, ${A(ke,"r")},
    EXISTS (
      SELECT 1 FROM dispatch_contexts d
      WHERE d.assignee_orca_session_id = json_extract(s.value, '$[0]')
        AND d.process_incarnation = json_extract(s.value, '$[1]')
    ) AS recorded_worker
  FROM json_each(?1) AS s
  LEFT JOIN worker_terminal_resources r ON r.rowid = (
    SELECT rowid FROM worker_terminal_resources
    WHERE process_incarnation = json_extract(s.value, '$[1]')
    ORDER BY updated_at DESC LIMIT 1
  )`;function ee(e){let t=[...new Set(e)];if(t.length===0)return[];let n=t.map(o=>[o,Dt(o)]);return this.db.prepare(Vr).all(JSON.stringify(n)).map(({session_id:o,recorded_worker:i,...s})=>({sessionId:o,resource:s.id===null?null:s,recordedWorker:i===1}))}var Qr=/^[A-Za-z0-9_-]{8,128}$/,Mt=e=>typeof e=="string"&&Qr.test(e);var Ft="structworker_";var Zr=["term_",Ft];function Pt(e){return Zr.some(t=>e.startsWith(t))}var te="orca_session_id:";function We(e){return Mt(e)&&!Pt(e)}function Ht(e){let t=`${te}${e}`;if(!eo(t))throw new Error(`Not an Orca session id: ${e}`);return t}function B(e){if(!e?.startsWith(te))return null;let t=e.slice(te.length);return We(t)?t:null}function eo(e){return B(e)!==null}var Ut=500,to=`
  SELECT s.value AS session_id, d.id AS dispatch_id
    FROM json_each(?1) s
    JOIN dispatch_contexts d ON d.rowid IN (
      SELECT rowid FROM dispatch_contexts
       WHERE creator_orca_session_id = s.value
       ORDER BY rowid DESC LIMIT ?2
    )
   WHERE d.creator_turn_source = 'connector'`;function Bt(e,t,n){let r={candidates:[],federated:[],chatParties:[]};if(t.length===0)return r;let o=new Map;for(let l of e.db.prepare(to).all(JSON.stringify([...new Set(t)]),ft))typeof l.session_id=="string"&&typeof l.dispatch_id=="string"&&o.set(l.dispatch_id,l.session_id);if(o.size===0)return r;let i=[...o.keys()],s=[];for(let l=0;l<i.length;l+=Ut)s.push(...R.call(e,{dispatchIds:i.slice(l,l+Ut)}));let c=W(e,s.map(l=>l.dispatchId)),u=s.flatMap(l=>{let a=c.get(l.dispatchId),d=o.get(l.dispatchId);return!a||!d||ro(l,a,n)?[]:[{sessionId:d,row:l,attention:a}]});return{candidates:u,federated:Z.call(e,u.map(l=>l.row.dispatchId)),chatParties:no(e,u)}}function no(e,t){return ee.call(e,t.flatMap(({row:n})=>{let r=n.agentTerminalHandle?B(n.agentTerminalHandle):null;return r?[r]:[]}))}function ro(e,t,n){if(e.workerState==="stopped"||e.workerState==="abandoned")return!0;let r=Se({attemptOutcome:Te(t,n).outcome,workerState:e.workerState,dispatchStatus:e.dispatchStatus});return r==="succeeded"||r==="failed"}function jt(e){let t={};for(let n of e)n.terminalState&&(t[n.terminalState]=(t[n.terminalState]??0)+1);return{total:e.length,counts:t}}function $t(e,t){if(t.mode==="unpaged"){let a=R.call(e,{runId:t.runId,terminalState:t.terminalState,limit:t.maxSnapshotRows+1});if(a.length>t.maxSnapshotRows)return{kind:"error",code:"worker_list_snapshot_too_large",message:`Legacy worker-list results support at most ${t.maxSnapshotRows} rows; update the client to use pagination.`};let d=t.terminalState?z.call(e,{runId:t.runId,terminalState:t.terminalState}):jt(a);return{kind:"ok",rows:a,inventory:d}}if(t.mode==="v3_snapshot"){let a=R.call(e,{dispatchIds:t.dispatchIds});return a.length!==t.dispatchIds.length||a.some((d,_)=>d.dispatchId!==t.dispatchIds[_])?{kind:"error",code:"worker_list_cursor_expired",message:Le}:{kind:"ok",rows:a}}let n=t.snapshot,r=t.after,o;if(t.legacyCursor){let a=be.call(e,t.legacyCursor);if(!a)return{kind:"error",code:"invalid_argument",message:`Unknown worker-list cursor ${t.legacyCursor}.`};let d=V.call(e,t.runId);if(!d)return{kind:"empty"};n=d,r=a,o=a}else if(!n){let a=V.call(e,t.runId);if(!a)return{kind:"empty"};n=a}let i=!t.hasCursor&&t.terminalState?t.maxSnapshotRows+1:t.limit+1,s;try{s=R.call(e,{runId:t.runId,terminalState:t.terminalState,snapshot:n,after:r,limit:i})}catch(a){if(a instanceof T)return{kind:"error",code:a.code,message:a.message};throw a}let c=!t.hasCursor&&!!t.terminalState&&"databaseId"in n;if(c&&s.length>t.maxSnapshotRows)return{kind:"error",code:"worker_list_snapshot_too_large",message:`Filtered worker-list snapshots support at most ${t.maxSnapshotRows} rows.`};let u=c&&s.length>t.limit,l;return t.needsInventory&&!u&&(l=!t.hasCursor&&!t.terminalState&&s.length<=t.limit?jt(s):z.call(e,{runId:t.runId,terminalState:t.terminalState,snapshot:n})),{kind:"ok",rows:s,snapshot:n,...o?{resolvedLegacyAfter:o}:{},...l?{inventory:l}:{}}}function Kt(e,t){return xe.call(e,t).map(n=>R.call(e,{runId:t,dispatchIds:n}))}function v(e){if(typeof e!="string")return null;let t=Date.parse(e.includes("T")?e:`${e.replace(" ","T")}Z`);return Number.isFinite(t)?t:null}var oo="local";var nc=Object.freeze({kind:"local",id:oo});var io=3e4;function qt(e,t,n){if(n.origins.has(e.dispatch_id))return n.startedAtByOrigin.get(e.dispatch_id);let r=N(t.hostScope??e.host_scope).kind;if(r!=="absent"&&r!=="local")return;if(t.createdAt!==null)return t.createdAt;let o=v(e.created_at)??v(e.fallback_created_at??null),i=v(e.completed_at);return e.state==="failed"&&o!==null&&i!==null&&i>=o&&i-o<=io?i:o??void 0}function Gt(e,t){try{let n=JSON.parse(e);if(!Array.isArray(n))return null;for(let r of n)if(typeof r=="object"&&r!==null&&"kind"in r&&r.kind==="worktree"&&"id"in r&&r.id===t&&"action"in r&&(r.action==="created_child"||r.action==="created_top_level")){let o="createdAt"in r&&typeof r.createdAt=="number"&&Number.isFinite(r.createdAt)?r.createdAt:null,i="hostScope"in r&&typeof r.hostScope=="string"?r.hostScope:null;return{createdAt:o,hostScope:i}}return null}catch{return null}}var y=`COALESCE(worktree_id, CASE WHEN json_valid(start_options)
  THEN json_extract(start_options, '$.resolvedWorktreeId') END)`,mc=`
  CREATE INDEX IF NOT EXISTS idx_worker_dispatches_worktree
    ON worker_dispatches((${y}))
    WHERE (${y}) IS NOT NULL`;function Jt(e,t){let n=t?[...new Set(t)]:null;if(n&&n.length===0)return new Map;let r=so(e,n);if(r.length===0)return new Map;let o=co(e,n,r),i=new Map;for(let c of r){let u=o.owners.has(c.dispatch_id),l=Gt(c.effects,c.worktree_id);if(!u&&!o.origins.has(c.dispatch_id)){let _=N(l?.hostScope??c.host_scope).kind;if(_!=="absent"&&_!=="local")continue}let a=i.get(c.worktree_id)??{startedAt:null,held:!1,releasedWithoutTerminal:!1},d=l!==null;if(l){let _=qt(c,l,o);_!==void 0&&(a.startedAt=Math.max(a.startedAt??0,_))}if(u)a.held||=o.heldOwners.has(c.dispatch_id);else{let _=o.handedOff.has(c.dispatch_id),h=Y.includes(c.state);d&&c.stage==="released"&&c.terminal_handle===null&&h&&(a.releasedWithoutTerminal=!0),a.held||=!_&&(c.terminal_handle!==null||!h||d&&c.stage!=="released")}i.set(c.worktree_id,a)}let s=new Map;for(let[c,u]of i)u.startedAt!==null&&s.set(c,{workerStartedAt:u.startedAt,released:!u.held&&(o.releasedWorktreeIds.has(c)||u.releasedWithoutTerminal)&&!o.heldWorktreeIds.has(c)});return s}function so(e,t){if(t===null)return e.db.prepare(`SELECT w.dispatch_id, w.state, w.stage, w.created_at, d.completed_at, d.host_scope,
                w.effects, w.agent_terminal_handle AS terminal_handle,
                (${y}) AS worktree_id
           FROM worker_dispatches AS w
           LEFT JOIN dispatch_contexts AS d ON d.id = w.dispatch_id
          WHERE (${y}) IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM federated_dispatches fd WHERE fd.dispatch_id = w.dispatch_id)
         UNION ALL
         SELECT dispatch_id, state, stage, created_at, NULL AS completed_at, NULL AS host_scope,
                effects, terminal_handle, worktree_id
           FROM remote_dispatch_attachments WHERE worktree_id IS NOT NULL`).all();let n=JSON.stringify(t);return e.db.prepare(`SELECT w.dispatch_id, w.state, w.stage, w.created_at, d.completed_at, d.host_scope,
              w.effects, w.agent_terminal_handle AS terminal_handle,
              (${y}) AS worktree_id
         FROM json_each(?) AS target
         CROSS JOIN worker_dispatches AS w
           ON (${y}) = target.value
         LEFT JOIN dispatch_contexts AS d ON d.id = w.dispatch_id
        WHERE NOT EXISTS (SELECT 1 FROM federated_dispatches fd WHERE fd.dispatch_id = w.dispatch_id)
       UNION ALL
       SELECT r.dispatch_id, r.state, r.stage, r.created_at, NULL AS completed_at, NULL AS host_scope,
              r.effects, r.terminal_handle, r.worktree_id
         FROM json_each(?) AS target
         CROSS JOIN remote_dispatch_attachments AS r
           ON r.worktree_id = target.value`).all(n,n)}function ao(e,t,n){if(t===null)return e.db.prepare(`SELECT origin_dispatch_id, owner_dispatch_id, prior_owner_dispatch_ids, created_at,
                host_scope, worktree_id, release_state
           FROM worker_terminal_resources`).all();let r=[...new Set(n.map(a=>a.dispatch_id))],o=[...new Set(n.map(a=>a.terminal_handle).filter(a=>!!a))],i=JSON.stringify(t),s=JSON.stringify(r),u=`SELECT t.origin_dispatch_id, t.owner_dispatch_id, t.prior_owner_dispatch_ids, t.created_at,
                      t.host_scope, t.worktree_id, t.release_state
                 FROM json_each(?) AS target
                 CROSS JOIN worker_terminal_resources AS t
                   ON t.worktree_id = target.value
               UNION
               SELECT t.origin_dispatch_id, t.owner_dispatch_id, t.prior_owner_dispatch_ids, t.created_at,
                      t.host_scope, t.worktree_id, t.release_state
                 FROM json_each(?) AS target
                 CROSS JOIN worker_terminal_resources AS t
                   ON t.origin_dispatch_id = target.value
               UNION
               SELECT t.origin_dispatch_id, t.owner_dispatch_id, t.prior_owner_dispatch_ids, t.created_at,
                      t.host_scope, t.worktree_id, t.release_state
                 FROM json_each(?) AS target
                 CROSS JOIN worker_terminal_resources AS t
                   ON t.owner_dispatch_id = target.value${o.length>0?`
       UNION
       SELECT t.origin_dispatch_id, t.owner_dispatch_id, t.prior_owner_dispatch_ids, t.created_at,
              t.host_scope, t.worktree_id, t.release_state
         FROM json_each(?) AS target
         CROSS JOIN worker_terminal_resources AS t
           ON t.terminal_handle = target.value`:""}`,l=o.length>0?[i,s,s,JSON.stringify(o)]:[i,s,s];return e.db.prepare(u).all(...l)}function co(e,t,n){let r=ao(e,t,n),o={origins:new Set,startedAtByOrigin:new Map,owners:new Set,heldOwners:new Set,handedOff:new Set,releasedWorktreeIds:new Set,heldWorktreeIds:new Set};for(let i of r){o.origins.add(i.origin_dispatch_id);let s=v(i.created_at),c=N(i.host_scope).kind;s!==null&&(c==="absent"||c==="local")&&o.startedAtByOrigin.set(i.origin_dispatch_id,Math.max(o.startedAtByOrigin.get(i.origin_dispatch_id)??0,s)),o.owners.add(i.owner_dispatch_id),i.release_state!=="released"&&o.heldOwners.add(i.owner_dispatch_id);for(let u of It(i.prior_owner_dispatch_ids)??[])o.handedOff.add(u);i.worktree_id!==null&&i.release_state==="released"?o.releasedWorktreeIds.add(i.worktree_id):i.worktree_id!==null&&o.heldWorktreeIds.add(i.worktree_id)}return o}var lo="('worker_done', 'escalation', 'merge_ready', 'handoff', 'decision_gate', 'question')";function Xt(e,t){let n=JSON.stringify(t),r=e.db.prepare(`SELECT w.dispatch_id, w.state, w.stage, w.created_at, w.effects,
              w.agent_terminal_handle AS terminal_handle,
              (${y}) AS worktree_id
         FROM json_each(?) AS target
         CROSS JOIN worker_dispatches AS w
           ON (${y}) = target.value
        WHERE NOT EXISTS (SELECT 1 FROM federated_dispatches fd WHERE fd.dispatch_id = w.dispatch_id)`).all(n),o=e.db.prepare(`SELECT r.dispatch_id, r.state, r.stage, r.created_at, r.effects, r.terminal_handle, r.worktree_id
         FROM json_each(?) AS target
         CROSS JOIN remote_dispatch_attachments AS r
           ON r.worktree_id = target.value`).all(n),i=e.db.prepare(`SELECT t.origin_dispatch_id, t.owner_dispatch_id, t.prior_owner_dispatch_ids,
              t.created_at, t.host_scope, t.worktree_id, t.release_state
         FROM json_each(?) AS target
         CROSS JOIN worker_terminal_resources AS t
           ON t.worktree_id = target.value`).all(n);if(r.length===0&&o.length===0&&i.length===0)return null;let s=new Map,c=new Set,u=(g,p)=>{c.add(p);let m=s.get(g);m||(m=new Set,s.set(g,m)),m.add(p)};for(let g of r)u(g.worktree_id,g.dispatch_id);for(let g of o)u(g.worktree_id,g.dispatch_id);for(let g of i)g.worktree_id&&(u(g.worktree_id,g.origin_dispatch_id),u(g.worktree_id,g.owner_dispatch_id));let l=JSON.stringify([...c]),a=[];c.size>0&&(a=e.db.prepare(`SELECT t.origin_dispatch_id, t.owner_dispatch_id, t.prior_owner_dispatch_ids,
                t.created_at, t.host_scope, t.worktree_id, t.release_state
           FROM json_each(?) AS target
           CROSS JOIN worker_terminal_resources AS t
             ON t.owner_dispatch_id = target.value
         UNION
         SELECT t.origin_dispatch_id, t.owner_dispatch_id, t.prior_owner_dispatch_ids,
                t.created_at, t.host_scope, t.worktree_id, t.release_state
           FROM json_each(?) AS target
           CROSS JOIN worker_terminal_resources AS t
             ON t.origin_dispatch_id = target.value`).all(l,l));let d=new Map,_=new Set,h=new Set,f=new Set;if(c.size>0){let g=e.db.prepare(`SELECT d.id, d.run_id, d.status, d.assignee_handle, d.assignee_orca_session_id,
                d.creator_orca_session_id, d.origin_ref, d.host_scope, d.created_at, d.completed_at,
                r.coordinator_orca_session_id
           FROM json_each(?) AS target
           CROSS JOIN dispatch_contexts AS d ON d.id = target.value
           LEFT JOIN runs AS r ON r.id = d.run_id`).all(l);for(let m of g)d.set(m.id,m);for(let m of e.db.prepare(`SELECT DISTINCT q.dispatch_id
           FROM json_each(?) AS target
           CROSS JOIN question_threads AS q INDEXED BY idx_questions_dispatch_status
             ON q.dispatch_id = target.value AND q.status = 'pending'`).all(l))_.add(String(m.dispatch_id));for(let m of e.db.prepare(`SELECT DISTINCT q.dispatch_id
           FROM json_each(?) AS target
           CROSS JOIN remote_questions AS q INDEXED BY idx_remote_questions_dispatch_status
             ON q.dispatch_id = target.value AND q.status = 'pending'`).all(l))_.add(String(m.dispatch_id));for(let m of e.db.prepare(`SELECT DISTINCT r.dispatch_id
           FROM json_each(?) AS target
           CROSS JOIN federation_relay_items AS r INDEXED BY idx_federation_relay_unacked
             ON r.direction = 'to_home' AND r.dispatch_id = target.value
          WHERE r.acked_at IS NULL`).all(l))h.add(String(m.dispatch_id));for(let m of e.db.prepare(`SELECT DISTINCT u.dispatch_id
           FROM json_each(?) AS target
           CROSS JOIN unread_worker_report_dispatches AS u
             ON u.dispatch_id = target.value`).all(l))h.add(String(m.dispatch_id));let p=uo(c,d,r,o);if(p.size>0)for(let m of e.db.prepare(`SELECT DISTINCT m.from_handle
             FROM json_each(?) AS target
             CROSS JOIN messages AS m INDEXED BY idx_messages_unread_worker_reports
               ON m.from_handle = target.value
            WHERE m.read = 0
              AND m.delivery_contract <> 'audit_only'
              AND m.type IN ${lo}`).all(JSON.stringify([...p])))f.add(String(m.from_handle))}return{localDispatches:r,remoteAttachments:o,worktreeTerminals:i,dispatchTerminals:a,dispatchMetaById:d,dispatchIdsByWorktree:s,pendingQuestionDispatches:_,unreadReportDispatches:h,unreadReportHandles:f}}function uo(e,t,n,r){let o=new Set;for(let i of e){o.add(`dispatch:${i}`);let s=t.get(i);s?.assignee_handle&&o.add(s.assignee_handle),s?.assignee_orca_session_id&&We(s.assignee_orca_session_id)&&o.add(Ht(s.assignee_orca_session_id))}for(let i of[...n,...r])i.terminal_handle&&o.add(i.terminal_handle);return o}function Yt(e,t,n){let r=n?.get(t);if(r)return r;let o=e.dispatch(t);if(!o)return;let i=o,s=a=>e.ownedResource(a)??e.formerResource(a),c=new Set([i.id]),u=a=>{for(let d of c)n?.set(d,a);return a},l=s(i.id);for(let a=o;!l&&a.follow_up_of_dispatch_id;){let d=e.dispatch(a.follow_up_of_dispatch_id);if(!d||c.has(d.id))break;c.add(d.id),a=d,l=s(d.id)}for(;;){let a=n?.get(i.id);if(a)return u({latest:a.latest,resource:a.resource??l});let d=l&&l.owner_dispatch_id!==i.id?l:void 0,_=e.followUp(i.id)??(d?e.dispatch(d.owner_dispatch_id):void 0);if(!_||c.has(_.id))return u({latest:i,resource:l});c.add(_.id),i=_,l=s(_.id)??l}}var po="turn_failure",ve=`{"provenance":"${po}",`;function zt(e){return e?.startsWith(ve)===!0}function Vt(e){return`substr(${e}, 1, ${ve.length}) = '${ve}'`}function _o(e){return`CASE WHEN ${Vt(e)} THEN NULL ELSE ${e} END`}var Qt=`COALESCE(
  ${_o("t.result")},
  CASE WHEN ${Vt("d.last_failure")} THEN d.last_failure END)`;var fo=new RegExp("(\\d+)","g"),go=new RegExp("[]","g"),Zt=String.raw`[/\\](?=\*(?![/\\]|\.\w))`,ho=new RegExp(String.raw`(^|[^\w*/\\]|${Zt})\*((?:[^\s*][^*]*?)?(?:[^\s*/\\]|${Zt}))\*(?=[^\w*]|$)`,"g"),mo=/(^|[^\w_])_([^\s_](?:[^_]*?[^\s_])?)_(?=[^\w_]|$)/g;function So(e){return e.replace(mo,"$1$2").replace(ho,"$1$2")}function Eo(e,t){let n=[],r=e.replace(go,"").replace(/`([^`]*)`/g,(o,i)=>`${n.push(i)-1}`).trim().replace(/^(#{1,6}|>|[-*+]|\d+[.)])(?:\s+|$)/,"").replace(/!?\[([^\]]*)\]\([^)]*\)/g,"$1").replace(/(\*\*|__)(.+?)\1/g,"$2");return t(r).replace(fo,(o,i)=>n[Number(i)]??"").trim()}function en(e,{lineLimit:t,skipLine:n,singleEmphasis:r=So}={}){for(let o of e.split(`
`)){let i=n?.test(o)?"":Eo(o.slice(0,t),r);if(i)return i}return""}var tn=80,ko=160,Ao=4e3;function nn(e){let t=De(e.taskTitle,tn)||Ro(e.spec),n=De(e.displayName,ko)||t;return{taskTitle:t,displayName:n}}function Ro(e){return De(en(e,{lineLimit:Ao})||e,tn)}function De(e,t){if(!e)return"";let n=e.trim().replace(/\s+/g," ");return n?n.length<=t?n:`${To(n.slice(0,t-3)).trimEnd()}...`:""}function To(e){if(e.length===0)return e;let t=e.charCodeAt(e.length-1);return t>=55296&&t<=56319?e.slice(0,-1):e}var yo=A(Ee),wo=Ee.map(e=>e==="result"?"NULL AS result":e).join(", "),Oo=`WITH RECURSIVE chain(id) AS (
  SELECT value FROM json_each(?)
  UNION
  SELECT d.follow_up_of_dispatch_id
    FROM dispatch_contexts d
    JOIN chain c ON d.id = c.id
   WHERE d.follow_up_of_dispatch_id IS NOT NULL
  UNION
  SELECT f.id
    FROM dispatch_contexts f
    JOIN chain c ON f.follow_up_of_dispatch_id = c.id
)
SELECT ${Ae}
  FROM dispatch_contexts
 WHERE id IN (SELECT id FROM chain)`,bo=`SELECT ${I}
  FROM worker_terminal_resources
 WHERE owner_dispatch_id IN (SELECT value FROM json_each(?))`,Io=`SELECT p.dispatch_id, p.resource_id
  FROM worker_terminal_resource_prior_owners p
  JOIN worker_terminal_resources r ON r.id = p.resource_id
 WHERE p.dispatch_id IN (SELECT value FROM json_each(?))
 ORDER BY r.updated_at DESC`,No=`SELECT ${I}
  FROM worker_terminal_resources
 WHERE id IN (SELECT value FROM json_each(?))`,Co=`SELECT ${Ae}
  FROM dispatch_contexts
 WHERE id IN (SELECT value FROM json_each(?))`,xo=`SELECT ${yo}
  FROM tasks
 WHERE id IN (SELECT value FROM json_each(?))`,Lo=`SELECT ${wo}
  FROM tasks
 WHERE id IN (SELECT value FROM json_each(?))`,Wo=`SELECT ${Et}
  FROM worker_dispatches
 WHERE dispatch_id IN (SELECT value FROM json_each(?))`,vo=`SELECT ${Re}
  FROM federated_dispatches
 WHERE dispatch_id IN (SELECT value FROM json_each(?))`,Do=`SELECT ${A(I.split(", "),"r")}
  FROM json_each(?) AS h
  JOIN worker_terminal_resources r ON r.rowid = (
    SELECT rowid FROM worker_terminal_resources
     WHERE terminal_handle = h.value
     ORDER BY updated_at DESC
     LIMIT 1
  )`,Lc=`SELECT d.id, ${Qt} AS result
  FROM dispatch_contexts d LEFT JOIN tasks t ON t.id = d.task_id
  WHERE d.id IN (SELECT value FROM json_each(?))`;function rn(e,t,n){let r=n??new Map,o=new Map,i=new Map,s=new Map,c=new Map,u=new Set,l=[...new Set(t)].filter(d=>!r.has(d));for(;l.length>0;){let d=e.db.prepare(Oo).all(JSON.stringify(l));for(let p of l)u.add(p);let _=[];for(let p of d)o.has(p.id)||(o.set(p.id,p),_.push(p.id)),u.add(p.id),p.follow_up_of_dispatch_id&&i.set(p.follow_up_of_dispatch_id,p);if(_.length===0)break;let h=e.db.prepare(bo).all(JSON.stringify(_));for(let p of h)s.set(p.owner_dispatch_id,p);let f=_.filter(p=>!s.has(p)),g=new Set;if(f.length>0){let p=e.db.prepare(Io).all(JSON.stringify(f)),m=new Map;for(let E of p)m.has(E.dispatch_id)||m.set(E.dispatch_id,E.resource_id);let j=[...new Set(m.values())];if(j.length>0){let E=e.db.prepare(No).all(JSON.stringify(j)),C=new Map(E.map(x=>[x.id,x]));for(let[x,ln]of m){let $=C.get(ln);$&&(c.set(x,$),u.has($.owner_dispatch_id)||g.add($.owner_dispatch_id))}}}l=[...g]}let a={dispatch:d=>o.get(d),ownedResource:d=>s.get(d),formerResource:d=>c.get(d),followUp:d=>i.get(d)};for(let d of t)Yt(a,d,r);return{lineages:r,dispatches:o}}function ne(e,t,n={}){let r=[...new Set(t)],o=new Map(n.existingDispatches),i=r.filter(f=>!o.has(f));if(i.length>0){let f=e.db.prepare(Co).all(JSON.stringify(i));for(let g of f)o.set(g.id,g)}let s=new Set(n.extraTaskIds??[]);for(let f of r){let g=o.get(f)?.task_id;g&&s.add(g)}let c=new Map,u=n.compactTasks?new Map:void 0,l=n.compactTasks&&n.includeTaskResults!==!1?new Map:void 0;if(s.size>0){let f=n.includeTaskResults===!1?Lo:xo,g=e.db.prepare(f).all(JSON.stringify([...s]));for(let p of g)if(n.compactTasks){let m=nn({spec:p.spec,taskTitle:p.task_title,displayName:p.display_name});u.set(p.id,m.taskTitle||m.displayName||null),l&&p.result!==null&&!zt(p.result)&&l.set(p.id,p.result?gt(p.result):null),c.set(p.id,{...p,spec:"",result:null})}else c.set(p.id,p)}let a=new Map,d=new Map;if(r.length>0){let f=e.db.prepare(Wo).all(JSON.stringify(r));for(let p of f)a.set(p.dispatch_id,p);let g=e.db.prepare(vo).all(JSON.stringify(r));for(let p of g)d.set(p.dispatch_id,p)}let _=new Map,h=[...new Set(n.structuredHandlesToFetch??[])];if(h.length>0){let f=e.db.prepare(Do).all(JSON.stringify(h));for(let g of f)_.set(g.terminal_handle,g)}return{dispatches:o,tasks:c,...u?{taskTitles:u}:{},...l?{taskSummaries:l}:{},workerDispatches:a,federatedDispatches:d,resourcesByHandle:_}}var Mo=`
  WITH created AS (
    SELECT rowid AS seq, id, status, creator_orca_session_id, creator_pane_key FROM dispatch_contexts
    WHERE creator_orca_session_id IN (SELECT value FROM json_each(?1))
    UNION ALL
    SELECT rowid AS seq, id, status, creator_orca_session_id, creator_pane_key FROM dispatch_contexts
    WHERE creator_pane_key IN (SELECT value FROM json_each(?2))
      AND (creator_orca_session_id IS NULL OR creator_orca_session_id NOT IN (SELECT value FROM json_each(?1)))
  )
  SELECT id, creator_orca_session_id, creator_pane_key FROM created
  WHERE status IN ('pending', 'dispatched')
  UNION
  SELECT id, creator_orca_session_id, creator_pane_key FROM (
    SELECT * FROM created ORDER BY seq DESC LIMIT ?3
  )`;function on(e,t){return e.orcaSessionIds.length===0&&e.paneKeys.length===0?[]:this.db.prepare(Mo).all(JSON.stringify(e.orcaSessionIds),JSON.stringify(e.paneKeys),t).flatMap(r=>typeof r=="object"&&r!==null&&"id"in r&&typeof r.id=="string"?[{id:r.id,creatorOrcaSessionId:"creator_orca_session_id"in r&&typeof r.creator_orca_session_id=="string"?r.creator_orca_session_id:null,creatorPaneKey:"creator_pane_key"in r&&typeof r.creator_pane_key=="string"?r.creator_pane_key:null}]:[])}function sn(e,t,n){let r=t.length>0?R.call(e,{dispatchIds:[...t]}):[];if(r.length===0)return{rows:[],attentionFacts:new Map,federatedDispatches:[],chatParties:[]};let o=r.map(s=>s.dispatchId),i=r.flatMap(s=>{let c=s.agentTerminalHandle?B(s.agentTerminalHandle):null;return c?[c]:[]});return{rows:r,attentionFacts:At(W(e,o),n),federatedDispatches:Z.call(e,o),chatParties:i.length>0?ee.call(e,i):[]}}function an(e,t){let n=rn(e,t),r=new Map,o=new Map;for(let s of t){let c=n.lineages.get(s);c&&(r.set(s,c),o.set(c.latest.id,c.latest))}let i=ne(e,[...o.keys()],{existingDispatches:o,includeTaskResults:!1,compactTasks:!0});return{lineages:r,rows:i}}_t("orca-orchestration-reader");var Fo=5e3,Po=-16384,D=null,Me=new X;function Ho(e){if(D?.path!==e){oe();let t=new nt(e,{readonly:!0,fileMustExist:!0,timeout:Fo});t.pragma(`cache_size = ${Po}`),D={path:e,connection:{db:t}}}return D.connection}function cn(e){try{let t=Ho(e.path);t.db.exec("BEGIN");try{return{id:e.id,ok:!0,value:Uo(t,e)}}finally{t.db.exec("COMMIT")}}catch(t){return oe(),{id:e.id,ok:!1,error:t instanceof Error?t.message:String(t)}}}function Uo(e,t){switch(t.read){case"connectorWorkerCandidates":return Bt(e,t.args.sessionIds,t.args.now);case"workerTerminalListPage":return $t(e,t.args);case"workerReportWaitRows":return Kt(e,t.args.runId);case"workerCreatedWorktrees":return Jt(e,t.args.worktreeIds);case"botOrchestrationRows":return Xt(e,t.args.worktreeIds);case"dispatchesCreatedByAny":return on.call(e,t.args.creators,t.args.recentLimit);case"dispatchWorkerListing":return sn(e,t.args.dispatchIds,t.args.now);case"dispatchWorkerRows":return ne(e,t.args.dispatchIds,{structuredHandlesToFetch:t.args.structuredHandles,compactTasks:!0});case"workerLineageRows":return an(e,t.args.dispatchIds);case"workerAttentionInputs":return W(e,t.args.dispatchIds)}}function oe(){Me.clear();let e=D;D=null;try{e?.connection.db.close()}catch{}}var re=dn.parentPort;re&&(re.on("message",e=>{Me.clear(),re.postMessage(cn(e)),Me.schedule(()=>D?.connection.db??null)}),re.on("close",oe));0&&(module.exports={closeOrchestrationReader,handleOrchestrationRead});
