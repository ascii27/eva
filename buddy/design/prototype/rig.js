// The script inside index.html with the picture data taken out, for reading and for golden.mjs.

const $=i=>document.getElementById(i), INK='#2B1B4D', TAU=Math.PI*2;
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)), lerp=(a,b,k)=>a+(b-a)*k, rnd=(a,b)=>a+Math.random()*(b-a), pick=a=>a[Math.random()*a.length|0];
const calm=matchMedia('(prefers-reduced-motion: reduce)').matches?.3:1;
const ART={}; // art.json, see prep.py
const WORLD={
 sakura:['#FF9CC8','#FFE6F1','rgba(255,255,255,.38)','#FFD86B','#C3B0FF','#8FE8D8','#FFB89A'],
 starlight:['#1E1660','#6A45B8','rgba(255,255,255,.10)','#FFD86B','#FF9CC4','#7FDBFF','#C3B0FF'],
 soda:['#3FBDF2','#D2F5FF','rgba(255,255,255,.40)','#FFD86B','#FF9CC4','#9AF0CB','#C3B0FF'],
 sunset:['#FF8A5C','#FFE08F','rgba(255,255,255,.32)','#FFF0A0','#FF9CC4','#9FE0FF','#C9B6FF']};

/* ---------- where each painting bends, in its own pixels ----------
   part: outline, soft edge, pivot, loose tip, stiffness, follow = swings with the head or the body, use = what drives it */
const P=(poly,soft,piv,tip,k,on,use,amp=1)=>({poly,soft,piv,tip,k,on,use,amp});
const CAST=[
 {name:'Luna',id:'luna',world:'sakura',chip:'#C3A6FF',hello:"[joy]Hi! I'm Luna! [wave]Poke me, type to me, or hold the button to talk.",
  mid:[300,240],face:[150,150],neck:[312,385],foot:[320,522],mouth:{at:[308,303],w:27,h:36,kind:'girl',line:'#6B2F4A',in:'#B4506C',tongue:'#F792A0'},lash:'#3C1D45',browAt:[[240,193],[368,193]],browLine:'#8A4F73',cheeks:[[237,284],[372,270]],
  head:[[-30,-40],[600,-40],[600,283],[470,288],[463,330],[442,372],[395,398],[340,362],[262,366],[222,396],[150,412],[50,405],[-30,340]],hsoft:16,
  parts:[P([[-20,40],[112,48],[130,115],[112,190],[104,335],[-20,335]],16,[120,100],[35,300],60,'head','hair',1.3),P([[432,25],[570,50],[570,290],[466,285],[448,130]],16,[425,85],[505,265],64,'head','hair',1.3),
   P([[66,265],[178,262],[205,335],[228,402],[60,415]],18,[165,250],[125,400],85,'head','hair',.8),P([[396,300],[474,275],[480,385],[396,398]],16,[425,250],[440,380],85,'head','hair',.8),
   P([[442,425],[452,284],[580,284],[580,425]],14,[480,428],[520,300],110,'body','arm',1),P([[252,440],[395,440],[395,530],[252,530]],14,[325,455],[325,520],120,'body','hair',.5)]},
 {name:'Mochi',id:'mochi',world:'starlight',chip:'#CDBBFF',hello:"[joy]Hi hi! I'm Mochi! [wave]Pet my ears, type to me, or hold the button to talk. [curious]Let's play?",
  mid:[200,262],face:[150,130],neck:[190,392],foot:[235,531],mouth:{at:[193,320],w:33,h:32,kind:'muzzle',line:'#4B2347',in:'#C2566F',tongue:'#F79AA6'},lash:'#43203F',brows:[[147,193,24],[263,203,26]],cheeks:[[100,300],[300,316]],
  head:[[-30,-30],[440,-30],[455,285],[388,340],[345,378],[290,392],[185,386],[112,362],[40,325],[-30,270]],hsoft:14,
  parts:[P([[36,-20],[125,30],[172,100],[112,140],[28,150]],18,[102,130],[66,6],150,'head','earL',1),P([[268,105],[395,-10],[440,15],[428,168],[338,150]],18,[338,132],[405,28],150,'head','earR',1),
   P([[-10,138],[88,148],[86,255],[-10,255]],14,[64,168],[22,235],95,'head','hair',1),P([[328,163],[432,163],[442,285],[366,278]],14,[378,185],[402,268],95,'head','hair',1),
   P([[370,275],[560,270],[560,590],[372,580],[362,490]],20,[385,525],[500,300],70,'body','tail',1),P([[-10,335],[78,342],[128,398],[136,474],[60,484],[-10,425]],16,[128,432],[38,372],110,'body','arm',-1),
   P([[150,382],[216,382],[216,455],[150,455]],10,[183,388],[183,445],120,'body','hair',1.4)]},
 {name:'Spark',id:'spark',world:'soda',chip:'#9CEBFA',hello:"[joy]Beep! I'm Spark! [wave]Boop my screen, type to me, or hold the button to talk. Ready to help!",
  mid:[205,250],face:[170,130],neck:[205,366],foot:[205,530],mouth:{at:[207,279],w:26,h:27,kind:'led',line:'#7FF3F4',in:'#7FF3F4'},led:'#7FF3F4',cheeks:[[115,290],[295,277]],
  head:[[-30,-30],[480,-30],[480,215],[398,280],[362,330],[300,357],[110,357],[48,325],[-30,280]],hsoft:9,
  parts:[P([[15,0],[128,8],[134,112],[72,132]],16,[100,118],[58,25],170,'head','earL',1),P([[248,112],[270,-10],[350,-10],[352,55],[318,125]],16,[286,112],[318,8],170,'head','earR',1),
   P([[-10,128],[36,128],[44,212],[14,222]],9,[28,212],[16,146],130,'head','hair',1.6),P([[348,98],[394,98],[386,190],[352,192]],9,[366,190],[367,124],130,'head','hair',1.6),
   P([[308,350],[366,285],[470,270],[470,372],[392,402],[318,408]],12,[316,386],[430,308],120,'body','arm',1),P([[-10,380],[98,383],[108,420],[82,545],[-10,545]],12,[98,406],[42,512],100,'body','hair',.8)]},
 {name:'Stella',id:'stella',world:'sunset',chip:'#FFE9C9',float:1,hello:"[joy]Hello! I'm Stella! [wave]Flick my ears, type to me, or hold the button to talk. [curious]What's next?",
  mid:[266,170],face:[150,130],neck:[270,285],foot:[285,500],mouth:{at:[257,226],w:28,h:28,kind:'muzzle',line:'#54264A',in:'#C2566F',tongue:'#F79AA6'},lash:'#46203F',brows:[[205,117,22],[331,124,22]],cheeks:[[176,216],[356,233]],
  head:[[-30,-30],[620,-30],[660,430],[540,430],[520,372],[482,347],[448,313],[412,288],[370,277],[300,285],[250,285],[180,277],[150,300],[122,350],[104,420],[-60,420]],hsoft:12,
  parts:[P([[-60,60],[108,90],[148,140],[150,265],[118,345],[100,420],[-60,420]],16,[140,122],[40,318],62,'head','flopL',1),P([[414,150],[470,96],[650,120],[650,430],[540,430],[520,372],[482,347],[448,313],[408,284]],9,[428,138],[552,328],62,'head','flopR',1),
   P([[92,8],[232,8],[215,92],[132,162],[92,112]],12,[178,66],[115,112],110,'head','hair',1),P([[333,18],[462,18],[484,140],[390,170],[333,112]],12,[405,76],[412,155],110,'head','hair',1),
   P([[118,382],[196,382],[198,465],[118,465]],14,[190,372],[142,445],60,'body','hair',1.3),P([[388,322],[470,338],[530,385],[530,470],[390,455]],14,[392,330],[480,415],60,'body','hair',1.3),
   P([[122,330],[198,328],[200,384],[122,392]],12,[202,340],[136,366],110,'body','arm',1),P([[355,328],[432,333],[432,392],[360,390]],12,[356,340],[414,374],110,'body','arm',-1),
   P([[200,442],[284,456],[284,522],[226,522]],14,[238,440],[262,508],80,'body','hair',1.3),P([[325,456],[380,432],[382,522],[325,522]],14,[345,440],[352,508],80,'body','hair',1.3)]}];
let me=CAST[0];

/* ---------- pose: every number is a spring, so nothing ever snaps ---------- */
const N={yaw:0,pitch:0,tilt:0,hx:0,hy:0,lean:0,by:0,sq:0,grow:0,open:1,wink:0,happy:0,wide:1,gx:0,gy:0,brow:0,browY:0,browA:0,smile:.9,mo:0,mw:1,blush:0,shine:0,tear:0,puff:0,ear:0,arm:0,tail:.25};
const FACES={
 calm:{}, happy:{smile:1.2,wide:1.03,blush:.35,ear:.1,tail:.6},
 joy:{happy:1,smile:1.2,mo:.6,blush:.6,hy:-2,tilt:.05,tail:1,ear:.12},
 excited:{wide:1.08,shine:1,smile:1.2,mo:.6,blush:.5,browY:-7,brow:.8,hy:-3,arm:.18,tail:1.2,ear:.28},
 surprised:{wide:1.12,mo:.8,mw:.6,browY:-11,brow:1,hy:-5,smile:.2,arm:.2,ear:.4,tail:0,sq:.03},
 sad:{browA:.9,browY:-2,brow:1,open:.74,smile:-.8,pitch:.8,tilt:.06,gy:.5,tear:1,by:3,ear:-.42,arm:-.18,tail:-.3},
 care:{browA:.6,browY:-3,brow:.9,open:.9,smile:.5,tilt:.1,pitch:.25,by:1,ear:-.2,grow:.03,tail:0},
 curious:{tilt:-.15,wide:1.06,brow:.8,browY:-8,smile:.6,mo:.14,mw:.6,yaw:.35,ear:.25,tail:.5},
 think:{gx:.8,gy:-.8,yaw:.7,pitch:-.55,tilt:.09,brow:.8,browA:.15,browY:-3,smile:.15,mw:.62,ear:.08,arm:-.08},
 shy:{blush:1.1,gx:-.8,gy:.5,yaw:-.6,tilt:-.1,pitch:.5,smile:.8,open:.84,browA:.5,brow:.7,ear:-.22,arm:-.1,tail:.5},
 proud:{happy:1,smile:1.15,pitch:-.8,blush:.4,sq:.03,ear:.2,tail:.9},
 pout:{puff:1,browA:-.7,browY:3,brow:1,smile:-.55,mw:.62,yaw:-.7,gx:.5,blush:.7,open:.84,ear:-.12,tail:-.2},
 sleepy:{open:.32,smile:.4,mo:.1,mw:.5,pitch:.6,tilt:.11,by:3,ear:-.3,arm:-.15,tail:0},
 wink:{wink:1,smile:1.2,mo:.5,tilt:.1,blush:.5,arm:.1,ear:.12,tail:.8}};
const S={}, V={}; for(const k in N){S[k]=N[k];V[k]=0}
const STIFF={open:900,wink:500,mo:700,mw:500,gx:320,gy:320,happy:260,tear:14,blush:26,shine:60,lean:55,tilt:75,yaw:70,pitch:75,by:80,hx:80,hy:120,sq:230,ear:110,arm:130,tail:30,grow:50};
const ZETA={sq:.35,hy:.5,tilt:.62,yaw:.75,by:.5,ear:.42,arm:.5};
let face='calm', faceUntil=0, mode='idle', t=0, look={x:0,y:0,until:0}, blink=1, nextBlink=1.5, sacc={x:0,y:0,at:0}, gest=null, lastTouch=0, idleAt=6, typed='';
const wear=(f,s=4)=>{face=f;faceUntil=t+s}, kick=(k,v)=>{V[k]+=v*calm};
const hop=(p=1)=>{kick('by',-105*p);kick('sq',1.5*p)};
const gesture=(n,s)=>gest={n,from:t,to:t+s};
let breath=0;

/* ---------- the bend: loose parts turn, then the head, then the body ---------- */
const step=(e0,e1,x)=>{const k=clamp((x-e0)/(e1-e0));return k*k*(3-2*k)};
function inside(poly,x,y){let d=1e9,s=-1;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const[a,b]=poly[i],[c,e]=poly[j],vx=c-a,vy=e-b,k=clamp(((x-a)*vx+(y-b)*vy)/(vx*vx+vy*vy));d=Math.min(d,Math.hypot(x-a-vx*k,y-b-vy*k));if((b>y)!==(e>y)&&x<(c-a)*(y-b)/(e-b)+a)s=-s}return d*s}
function weigh(c,x,y){const u=(x-c.mid[0])/c.face[0],v=(y-c.mid[1])/c.face[1],r=u*u+v*v;
  return{h:step(-c.hsoft,c.hsoft,inside(c.head,x,y)),dome:Math.exp(-r*1.1),rim:1-Math.exp(-r*.45),
   p:c.parts.map(q=>step(-q.soft*.5,q.soft,inside(q.poly,x,y))*step(-.05,.55,((x-q.piv[0])*(q.tip[0]-q.piv[0])+(y-q.piv[1])*(q.tip[1]-q.piv[1]))/((q.tip[0]-q.piv[0])**2+(q.tip[1]-q.piv[1])**2)))}}
let F={};
function frameTrig(){const c=me,a=S.tilt+S.lean*.4;F.c=Math.cos(a);F.s=Math.sin(a);for(const q of c.parts){F[c.parts.indexOf(q)]=[Math.cos(q.a||0),Math.sin(q.a||0)]}}
function warp(x0,y0,w,out,o){
  const c=me;let x=x0,y=y0;
  for(let i=0;i<c.parts.length;i++){const k=w.p[i];if(k<.004)continue;const q=c.parts[i],X=x0-q.piv[0],Y=y0-q.piv[1],[C,Z]=F[i];x+=k*(X*C-Y*Z-X);y+=k*(X*Z+Y*C-Y)}
  if(c.brows&&w.h>.5)for(const[bx,by,br]of c.brows){const d=Math.hypot(x0-bx,y0-by);if(d<br){const k=step(br,br*.55,d),s=bx<c.mid[0]?-1:1;y+=k*(S.browY*.8+(x0-bx)*s*S.browA*.42)}}
  if(w.h>.002){const h=w.h,m=c.mid,p=S.puff*5*Math.exp(-(((y0-c.cheeks[0][1]-6)/26)**2))*w.dome;
    x+=h*(S.yaw*(17*w.dome-9*w.rim)+p*Math.sign(x0-m[0])*1.6);y+=h*(S.pitch*(13*w.dome-6*w.rim));
    let X=(x-c.neck[0])*(1-S.sq*.6),Y=(y-c.neck[1])*(1+S.sq*.8);const nx=c.neck[0]+X*F.c-Y*F.s+S.hx*2.2,ny=c.neck[1]+X*F.s+Y*F.c+S.hy*2-breath*2.2;x=lerp(x,nx,h);y=lerp(y,ny,h)}
  const f=c.foot,up=clamp((f[1]-y)/(f[1]-c.neck[1]),0,2.5),e=c.float?1:step(0,.5,up),g=1+S.grow;
  const br=Math.exp(-(((y0-(c.neck[1]+f[1])/2)/60)**2))*(1-w.h);
  x=f[0]+(x-f[0])*(1+breath*.012*br)*g+S.lean*up*62;y=f[1]+(y-f[1])*(1-S.sq*.12)*g+S.by*2.2*e+(c.float?Math.sin(t*1.7)*7*calm:0);
  out[o]=x;out[o+1]=y}
function physics(h){const c=me;c.parts.forEach((q,i)=>{
  if(q.a===undefined){q.a=q.v=0;q.px=q.py=null}
  // the pivot's own acceleration throws the loose end the other way
  const on=q.on==='head',px=on?S.hx*2.2+S.lean*70+S.yaw*-9-(q.piv[1]-c.neck[1])*S.tilt:S.lean*30,py=on?S.hy*2+S.by*2.2:S.by*2.2;
  if(q.px===null){q.px=px;q.py=py;q.vx=q.vy=0}
  const vx=(px-q.px)/h,vy=(py-q.py)/h,ax=clamp((vx-q.vx)/h,-9e3,9e3),ay=clamp((vy-q.vy)/h,-9e3,9e3);q.px=px;q.py=py;q.vx=vx;q.vy=vy;
  const dx=q.tip[0]-q.piv[0],dy=q.tip[1]-q.piv[1],L2=dx*dx+dy*dy,s=q.piv[0]<c.mid[0]?-1:1;
  let to=0;
  if(q.use==='hair')to=Math.sin(t*1.25+i*1.9)*.035*calm*q.amp+(on&&dy>0?-S.tilt*.5:0);
  if(q.use==='earL'||q.use==='earR')to=-s*S.ear*.55*(S.ear<0?1.5:1)+(q.flip||0);
  if(q.use==='flopL'||q.use==='flopR')to=-s*(S.ear*.75)-S.tilt*.45+Math.sin(t*1.25+i)*.03*calm+(q.flip||0);
  if(q.use==='arm')to=-S.arm*q.amp*1.3+Math.sin(t*1.6+i)*.02;
  if(q.use==='tail')to=Math.sin(t*(2.2+Math.max(0,S.tail)*6))*.13*clamp(Math.abs(S.tail)+.15,0,1)*calm+(S.tail<0?-S.tail*.3:0);
  if(q.flip)q.flip*=Math.exp(-h*9);
  const throwing=(q.use==='arm'?.25:.8)*(ax*dy-ay*dx)/L2;
  q.v+=((to-q.a)*q.k+throwing-q.v*Math.sqrt(q.k)*(q.use==='hair'||q.use[0]==='f'?.42:.6))*h;q.a=clamp(q.a+q.v*h,-.6,.6)})}
const twitch=()=>{const e=me.parts.filter(q=>/ear|flop/.test(q.use));if(e.length)pick(e).flip=rnd(-.3,.3)};
const flick=s=>{for(const q of me.parts)if(q.on==='head'&&(q.piv[0]<me.mid[0]?-1:1)===s)q.v+=-s*rnd(3,5)};

/* ---------- the painting as a bendable sheet (WebGL), features drawn over it ---------- */
const glc=document.createElement('canvas'),gl=glc.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:true,preserveDrawingBuffer:true});
const sh=(k,s)=>{const o=gl.createShader(k);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(o));return o};
const pr=gl.createProgram();
gl.attachShader(pr,sh(gl.VERTEX_SHADER,'attribute vec2 p,q;uniform vec4 v;varying vec2 u;void main(){u=q;gl_Position=vec4(p.x*v.x+v.z,-(p.y*v.y+v.w),0.,1.);}'));
// lid: top edge that slides down over the eye, as a parabola across it
gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,'precision highp float;varying vec2 u;uniform sampler2D s;uniform vec4 l;uniform vec4 b;void main(){vec4 c=texture2D(s,u);if(l.w>.5){vec2 e=b.xy+u*b.zw;c*=smoothstep(-.8,.8,e.y-(l.x+l.y*e.x*e.x+l.z*e.x));}gl_FragColor=c;}'));
gl.linkProgram(pr);gl.useProgram(pr);const U=n=>gl.getUniformLocation(pr,n),uv=U('v'),ul=U('l'),ub=U('b'),ap=gl.getAttribLocation(pr,'p'),aq=gl.getAttribLocation(pr,'q');
gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
function sheet(img,c,bx,by,bw,bh,n){
  const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);for(const[k,v]of[[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE],[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR]])gl.texParameteri(gl.TEXTURE_2D,k,v);
  const m=n+1,pts=new Float32Array(m*m*2),q=new Float32Array(m*m*2),w=[],ix=new Uint16Array(n*n*6);let o=0;
  for(let j=0;j<m;j++)for(let i=0;i<m;i++){const a=j*m+i;q[a*2]=i/n;q[a*2+1]=j/n;w.push(weigh(c,bx+bw*i/n,by+bh*j/n));if(i<n&&j<n){ix.set([a,a+1,a+m,a+1,a+m+1,a+m],o);o+=6}}
  const buf=(d,k)=>{const b=gl.createBuffer();gl.bindBuffer(k,b);gl.bufferData(k,d,k===gl.ARRAY_BUFFER?gl.DYNAMIC_DRAW:gl.STATIC_DRAW);return b};
  return{tex,m,bx,by,bw,bh,w,pts,vb:buf(pts,gl.ARRAY_BUFFER),qb:buf(q,gl.ARRAY_BUFFER),ib:buf(ix,gl.ELEMENT_ARRAY_BUFFER),n:ix.length}}
const load=s=>new Promise((y,n)=>{const i=new Image();i.onload=()=>y(i);i.onerror=n;i.src=s});
async function loadArt(){await Promise.all(CAST.map(async c=>{const a=ART[c.id];c.w=a.w;c.h=a.h;const[b,...e]=await Promise.all([a.img,...a.eyes.map(e=>e.img)].map(load));
  c.base=sheet(b,c,...a.box,52);c.eyes=a.eyes.map((q,i)=>({...q,sheet:sheet(e[i],c,...q.box,12),w:weigh(c,...q.c)}));c.mw=weigh(c,...c.mouth.at);c.cw=c.cheeks.map(p=>weigh(c,...p));c.bw=c.browAt?.map(p=>weigh(c,...p))}))}
const useArt=c=>{for(const q of c.parts)q.a=undefined};
function put(s,lid,move){
  for(let j=0,k=0;j<s.m;j++)for(let i=0;i<s.m;i++,k++){let x=s.bx+s.bw*i/(s.m-1),y=s.by+s.bh*j/(s.m-1);if(move)[x,y]=move(x,y);warp(x,y,s.w[k],s.pts,k*2)}
  gl.bindTexture(gl.TEXTURE_2D,s.tex);gl.bindBuffer(gl.ARRAY_BUFFER,s.vb);gl.bufferSubData(gl.ARRAY_BUFFER,0,s.pts);gl.enableVertexAttribArray(ap);gl.vertexAttribPointer(ap,2,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ARRAY_BUFFER,s.qb);gl.enableVertexAttribArray(aq);gl.vertexAttribPointer(aq,2,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,s.ib);
  if(lid)gl.uniform4f(ul,lid[0],lid[1],lid[2],1);else gl.uniform4f(ul,0,0,0,0);gl.drawElements(gl.TRIANGLES,s.n,gl.UNSIGNED_SHORT,0)}

const cv=$('stage'), g=cv.getContext('2d'); let W=0,H=0,Z=1,OX=0,OY=0,A=1,AX=0,AY=0;
const fit=()=>{const r=cv.getBoundingClientRect(),q=Math.min(devicePixelRatio||1,2);W=r.width;H=r.height;cv.width=W*q;cv.height=H*q;g.q=q;Z=Math.min(W/236,(H-52)/200);OX=W/2-100*Z;OY=H-226*Z;
  if(me.w){const fl=me.float?18:0;A=Math.min((W-14)/me.w,(H-70-fl)/me.h);AX=W/2-me.w*A/2+(me.id==='mochi'?-4:0);AY=H-me.h*A+(me.float?-14:9);glc.width=cv.width;glc.height=cv.height}}; const ro=new ResizeObserver(fit);ro.observe(cv);
/* a point on the painting, with how it is turned and stretched there */
const O=new Float32Array(6);
function pin(x,y,w){warp(x,y,w,O,0);warp(x+6,y,w,O,2);warp(x,y+6,w,O,4);g.save();g.translate(AX,AY);g.scale(A,A);g.transform((O[2]-O[0])/6,(O[3]-O[1])/6,(O[4]-O[0])/6,(O[5]-O[1])/6,O[0],O[1])}
const paint=(fill,w=3,st=INK)=>{if(fill){g.fillStyle=fill;g.fill()}if(w){g.lineWidth=w;g.strokeStyle=st;g.stroke()}};
function star4(x,y,r){g.beginPath();for(let i=0;i<8;i++){const a=i*TAU/8-TAU/4,q=i%2?r*.32:r;g.lineTo(x+q*Math.cos(a),y+q*Math.sin(a))}g.closePath()}
const lidOf=e=>clamp(S.open*blink*(1-clamp(S.happy*2))*(e.side>0?1-S.wink:1),0,1.05), arcOf=e=>clamp(S.happy*2-1+(e.side>0?S.wink:0));
/* lid line across an eye: from the painted lash line down to shut (or up into a smile) */
function lidLine(e,l,arc){const[rx,ry]=e.r,k=clamp(1-l);return[lerp(-ry-6,lerp(ry*.36,-ry*.2,arc),k),lerp(ry*.55,lerp(-ry*.3,ry*.52,arc),k)/(rx*rx),e.side*S.browA*.62*clamp(k*3)*(1-arc)]}
function lash(e){
  const l=lidOf(e),arc=arcOf(e);if(l>.93)return;pin(e.c[0],e.c[1],e.w);g.scale(S.wide,S.wide);g.lineCap=g.lineJoin='round';
  const[a,b,c]=lidLine(e,l,arc),R=e.r[0]*lerp(1,.93,clamp(1-l)),s=e.side,y=x=>a+b*x*x+c*x,T=lerp(6.5,4.2,arc)*(e.r[0]/34);
  if(me.led){g.beginPath();for(let i=-8;i<=8;i++)g.lineTo(i/8*R*.85,y(i/8*R*.85)-2);g.globalAlpha=.25*clamp((.93-l)*4);g.lineWidth=15;g.strokeStyle=me.led;g.stroke();g.globalAlpha=1;g.lineWidth=7;g.stroke();g.restore();return}
  g.globalAlpha=clamp((.93-l)*9);g.beginPath();for(let i=-10;i<=10;i++)g.lineTo(i/10*R,y(i/10*R)+1.2);for(let i=10;i>=-10;i--){const u=i/10;g.lineTo(u*R,y(u*R)+1-T*(1-u*u*.82)*(1+s*u*.25))}g.closePath();paint(me.lash,1.6,me.lash);
  const X=s*R;g.beginPath();g.moveTo(X*.97,y(X)-1);g.quadraticCurveTo(X+s*5,y(X)-1,X+s*8,y(X)-6);g.moveTo(X*.8,y(X*.8)-3);g.quadraticCurveTo(X*.8+s*5,y(X*.8)-6,X*.8+s*7,y(X*.8)-11);g.lineWidth=2.8;g.strokeStyle=me.lash;g.stroke();g.restore()}
function mouth(){
  const m=me.mouth,o=clamp(S.mo,0,1.15),sm=S.smile;pin(...m.at,me.mw);g.lineCap=g.lineJoin='round';
  const w=m.w*S.mw,h=o*m.h;
  if(m.kind==='led'){const W2=w*.95;g.beginPath();if(o<.07){g.moveTo(-W2,-sm*4);g.quadraticCurveTo(0,sm*13,W2,-sm*4)}else{g.moveTo(-W2,-sm*3);g.quadraticCurveTo(0,-sm*1,W2,-sm*3);g.bezierCurveTo(W2,h*.8,W2*.5,h,0,h);g.bezierCurveTo(-W2*.5,h,-W2,h*.8,-W2,-sm*3);g.closePath()}
    g.strokeStyle=m.line;g.globalAlpha=.22;g.lineWidth=14;g.stroke();g.globalAlpha=1;g.lineWidth=6;g.stroke();if(o>=.07){g.fillStyle=m.in;g.fill()}g.restore();return}
  const tongue=(lips,y)=>{g.save();lips();paint(m.in,0);g.clip();g.beginPath();g.ellipse(0,y+2,w*.72,Math.max(4,h*.6),0,0,TAU);paint(m.tongue,0);g.restore();lips();g.lineWidth=2.6;g.strokeStyle=m.line;g.stroke()};
  if(m.kind==='girl'){
    if(o<.07){g.beginPath();g.moveTo(-w*.72,-sm*3);g.quadraticCurveTo(0,sm*11,w*.72,-sm*3);g.lineWidth=3;g.strokeStyle=m.line;g.stroke()}
    else tongue(()=>{g.beginPath();g.moveTo(-w,-sm*6);g.quadraticCurveTo(0,-sm*3-o*3,w,-sm*7);g.bezierCurveTo(w*1.02,h*.55,w*.55,h,0,h);g.bezierCurveTo(-w*.55,h,-w*1.02,h*.55,-w,-sm*6);g.closePath()},h);
  }else{ // the little w of a muzzle, with the jaw dropping under it
    const c=sm*(sm<0?5.5:9),k=w*.6;if(o>=.07)tongue(()=>{g.beginPath();g.moveTo(-k,c*.42);g.quadraticCurveTo(-k*.4,c*.7,0,-3);g.quadraticCurveTo(k*.4,c*.7,k,c*.42);g.bezierCurveTo(k*.95,h*.7,k*.5,h+2,0,h+2);g.bezierCurveTo(-k*.5,h+2,-k*.95,h*.7,-k,c*.42);g.closePath()},h);
    g.beginPath();g.moveTo(-w,-c*.75);g.bezierCurveTo(-w*.8,c*.95,-w*.2,c*.95,0,-3);g.bezierCurveTo(w*.2,c*.95,w*.8,c*.95,w,-c*.75);g.lineWidth=3;g.strokeStyle=m.line;g.stroke()}
  g.restore()}
function extras(){
  me.cheeks.forEach((c,i)=>{const b=clamp(S.blush+S.puff*.2,0,1.2);if(b<.03)return;pin(...c,me.cw[i]);g.scale(1,.6);const r=30+S.puff*5,q=g.createRadialGradient(0,0,2,0,0,r);q.addColorStop(0,`rgba(255,92,140,${.55*b})`);q.addColorStop(1,'rgba(255,92,140,0)');g.beginPath();g.arc(0,0,r,0,TAU);g.fillStyle=q;g.fill();g.restore()});
  me.browAt?.forEach((c,i)=>{const s=i?1:-1;pin(...c,me.bw[i]);g.lineCap='round';g.beginPath();const f=x=>(-x*s*-1)*S.browA*.42+S.browY*.6;g.moveTo(-15,f(-15)+2);g.quadraticCurveTo(0,f(0)-6,15,f(15)+2);g.lineWidth=2.6;g.strokeStyle=me.browLine;g.globalAlpha=.5+.5*clamp(S.brow);g.stroke();g.restore()});
  if(me.led&&Math.abs(S.browA)>.2)for(const e of me.eyes){pin(e.c[0],e.c[1]-e.r[1]-10,e.w);g.lineCap='round';g.beginPath();g.moveTo(-15,-15*e.side*S.browA*.5);g.lineTo(15,15*e.side*S.browA*.5);g.lineWidth=5;g.globalAlpha=clamp(Math.abs(S.browA)*1.8-.3);g.strokeStyle=me.led;g.stroke();g.restore()}
  for(const e of me.eyes){const l=lidOf(e);if(l<.4)continue;
    if(S.shine>.2){pin(...e.c,e.w);g.globalAlpha=clamp(S.shine);star4(S.gx*5+8,-4+S.gy*4,(9+Math.sin(t*9)*2)*S.shine);paint('#fff',0);star4(S.gx*5-9,12,(5-Math.sin(t*9)*1.5)*S.shine);paint('#fff',0);g.restore()}
    if(S.tear>.25){const s=clamp((S.tear-.25)*1.4),wob=Math.sin(t*3)*.6;pin(e.c[0]+e.side*e.r[0]*.5,e.c[1]+e.r[1]*.85,e.w);g.beginPath();g.moveTo(0,-11*s);g.bezierCurveTo(9*s,1,8*s,9*s+wob,0,9*s+wob);g.bezierCurveTo(-8*s,9*s+wob,-9*s,1,0,-11*s);paint(me.led||'#BDE9FF',1.6,me.led?'#fff':'#6FA8D8');g.beginPath();g.arc(-2*s,2*s,2*s,0,TAU);paint('#fff',0);g.restore()}}}
function heart(r){g.beginPath();g.moveTo(0,r*.9);g.bezierCurveTo(-r*1.5,-r*.1,-r*.7,-r*1.1,0,-r*.35);g.bezierCurveTo(r*.7,-r*1.1,r*1.5,-r*.1,0,r*.9);g.closePath()}
let bits=[];
const puff=(kind,n=1,x=100,y=40)=>{for(let i=0;i<n;i++)bits.push({kind,x:x+rnd(-1,1)*Math.min(46,n*12),y:y+rnd(-8,14),vx:rnd(-14,14),vy:rnd(-42,-22),r:rnd(6,10),a:0,life:rnd(1.1,1.8),spin:rnd(-1,1)})};
function drawBits(dt){
  bits=bits.filter(b=>(b.a+=dt)<b.life);
  for(const b of bits){b.x+=b.vx*dt;b.y+=b.vy*dt;b.vy*=.985;const k=b.a/b.life,s=Math.min(1,b.a*7)*(k>.75?(1-k)*4:1);g.save();g.translate(b.x+Math.sin(b.a*5+b.spin*3)*3,b.y);g.rotate(b.spin*.4*Math.sin(b.a*3));g.scale(s,s);
    if(b.kind==='heart'){heart(b.r);paint('#FF6F9F',2.4)}else if(b.kind==='star'){star4(0,0,b.r*1.2);paint('#FFF3A6',2.2)}
    else{g.font=`900 ${b.r*2.6}px "M PLUS Rounded 1c",sans-serif`;g.textAlign='center';g.lineWidth=6;g.strokeStyle=INK;g.strokeText(b.kind,0,0);g.fillStyle='#FFD86B';g.fillText(b.kind,0,0)}g.restore()}}
function draw(dt){
  g.setTransform(g.q,0,0,g.q,0,0);g.clearRect(0,0,W,H);if(!me.base)return;frameTrig();
  [[.08,.3,13],[.92,.24,15],[.06,.8,9],[.94,.78,11],[.3,.17,7]].forEach(([x,y,r],i)=>{star4(W*x,H*y,r*(.75+.3*Math.sin(t*1.7+i*2)));paint(i%2?'#fff':'#FFF3A6',2)});
  gl.viewport(0,0,glc.width,glc.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.uniform4f(uv,2*A/W,2*A/H,2*AX/W-1,2*AY/H-1);
  put(me.base);
  for(const e of me.eyes){const l=lidOf(e);if(l<.13)continue;const[cx,cy]=e.c,[rx,ry]=e.r,led=me.led;
    const lid=lidLine(e,l,arcOf(e));gl.uniform4f(ub,e.box[0]-cx,e.box[1]-cy,e.box[2],e.box[3]);
    put(e.sheet,led||l>.97?null:lid,(x,y)=>{const X=x-cx,Y=y-cy,r=(X/rx)**2+(Y/ry)**2,k=Math.max(0,1-r*.85)**1.2,sy=led?clamp(l,.06,1.05):1;return[cx+X*S.wide+S.gx*6.5*k,cy+(Y*S.wide+S.gy*5.5*k)*sy]})}
  g.drawImage(glc,0,0,W,H);
  extras();me.eyes.forEach(lash);mouth();
  g.translate(OX,OY);g.scale(Z,Z);g.lineJoin=g.lineCap='round';
  if(mode==='think')for(let i=0;i<3;i++){const y=34-Math.max(0,Math.sin(t*5-i*.8))*6;g.beginPath();g.arc(172+i*13,y,4.6,0,TAU);paint('#fff',2.4)}
  drawBits(dt)}

/* ---------- talking: text, mouth, face cues and gestures on one clock ---------- */
const SHAPE={a:[.85,1.05],e:[.5,1.2],i:[.35,1.25],o:[.72,.62],u:[.4,.5],y:[.35,1.2],w:[.3,.5],m:[0,.9],b:[0,.9],p:[0,.9],f:[.12,1],v:[.12,1]};
const KANA=['あかさたなはまやらわがざだばぱゃ','いきしちにひみりぎじびぴ','うくすつぬふむゆるぐずぶぷゅ','えけせてねへめれげぜべぺ','おこそとのほもよろをごぞどぼぽょ'];
const shape=c=>{const k=KANA.findIndex(r=>r.includes(c));if(k>=0)return SHAPE['aiueo'[k]];if(c>'\u3000')return SHAPE[pick(['a','i','o','e'])];return SHAPE[c.toLowerCase()]||[.22,.95]};
let talk=null, vis=[0,1], job=0;
function speak(txt){const parts=[];let shown='';for(const m of txt.matchAll(/\[(\w+)\]|([\s\S])/gu))parts.push(m[1]?{cue:m[1]}:{ch:m[2]});talk={parts,i:0,next:t+.05,shown,g:t+.5};mode='talk';$('say').textContent=''}
function runTalk(){while(talk&&t>=talk.next){const p=talk.parts[talk.i++];
  if(!p){talk=null;vis=[0,1];mode='idle';faceUntil=t+2.6;idleAt=t+5;break}
  if(p.cue){if(FACES[p.cue])wear(p.cue,30);if(p.cue==='surprised'||p.cue==='excited')hop(.8);if(p.cue==='joy')puff('heart',2,100,34);if(p.cue==='wave')gesture('wave',1.8);if(p.cue==='clap')gesture('clap',1.7);if(p.cue==='proud')puff('star',3);if(p.cue==='pause')talk.next=t+.45;continue}
  talk.shown+=p.ch;$('say').textContent=talk.shown;const ja=p.ch>'\u3000';let d=ja?.115:.05;
  if(/[.!?。！？…]/.test(p.ch)){d=.36;vis=[0,1];if(/[!！]/.test(p.ch))kick('sq',.7);if(/[?？]/.test(p.ch)){kick('tilt',pick([-1,1])*1.3);kick('hy',-22)}}
  else if(/[,、\s]/.test(p.ch)){d=ja||p.ch!==' '?.2:.05;vis=[.08,1];if(Math.random()<.4){kick('pitch',rnd(2.5,5));kick('yaw',rnd(-2.6,2.6));kick('tilt',rnd(-.6,.6))}}
  else vis=shape(p.ch);
  if(t>talk.g&&!gest){gesture(pick(['palm','palm2','both']),rnd(.9,1.5));talk.g=t+rnd(1.8,3.2)}
  talk.next=t+d}}
const RULES=[
 [/100|test|won|did it|passed|goal|できた|やった|満点/i,'excited',['[surprised]Wait, really?! [pause][excited]You did it! [clap]I am so happy for you! [proud]All that practice was you, you know.']],
 [/sad|mean|cry|lonely|bad day|hate|miss |かなしい|悲しい|いや|つらい/i,'care',['[sad]Oh no... that sounds really hard. [care]Do you want to tell me what happened? [pause]It might help to tell Mom or Dad too. I can sit with you while you think about it.']],
 [/持ち物|明日|あした/,'happy',['[think]えっと、明日はね… [happy]体育があるよ！[curious]体操服と水筒、もう準備した？']],
 [/tomorrow|bring|school/i,'happy',['[think]Let me see, tomorrow... [happy]You have P.E.! [curious]Did you pack your gym clothes and water bottle?']],
 [/story|tell me|おはなし|お話/i,'excited',['[curious]Hmm, a story? [excited]Okay! Once there was a tiny cloud who was scared of thunder. [surprised]One night, BOOM! [pause][shy]She hid behind the moon. [joy]And the moon giggled, because thunder is just clouds laughing!']],
 [/joke|funny|haha|lol|ww|笑/i,'joy',['[curious]Why did the cat sit on the computer? [pause][joy]To keep an eye on the mouse! [wink]I have more where that came from.']],
 [/bored|nothing to do|ひま|暇/i,'pout',['[pout]Bored? With me right here? [excited]Let us invent an animal! I will start: it has bunny ears... [curious]What comes next?']],
 [/love|like you|best|cute|だいすき|大好き|かわいい/i,'shy',['[shy]Eh?! You will make me blush... [joy]You are pretty great yourself!']],
 [/are you real|human|robot|alive|\bAI\b/i,'curious',['[happy]I am an AI, so not a real person. [wink]But I really am good at listening, and at bunny facts.']],
 [/tired|sleep|night|ねむい|おやすみ/i,'sleepy',['[sleepy]Mmm, me too... [care]You did a lot today. [happy]Sleep well. [wave]See you tomorrow!']],
 [/homework|math|fraction|宿題|算数/i,'curious',['[happy]Ooh, let me see! [think]I will not tell you the answer... [wink]but I will help you find it. What is it asking you to do?']],
 [/hi\b|hello|hey|こんにちは|やあ/i,'happy',['[joy]Hi hi! [wave]I was hoping you would come. [curious]What shall we do?']]];
const OTHER=['[curious]Ooh, tell me more! [happy]What happened next?','[think]Hmm, I had not thought of that. [curious]What do you think?','[surprised]Really? [joy]I want to hear all about it!'];
const wait=(s,f)=>{const j=++job;const end=t+s;(function w(){if(j!==job)return;t>=end?f():requestAnimationFrame(w)})()};
function answer(text){const r=RULES.find(r=>r[0].test(text));talk=null;vis=[0,1];gest=null;$('say').textContent='';mode='think';wear('think',9);
  if(r&&['excited','care','shy','surprised'].includes(r[1])){mode='react';wear(r[1],1.3);if(r[1]==='excited')hop();wait(.75,()=>speak(pick(r[2])))}
  else wait(rnd(.8,1.3),()=>speak(r?pick(r[2]):pick(OTHER)))}
const mood=text=>RULES.find(r=>r[0].test(text))?.[1];

/* ---------- a life of her own ---------- */
function live(dt){
  runTalk();
  const T={...N,...FACES[t<faceUntil?face:'calm']}, busy=mode!=='idle';
  if(mode==='listen'){Object.assign(T,{lean:.03,hy:2,wide:1.05,brow:Math.max(T.brow,.5),browY:T.browY-2,ear:T.ear+.2,grow:.04});T.tilt+=.12+Math.sin(t*1.1)*.03;T.gx=T.gx*.4;if(Math.sin(t*2.1)>.985)kick('pitch',.9)}
  if(mode==='talk'){T.mo=Math.max(vis[0]*(face==='sad'||face==='care'?.6:.95),0);T.mw=vis[1]*(T.mw<.8?.85:1);T.yaw+=Math.sin(t*1.7)*.13;T.tilt+=Math.sin(t*1.15+1)*.035;T.hx+=Math.sin(t*1.5)*1.5;T.tail+=.25}
  if(face==='joy'&&t<faceUntil){T.by+=Math.sin(t*17)*1.3;T.tilt+=Math.sin(t*5)*.03}
  if(face==='excited'&&t<faceUntil){T.by-=Math.abs(Math.sin(t*7))*5;T.arm+=Math.sin(t*14)*.16}
  if(gest){const k=(t-gest.from)/(gest.to-gest.from);if(k>=1)gest=null;else{const n=gest.n,e=Math.sin(Math.min(1,k*5,(1-k)*5)*Math.PI/2);
    if(n==='wave'){T.arm+=Math.sin(t*13)*.3*e;T.tilt+=.06;T.tail+=.5}
    if(n==='clap'){T.arm+=Math.sin(t*18)*.2*e;T.by-=Math.abs(Math.sin(t*9))*6;T.tail+=.8}
    if(n==='palm'||n==='both')T.arm+=Math.sin(k*8)*.16*e; if(n==='palm2'){T.arm-=.1*e;T.lean+=.03}
    if(n==='stretch')Object.assign(T,{happy:1,mo:.55*Math.sin(k*3.1),mw:.75,sq:.07,pitch:-.5,ear:.35,arm:.2});
    if(n==='hum')Object.assign(T,{tilt:Math.sin(t*4.2)*.12,hx:Math.sin(t*4.2)*4,happy:1,mo:.12,mw:.55,lean:Math.sin(t*4.2)*.035,tail:.7});
    if(n==='peek')Object.assign(T,{lean:.05,hy:3,wide:1.07,tilt:-.12,browY:-4,smile:1,ear:.25,grow:.05});
    if(n==='hair')Object.assign(T,{gx:-.8,gy:.3,yaw:-.7,tilt:.07,ear:-.1})}}
  // eyes lead, then the head follows
  if(t>sacc.at){sacc={x:rnd(-.22,.22),y:rnd(-.14,.14),at:t+rnd(.6,2.4)}}
  if(typed&&!busy){T.gy+=.75;T.pitch+=.25}
  else if(t<look.until&&face!=='shy'){T.gx+=look.x;T.gy+=look.y;T.yaw+=look.x*.8;T.pitch+=look.y*.6}
  T.gx+=sacc.x;T.gy+=sacc.y;
  T.hx+=Math.sin(t*.73)*1.6*calm;T.tilt+=Math.sin(t*.51+1)*.022*calm;T.yaw+=Math.sin(t*.37)*.07*calm;
  if(mode==='idle'){const q=t-lastTouch;if(q>40&&face!=='sleepy'){wear('sleepy',1e3)}
    if(face==='sleepy'&&t<faceUntil){T.open=q>48?0:.3;T.pitch+=Math.sin(t*1.1)*.12;if(q>48&&Math.random()<dt*.5)puff('z',1,150,50)}
    else if(t>idleAt&&!typed&&t>faceUntil){const n=pick(['hum','peek','hair','stretch','wave']);gesture(n,n==='hum'?3:n==='wave'?1.6:2.3);if(n==='hum')puff('♪',2,150,40);idleAt=t+rnd(6,10)}}
  if(t>nextBlink){const k=(t-nextBlink)/.17;blink=k<.4?1-k/.4:(k-.4)/.6;if(k>=1){blink=1;nextBlink=t+(Math.random()<.2?.12:rnd(1.6,4.6))}}
  breath=Math.sin(t*(face==='sleepy'?1.2:1.9))*calm;T.hy+=-breath*.9;
  const steps=Math.max(1,Math.ceil(dt*120)),h=dt/steps;
  for(let s=0;s<steps;s++){for(const k in N){const K=STIFF[k]||120;V[k]+=((T[k]-S[k])*K-V[k]*2*Math.sqrt(K)*(ZETA[k]||.9))*h;S[k]+=V[k]*h}
    physics(h)}
  if(Math.random()<dt*.3)twitch()}
let last=0;
function frame(ms){const dt=Math.min(.05,(ms-last)/1000||.016);last=ms;t+=dt;live(dt);draw(dt);requestAnimationFrame(frame)}

/* ---------- touch, typing and pretend talking ---------- */
const wake=()=>{if(t-lastTouch>40){faceUntil=0;wear('surprised',.9);hop();$('say').textContent='I was not sleeping!'}lastTouch=t;idleAt=t+7};
const pt=e=>{const r=cv.getBoundingClientRect();return[(e.clientX-r.left-OX)/Z,(e.clientY-r.top-OY)/Z]};
addEventListener('pointermove',e=>{const[x,y]=pt(e);look={x:clamp((x-100)/110,-1,1),y:clamp((y-112)/110,-1,1),until:t+2.5};
  if(down){pet+=Math.hypot(e.movementX||0,e.movementY||0);if(pet>50&&y<100&&x>30&&x<170){pet=0;wear('joy',1.8);kick('tilt',(e.movementX>0?1:-1)*.8);kick('sq',-.3);puff('heart',1,x,y-8);lastTouch=t}}});
let down=false,pet=0,pokes=0;
cv.addEventListener('pointerdown',e=>{down=true;pet=0;wake();const[x,y]=pt(e);cv.setPointerCapture(e.pointerId);pokes=(pokes+1)%7;
  if(mode==='talk'||mode==='think')return;
  if(pokes===6){wear('pout',2.4);$('say').textContent='Hey! That tickles!'}
  else if(y<82){kick('sq',-1.6);kick('hy',45);wear('joy',1.6);puff('heart',2,x,y-6)}
  else if(y<160&&Math.abs(x-100)<62){kick('yaw',(x<100?1:-1)*7);kick('tilt',(x<100?1:-1)*1.1);wear(Math.abs(x-100)<18?'surprised':'shy',1.7)}
  else if(y<160){flick(x<100?-1:1);wear('curious',1.6)}
  else{gesture('wave',1.8);wear('happy',2);hop(.6)}});
addEventListener('pointerup',()=>down=false);
const send=text=>{wake();typed='';$('msg').value='';answer(text)};
$('msg').addEventListener('input',e=>{typed=e.target.value;wake();const m=mood(typed);if(m){if(face!==m||t>faceUntil){wear(m,6);kick('hy',-14)}else faceUntil=t+6}else{kick('hy',-4);if(mode==='idle'&&t>faceUntil)wear('curious',.8)}});
$('f').addEventListener('submit',e=>{e.preventDefault();const v=$('msg').value.trim();if(v)send(v)});
const HEARD=['I got 100 on my test!','My friend was mean to me today','Can you tell me a story?','明日の持ち物は？'];let hn=0,hold=null;
const start=e=>{if(hold)return;e.preventDefault();wake();job++;talk=null;gest=null;vis=[0,1];mode='listen';wear('calm',0);$('mic').classList.add('on');$('msg').blur();const s=HEARD[hn++%HEARD.length];let k=0;$('say').textContent='';
  hold={s,id:setInterval(()=>{k=Math.min(s.length,k+1);$('say').textContent='“'+s.slice(0,k)+'”';const m=mood(s.slice(0,k));if(m&&face!==m){wear(m,20);kick('hy',-26)}if(k%9===0)kick('pitch',5)},s>'\u3000'?130:62)}};
const stop=()=>{if(!hold)return;clearInterval(hold.id);const s=hold.s;hold=null;$('mic').classList.remove('on');answer(s)};
$('mic').addEventListener('pointerdown',start);addEventListener('pointerup',stop);addEventListener('pointercancel',stop);
$('mic').addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter')start(e)});$('mic').addEventListener('keyup',stop);
$('mic').addEventListener('contextmenu',e=>e.preventDefault());
[['I got 100!','I got 100 on my test!'],['My friend was mean','My friend was mean to me today'],['Tell me a story','Tell me a story'],['明日の持ち物は？','明日の持ち物は？'],["I'm bored","I'm bored"],['Tell me a joke','Tell me a joke'],['You are cute','You are so cute'],['Help with homework','Help me with my homework']].forEach(([l,m])=>{const b=document.createElement('button');b.textContent=l;b.onclick=()=>send(m);$('lines').append(b)});
['happy','joy','excited','surprised','curious','shy','proud','pout','sad','care','wink','sleepy'].forEach(m=>{const b=document.createElement('button');b.textContent=m[0].toUpperCase()+m.slice(1);b.onclick=()=>{wake();job++;talk=null;mode='idle';vis=[0,1];gest=null;wear(m,3.5);idleAt=t+6;if(m==='excited'||m==='surprised')hop();if(m==='joy')puff('heart',3);if(m==='proud')puff('star',4)};$('moods').append(b)});
function choose(c,hi){me=c;const w=WORLD[c.world];['--a','--b','--ray','--tag','--t1','--t2','--t3'].forEach((k,n)=>document.documentElement.style.setProperty(k,w[n]));$('name').textContent=c.name;fit();useArt(c);
  if(hi){wake();job++;talk=null;hop(1.1);puff('star',4);speak(c.hello)}}
CAST.forEach(c=>{const b=document.createElement('button');b.textContent=c.name;b.style.background=c.chip;b.onclick=()=>choose(c,true);$('cast').append(b)});
if(calm===1)$('rays').animate([{transform:'rotate(0)'},{transform:'rotate(360deg)'}],{duration:160000,iterations:Infinity});
window.claude?.hot?.snapshot?.(()=>({who:me.name,draft:$('msg').value}));
const boot=async d=>{await loadArt();fit();choose(CAST.find(c=>c.name===d?.who)||me,true);if(d?.draft)$('msg').value=typed=d.draft;requestAnimationFrame(frame)};
window.claude?.hot?.ready?window.claude.hot.ready(boot):boot(window.claude?.hot?.data);
window.buddyTest={go:(f,m)=>{job++;talk=null;gest=null;mode=m||'idle';wear(f,60)},gesture,cost:()=>{const a=performance.now();for(let n=0;n<300;n++){live(.016);draw(.016)}return(performance.now()-a)/300}};
