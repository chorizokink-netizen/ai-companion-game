import json, os, subprocess, sys
name=sys.argv[1]
def cmd(*args):return subprocess.check_output(['xcrun','simctl',*args],text=True,stderr=subprocess.STDOUT).strip()
types=json.loads(cmd('list','devicetypes','-j'))['devicetypes']
matches=[x for x in types if x['name']==name]
if len(matches)!=1:raise SystemExit('Exact simulator device type unavailable: '+name)
runtimes=json.loads(cmd('list','runtimes','-j'))['runtimes']
expected=os.environ.get('MIRA_IOS_RUNTIME','26.4,26.4.1').split(',')
matched=[x for x in runtimes if x.get('isAvailable') and x.get('identifier','').startswith('com.apple.CoreSimulator.SimRuntime.iOS-') and x.get('version') in expected]
if not matched:raise SystemExit('Pinned iOS runtime unavailable: '+','.join(expected)+'')
runtime=sorted(matched,key=lambda x:x['version'],reverse=True)[0]['identifier']
devices=json.loads(cmd('list','devices','available','-j'))['devices'].get(runtime,[])
existing=[d for d in devices if d.get('name')==name and d.get('deviceTypeIdentifier')==matches[0]['identifier'] and d.get('isAvailable')]
created=not existing
udid=existing[0]['udid'] if existing else cmd('create','MiraV8_'+name.replace(' ','_'),matches[0]['identifier'],runtime)
print('Exact type',name,'runtime',runtime,'UDID',udid,'created',created)
with open(os.environ['GITHUB_ENV'],'a') as f:f.write('MIRA_UDID='+udid+'\nMIRA_CREATED='+('1' if created else '0')+'\n')
