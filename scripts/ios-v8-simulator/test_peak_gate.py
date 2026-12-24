import unittest
from peak_gate import full_call_peak

def sample(t,mem=100,valid=True):
    return {'t':t,'physical':mem,'processes':[{'path':'/MiraDiag.app/MiraDiag'},{'path':'WebKit.WebContent'}] if valid else []}

class TestFullCallPeak(unittest.TestCase):
    def test_startup_spike_must_be_counted(self):
        pre=[sample(t,100_000_000) for t in (0,500,1000,1500)]
        window=[sample(t,m) for t,m in ((2000,145_000_000),(2500,102_000_000),(3000,101_000_000))]
        result=full_call_peak(pre,window,2000,3000)
        self.assertTrue(result['valid'])
        self.assertEqual(result['peakDeltaBytes'],45_000_000)
        self.assertGreater(result['peakDeltaBytes'],30_000_000)
    def test_missing_preanswer_fails(self):
        self.assertFalse(full_call_peak([], [sample(2000)],2000,2000)['valid'])
    def test_gap_fails(self):
        pre=[sample(t) for t in (0,500,1000,1500)]
        self.assertFalse(full_call_peak(pre,[sample(2000),sample(6000)],2000,6000)['valid'])
    def test_process_loss_fails(self):
        pre=[sample(t) for t in (0,500,1000,1500)]
        self.assertFalse(full_call_peak(pre,[sample(2000),sample(2500,valid=False)],2000,2500)['valid'])

if __name__=='__main__':unittest.main()
