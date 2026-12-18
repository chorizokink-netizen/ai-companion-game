import unittest
from score import score_clip, geom_margin, phone_group

class Geometry(unittest.TestCase):
    def test_shapes(self):
        ref=(.06,.50,.030)
        self.assertGreater(geom_margin("м",(.01,.50,.005),ref),0)
        self.assertLess(geom_margin("м",(.16,.50,.08),ref),0)
        self.assertGreater(geom_margin("о",(.12,.43,.052),ref),0)
        self.assertLess(geom_margin("о",(.01,.42,.004),ref),0)
        self.assertLess(geom_margin("у",(.12,.55,.066),ref),0)
        self.assertGreater(geom_margin("а",(.27,.50,.135),ref),0)
        self.assertLess(geom_margin("а",(.12,.50,.06),ref),0)

    def test_controls(self):
        r={"id":"control","voiced":True,"audioStartMs":0,"videoStartMs":0,"maxVideoGridErrorMs":0,
           "speechStartMs":160,"speechEndMs":440,
           "mouthSeries":[(.10,.50,.050)]*16}
        r["mouthSeries"][6]=(.01,.50,.005)
        r["mouthSeries"][8]=(.15,.43,.065)
        h=[{"phone":"m","startMs":218,"endMs":272},{"phone":"ɔ","startMs":292,"endMs":346}]
        self.assertEqual(score_clip(r,h)["matches"],2)
        self.assertEqual(score_clip(r,h,control_ms=160)["matches"],0)
        self.assertEqual(score_clip(r,h)["status"],"pass")
        r["mouthSeries"][6]=None
        self.assertEqual(score_clip(r,h)["status"],"retry")

    def test_provenance(self):
        self.assertEqual([phone_group(x) for x in ("mʲ","pʲː","b","ɔ","ʊ","ɑ","ɐ")],list("мпбоуаа"))
        self.assertIsNone(phone_group("fʲ"))
        self.assertEqual(score_clip({"voiced":False})["status"],"silent")
        self.assertEqual(score_clip({"voiced":True})["status"],"no-alignment")

if __name__=="__main__":
    unittest.main()
