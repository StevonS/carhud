#!/usr/bin/env python3
"""python3 test/test_wifi_password.py   the installer's question and `carhud wifi password`, in a real terminal. Needs root."""
import os,pty,subprocess,sys,time,select,tempfile,shutil
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def term(cmd,answers,env,wait=8):
    pid,fd=pty.fork()
    if pid==0: os.execvpe('bash',['bash','-c',cmd],env)
    out=b''; a=list(answers); end=time.time()+wait
    while time.time()<end:
        r,_,_=select.select([fd],[],[],.3)
        if r:
            try: d=os.read(fd,4096)
            except OSError: break
            if not d: break
            out+=d
            if out.rstrip().endswith(b'Password:') and a: os.write(fd,a.pop(0).encode()+b'\n')
    rc=os.waitpid(pid,0)[1]>>8; os.close(fd); return rc,out.decode(errors='replace')
s=open(R+'/install.sh').read(); part=s[s.index("# The car Wi-Fi's password"):s.index('step "1/10')]; save=s[s.index('if [ -n "$WIFI_NEW" ]; then wifi_save'):s.index('if command -v nmcli >/dev/null && systemctl is-active')]
def inst(conf,mode,answers,asked=False,tty=True,wait='180'):
    d=tempfile.mkdtemp(); 
    if conf is not None: open(d+'/c','w').write(conf)
    if asked: open(d+'/wifi-asked','w').close()
    open(d+'/i.sh','w').write('set -euo pipefail\nMODE=%s; DIR=%s; STATE=%s; CONF=%s/c\nexec > >(tee -a %s/log) 2>&1\nstep() { echo "== $*"; }\n'%(mode,R,d,d,d)+part+'\n[ -f "$CONF" ] || printf "PHONE_AP=auto\\nPHONE_AP_PASSWORD=\\n" > "$CONF"\n'+save+'\necho DONE; sleep .2\n')
    env=dict(os.environ,CARHUD_ASK_WAIT=wait)
    if tty: rc,out=term('bash %s/i.sh'%d,answers,env)
    else: p=subprocess.run(['setsid','bash',d+'/i.sh'],stdin=subprocess.DEVNULL,capture_output=True,text=True,env=env); rc,out=p.returncode,p.stdout
    pw=[l[18:] for l in open(d+'/c').read().split('\n') if l.startswith('PHONE_AP_PASSWORD=')]
    return dict(rc=rc,out=out,pw=pw,asked=os.path.exists(d+'/wifi-asked'),log=open(d+'/log').read(),conf=open(d+'/c').read())
def ok(n,c,x): print('ok  '+n) if c else (print('FAILED',n,x),sys.exit(1))
x=inst(None,'install',['abc','rally car 24']); ok('new install: too short asked again, then saved; not in the log',x['pw']==['rally car 24'] and "at least 8" in x['out'] and 'rally car' not in x['log'] and x['asked'] and 'DONE' in x['out'],x)
x=inst(None,'install',['']); ok('Enter: one made up',len(x['pw'])==1 and len(x['pw'][0])==10,x)
x=inst('A=1\nPHONE_AP_PASSWORD=oldone123\nB=2\n','update',['w&x\\y$z/#1']); ok('update, never asked: symbols survive, the rest untouched',x['conf']=='A=1\nPHONE_AP_PASSWORD=w&x\\y$z/#1\nB=2\n',x)
x=inst('PHONE_AP_PASSWORD=oldone123\n','update',['']); ok('update, Enter: keeps it',x['pw']==['oldone123'] and x['asked'],x)
x=inst('PHONE_AP_PASSWORD=oldone123\n','update',[],asked=True); ok('update, asked before: not again','Password:' not in x['out'] and x['pw']==['oldone123'],x)
x=inst('PHONE_AP_PASSWORD=oldone123\n','update',[],tty=False); ok('update from the web panel (no terminal): goes on',x['rc']==0 and 'DONE' in x['out'] and x['pw']==['oldone123'] and not x['asked'],x)
x=inst('PHONE_AP_PASSWORD=oldone123\n','update',[],wait='1'); ok('nobody answers: goes on, asks next time',x['rc']==0 and 'DONE' in x['out'] and not x['asked'],x)
x=inst('PHONE_AP_PASSWORD=short\n','update',['']); ok('an unusable one and Enter: replaced',len(x['pw'])==1 and len(x['pw'][0])==10,x)
x=inst('PHONE_AP=off\nPHONE_AP_PASSWORD=\n','install',[]); ok('hotspot switched off: not asked','Password:' not in x['out'],x)
d=tempfile.mkdtemp()
for t in 'nmcli systemctl systemd-run iw'.split():
    open(d+'/'+t,'w').write('#!/bin/sh\necho "%s $*" >> %s/calls\ncase "$*" in *DEVICE,TYPE*) echo wlan0:wifi;; *"NAME connection show"*) echo carhud-ap;; esac\n'%(t,d)); os.chmod(d+'/'+t,0o755)
os.makedirs(d+'/run'); open(d+'/run/hotspot','w').write('CarHUD\n'); open(d+'/c','w').write('PHONE_AP_SSID=CarHUD\nPHONE_AP_PASSWORD=oldone123\n')
env=dict(os.environ,PATH=d+':'+os.environ['PATH'],CARHUD_CONF=d+'/c',CARHUD_RUN=d+'/run',CARHUD_STATE=d+'/st',CARHUD_WIFI_LOG=d+'/log')
rc,out=term('node %s/bin/carhud wifi password'%R,['newone456'],dict(env,PATH=d+':'+R+'/system:'+env['PATH'])); calls=open(d+'/calls').read()
ok('carhud wifi password: saved, watcher and hotspot restarted',rc==0 and 'newone456' in open(d+'/c').read() and 'restart carhud-wifi-auto' in calls and '_renew' in calls and 'psk newone456' in calls and 'newone' not in open(d+'/log').read(),(rc,out,calls))
print(out)
