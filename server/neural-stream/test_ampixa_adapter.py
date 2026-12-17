import unittest

from ampixa_adapter import windows


class AudioWindows(unittest.TestCase):
    def test_exact_coverage(self):
        for size in (1, 12, 13, 14, 24, 25, 100, 875):
            seen = []
            for start, end, lo, hi in windows(size):
                self.assertLessEqual(end - start, 12)
                self.assertLessEqual(start - lo, 4)
                self.assertLessEqual(hi - end, 2)
                self.assertLessEqual(hi, size)
                seen.extend(range(start, end))
            self.assertEqual(seen, list(range(size)))

    def test_first_context_is_560ms(self):
        self.assertEqual(next(windows(25)), (0, 12, 0, 14))


if __name__ == "__main__":
    unittest.main()
