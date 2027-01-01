"""Synthetic completed calls only; each detector represents one agent turn."""
import json
import unittest

from loop_detector import Detector, LIMIT


class DetectorTests(unittest.TestCase):
    def setUp(self):
        self.detector = Detector()

    def attempt(self, t, name='exec_command', args=None, result='AssertionError: expected 3',
                success=False, duration=1, **kw):
        key = str(t)
        if args is None:
            args = {'cmd': 'pytest tests/test_calc.py::test_sum'}
        self.detector.begin(key, t, name, args)
        self.detector.end(key, t + duration, result, success=success, **kw)

    def test_edit_check(self):
        for i in range(6):
            t = i * 166
            patch = f'*** Begin Patch\n*** Update File: src/calc.py\n@@\n+secret{i}\n*** End Patch'
            self.attempt(t, 'apply_patch', patch, 'done', True)
            self.attempt(t + 2, duration=8)
            warning = self.detector.warning(t + 10)
            if i < 2:
                self.assertIsNone(warning)
            else:
                self.assertEqual(warning, dict(level='yellow' if i < 4 else 'red',
                    kind='edit_check', attempts=i + 1, sameErrorCount=i + 1,
                    durationSeconds=t + 10, startedAt=0, lastAt=t + 10))
        self.assertNotRegex(str(vars(self.detector)), 'secret|AssertionError|calc|pytest')
        self.attempt(850, success=True)
        self.assertIsNone(self.detector.warning(852))
        self.attempt(855, 'edit', {'filePath': 'src/calc.py'}, 'done', True)
        self.attempt(857)
        self.assertIsNone(self.detector.warning(858))

    def test_pause_resume_and_expiry(self):
        for t in (0, 180, 360, 540, 720):
            self.attempt(t)
        self.assertEqual(self.detector.warning(721)['level'], 'red')
        self.detector.pause(780)
        self.assertIsNone(self.detector.warning(1080))
        self.attempt(1140)
        self.assertEqual(self.detector.warning(1141)['attempts'], 4)
        self.assertEqual(self.detector.warning(1141)['level'], 'yellow')
        self.assertIsNone(self.detector.warning(2041))

    def test_uncertain_errors_and_changed_failure(self):
        for i in range(6):
            self.attempt(i, result='exit status 1')
        self.assertEqual(self.detector.warning(6)['level'], 'yellow')
        for i in range(6, 10):
            self.attempt(i)
        self.attempt(10, truncated=True)
        self.attempt(11)
        self.assertEqual(self.detector.warning(12)['sameErrorCount'], 1)
        self.attempt(12, result='AssertionError: expected 2')
        self.assertIsNone(self.detector.warning(13))

    def test_reads_search_and_tools(self):
        for name, args, kind in [('read', {'filePath': 'src/a', 'offset': 20}, 'read'),
                                 ('bash', {'command': 'sed -n 2,4p file'}, 'read'),
                                 ('grep', {'pattern': 'word', 'path': 'src'}, 'search'),
                                 ('exec_command', {'cmd': 'rg word src'}, 'search'),
                                 ('mcp__test__list', {'a': [1, 2], 'b': True}, 'tool')]:
            with self.subTest(name=name):
                self.setUp()
                for i in range(3):
                    self.attempt(i, name, args, 'same', True)
                self.assertEqual(self.detector.warning(3)['kind'], kind)
                self.attempt(3, name, args, 'changed', True)
                self.assertIsNone(self.detector.warning(4))

    def test_disjoint_targets_and_new_action(self):
        for t in (0, 2, 4):
            self.attempt(t, 'read', {'filePath': 'a', 'limit': 1}, None, True)
        self.assertEqual(self.detector.warning(5)['kind'], 'read')
        self.attempt(6, 'read', {'filePath': 'a', 'limit': 2}, None, True)
        self.assertIsNone(self.detector.warning(7))
        self.attempt(8, 'read', {'filePath': 'a', 'limit': 1}, None, True)
        self.assertEqual(self.detector.warning(9)['attempts'], 4)
        self.attempt(10, 'edit', {'filePath': 'a'}, 'done', True)
        self.attempt(12, 'read', {'filePath': 'a', 'limit': 1}, None, True)
        self.assertIsNone(self.detector.warning(13))

    def test_tool_error_and_recovery(self):
        for t in range(5):
            self.attempt(t, 'tool', {'b': True, 'a': [1, 2]}, None, False, error={'message': 'bad input'})
        self.assertEqual(self.detector.warning(5)['level'], 'red')
        self.attempt(5, 'tool', {'a': [1, 2], 'b': True}, None, True)
        self.assertIsNone(self.detector.warning(6))

    def test_waits_invalid_and_opaque_errors(self):
        for t in range(6):
            self.attempt(t, 'tool', {'k': 1}, None, False, error=True)
        self.assertEqual(self.detector.warning(6)['level'], 'yellow')
        for action, args in [('wait_agent', {}), ('write_stdin', {}), ('bash', {'command': 'gh run view 1'}),
                             ('read', '{'), ('bash', {'command': 'echo "'}), ('tool', None),
                             ('search', {'path': 'x'}), ('tool', {'nan': float('nan')})]:
            self.setUp()
            for t in range(6):
                self.detector.begin(str(t), t, action, args)
                self.detector.end(str(t), t + 1)
            self.assertIsNone(self.detector.warning(6))

    def test_unordered_duplicate_parallel_and_pending(self):
        for t in (10, 5, 5, 10, 6, 6):
            self.attempt(t, duration=4)
        self.assertIsNone(self.detector.warning(14))
        self.attempt(0)
        self.assertEqual(self.detector.warning(14)['attempts'], 3)
        self.detector.begin('started', 15, 'exec_command', {'cmd': 'pytest tests/test_calc.py::test_sum'})
        self.detector.end('started', 16, 'Process running with session ID 23')
        self.assertIsNone(self.detector.warning(16))
        self.detector.end('started', 17, 'AssertionError: expected 3', success=False)
        self.assertEqual(self.detector.warning(17)['attempts'], 4)

    def test_envelopes(self):
        for i in range(5):
            diagnostic = 'FAILED x.py::test_a - AssertionError: 2 != 1'
            result = (f'Chunk ID: {i}\nWall time: {i} seconds\nProcess exited with code 1\nOutput:\n{diagnostic}'
                      if i % 2 else json.dumps({'metadata': {'exit_code': 1}, 'output': diagnostic}))
            self.attempt(i, result=result, success=None)
        self.assertEqual(self.detector.warning(5)['level'], 'red')
        self.attempt(5, result=result, success=True)
        self.assertIsNone(self.detector.warning(6))

    def test_bounded(self):
        for i in range(LIMIT + 10):
            self.attempt(i)
        self.assertEqual(self.detector.warning(LIMIT + 10)['attempts'], LIMIT)

    def test_interleaved_change_invalidates_edit_checks(self):
        for i in range(5):
            self.attempt(2*i, 'edit', {'filePath': 'a'}, 'ok', True)
            self.attempt(2*i + 1)
        self.assertEqual(self.detector.warning(10)['level'], 'red')
        self.attempt(10, result='TypeError: new failure')
        self.attempt(11, 'edit', {'filePath': 'a'}, 'ok', True)
        self.attempt(12)
        self.assertIsNone(self.detector.warning(13))

    def test_elapsed_time_ignored_but_exit_only_unknown(self):
        for i in range(5):
            self.attempt(i, result=f'FAILED tests/a.py::sum - AssertionError: x\n1 failed in {i}.1s')
        self.assertEqual(self.detector.warning(5)['level'], 'red')
        for i in range(5, 11):
            self.attempt(i, result=None, error='Process exited with code 1')
        self.assertEqual(self.detector.warning(11)['level'], 'yellow')

    def test_generic_status_never_confirms_error(self):
        for message in ('Command failed with exit code 1', 'Process exited with code 1.',
                        'Command failed', 'Error: exit code 1', 'Error: Command failed',
                        'RuntimeError: subprocess exited with code 1',
                        'RuntimeError: command exited with return code 1',
                        "subprocess.CalledProcessError: Command 'pytest' returned non-zero exit status 1.",
                        'RuntimeError: pytest (returncode=1)',
                        'ExecutionError: pytest returned 1',
                        'RuntimeError: runner exit_code=1',
                        'ExecutionError: pytest FAILED (rc=1)',
                        'ProcessError: pytest status: 1',
                        'ProcessError: exited with code 1.', 'FAILED a::b - Error: exit status 1'):
            for result, error in [(None, message), (None, {'message': message}), (message, None)]:
                with self.subTest(message=message, error=error):
                    self.detector = Detector()
                    for i in range(5):
                        self.attempt(i, result=result, error=error)
                    warning = self.detector.warning(5)
                    self.assertEqual((warning['level'], warning['sameErrorCount']), ('yellow', 0))

    def test_native_completion_has_priority_in_either_arrival_order(self):
        for first in (True, False):
            for success in (True, False):
                self.detector = Detector()
                for i in range(5):
                    call = str(i)
                    self.detector.begin(call, 3*i, 'exec_command', {'cmd': 'pytest'})
                    for native in (first, not first):
                        if native:
                            self.detector.end(call, 3*i+2, 'AssertionError: expected 3',
                                              success=success, authoritative=True)
                        else:
                            self.detector.end(call, 3*i+1, 'opaque reply')
                warning = self.detector.warning(16)
                if success:
                    self.assertIsNone(warning)
                else:
                    self.assertEqual((warning['level'], warning['attempts'], warning['lastAt']),
                                     ('red', 5, 14))

    def test_status_wrapper_does_not_hide_separate_diagnostic(self):
        wrapper = "subprocess.CalledProcessError: Command 'pytest' returned non-zero exit status 1."
        diagnostic = 'AssertionError: expected 3'
        for result, error in [(wrapper + '\n' + diagnostic, None),
                              (None, {'message': diagnostic + '\n' + wrapper}),
                              (diagnostic, {'message': wrapper})]:
            with self.subTest(result=result, error=error):
                self.detector = Detector()
                for i in range(5):
                    self.attempt(i, result=result, error=error)
                self.assertEqual(self.detector.warning(5)['level'], 'red')
