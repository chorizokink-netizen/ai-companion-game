from fractions import Fraction
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
import resume_v3 as r

class ResumeTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=Path(self.temp.name)
    def tearDown(self):
        self.temp.cleanup()
    def test_receipts_utf16_and_truncated_final_line(self):
        proof=dict(frames=2,sha256='abc',audioExact=True,leadMs=120,crop=1.0,
                   bboxShift=0.0,mask='tight',localDetail=0.0)
        log=self.root/'dump.log'
        log.write_text(f'mira-1 test {proof}\nmira-1 incomplete {{',encoding='utf-16')
        self.assertEqual(r.receipts(self.root,log),{('mira-1','test'):proof})
    def test_assembly_idempotent_and_refuses_mismatch(self):
        original=self.root/'old'/'src.mp4'
        original.parent.mkdir()
        original.write_bytes(b'old file untouched')
        dst=self.root/'join'/'src.mp4'
        r.link_verified(original,dst,r.sha(original))
        r.link_verified(original,dst,r.sha(original))
        with self.assertRaises(ValueError):
            r.link_verified(original,dst,'0'*64)
        self.assertEqual(original.read_bytes(),b'old file untouched')
        self.assertEqual(dst.read_bytes(),original.read_bytes())
    def test_proof_rejects_offset_or_digest_changes(self):
        f=self.root/'original.mp4'
        f.write_bytes(b'xyz')
        proof=dict(frames=2,bytes=3,sha256=r.sha(f),audioExact=True,leadMs=80,crop=1.0,
                   bboxShift=0.0,mask='tight',localDetail=0.0,profile='tight')
        self.assertFalse(r.reusable(f,f,{'sha256':'same'},{'lead':120},proof,None))
        self.assertFalse(r.reusable(f,f,{'sha256':'same'},{'lead':80},dict(proof,sha256='bad'),None))

    def test_completed_clip_requires_exact_audio_and_pts(self):
        old=self.root/'prior.mp4'
        src=self.root/'source.mp4'
        old.write_bytes(b'verified')
        src.write_bytes(b'source')
        proof=dict(frames=2,bytes=8,sha256=r.sha(old),audioExact=True,leadMs=120,crop=1.0,
                   bboxShift=0.0,mask='tight',localDetail=0.0,profile='tight')
        stamps=[0,1]
        video=SimpleNamespace(codec_context=SimpleNamespace(width=720,height=1280),average_rate=25)
        class Container:
            streams=SimpleNamespace(video=[video])
            def __enter__(self): return self
            def __exit__(self, *_): pass
            def decode(self,**_):
                return iter(SimpleNamespace(pts=i,time_base=Fraction(1,25)) for i in stamps)
        hd=SimpleNamespace(av=SimpleNamespace(open=lambda _:Container()),packets=lambda _:b'fixed')
        self.assertTrue(r.reusable(old,src,{'sha256':'same'},{'lead':120},proof,hd))
        stamps[1]=2
        self.assertFalse(r.reusable(old,src,{'sha256':'same'},{'lead':120},proof,hd))
        stamps[1]=1
        hd.packets=lambda path:path.name
        self.assertFalse(r.reusable(old,src,{'sha256':'same'},{'lead':120},proof,hd))

if __name__=='__main__':
    unittest.main()
