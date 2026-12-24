#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <libproc.h>
#include <sys/resource.h>
int main(void) {
 int bytes=proc_listpids(PROC_ALL_PIDS,0,NULL,0); if(bytes<=0)return 1;
 int cap=bytes+8192; pid_t *pids=calloc(1,cap); if(!pids)return 1;
 int n=proc_listpids(PROC_ALL_PIDS,0,pids,cap)/sizeof(pid_t);
 for(int i=0;i<n;i++){
  pid_t pid=pids[i];if(pid<=0)continue;
  char path[PROC_PIDPATHINFO_MAXSIZE]={0};
  if(proc_pidpath(pid,path,sizeof(path))<=0)continue;
  int app=strstr(path,"/MiraDiag.app/MiraDiag")!=NULL;
  int sim=(strstr(path,"CoreSimulator")||strstr(path,"simruntime"));
  int wk=(strstr(path,"WebKit.WebContent")||strstr(path,"WebKit.Networking")||strstr(path,"WebKit.GPU"));
  if(!app&&!(sim&&wk))continue;
  struct rusage_info_v4 ri={0};
  if(proc_pid_rusage(pid,RUSAGE_INFO_V4,(rusage_info_t*)&ri)!=0)continue;
  printf("%d\t%llu\t%llu\t%s\n",pid,(unsigned long long)ri.ri_phys_footprint,(unsigned long long)ri.ri_resident_size,path);
 }
 free(pids);return 0;
}
