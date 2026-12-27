// 자료(R)에서 v26과 보정안별 오차를 계산. 브라우저·Node 공용
(function(g){
const med=a=>{a=[...a].sort((x,y)=>x-y);const h=a.length>>1;return a.length%2?a[h]:(a[h-1]+a[h])/2},mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const EXTP={84:2500/34,59:1800/24.4},FALL={84:1.207,59:1.222};
// 신축 기준 평당가(확장비 차감). byC: 단지별 한 표, adj: 지역 차이 보정
function newRef(z,k,o){let L=(z.nwc[k]||[]);if(L.reduce((a,c)=>a+c.v.length,0)<3)return null;
  const f=c=>o.adj&&z.lv&&c.lv?Math.min(1,z.lv/c.lv):1;
  const m=o.byC?med(L.map(c=>med(c.v)*f(c))):med(L.flatMap(c=>c.v.map(x=>x*f(c))));return m-EXTP[k]}
const tmf=(t,o)=>o.cap&&t>1.1?1.1+(t-1.1)/2:t;
function comps(z,k,o){const ok=84+59-k;let L=z.c[k].map(x=>({...x}));
  if(o.thin){L=L.map(x=>{if(x.hh==null||x.hh>=10)return x;const y=z.c[ok].find(q=>q.id===x.id&&q.hh>=10),a=newRef(z,k,{}),b=newRef(z,ok,{});return y&&a&&b?{...x,py:y.py*a/b,rs:null}:x})}
  return L}
function est(z,k,o,mult){const all=comps(z,k,o);if(!all.length)return null;const inr=all.filter(x=>x.d<=z.rad),u=inr.length?inr:all,n1=all.filter(x=>x.d<=1000);
  const f=x=>x.py*.985*x.loc*Math.min(tmf(x.tm,o),x.rs!=null?x.rs/.965:9);
  if(n1.length)return{v:med(n1.map(f)),mode:'near',n:n1.length};
  const c=med(u.map(f)),nw=newRef(z,k,o);return nw?{v:Math.sqrt(c*nw*mult),mode:'blend',n:u.length}:{v:c,mode:'nonew',n:u.length}}
const OPT={v26:{},'1 단지별 한 표':{byC:1},'2 지역 보정':{adj:1},'3 소량 타입 환산':{thin:1},'4 급등분 절반':{cap:1},'1+2':{byC:1,adj:1},'1+3':{byC:1,thin:1},'1+4':{byC:1,cap:1},'1+2+3':{byC:1,adj:1,thin:1}};
function run(R){const out=[];for(const k of [84,59]){const Z=R.filter(z=>z.act&&z.act[k]&&z.c[k].length);for(const nm in OPT){const o=OPT[nm],pr=Z.map(z=>({c:z.city,r:newRef(z,k,o)})).map((p,i)=>p.r&&{c:p.c,p:Z[i].act[k].py/p.r}).filter(Boolean);
  const T=Z.map(z=>{const q=pr.filter(p=>p.c!==z.city),e=est(z,k,o,q.length>=5?med(q.map(p=>p.p)):FALL[k]);return{n:z.name,city:z.city,fresh:z.date<'2025-12-25',mode:e.mode,nc:e.n,tm:Math.max(...z.c[k].map(x=>x.tm)),e:e.v/z.act[k].py-1}});
  out.push({k,nm,T,mult:pr.length?med(pr.map(p=>p.p)):null})}}return out}
function stat(T){const e=T.map(t=>t.e),a=e.map(Math.abs);return{n:e.length,abs:+(mean(a)*100).toFixed(1),avg:+(mean(e)*100).toFixed(1),in10:a.filter(x=>x<=.1).length,hi10:e.filter(x=>x>.1).length}}
function report(R){const O=run(R),L=[];for(const o of O){const s=stat(o.T),g=(l,f)=>{const t=o.T.filter(f);return t.length?l+' '+t.length+'곳 '+stat(t).abs+'%':''};
  L.push([o.k,o.nm,s.n+'곳','오차 '+s.abs+'%','평균 '+s.avg+'%','±10안 '+s.in10,'10%초과 비쌈 '+s.hi10,'배율 '+(o.mult||0).toFixed(3),g('1km밖',t=>t.mode!=='near'),g('25하반기',t=>t.fresh),g('급등',t=>t.tm>1.1)].join(' | '))}
  const w=O.filter(o=>o.nm==='v26');for(const o of w)for(const [l,f] of [['1km안 2곳 이상',t=>t.mode==='near'&&t.nc>=2],['1km안 1곳',t=>t.mode==='near'&&t.nc===1],['1km밖',t=>t.mode!=='near']]){const t=o.T.filter(f);if(t.length)L.push('폭 '+o.k+' '+l+' '+t.length+'곳: '+[.05,.075,.1,.125,.15].map(b=>'±'+b*100+'%안 '+t.filter(x=>Math.abs(x.e)<=b).length).join(', '))}
  return L.join('\n')}
g.BT={med,mean,newRef,est,run,stat,report,OPT};if(typeof module!=='undefined')module.exports=g.BT;
})(typeof window!=='undefined'?window:globalThis);

;(()=>{const B=window.BT,L=[],P=s=>L.push(s),out=document.getElementById('bt');
let sv={};try{sv=JSON.parse(localStorage.bt27||'{}')}catch(e){}
const R=Object.values(sv);if(!R.length){out.textContent='저장 자료 없음';return}
const k=84,FB={a:1.207,b:1.318},V26={},V27={byC:1,adj:1},nc=z=>(z.nwc[k]||[]).length,Z=R.filter(z=>z.act&&z.act[k]&&z.c[k].length);
const mult=(o,city,fb,sel)=>{const q=Z.filter(z=>z.city!==city&&(!sel||sel(z))).map(z=>{const r=B.newRef(z,k,o);return r&&z.act[k].py/r}).filter(Boolean);return q.length>=5?B.med(q):fb};
const run=pick=>Z.map(z=>{const [o,sel]=pick(z),fb=o===V26?FB.a:FB.b,e=B.est(z,k,o,mult(o,z.city,fb,sel));return{n:z.name,mode:e.mode,nc:nc(z),fresh:z.date<'2025-12-25',tm:1,e:e.v/z.act[k].py-1}});
const T={v26:run(()=>[V26]),v27:run(()=>[V27])};for(const m of [2,3,4,5])T['신축 '+m+'곳 미만은 v26']=run(z=>[nc(z)<m?V26:V27]);
T['3곳 미만 v26, 배율도 3곳 이상만으로']=run(z=>nc(z)<3?[V26]:[V27,x=>nc(x)>=3]);
P('시험 끝 '+R.length+'곳, 84 '+Z.length+'곳');
const st=t=>{const s=B.stat(t);return s.n+'곳 오차 '+(B.mean(t.map(x=>Math.abs(x.e)))*100).toFixed(2)+'% 평균 '+s.avg+'% ±10안 '+s.in10+' 10%초과비쌈 '+s.hi10};
for(const a in T){P(a+' | 전체 '+st(T[a])+' | 1km밖 '+st(T[a].filter(t=>t.mode!=='near')))}
const sm=i=>T.v26[i].mode!=='near'&&T.v26[i].nc<3;for(const a of ['v26','v27'])P('신축 3곳 미만 1km밖만 '+a+' | '+st(T[a].filter((t,i)=>sm(i))));
for(const a of ['v26','v27'])P('신축 3곳 이상 1km밖만 '+a+' | '+st(T[a].filter((t,i)=>t.mode!=='near'&&t.nc>=3)));
T.v26.forEach((t,i)=>{if(t.mode!=='near')P([t.nc+'곳',t.mode,t.n,'v26 '+(t.e*100).toFixed(1),'v27 '+(T.v27[i].e*100).toFixed(1)].join(' | '))});
out.textContent=L.join('\n')})();
