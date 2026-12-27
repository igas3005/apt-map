window.__runner=function(){
 const EXT={84:2500,59:1800},bk=t=>Math.floor(t[1]+1e-6),num=v=>+String(v==null?'':v).replace(/,/g,'')||0;
 const lcs=(a,b)=>{let best=0;const dp=Array(b.length+1).fill(0);for(let i=1;i<=a.length;i++){let prev=0;for(let j=1;j<=b.length;j++){const t=dp[j];dp[j]=a[i-1]===b[j-1]?prev+1:0;if(dp[j]>best)best=dp[j];prev=t}}return best};
 const coreName=(nm,adr)=>{let v=nn(nm);for(const w of String(adr).match(/[가-힣]{2,}(?=시|군|구|동|읍|면)(?=[가-힣](?:\s|$|[\d,(]))/g)||[])v=v.split(w+'역').join('').split(w).join('');return v};
 return async function(r){
  const g=window.__geo[r.HOUSE_MANAGE_NO],nd=r.RCRIT_PBLANC_DE;S.asOf=new Date(nd+'T00:00:00');S.center={lat:g[0],lon:g[1]};
  const CUT=ymdOf(S.asOf),cut1=ymdAgo(12),cut2=ymdAgo(24),Y=S.asOf.getFullYear(),tr=id=>tradesOf(id).filter(t=>t[0]<CUT);
  const yearOf=c=>BY.get(c.id)||(BLD[bkey(c)]&&BLD[bkey(c)][1])||0,big=c=>{const b=BLD[bkey(c)];return !b||!b[0]||b[0]>=100};
  const info=l=>pool(l.filter(c=>{const y=BY.get(c.id);return y&&y<=Y&&Y-y<=10}),6,async c=>{window.__st='건물정보 '+c.name;try{const v=await fetchBld(c);BLDC.put(bkey(c),v,v&&v.temp)}catch(e){window.__log.push(e.msg||e.message||e.kind)}});
  const act={};for(const k of [84,59]){const a=await saleBandOf(r,k);act[k]=a&&{py:a.amt/(a.su/PY),sh:a.short}}
  let rad=1000,cand=[];const reg=await regionB(g[0],g[1]),code5=String(reg.code).slice(0,5);
  for(const R of [1000,2000,3000]){rad=R;cand=nearby(g[0],g[1],R).map(i=>C[i.id]);const cs=new Set(cand.map(c=>c.code));cs.add(code5);window.__st='실거래 '+[...cs].join();await ensureTrades(cs,24);if(S.liveErr)throw S.liveErr;await info(cand.filter(c=>BLD[bkey(c)]===undefined));cand=cand.filter(big);if(cand.filter(c=>{const y=yearOf(c);return y&&y<=Y&&Y-y<=5}).length>=3)break}
  await ensureTrades(new Set([code5]),28);if(S.liveErr)throw S.liveErr;
  const all5=withLegacy([code5]),gr=C.filter(c=>all5.has(c.code)).map(c=>tr(c.id)),sc=new Set([...cand.map(c=>c.code),code5]);
  window.__st='분양권';await ensureSilv(sc,24);const all=withLegacy(sc),pl=[];
  for(const s of SILVG.values())if(all.has(s.code))pl.push({name:s.name,umd:s.umd,tr:s.trades.filter(t=>t[0]>=cut2&&t[0]<CUT)});
  for(const c of cand){const t=(SILVC.get(c.id)||[]).filter(t=>t[0]>=cut2&&t[0]<CUT);if(t.length)pl.push({name:c.name,umd:String(c.umd).split(' ').pop(),tr:t})}
  const match=r0=>{const adr=r0.HSSPLY_ADRES,from=+String(r0.RCRIT_PBLANC_DE).replace(/\D/g,'')||0,a=coreName(r0.HOUSE_NM,adr);let best=null,bs=0;for(const q of pl){if(!q.tr.length||q.tr.some(t=>t[0]<from&&!/입주권/.test(t[4]||'')))continue;const b=coreName(q.name,adr),sd=q.umd&&String(adr).includes(q.umd),m=Math.min(a.length,b.length),L=a&&b?(a.includes(b)||b.includes(a)?m:lcs(a,b)):0;if(L>=4&&L>=m*0.5&&(sd||L>=6)&&(L>bs||(L===bs&&q.tr.length>(best?best.tr.length:0)))){best=q;bs=L}}return best};
  const level=async(la,lo,k)=>{const cs=nearby(la,lo,1000).map(i=>C[i.id]);await ensureTrades(new Set(cs.map(c=>c.code)),12);if(S.liveErr)throw S.liveErr;const inK=t=>t[0]>=cut1&&(k===84?t[1]>60.5&&t[1]<=85.5:t[1]>58&&t[1]<=60.5);const u=cs.filter(c=>yearOf(c)&&yearOf(c)<=Y&&Y-yearOf(c)<=10&&tr(c.id).some(inK));await info(u.filter(c=>BLD[bkey(c)]===undefined));const v=u.filter(big).map(c=>med(tr(c.id).filter(inK).map(t=>t[3]/t[1])));return v.length>=2?med(v):null};
  // 보정 2: 반경 1km, 준공 16~31년 단지(전용 50~85㎡, 5건 이상)의 단지별 전용㎡당 중위가. 3곳 이상일 때만
  const oldLv=async(la,lo)=>{const cs=nearby(la,lo,1000).map(i=>C[i.id]);await ensureTrades(new Set(cs.map(c=>c.code)),12);if(S.liveErr)throw S.liveErr;const v=[];for(const c of cs){const y=yearOf(c);if(!y||Y-y<16||Y-y>31)continue;const t=tr(c.id).filter(t=>t[0]>=cut1&&t[1]>50&&t[1]<=85.5);if(t.length>=5)v.push(med(t.map(x=>x[3]/x[1])))}return v.length>=3?med(v):null};
  const o={name:r.HOUSE_NM,city:window.__city(r),date:nd,rad,act,lv:await oldLv(g[0],g[1]),nwc:{84:[],59:[]},c:{84:[],59:[]}};
  for(const x of window.__comps(r).slice(0,9)){const id=x.r.HOUSE_MANAGE_NO,p=window.__geo[id];let loc=1;if(x.d>1000)for(const kk of [84,59]){const a=await level(g[0],g[1],kk),b=await level(p[0],p[1],kk);if(a&&b){loc=locFactor(a,b);break}}
   const tm=timeFactor(gr,new Date(x.r.RCRIT_PBLANC_DE+'T00:00:00'))||1,pm=match(x.r),[mdl]=await saleData(String(id));
   for(const k of [84,59]){const b=await saleBandOf(x.r,k);if(!b)continue;const hh=(Array.isArray(mdl)?mdl:[]).filter(q=>Math.floor(parseFloat(q.HOUSE_TY)+1e-6)===k).reduce((a,q)=>a+num(q.SUPLY_HSHLDCO)+num(q.SPSPLY_HSHLDCO),0),rv=pm?pm.tr.filter(t=>bk(t)===k&&!/입주권/.test(t[4]||'')).map(t=>t[3]):[];o.c[k].push({id,d:x.d,py:b.amt/(b.su/PY),hh:hh||null,rs:rv.length>=3?(med(rv)-EXT[k])/b.amt:null,tm,loc})}}
  for(const c of cand.filter(c=>{const y=yearOf(c);return y&&y<=Y&&Y-y<=5})){const lv=await oldLv(c.lat,c.lon),b=BLD[bkey(c)],ra=(b&&b[6])||SUPPLY;for(const k of [84,59]){const v=tr(c.id).filter(t=>t[0]>=cut1&&bk(t)===k).map(t=>t[3]/((t[1]*ra)/PY));if(v.length)o.nwc[k].push({n:c.name,v,lv})}}
  return o}
}
