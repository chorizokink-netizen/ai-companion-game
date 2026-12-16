"""Shared Blender-time stroke/response contact windows in seconds."""
DURATION=3.6
FIRST=(.96,1.56)
SECOND=(1.83,2.44)

def ease(x):
    x=min(1.,max(0.,x))
    return x*x*x*(x*(x*6.-15.)+10.)

def bump(t,on,up,hold,off):
    return ease((t-on)/(up-on))*(1.-ease((t-hold)/(off-hold)))

def reaction(t):
    return max(bump(t,.91,1.13,1.45,1.70),bump(t,1.77,2.05,2.34,2.59))
