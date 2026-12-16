"""Bake the neutral male lip pigment into the existing MakeHuman UV atlas.

The chart is rotated: U runs from upper to lower lip, V from one corner to
the other. The painted border follows the anatomical loops and stays attached
to their UVs through presets, expressions and speech. All pigment is authored
in Blender; RGB skin detail is not painted over.
"""
import bpy
import numpy as np
from pathlib import Path
import sys

out = Path(sys.argv[sys.argv.index('--') + 1])
N = 1024
y, x = np.indices((N, N), dtype=np.float32)
u, v = (x + .5) / N, 1. - (y + .5) / N

def smooth(a, b, q):
    t = np.clip((q-a)/(b-a), 0., 1.)
    return t*t*(3.-2.*t)

# Male body outer oral landmarks. The separate mouth interior chart is not
# part of the border. The same curves cover both sides of the fused seam.
t = np.abs(v - .51683)
seam = np.interp(t, [0.,.004,.008,.012,.016,.0186],
                   [.9090,.9093,.9092,.9097,.9097,.9094])
upper = np.interp(t, [0.,.0038,.006,.010,.014,.017,.019],
                    [.8998,.8973,.8987,.9008,.9034,.9059,.9069])
lower = np.interp(t, [0.,.004,.007,.010,.014,.017,.019],
                    [.9224,.9227,.9221,.9217,.9186,.9149,.9128])
coverage = smooth(upper-.00015,upper+.00185,u)
coverage *= 1.-smooth(lower-.00170,lower+.0003,u)
coverage *= 1.-smooth(.0141,.0186,t)
# Upper vermilion is a little deeper; the lower lip is softly crosslit.
# Use inverse alpha so the unmodified skin remains fully opaque in transport.
upperLip = 1.-smooth(seam-.00065,seam+.00075,u)
seamAccent = np.exp(-((u-seam)/.00138)**2)
pigment = coverage*(.66+.22*upperLip+.07*seamAccent)
rgba = np.ones((N,N,4), dtype=np.float32)
rgba[:,:,3] = 1.-np.clip(pigment,0,.9)
image = bpy.data.images.new('V19 · Male vermilion · Blender UV bake', N, N, alpha=True)
image.pixels.foreach_set(rgba.ravel())
image.filepath_raw = str(out)
image.file_format = 'PNG'
image.save()
print('Lip mask:', int(np.count_nonzero(pigment)), 'pixels, peak', float(pigment.max()))
