import json, os, subprocess, sys
name=sys.argv[1]
def cmd(*args):return subprocess.check_output(['xcrun','simctl',*args],text=True,stderr=subprocess.STDOUT).strip()
types=json.loads(cmd('list','devicetypes','-j'))['devicetypes']
matches=[x for x in types if x['name']==name]
if len(matches)!=1:raise SystemExit('Exact simulator device type unavailable: '+name)
runtime='com.apple.CoreSimulator.SimRuntime.iOS-18-5'
runtimes=json.loads(cmd('list','runtimes','-j'))['runtimes']
if not any(x.get('identifier')==runtime and x.get('isAvailable') for x in runtimes):raise SystemExit('Pinned iOS 18.5 runtime unavailable')
devices=json.loads(cmd('list','devices','available','-j'))['devices'].get(runtime,[])
existing=[d for d in devices if d.get('name')==name and d.get('deviceTypeIdentifier')==matches[0]['identifier'] and d.get('isAvailable')]
created=not existing
udid=existing[0]['udid'] if existing else cmd('create','MiraV8_'+name.replace(' ','_'),matches[0]['identifier'],runtime)
print('Exact type',name,'runtime',runtime,'UDID',udid,'created',created)
with open(os.environ['GITHUB_ENV'],'a') as f:f.write('MIRA_UDID='+udid+'\nMIRA_CREATED='+('1' if created else '0')+'\n')
