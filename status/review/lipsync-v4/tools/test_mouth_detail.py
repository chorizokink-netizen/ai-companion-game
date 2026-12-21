import unittest
import numpy as np

from mouth_detail import OUTER, INNER, enhance_luma


def ellipse(rx, ry):
    theta=np.arange(20)*np.pi/10+np.pi
    return np.stack((64+rx*np.cos(theta),54+ry*np.sin(theta)),axis=-1)


def fixture(opening=6):
    pts=np.full((478,2),np.nan,dtype=np.float32)
    pts[:]=(64,54)
    pts[list(OUTER)]=ellipse(29,13)
    pts[list(INNER)]=ellipse(24,opening)
    yy,xx=np.meshgrid(np.arange(104),np.arange(160),indexing="ij")
    luma=np.full((104,160),116,dtype=np.float32)
    lip=((xx-64)/29)**2+((yy-54)/13)**2<1
    inner=((xx-64)/24)**2+((yy-54)/max(opening,1))**2<1
    luma[lip] = (114+7*np.sin((xx+yy)/2.3))[lip]
    luma[inner] = (155+14*np.sin(xx/2.5))[inner]
    U,V=[np.full((52,80),q,dtype=np.uint8) for q in (126,133)]
    return np.rint(luma).astype(np.uint8),U,V,pts


class MouthDetail(unittest.TestCase):
    def test_closed_missing_and_control_no_op(self):
        for aperture in (0,.25,.5):
            self.assertIsNone(enhance_luma(*fixture(aperture)))
        y,u,v,_=fixture()
        self.assertIsNone(enhance_luma(y,u,v,None))
        self.assertIsNone(enhance_luma(*fixture(),strength=0))

    def test_refines_existing_detail_without_skin_or_color_change(self):
        y,u,v,p=fixture()
        orig=y.copy(),u.copy(),v.copy()
        ys,xs,a,proof=enhance_luma(y,u,v,p)
        for initial,current in zip(orig,(y,u,v)):
            np.testing.assert_array_equal(initial,current)
        enhanced=y.copy();enhanced[ys,xs]=a
        yy,xx=np.meshgrid(np.arange(104),np.arange(160),indexing="ij")
        skin=((xx-64)/31)**2 + ((yy-54)/15)**2 > 1
        self.assertTrue(np.all(enhanced[skin]==y[skin]))
        self.assertGreater(proof["changedPixels"],0)
        self.assertGreater(proof["byZone"]["enamel"][2],proof["byZone"]["enamel"][1])
        self.assertLessEqual(proof["maxDelta"],6)

    def test_flat_input_does_not_make_synthetic_highlights_or_shadows(self):
        y,u,v,p=fixture()
        for level in (16,45,95,160,235):
            y.fill(level)
            _,_,out,r=enhance_luma(y,u,v,p)
            self.assertTrue(np.all(out==level))
            self.assertEqual(r["changedPixels"],0)

    def test_hard_boundary_no_new_excursion(self):
        y,u,v,p=fixture()
        y[:,:64]=30;y[:,64:]=222
        _,_,a,r=enhance_luma(y,u,v,p)
        self.assertGreaterEqual(a.min(),28)
        self.assertLessEqual(a.max(),224)
        self.assertLessEqual(r["maxDelta"],6)


if __name__=="__main__":
    unittest.main()
