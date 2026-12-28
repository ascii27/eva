from PIL import Image, ImageDraw, ImageFilter
import numpy as np, json, base64, io
from scipy import ndimage as nd
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
import os; HERE=os.path.dirname(os.path.abspath(__file__)); A=os.path.join(HERE,'..','assets','')
C={
'luna':dict(crop=522,
 eyes=[dict(c=(238,237),r=(34,35),side=-1,poly=[(188,214),(197,203),(215,194),(238,191),(262,192),(272,200),(275,215),(274,240),(267,263),(250,275),(230,276),(211,268),(199,253),(188,243)]),
       dict(mirror=0,c=(368,236),r=(29,35),side=1,sx=.86,clipx=404)],
 wipe=[[(339,224),(343,211),(366,209),(388,212),(400,220),(402,238),(392,244),(370,241),(352,248),(340,250)]],
 mouth=[(276,290),(300,284),(330,282),(341,288),(338,308),(326,328),(308,335),(292,330),(280,312)]),
'mochi':dict(crop=531,
 eyes=[dict(c=(125,259),r=(36,38),side=-1,poly=[(77,240),(90,224),(105,218),(128,215),(148,221),(161,240),(164,262),(159,286),(142,300),(120,299),(103,288),(90,268),(78,254)]),
       dict(c=(277,271),r=(38,39),side=1,poly=[(232,270),(237,247),(255,233),(276,228),(298,233),(312,245),(326,243),(335,266),(319,280),(315,297),(300,308),(275,314),(250,310),(236,295)])],
 wipe=[],mouth=[(155,306),(177,309),(204,309),(229,306),(230,322),(217,332),(211,351),(193,359),(175,351),(167,330),(155,322)]),
'spark':dict(crop=530,
 eyes=[dict(c=(139,248),r=(28,35),side=-1,poly=[(99,217),(112,218),(138,209),(161,216),(172,240),(171,265),(158,280),(140,287),(124,281),(107,264),(106,247),(99,230)]),
       dict(c=(267,239),r=(28,34),side=1,poly=[(235,235),(241,212),(262,200),(282,202),(292,199),(303,206),(302,222),(300,246),(292,265),(270,278),(250,273),(237,254)])],
 wipe=[],mouth=[(178,271),(207,271),(236,269),(238,284),(228,300),(208,308),(188,302),(178,286)]),
'stella':dict(crop=516,
 eyes=[dict(c=(198,177),r=(29,33),side=-1,poly=[(155,166),(162,149),(178,147),(198,140),(217,147),(228,165),(231,186),(223,205),(204,214),(186,209),(173,197),(167,182),(155,177)]),
       dict(c=(336,187),r=(31,34),side=1,poly=[(298,185),(304,162),(322,150),(340,149),(358,156),(380,162),(386,190),(373,198),(365,213),(346,222),(330,225),(310,219),(300,204)])],
 wipe=[],mouth=[(227,214),(243,218),(256,215),(270,218),(288,214),(290,230),(283,236),(278,253),(257,261),(237,253),(232,236),(226,229)])}
def mask(size,poly,ss=4):
    m=Image.new('L',(size[0]*ss,size[1]*ss));ImageDraw.Draw(m).polygon([(x*ss,y*ss) for x,y in poly],fill=255);return np.array(m.resize(size,3))/255.
def harmonic(rgb,m,glow=False):
    ring=nd.binary_dilation(m,iterations=1)&~m; L=rgb.mean(-1); med=np.median(L[ring]); bad=(L>med+14) if glow else (L<med-22)
    near=nd.binary_dilation(bad&nd.binary_dilation(m,iterations=3),iterations=1); m=m|(near&nd.binary_dilation(m,iterations=1)&~bad)
    H,W=m.shape; idx=-np.ones(m.shape,int); ys,xs=np.nonzero(m); idx[ys,xs]=range(len(ys)); r,c,v=[],[],[];diag={}; b=np.zeros((len(ys),3))
    for k,(y,x) in enumerate(zip(ys,xs)):
        diag[k]=len(v);r.append(k);c.append(k);v.append(4.0001)
        for dy,dx in((0,1),(0,-1),(1,0),(-1,0)):
            Y=min(max(y+dy,0),H-1);X=min(max(x+dx,0),W-1)
            if idx[Y,X]>=0:r.append(k);c.append(idx[Y,X]);v.append(-1.)
            elif bad[Y,X]:v[diag[k]]-=1
            else:b[k]+=rgb[Y,X]
    M=coo_matrix((v,(r,c))).tocsr(); out=rgb.copy()
    for ch in range(3): out[ys,xs,ch]=spsolve(M,b[:,ch])
    return out
def webp(a,q=92):
    f=io.BytesIO();Image.fromarray(np.clip(a,0,255).astype('uint8'),'RGBA').save(f,'WEBP',quality=q,method=6);return 'data:image/webp;base64,'+base64.b64encode(f.getvalue()).decode()
out={};sheet=[]
for n,c in C.items():
    im=np.array(Image.open(A+n+'.png').convert('RGBA')).astype(float)[:c['crop']]; rgb,al=im[...,:3],im[...,3]/255; H,W=al.shape
    if n=='luna':
        bg=np.array([253,232,238.]); dd=np.abs(rgb-bg).max(-1); near=dd<20; near[340:,392:466]=dd[340:,392:466]<11; z=np.zeros_like(near)
        for x0,y0,x1,y1 in((60,200,118,325),(438,190,478,302),(392,340,466,428)): z[y0:y1,x0:x1]=1
        lab,k=nd.label(near&z&(al>.5))
        for j in range(1,k+1):
            ys,xs=np.nonzero(lab==j)
            if len(xs)>(600 if ys.min()>=335 else 50): al[nd.binary_dilation(lab==j,iterations=2)&z]=0
    if n=='luna': q=al[296:350,436:474]>.5; al[296:350,436:474]=np.maximum(al[296:350,436:474],nd.binary_closing(np.pad(q,6,mode='edge'),iterations=4)[6:-6,6:-6])
    lab,k=nd.label(al>.5); big=nd.sum(al>.5,lab,range(1,k+1)); al=np.where(np.isin(lab,[j+1 for j in range(k) if big[j]>400]),al,0)
    # carry edge colour outwards so no pale fringe shows on dark skies
    solid=nd.binary_erosion(al>.9,iterations=1); i=nd.distance_transform_edt(~solid,return_distances=False,return_indices=True); rgb=np.where(solid[...,None],rgb,rgb[i[0],i[1]])
    sz=(W,H); ms=[mask(sz,e['poly']) for e in c['eyes'] if 'poly' in e]; mm=mask(sz,c['mouth']); wip=[mask(sz,p) for p in c['wipe']]
    plate=rgb.copy()
    for m in ms+wip+[mm]:
        hard=m>.5; plate=harmonic(plate,hard,n=='spark')
        soft=nd.gaussian_filter(plate,(1.2,1.2,0)); k=nd.gaussian_filter(hard.astype(float),1)[...,None]; plate=plate*(1-k)+soft*k
    eyes=[]
    for e in c['eyes']:
        if 'poly' in e:
            m=mask(sz,e['poly']); d=np.abs(rgb-plate).max(-1); a=np.clip((d-9)/26,0,1); yy,xx=np.mgrid[:H,:W]; r=((xx-e['c'][0])/(e['r'][0]-3))**2+((yy-e['c'][1]-(0))/(e['r'][1]-2))**2
            core=nd.binary_fill_holes((a>.6)&(m>.5)); core=nd.binary_opening(core,iterations=1); a=np.maximum(a,nd.gaussian_filter(core.astype(float),.7)*(m>.5)); a*=nd.gaussian_filter((m>.5).astype(float),.8)
            xs=[p[0] for p in e['poly']];ys=[p[1] for p in e['poly']];x0,y0,x1,y1=min(xs)-2,min(ys)-2,max(xs)+2,max(ys)+2
            sp=np.dstack([rgb,a*255])[y0:y1,x0:x1]; eyes.append(dict(c=e['c'],r=e['r'],side=e['side'],box=[x0,y0,x1-x0,y1-y0],px=sp))
        else:
            s=eyes[e['mirror']]; src=Image.fromarray(np.clip(s['px'][:,::-1],0,255).astype('uint8'),'RGBA'); w=round(src.width*e['sx']); src=src.resize((w,src.height),3); px=np.array(src).astype(float)
            right=s['box'][0]+s['box'][2]-s['c'][0]; x0=round(e['c'][0]-right*e['sx']); y0=s['box'][1]+e['c'][1]-s['c'][1]
            X=x0+np.arange(w); px[...,3]*=np.clip((e['clipx']-X)/2,0,1); eyes.append(dict(c=e['c'],r=e['r'],side=1,box=[x0,y0,w,src.height],px=px))
    B=12; pb=B if n=='stella' else 0
    pad=lambda a:np.pad(a,((B,pb),(B,B))+((0,0),)*(a.ndim-2),mode='constant'); ap=pad((al>.5).astype(float)); pp=np.dstack([pad(plate[...,q]) for q in range(3)])
    if not pb: ap=np.vstack([ap,ap[-1:].repeat(8,0)]); 
    crisp=lambda a:np.clip((a-.5)*2.2+.5,0,1)
    din=nd.distance_transform_edt(np.vstack([ap]+([] if pb else [np.ones((6,ap.shape[1]))]))>.5)[:ap.shape[0]]; inner=crisp(nd.gaussian_filter((din>2.2).astype(float),1.1)); dist=nd.distance_transform_edt(ap<.5); outer=crisp(nd.gaussian_filter((dist<=1.1).astype(float),1.2))
    inner=inner[:H+B+pb]; outer=np.maximum(outer[:H+B+pb],inner); ink=np.array([67,38,86.]); k=inner[...,None]/np.maximum(outer,1e-3)[...,None]
    P=np.dstack([pp*k+ink*(1-k),outer*255]); prev=Image.new('RGBA',(W*2,H),(40,30,110,255)); pi=Image.fromarray(np.clip(P[B:B+H,B:B+W],0,255).astype('uint8'),'RGBA'); prev.alpha_composite(pi); prev.alpha_composite(pi,(W,0))
    for e in eyes: prev.alpha_composite(Image.fromarray(np.clip(e['px'],0,255).astype('uint8'),'RGBA'),(W+e['box'][0],e['box'][1]))
    sheet.append(prev.convert('RGB'))
    out[n]=dict(w=W,h=H,box=[-B,-B,W+2*B,H+B+pb],img=webp(P),eyes=[dict(c=e['c'],r=e['r'],side=e['side'],box=[int(v) for v in e['box']],img=webp(e['px'],95)) for e in eyes])
json.dump(out,open(os.path.join(HERE,'art.json'),'w')); print({k:len(json.dumps(v)) for k,v in out.items()})
W=max(s.width for s in sheet);H=max(s.height for s in sheet); o=Image.new('RGB',(W*2,H*2))
for k,s in enumerate(sheet): o.paste(s,((k%2)*W,(k//2)*H))
o.resize((W*2*2//3,H*2*2//3),3).save(os.path.join(HERE,'plates.png'))
