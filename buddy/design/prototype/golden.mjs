// Writes golden.json: numbers from the approved prototype that the app's port must reproduce.
//   node golden.mjs
import fs from 'node:fs';
const dir = new URL('.', import.meta.url);
const src = fs.readFileSync(new URL('rig.js', dir), 'utf8');
const rig = src.slice(0, src.indexOf('/* ---------- the painting as a bendable sheet'));
const run = new Function('document', 'matchMedia', rig + `
  const r=v=>+v.toFixed(4), out={weights:{},warp:{},springs:{},physics:{}};
  const POSES={rest:{},joy:FACES.joy,sad:FACES.sad,turned:{yaw:.7,pitch:-.55,tilt:.12,lean:.05,hx:3,hy:-4,by:-6,sq:.05,grow:.04,puff:.6}};
  for(const c of CAST){me=c;const pts=[];
    const xs=[.1,.3,.5,.7,.9],ys=[.1,.35,.6,.9],W=c.neck[0]*2,H=c.foot[1];
    for(const x of xs)for(const y of ys)pts.push([Math.round(x*W),Math.round(y*H)]);
    c.parts.forEach(p=>pts.push(p.tip));
    out.weights[c.id]=pts.map(([x,y])=>{const w=weigh(c,x,y);return{at:[x,y],h:r(w.h),dome:r(w.dome),rim:r(w.rim),p:w.p.map(r)}});
    out.warp[c.id]={};
    for(const n in POSES){Object.assign(S,N,POSES[n]);t=0;breath=.5;c.parts.forEach((q,i)=>q.a=(i%2?-1:1)*.1);frameTrig();
      out.warp[c.id][n]=pts.map(([x,y])=>{const o=[0,0];warp(x,y,weigh(c,x,y),o,0);return o.map(r)})}
    // loose parts: head jerks to one side, everything else at rest, 1/120 s steps
    Object.assign(S,N);c.parts.forEach(q=>{q.a=undefined;q.flip=0});t=0;const tr=[];
    for(let i=1;i<=120;i++){t=i/120;S.hx=i<12?i:12;S.ear=.3;S.arm=.2;physics(1/120);if(i%20===0)tr.push(c.parts.map(q=>r(q.a)))}
    out.physics[c.id]=tr}
  // springs from rest to a face, 1/120 s steps
  for(const f of ['joy','sad','surprised']){const s={...N},v={};for(const k in N)v[k]=0;const T={...N,...FACES[f]},tr=[];
    for(let i=1;i<=120;i++){for(const k in N){const K=STIFF[k]||120;v[k]+=((T[k]-s[k])*K-v[k]*2*Math.sqrt(K)*(ZETA[k]||.9))/120;s[k]+=v[k]/120}if(i%30===0)tr.push(Object.fromEntries(Object.keys(N).map(k=>[k,r(s[k])])))}
    out.springs[f]=tr}
  out.poses=POSES;return out;`);
const golden = run({ getElementById: () => null }, () => ({ matches: false }));
fs.writeFileSync(new URL('golden.json', dir), JSON.stringify(golden));
console.log('luna joy', golden.warp.luna.joy.slice(0, 3), 'physics rows', golden.physics.luna.length);
