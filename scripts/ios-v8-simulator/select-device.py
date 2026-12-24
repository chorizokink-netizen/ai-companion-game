import json, os, subprocess, sys
name=sys.argv[1]
def cmd(*args):return subprocess.check_output(['xcrun','simctl',*args],text=True,stderr=subprocess.STDOUT).strip()
types=json.loads(cmd('list','devicetypes','-j'))['devicetypes']
matches=[x for x in types if x['name']==name]
if len(matches)!=1:raise SystemExit('Exact simulator device type unavailable: '+name)
runtimes=json.loads(cmd('list','runtimes','-j'))['runtimes']
ios=sorted([x for x in runtimes if x.get('isAvailable') and x.get('identifier','').startswith('com.apple.CoreSimulator.SimRuntime.iOS-')],key=lambda x:tuple(int(y) for y in x['version'].split('.')),reverse=True)
for r in ios:
 try:udid=cmd('create','MiraV8_'+name.replace(' ','_'),matches[0]['identifier'],r['identifier'])
 except subprocess.CalledProcessError as e:print(r['identifier'],e.output);continue
 print('Selected exact type',name,'runtime',r['identifier'],'UDID',udid)
 with open(os.environ['GITHUB_ENV'],'a') as f:f.write('MIRA_UDID='+udid+'\n')
 break
else:raise SystemExit('No installed compatible runtime for exact device type')
