import json, os, math
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FONT="'M PLUS Rounded 1c', system-ui, sans-serif"
INK='#2B1B4D'
T={
 'sakura':dict(name='Sakura',sky=['#FF9CC8','#FFE6F1'],ray='rgba(255,255,255,0.38)',tag='#FFD86B',onbg=INK,tiles=['#FFD86B','#C3B0FF','#8FE8D8','#FFB89A']),
 'starlight':dict(name='Starlight',sky=['#1E1660','#6A45B8'],ray='rgba(255,255,255,0.10)',tag='#FFD86B',onbg='#FFFFFF',tiles=['#FFD86B','#FF9CC4','#7FDBFF','#C3B0FF']),
 'soda':dict(name='Soda sky',sky=['#3FBDF2','#D2F5FF'],ray='rgba(255,255,255,0.40)',tag='#FF9CC4',onbg=INK,tiles=['#FFD86B','#FF9CC4','#9AF0CB','#C3B0FF']),
 'sunset':dict(name='Sunset',sky=['#FF8A5C','#FFE08F'],ray='rgba(255,255,255,0.32)',tag='#FF9CC4',onbg=INK,tiles=['#FFF0A0','#FF9CC4','#9FE0FF','#C9B6FF']),
 'forest':dict(name='Forest',sky=['#3FC488','#DDF8C9'],ray='rgba(255,255,255,0.36)',tag='#FFD86B',onbg=INK,tiles=['#FFD86B','#FFB3A0','#A8DCFF','#F5B5E6']),
}
def sky(t): return f"linear-gradient(180deg, {t['sky'][0]} 0%, {t['sky'][1]} 100%)"
CAP='M40 92a60 56 0 1 0 120 0a60 56 0 1 0 -120 0z'
HAIR={
 'twin':('M50 70C18 74 4 120 14 168C18 186 28 196 36 200C34 176 40 150 58 122z','M150 70C182 74 196 120 186 168C182 186 172 196 164 200C166 176 160 150 142 122z'),
 'long':('M42 88C26 140 28 190 42 218L158 218C172 190 174 140 158 88z','M0 0'),
 'bob':('M40 92C32 132 42 162 66 168L134 168C158 162 168 132 160 92z','M0 0'),
 'buns':('M26 44a21 21 0 1 0 42 0a21 21 0 1 0 -42 0z','M132 44a21 21 0 1 0 42 0a21 21 0 1 0 -42 0z'),
 'short':('M44 108C32 122 34 140 46 150C46 136 50 126 58 116z','M156 108C168 122 166 140 154 150C154 136 150 126 142 116z'),
}
FACE_D='M48 96C48 60 72 44 100 44C128 44 152 60 152 96C152 128 128 156 100 156C72 156 48 128 48 96z'
BANGS='M46 102C38 52 70 34 100 34C130 34 162 52 154 102C152 92 146 86 138 83Q130 92 119 85Q110 94 100 85Q90 94 81 85Q70 92 62 83C54 86 48 92 46 102z'
def eye(cx,cy,col):
    return (f'<ellipse cx="{cx}" cy="{cy}" rx="13" ry="16" fill="{col}" stroke="{INK}" stroke-width="2.5"/>'
     f'<ellipse cx="{cx}" cy="{cy-6}" rx="11" ry="8" fill="{INK}" opacity="0.28"/><ellipse cx="{cx}" cy="{cy+1}" rx="5" ry="7.5" fill="{INK}"/>'
     f'<circle cx="{cx-5}" cy="{cy-8}" r="5.2" fill="#fff"/><circle cx="{cx+5}" cy="{cy+8}" r="2.6" fill="#fff"/>'
     f'<path d="M{cx-15} {cy-9}Q{cx} {cy-24} {cx+15} {cy-9}" fill="none" stroke="{INK}" stroke-width="3.5" stroke-linecap="round"/>')
def star_d(cx,cy,R,r): return 'M'+'L'.join(f'{cx+(R if i%2==0 else r)*math.sin(math.pi*i/5):.1f} {cy-(R if i%2==0 else r)*math.cos(math.pi*i/5):.1f}' for i in range(10))+'z'
ACC={
 'ribbon':f'<path d="M146 50l-19 -13v26z" fill="#FF5C9A" stroke="{INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M146 50l19 -13v26z" fill="#FF5C9A" stroke="{INK}" stroke-width="2.5" stroke-linejoin="round"/><circle cx="146" cy="50" r="6" fill="#FFD86B" stroke="{INK}" stroke-width="2.5"/>',
 'star':f'<path d="{star_d(142,58,15,7)}" fill="#FFD86B" stroke="{INK}" stroke-width="2.5" stroke-linejoin="round"/>',
 'none':'',
}
def cat(h): return f'<path d="M52 64L48 16L88 42z" fill="{h}" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/><path d="M148 64L152 16L112 42z" fill="{h}" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/><path d="M59 50L57 31L74 42z" fill="#FF9CC4"/><path d="M141 50L143 31L126 42z" fill="#FF9CC4"/>'
def char_inner(L,R,hair,eyec,skin,outfit,acc_pre,acc_post):
    back=''.join(f'<path d="{d}" fill="{INK}" stroke="{INK}" stroke-width="6" stroke-linejoin="round"/>' for d in (L,R,CAP))+''.join(f'<path d="{d}" fill="{hair}"/>' for d in (L,R,CAP))
    return (back+
     f'<path d="M44 224C44 190 70 174 100 174C130 174 156 190 156 224z" fill="{outfit}" stroke="{INK}" stroke-width="3"/>'
     f'<rect x="89" y="148" width="22" height="34" rx="8" fill="{skin}" stroke="{INK}" stroke-width="3"/>'
     f'<path d="M80 178L100 200L120 178" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'
     f'<path d="M100 200l-11 -7v14z M100 200l11 -7v14z" fill="#FF5C9A" stroke="{INK}" stroke-width="2" stroke-linejoin="round"/>'
     f'<path d="{FACE_D}" fill="{skin}" stroke="{INK}" stroke-width="3"/>'
     +acc_pre+eye(76,114,eyec)+eye(124,114,eyec)+
     f'<ellipse cx="59" cy="134" rx="9" ry="5" fill="#FF6F9F" opacity="0.45"/><ellipse cx="141" cy="134" rx="9" ry="5" fill="#FF6F9F" opacity="0.45"/>'
     f'<path d="M92 141q8 7 16 0" fill="none" stroke="{INK}" stroke-width="3" stroke-linecap="round"/>'
     f'<path d="{BANGS}" fill="{hair}" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/>'
     f'<path d="M72 56Q100 43 130 56" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="0.6"/>'+acc_post)
def char(c,w,label,vb='0 0 200 220',ratio=1.1):
    pre=cat(c['hair']) if c['acc']=='cat' else ''
    post=ACC.get(c['acc'],'')
    L,R=HAIR[c['style']]
    return f'<svg role="img" aria-label="{label}" width="{w}" height="{round(w*ratio)}" viewBox="{vb}" style="flex: none; display: block">{char_inner(L,R,c["hair"],c["eye"],c["skin"],c["outfit"],pre,post)}</svg>'
def portrait(c,size,label): return f'<div style="width: {size}px; height: {size}px; flex: none; border-radius: 50%; overflow: hidden; background: #fff; border: 3px solid {INK}; box-sizing: border-box">{char(c,size-6,label,"28 22 144 144",1)}</div>'
MIMI=dict(name='Mimi',style='twin',hair='#C3A6FF',eye='#F0508C',skin='#FFE2CF',outfit='#7FB8FF',acc='ribbon')
LUNA=dict(name='Luna',style='long',hair='#7FDDF5',eye='#F29A1F',skin='#FFE2CF',outfit='#FF9CC4',acc='star')
PICO=dict(name='Pico',style='bob',hair='#FFD86B',eye='#1FB58F',skin='#F4C9A6',outfit='#9AF0CB',acc='cat')
IC={
 'cal':'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
 'star':'<path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17l-5.4 2.8 1.1-6.1L3.2 9.4l6.1-.8z"/>',
 'home':'<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
 'pencil':'<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M13 7l4 4"/>',
 'coin':'<circle cx="12" cy="12" r="9"/><path d="M9 8l3 4 3-4M12 12v5M9.5 14.5h5"/>',
 'book':'<path d="M4 5c3-1 5-1 8 1 3-2 5-2 8-1v14c-3-1-5-1-8 1-3-2-5-2-8-1z"/><path d="M12 6v14"/>',
 'mic':'<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>',
 'cam':'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
 'kbd':'<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/>',
 'wand':'<path d="M5 19L16 8"/><path d="M17 3l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/>',
 'back':'<path d="M15 5l-7 7 7 7"/>',
 'bulb':'<path d="M9 18h6M10 21h4M12 3a6 6 0 00-4 10.5V15h8v-1.5A6 6 0 0012 3z"/>',
 'check':'<path d="M5 12l5 5 9-10"/>',
 'sound':'<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M17 9a4 4 0 010 6"/>',
}
def icon(n,size=24,sw=2.4): return f'<svg aria-hidden="true" width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="{INK}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round" style="flex: none">{IC[n]}</svg>'
SPK='M12 0C13 8 16 11 24 12C16 13 13 16 12 24C11 16 8 13 0 12C8 11 11 8 12 0z'
def sparkle(x,y,s,col='#fff'): return f'<svg aria-hidden="true" width="{s}" height="{s}" viewBox="-2 -2 28 28" style="position: absolute; left: {x}px; top: {y}px"><path d="{SPK}" fill="{col}" stroke="{INK}" stroke-width="2" stroke-linejoin="round"/></svg>'
def page(title,body,logic='renderVals() { return {}; }'):
    props={'$preview':{'width':375,'height':667}}
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;700;800;900&display=swap" rel="stylesheet">
<style>
body{{margin:0}}
button,input{{font-family:inherit;cursor:pointer}}
a{{color:#2B1B4D}}a:hover{{color:#5B3FA8}}
</style>
</helmet>
{body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{json.dumps(props)}'>
class Component extends DCLogic {{
{logic}
}}
</script>
</body>
</html>
'''
def rbtn(label,ic,size,bg,extra='',href=None,isz=24):
    st=f'width: {size}px; height: {size}px; flex: none; box-sizing: border-box; border-radius: 50%; border: 3px solid {INK}; background: {bg}; display: flex; align-items: center; justify-content: center; padding: 0; {extra}'
    if href: return f'<a href="{href}" aria-label="{label}" style="{st}">{icon(ic,isz)}</a>'
    return f'<button aria-label="{label}" style="{st}">{icon(ic,isz)}</button>'
def root(t,inner,deco=''):
    return f'''<div style="position: relative; overflow: hidden; width: 375px; height: 667px; box-sizing: border-box; background: {sky(t)}; color: {INK}; font-family: {FONT}">
{deco}
<div style="position: relative; width: 375px; height: 667px; box-sizing: border-box; display: flex; flex-direction: column">
{inner}
</div>
</div>'''
def rays(t,top=-70): return f'<div aria-hidden="true" style="position: absolute; left: -92px; top: {top}px; width: 560px; height: 560px; border-radius: 50%; background: repeating-conic-gradient(from 0deg at 50% 50%, {t["ray"]} 0deg 9deg, rgba(255,255,255,0) 9deg 18deg)"></div>'
def home(theme,girl,c,tiles,date='Friday 25 December'):
    t=T[theme]
    deco=rays(t)+sparkle(26,78,26,'#FFF3A6')+sparkle(316,100,34)+sparkle(44,230,18)+sparkle(322,236,22,'#FFF3A6')+sparkle(300,60,14)
    tl=''
    for i,(label,ic,href) in enumerate(tiles):
        st=f'height: 56px; box-sizing: border-box; border-radius: 16px; border: 3px solid {INK}; background: {t["tiles"][i]}; box-shadow: 0 4px 0 {INK}; display: flex; align-items: center; gap: 8px; padding: 0 10px; font-size: 14px; font-weight: 800; color: {INK}; line-height: 1.15; text-align: left; text-decoration: none'
        tl+=(f'<a href="{href}" style="{st}">{icon(ic,22)}{label}</a>\n' if href else f'<button style="{st}">{icon(ic,22)}{label}</button>\n')
    inner=f'''<div style="display: flex; justify-content: space-between; align-items: center; height: 48px; padding: 12px 16px 0">
<div style="height: 34px; padding: 0 14px; border-radius: 17px; background: #fff; border: 3px solid {INK}; font-size: 13px; font-weight: 800; display: flex; align-items: center">{date}</div>
{rbtn('Make it mine','wand',46,'#fff',f'box-shadow: 0 4px 0 {INK}','MakeYours.dc.html',22)}
</div>
<div style="height: 258px; display: flex; justify-content: center; align-items: flex-end; overflow: hidden">{char(c,236,c['name']+', your helper')}</div>
<div style="position: relative; margin: -4px 16px 0; background: #fff; border: 3px solid {INK}; border-radius: 18px; padding: 20px 16px 14px; box-shadow: 0 5px 0 {INK}">
<div style="position: absolute; left: 14px; top: -17px; height: 30px; box-sizing: border-box; padding: 0 16px; border-radius: 15px; background: {t['tag']}; border: 3px solid {INK}; font-size: 14px; font-weight: 900; display: flex; align-items: center">{c['name']}</div>
<h1 style="margin: 0; font-size: 19px; font-weight: 900; line-height: 1.35">Hi {girl}! What shall we do?</h1>
<svg aria-hidden="true" width="14" height="10" viewBox="0 0 14 10" style="position: absolute; right: 14px; bottom: 10px"><path d="M1 1h12L7 9z" fill="{INK}"/></svg>
</div>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 10px; margin: 16px 16px 0">
{tl}</div>
<div style="margin: auto 0 18px; display: flex; align-items: center; justify-content: center; gap: 22px">
{rbtn('Type instead','kbd',54,'#fff',f'box-shadow: 0 4px 0 {INK}')}
{rbtn('Hold to talk to '+c['name'],'mic',84,t['tiles'][1] if theme=='sakura' else t['tag'],f'border-width: 4px; box-shadow: 0 6px 0 {INK}','Talk.dc.html',34)}
{rbtn('Take a photo','cam',54,'#fff',f'box-shadow: 0 4px 0 {INK}')}
</div>'''
    return page(f'Home, {t["name"]}',root(t,inner,deco))
def header(t,c,title=None,right=''):
    return f'''<div style="display: flex; align-items: center; gap: 10px; height: 64px; flex: none; padding: 0 16px">
{rbtn('Back to home','back',44,'#fff','','Main.dc.html',22)}
{portrait(c,50,c['name'])}
<h1 style="margin: 0; font-size: 20px; font-weight: 900; flex-grow: 1; color: {t['onbg']}">{title or c['name']}</h1>
{right}
</div>'''
def bub(text,me,t,maxw=270):
    bg,rad=(t['tiles'][1],'18px 18px 4px 18px') if me else ('#fff','18px 18px 18px 4px')
    return f'<div style="align-self: {"flex-end" if me else "flex-start"}; max-width: {maxw}px; background: {bg}; border: 3px solid {INK}; border-radius: {rad}; padding: 10px 14px; font-size: 16px; font-weight: 700; line-height: 1.45">{text}</div>'
def chip(label,bg,h=46,fs=14): return f'<button style="height: {h}px; border-radius: 14px; border: 3px solid {INK}; background: {bg}; box-shadow: 0 4px 0 {INK}; color: {INK}; font-size: {fs}px; font-weight: 800; line-height: 1.15; padding: 0 10px">{label}</button>'
def composer(t,c,ph):
    return f'''<div style="display: flex; align-items: center; gap: 10px; padding: 12px 16px 16px; background: #fff; border-top: 3px solid {INK}">
{rbtn('Take a photo','cam',48,t['tiles'][2],'',None,22)}
<label style="flex-grow: 1; min-width: 0"><span style="position: absolute; width: 1px; height: 1px; overflow: hidden">Message {c['name']}</span>
<input type="text" placeholder="{ph}" style="width: 100%; height: 48px; box-sizing: border-box; border-radius: 24px; border: 3px solid {INK}; background: #fff; padding: 0 16px; font-size: 16px; font-weight: 700; color: {INK}"></label>
{rbtn('Hold to talk','mic',54,t['tag'],f'box-shadow: 0 4px 0 {INK}','Talk.dc.html',26)}
</div>'''
def talk():
    t=T['sakura']; c=MIMI; col=t['tiles']
    hs=[14,26,38,20,30,40,22,12,28,36,18,10]
    bars=''.join(f'<div style="width: 10px; height: {h}px; border-radius: 5px; background: {col[i%4]}; border: 2.5px solid {INK}; box-sizing: border-box"></div>' for i,h in enumerate(hs))
    right=f'<button aria-label="Read answers aloud, on" style="height: 44px; border-radius: 22px; border: 3px solid {INK}; background: {col[2]}; font-size: 14px; font-weight: 800; color: {INK}; padding: 0 12px; display: flex; align-items: center; gap: 6px">{icon("sound",20)}Aloud</button>'
    inner=f'''{header(t,c,right=right)}
<div style="flex-grow: 1; padding: 8px 16px 14px; display: flex; flex-direction: column; gap: 10px; justify-content: flex-end">
{bub('明日の持ち物は？',True,t)}
{bub('明日は体育があるよ。体操服と水筒を忘れないでね。',False,t,206)}
<div style="align-self: flex-start; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding-bottom: 4px">{chip('In English',col[3])}{chip('Remind me tonight',col[0])}</div>
</div>
<div style="position: relative; background: #fff; border-top: 3px solid {INK}; border-radius: 28px 28px 0 0; padding: 18px 20px 18px; display: flex; flex-direction: column; align-items: center; gap: 12px">
<div style="position: absolute; right: 10px; top: -159px; height: 156px; overflow: hidden">{char(c,150,'Luna is listening')}</div>
<div style="font-size: 13px; font-weight: 900; letter-spacing: 0.06em; text-transform: uppercase">Luna is listening</div>
<div style="font-size: 20px; font-weight: 800; line-height: 1.35; text-align: center">Can you tell Mom I need a new…</div>
<div aria-hidden="true" style="display: flex; align-items: center; gap: 5px; height: 42px">{bars}</div>
{rbtn('Let go to send','mic',84,col[1],f'border-width: 4px; box-shadow: 0 6px 0 {INK}',None,34)}
<div style="font-size: 14px; font-weight: 700; margin-top: 4px">Let go to send. Slide away to cancel.</div>
</div>'''
    return page('Talking to Luna',root(t,inner,sparkle(300,84,22)+sparkle(30,120,16,'#FFF3A6')))
def homework():
    t=T['starlight']; c=LUNA; col=t['tiles']
    inner=f'''{header(t,c,title='Help me understand')}
<div style="margin: 0 16px; background: {col[0]}; border: 3px solid {INK}; border-radius: 14px; padding: 8px 12px; font-size: 14px; font-weight: 800; display: flex; align-items: center; gap: 8px">{icon('bulb',20)}Mochi explains. You do the solving.</div>
<div style="flex-grow: 1; padding: 14px 16px 12px; display: flex; flex-direction: column; gap: 10px">
<div style="align-self: flex-end; width: 184px; background: #fff; border: 3px solid {INK}; border-radius: 10px; padding: 10px 12px 14px; display: flex; flex-direction: column; gap: 4px; transform: rotate(2.5deg); box-shadow: 0 5px 0 {INK}">
<div style="font-size: 12px; font-weight: 800; color: #4A4580">Your photo · 算数 p.42</div>
<div style="font-size: 25px; font-weight: 900">3/4 + 1/8 = ?</div>
</div>
{bub('This asks you to add two fractions whose bottom numbers are different. Did I read it right?',False,t,286)}
{bub('Yes',True,t)}
{bub('First step: make the bottom numbers the same. What could you turn the 4 into?',False,t,286)}
</div>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 0 16px 14px">
{chip('Give me a hint',col[0],50,13)}{chip('Show a similar one',col[1],50,13)}{chip('Check my answer',col[2],50,13)}
</div>
{composer(t,c,'Type your idea')}'''
    return page('Homework helper',root(t,inner))
def ask():
    t=T['starlight']; c=LUNA; col=t['tiles']
    inner=f'''{header(t,c,title='Ask Mom and Dad')}
<div style="padding: 6px 16px 16px; display: flex; flex-direction: column; gap: 14px; flex-grow: 1">
{bub('Here is what I will send. Is it right?',False,t,300)}
<div style="background: #fff; border: 3px solid {INK}; border-radius: 20px; padding: 16px; display: flex; flex-direction: column; gap: 10px; box-shadow: 0 6px 0 {INK}">
<div style="align-self: flex-start; height: 28px; padding: 0 12px; border-radius: 14px; background: {col[3]}; border: 2.5px solid {INK}; font-size: 12px; font-weight: 900; letter-spacing: 0.06em; text-transform: uppercase; display: flex; align-items: center">From Mariko</div>
<div style="font-size: 21px; font-weight: 900; line-height: 1.3">Can Yui come over on Saturday afternoon?</div>
<div style="display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 700">{icon('cal',20)}Sat 26 Dec, 2:00 to 5:00</div>
<div style="display: flex; gap: 10px; margin-top: 4px">
<button style="flex: 1; height: 52px; border-radius: 26px; border: 3px solid {INK}; background: {col[1]}; box-shadow: 0 4px 0 {INK}; color: {INK}; font-size: 17px; font-weight: 900">Send it</button>
<button style="flex: 1; height: 52px; border-radius: 26px; border: 3px solid {INK}; background: #fff; box-shadow: 0 4px 0 {INK}; color: {INK}; font-size: 17px; font-weight: 800">Change it</button>
</div>
<div style="font-size: 13px; font-weight: 700; color: #4A4580; text-align: center; margin-top: 4px">Mom and Dad will both see this. Nothing else from our chat is shared.</div>
</div>
<div style="font-size: 13px; font-weight: 900; letter-spacing: 0.06em; text-transform: uppercase; color: #fff; margin-top: 4px">Your asks</div>
<div style="background: #fff; border: 3px solid {INK}; border-radius: 20px; padding: 2px 14px; display: flex; flex-direction: column">
<div style="display: flex; align-items: center; gap: 10px; min-height: 54px">
<div style="flex-grow: 1; font-size: 16px; font-weight: 700">Sleepover at Grandma's</div>
<div style="flex: none; height: 30px; padding: 0 10px; border-radius: 15px; background: #9AF0CB; border: 2.5px solid {INK}; font-size: 13px; font-weight: 900; display: flex; align-items: center; gap: 5px">{icon('check',14,3.5)}Yes from Mom</div>
</div>
<div style="display: flex; align-items: center; gap: 10px; min-height: 54px; border-top: 2.5px solid {INK}">
<div style="flex-grow: 1; font-size: 16px; font-weight: 700">New pencil case</div>
<div style="flex: none; height: 30px; padding: 0 10px; border-radius: 15px; background: {col[0]}; border: 2.5px solid {INK}; font-size: 13px; font-weight: 900; display: flex; align-items: center">Waiting</div>
</div>
</div>
</div>'''
    return page('Ask Mom and Dad',root(t,inner,sparkle(330,300,20,'#FFF3A6')))
def make():
    H=lambda x: '{{ '+x+' }}'
    lab=lambda x: f'<div style="font-size: 13px; font-weight: 900">{x}</div>'
    def swrow(lst,item,n,h=40): return f'<div style="display: grid; grid-template-columns: repeat({n}, minmax(0, 1fr)); gap: 8px"><sc-for list="{H(lst)}" as="{item}" hint-placeholder-count="{n}"><button aria-label="{H(item+".name")}" onClick="{H(item+".pick")}" style="height: {h}px; border-radius: 14px; border: 3px solid {INK}; padding: 0; background: {H(item+".bg")}; box-shadow: {H(item+".ring")}"></button></sc-for></div>'
    def txrow(lst,item,n): return f'<div style="display: grid; grid-template-columns: repeat({n}, minmax(0, 1fr)); gap: 8px"><sc-for list="{H(lst)}" as="{item}" hint-placeholder-count="{n}"><button onClick="{H(item+".pick")}" style="height: 40px; border-radius: 14px; border: 3px solid {INK}; padding: 0; background: {H(item+".bg")}; color: {INK}; font-size: 13px; font-weight: 800; box-shadow: {H(item+".ring")}">{H(item+".name")}</button></sc-for></div>'
    grp=lambda l,r: f'<div style="display: flex; flex-direction: column; gap: 4px">{lab(l)}{r}</div>'
    ch=char_inner(H('hairL'),H('hairR'),H('hair'),H('eye'),H('skin'),H('outfit'),
        f'<sc-if value="{H("isCat")}" hint-placeholder-val="{H("false")}">{cat(H("hair"))}</sc-if>',
        f'<sc-if value="{H("isRibbon")}" hint-placeholder-val="{H("true")}">{ACC["ribbon"]}</sc-if><sc-if value="{H("isStar")}" hint-placeholder-val="{H("false")}">{ACC["star"]}</sc-if>')
    body=f'''<div style="width: 375px; height: 667px; box-sizing: border-box; background: {H('sky')}; color: {INK}; font-family: {FONT}; display: flex; flex-direction: column; overflow: hidden">
<div style="position: relative; height: 188px; flex: none; overflow: hidden">
<div aria-hidden="true" style="position: absolute; left: -150px; top: -130px; width: 520px; height: 520px; border-radius: 50%; background: repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.3) 0deg 9deg, rgba(255,255,255,0) 9deg 18deg)"></div>
<svg role="img" aria-label="Your helper" width="176" height="194" viewBox="0 0 200 220" style="position: absolute; left: 22px; top: 10px">{ch}</svg>
<div style="position: absolute; left: 204px; top: 56px; background: #fff; border: 3px solid {INK}; border-radius: 18px 18px 18px 4px; padding: 10px 14px; font-size: 17px; font-weight: 900; line-height: 1.3; box-shadow: 0 5px 0 {INK}">Hi! I'm {H('name')}</div>
</div>
<div style="flex-grow: 1; background: #fff; border-top: 3px solid {INK}; border-radius: 28px 28px 0 0; padding: 14px 18px 16px; display: flex; flex-direction: column; gap: 9px">
<h1 style="margin: 0; font-size: 20px; font-weight: 900">Make it mine</h1>
{grp('My world',swrow('worlds','w',5))}
{grp('Hair',txrow('styles','s',5))}
{grp('Hair colour',swrow('hairs','h',7,36))}
<div style="display: grid; grid-template-columns: 3fr 5fr; gap: 14px">{grp('Skin',swrow('skins','k',3,36))}{grp('Eyes',swrow('eyes','e',5,36))}</div>
{grp('Extra',txrow('extras','x',4))}
<div style="display: flex; gap: 10px; align-items: flex-end; margin-top: auto">
<div style="flex-grow: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px"><label for="hname" style="font-size: 13px; font-weight: 900">Name</label>
<input id="hname" type="text" value="{H('name')}" onChange="{H('setName')}" maxlength="10" style="width: 100%; height: 46px; box-sizing: border-box; border-radius: 14px; border: 3px solid {INK}; background: #fff; padding: 0 12px; font-size: 17px; font-weight: 800; color: {INK}"></div>
<a href="Main.dc.html" style="width: 110px; height: 46px; box-sizing: border-box; flex: none; border-radius: 23px; border: 3px solid {INK}; background: {H('tag')}; box-shadow: 0 4px 0 {INK}; color: {INK}; font-size: 17px; font-weight: 900; display: flex; align-items: center; justify-content: center; text-decoration: none; margin-bottom: 4px">Done</a>
</div>
</div>
</div>'''
    themes={k:{'name':v['name'],'sky':sky(v),'top':v['sky'][0],'tag':v['tag']} for k,v in T.items()}
    logic=f'''constructor(props) {{ super(props); this.state = {{ theme: 'sakura', style: 'twin', hair: '#C3A6FF', eye: '#F0508C', skin: '#FFE2CF', extra: 'ribbon', name: 'Mimi' }}; }}
renderVals() {{
const T = {json.dumps(themes)};
const HAIR = {json.dumps(HAIR)};
const SEL = '0 0 0 2px #fff, 0 0 0 5px #2B1B4D';
const s = this.state, t = T[s.theme];
const sw = (key, list) => list.map((c) => ({{ name: c[0], bg: c[1], ring: s[key] === c[1] ? SEL : 'none', pick: () => this.setState({{ [key]: c[1] }}) }}));
const tx = (key, list) => list.map((c) => ({{ name: c[1], bg: s[key] === c[0] ? t.tag : '#fff', ring: s[key] === c[0] ? SEL : 'none', pick: () => this.setState({{ [key]: c[0] }}) }}));
return {{
sky: t.sky, tag: t.tag, hairL: HAIR[s.style][0], hairR: HAIR[s.style][1], hair: s.hair, eye: s.eye, skin: s.skin, outfit: '#7FB8FF', name: s.name || '…',
isCat: s.extra === 'cat', isRibbon: s.extra === 'ribbon', isStar: s.extra === 'star',
worlds: Object.keys(T).map((k) => ({{ name: T[k].name, bg: T[k].top, ring: s.theme === k ? SEL : 'none', pick: () => this.setState({{ theme: k }}) }})),
styles: tx('style', [['twin','Twin'],['long','Long'],['bob','Bob'],['buns','Buns'],['short','Short']]),
hairs: sw('hair', [['Lilac','#C3A6FF'],['Pink','#FF9CC4'],['Aqua','#7FDDF5'],['Yellow','#FFD86B'],['Mint','#8FE8C8'],['Brown','#8A5A44'],['Black','#3A3560']]),
skins: sw('skin', [['Light','#FFE2CF'],['Tan','#F4C9A6'],['Brown','#B97A56']]),
eyes: sw('eye', [['Pink','#F0508C'],['Violet','#7B4DFF'],['Blue','#2F8CFF'],['Green','#1FB58F'],['Amber','#F29A1F']]),
extras: tx('extra', [['ribbon','Ribbon'],['cat','Cat ears'],['star','Star'],['none','None']]),
setName: (e) => this.setState({{ name: e.target.value }})
}};
}}'''
    return page('Make it mine',body,logic)

B='/_blob/'
CH={
 'luna':dict(key='luna',name='Luna',kind='Anime friend',src=B+'e950c0821bcd69bb79afc00f725c14fb',ar=281/261,hh=252,sink=0,pz=1.0,po='50% 0%'),
 'mochi':dict(key='mochi',name='Mochi',kind='Magical pet',src=B+'928000e499af263a603af4ef57b4c884',ar=268/312,hh=296,sink=42,pz=1.0,po='50% 0%'),
 'spark':dict(key='spark',name='Spark',kind='Robot',src=B+'f8c163cf1f85f8e82c6fcccb34e34242',ar=225/312,hh=300,sink=46,pz=1.0,po='50% 8%'),
 'stella':dict(key='stella',name='Stella',kind='Magical creature',src=B+'ee5554055ccef117a9c232ece4e048f2',ar=295/258,hh=236,sink=-10,pz=1.7,po='50% 0%'),
}
MIMI=CH['luna']; LUNA=CH['mochi']; PICO=CH['spark']; STELLA=CH['stella']
def char(c,w,label,vb=None,ratio=None):
    if w>200: h=c['hh']; extra=f"margin-bottom: {-c['sink']}px; "
    else: h=round(w*1.05) if c['ar']>1 else round(w*1.5); extra=''
    return f'<img src="{c["src"]}" alt="{label}" style="height: {h}px; width: {round(h*c["ar"])}px; flex: none; display: block; {extra}">'
def portrait(c,size,label):
    return f'<div style="width: {size}px; height: {size}px; flex: none; border-radius: 50%; overflow: hidden; background: #fff; border: 3px solid {INK}; box-sizing: border-box"><img src="{c["src"]}" alt="{label}" style="width: 100%; height: 100%; display: block; object-fit: cover; object-position: {c["po"]}; transform: scale({c["pz"]}); transform-origin: 50% 12%"></div>'
def make():
    H=lambda x: '{{ '+x+' }}'
    lab=lambda x: f'<div style="font-size: 13px; font-weight: 900">{x}</div>'
    grp=lambda l,r: f'<div style="display: flex; flex-direction: column; gap: 5px">{lab(l)}{r}</div>'
    def swrow(lst,item,n,h=42): return f'<div style="display: grid; grid-template-columns: repeat({n}, minmax(0, 1fr)); gap: 8px"><sc-for list="{H(lst)}" as="{item}" hint-placeholder-count="{n}"><button aria-label="{H(item+".name")}" onClick="{H(item+".pick")}" style="height: {h}px; border-radius: 14px; border: 3px solid {INK}; padding: 0; background: {H(item+".bg")}; box-shadow: {H(item+".ring")}"></button></sc-for></div>'
    types=f'<div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px"><sc-for list="{H("types")}" as="b" hint-placeholder-count="4"><button onClick="{H("b.pick")}" style="height: 92px; border-radius: 16px; border: 3px solid {INK}; padding: 4px 2px 5px; background: {H("b.bg")}; box-shadow: {H("b.ring")}; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 3px; color: {INK}; font-size: 11.5px; font-weight: 800; line-height: 1.1"><img src="{H("b.src")}" alt="" style="height: 54px; width: 64px; object-fit: contain; display: block">{H("b.kind")}</button></sc-for></div>'
    body=f'''<div style="width: 375px; height: 667px; box-sizing: border-box; background: {H('sky')}; color: {INK}; font-family: {FONT}; display: flex; flex-direction: column; overflow: hidden">
<div style="position: relative; height: 206px; flex: none; overflow: hidden">
<div aria-hidden="true" style="position: absolute; left: -150px; top: -130px; width: 520px; height: 520px; border-radius: 50%; background: repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.3) 0deg 9deg, rgba(255,255,255,0) 9deg 18deg)"></div>
<div style="position: absolute; left: 8px; top: 12px; width: 200px; height: 200px; display: flex; align-items: flex-start; justify-content: center"><img src="{H('src')}" alt="Your buddy" style="height: 200px; max-width: 200px; object-fit: contain; object-position: 50% 0%; display: block; filter: {H('filter')}"></div>
<div style="position: absolute; left: 212px; top: 60px; background: #fff; border: 3px solid {INK}; border-radius: 18px 18px 18px 4px; padding: 10px 14px; font-size: 17px; font-weight: 900; line-height: 1.3; box-shadow: 0 5px 0 {INK}">Hi! I'm {H('name')}</div>
</div>
<div style="flex-grow: 1; background: #fff; border-top: 3px solid {INK}; border-radius: 28px 28px 0 0; padding: 14px 18px 16px; display: flex; flex-direction: column; gap: 11px">
<h1 style="margin: 0; font-size: 20px; font-weight: 900">Make it mine</h1>
{grp('My buddy',types)}
{grp('My world',swrow('worlds','w',5))}
{grp('Colour magic',swrow('hues','h',5,38))}
<div style="display: flex; gap: 10px; align-items: flex-end; margin-top: auto">
<div style="flex-grow: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px"><label for="hname" style="font-size: 13px; font-weight: 900">Name</label>
<input id="hname" type="text" value="{H('name')}" onChange="{H('setName')}" maxlength="10" style="width: 100%; height: 46px; box-sizing: border-box; border-radius: 14px; border: 3px solid {INK}; background: #fff; padding: 0 12px; font-size: 17px; font-weight: 800; color: {INK}"></div>
<a href="Main.dc.html" style="width: 110px; height: 46px; box-sizing: border-box; flex: none; border-radius: 23px; border: 3px solid {INK}; background: {H('tag')}; box-shadow: 0 4px 0 {INK}; color: {INK}; font-size: 17px; font-weight: 900; display: flex; align-items: center; justify-content: center; text-decoration: none; margin-bottom: 4px">Done</a>
</div>
</div>
</div>'''
    themes={k:{'name':v['name'],'sky':sky(v),'top':v['sky'][0],'tag':v['tag']} for k,v in T.items()}
    chars={k:{'name':v['name'],'kind':v['kind'],'src':v['src']} for k,v in CH.items()}
    logic=f'''constructor(props) {{ super(props); this.state = {{ theme: 'sakura', type: 'luna', hue: 0, name: 'Luna', named: false }}; }}
renderVals() {{
const T = {json.dumps(themes)};
const CH = {json.dumps(chars)};
const HUES = [['Original', 0, '#C3A6FF'], ['Pink', 50, '#FFA6E0'], ['Peach', 110, '#FFC0A6'], ['Mint', 250, '#A6F2CF'], ['Sky', 300, '#A6DAFF']];
const SEL = '0 0 0 2px #fff, 0 0 0 5px #2B1B4D';
const s = this.state, t = T[s.theme];
return {{
sky: t.sky, tag: t.tag, src: CH[s.type].src, filter: 'hue-rotate(' + s.hue + 'deg)', name: s.name || '…',
types: Object.keys(CH).map((k) => ({{ kind: CH[k].kind, src: CH[k].src, bg: s.type === k ? t.tag : '#fff', ring: s.type === k ? SEL : 'none', pick: () => this.setState(s.named ? {{ type: k }} : {{ type: k, name: CH[k].name }}) }})),
worlds: Object.keys(T).map((k) => ({{ name: T[k].name, bg: T[k].top, ring: s.theme === k ? SEL : 'none', pick: () => this.setState({{ theme: k }}) }})),
hues: HUES.map((h) => ({{ name: h[0], bg: h[2], ring: s.hue === h[1] ? SEL : 'none', pick: () => this.setState({{ hue: h[1] }}) }})),
setName: (e) => this.setState({{ name: e.target.value, named: true }})
}};
}}'''
    return page('Make it mine',body,logic)
files={
 'Main.dc.html':home('sakura','Sarina',MIMI,[("What's on tomorrow?",'cal',None),('My chores','star',None),('Ask Mom and Dad','home','AskParents.dc.html'),('Tell me a story','book',None)]),
 'HomeNight.dc.html':home('starlight','Mariko',LUNA,[("What's on tomorrow?",'cal',None),('My savings','coin',None),('Ask Mom and Dad','home','AskParents.dc.html'),('Help me understand','pencil','Homework.dc.html')]),
 'HomeOcean.dc.html':home('soda','Mariko',PICO,[("What's on tomorrow?",'cal',None),('My chores','star',None),('Ask Mom and Dad','home','AskParents.dc.html'),('Help me understand','pencil','Homework.dc.html')]),
 'HomeSunset.dc.html':home('sunset','Sarina',STELLA,[("What's on tomorrow?",'cal',None),('My chores','star',None),('Ask Mom and Dad','home','AskParents.dc.html'),('Tell me a story','book',None)]),
 'MakeYours.dc.html':make(),'Talk.dc.html':talk(),'Homework.dc.html':homework(),'AskParents.dc.html':ask(),
}
for k,v in files.items(): open(os.path.join(OUT,k),'w').write(v); print(k,len(v))
