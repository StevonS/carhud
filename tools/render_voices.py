#!/usr/bin/env python3
"""Records every phrase the co-driver can say, once, so the Pi only has to play them.

    pip install piper-tts        (on a laptop, not the Pi)
    download the voice "en-us-libritts-high" from https://github.com/rhasspy/piper/releases/tag/v0.0.2 and unpack it, then:
    python3 tools/render_voices.py en-us-libritts-high.onnx

Writes sounds/voices/<id>.ulaw (8-bit mu-law, mono) and <id>.json {name, rate, clips: {phrase: [start, length]}}.
Add a voice by adding a line to VOICES (the model has 904 speakers, 0-903). Phrases that a voice already has are
kept as they are and only the new ones are recorded, at the end; delete a voice's two files to record it all again.
"""
import json, os, sys
import numpy as np

#          id: (name, speaker, speed: lower is faster)
VOICES = {'ross': ('Ross (deep)', 640, 0.92), 'drew': ('Drew (mid)', 900, 0.92), 'maya': ('Maya (bright)', 560, 0.92), 'tess': ('Tess (warm)', 80, 0.92)}
NUM=['','one','two','three','four','five','six']
base=[f'{NUM[g]} {s}' for g in range(1,7) for s in('left','right')]+['hairpin left','hairpin right','junction, turn left','junction, turn right','junction, go straight']
P=[]
for b in base:
    for m in ('','long','tightens','opens'):
        if m and b.startswith('junction'): continue
        t=b+(', '+m if m else ''); P+= [t,'into '+t]
P+=['caution','double caution','triple caution','flat','then flat','junction ahead','co-driver ready']
P+=['roundabout ahead']+['roundabout, '+x+' exit' for x in ('first','second','third','fourth','fifth','sixth')]
P+=[str(n) for n in (50,60,70,80,90,100,150,200,250,300,350,400,450,500)]
SAY={'50':'fifty','60':'sixty','70':'seventy','80':'eighty','90':'ninety','100':'one hundred','150':'one fifty','200':'two hundred','250':'two fifty','300':'three hundred','350':'three fifty','400':'four hundred','450':'four fifty','500':'five hundred'}
def ulaw(x):
    x=np.clip(x,-1,1); y=np.sign(x)*np.log1p(255*np.abs(x))/np.log(256); return ((y+1)*127.5).round().astype(np.uint8)
def trim(a,r):
    e=np.convolve(np.abs(a),np.ones(r//100)/(r//100),'same'); i=np.where(e>0.012*max(1e-6,np.abs(a).max()))[0]
    return a[max(0,i[0]-r//100):i[-1]+r//40]
def main(model):
    from piper import PiperVoice, SynthesisConfig
    out=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','sounds','voices'); os.makedirs(out,exist_ok=True)
    v=PiperVoice.load(model); r=v.config.sample_rate
    for vid,(name,speaker,speed) in VOICES.items():
        buf=[]; clips={}; at=0; have=os.path.join(out,vid+'.json')
        if os.path.exists(have):
            old=json.load(open(have)); assert old['rate']==r; clips=old['clips']; buf=[np.fromfile(os.path.join(out,vid+'.ulaw'),np.uint8)]; at=len(buf[0])
        for p in [q for q in P if q not in clips]:
            t=SAY.get(p,p); t=t[0].upper()+t[1:]+('!' if 'caution' in p else '.')
            a=np.concatenate([c.audio_float_array for c in v.synthesize(t,SynthesisConfig(length_scale=speed,noise_scale=.45,noise_w_scale=.5,speaker_id=speaker))])
            a=trim(a,r); a=a*min(0.16/np.sqrt((a**2).mean()),0.97/np.abs(a).max())
            f=r//200; a[:f]*=np.linspace(0,1,f); a[-f:]*=np.linspace(1,0,f)
            buf.append(ulaw(a)); clips[p]=[at,len(a)]; at+=len(a)
        np.concatenate(buf).tofile(os.path.join(out,vid+'.ulaw'))
        json.dump({'name':name,'rate':r,'clips':clips},open(os.path.join(out,vid+'.json'),'w'),separators=(',',':'))
        print(vid,len(clips),'phrases')

if __name__=='__main__':
    if len(sys.argv)!=2: sys.exit(__doc__)
    main(sys.argv[1])
