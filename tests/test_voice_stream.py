import asyncio
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import voice_stream as v

class Socket:
    def __init__(self, events):
        self.events=iter(events)
        self.sent=[]
        self.closed=False
    async def __aenter__(self): return self
    async def __aexit__(self,*args): self.closed=True
    async def send(self,s): self.sent.append(json.loads(s))
    async def recv(self): return json.dumps(next(self.events))

class StreamTests(unittest.IsolatedAsyncioTestCase):
    def test_swedish_voice_profile(self):
        session = v.speech_events('God morgon, Anton.')[0]['session']
        self.assertEqual(session['audio']['output']['voice'], 'marin')
        self.assertIn('native standard Swedish', session['instructions'])
        self.assertIn('spontaneous reply', session['instructions'])
        self.assertIn('ordinary conversation', session['instructions'])
        self.assertIn('Your exact line of dialogue', v.speech_events('Hej!')[1]['item']['content'][0]['text'])
        self.assertIn('feminine', session['instructions'])
        self.assertNotIn('British assistant', session['instructions'])
        self.assertEqual(session['audio']['output']['format']['rate'], 24000)

    async def test_incremental(self):
        sock=Socket([{"type":"response.output_audio.delta","delta":"AAAA"},
                     {"type":"response.output_audio.delta","delta":"AQAB"},
                     {"type":"response.done","response":{"status":"completed"}}])
        with patch.object(v,'connect',return_value=sock):
            gen=v.stream_audio('Test','fake')
            self.assertEqual(json.loads(await anext(gen)),{"audio":"AAAA"})
            self.assertFalse(sock.closed)
            self.assertEqual(sock.sent[0]['session']['audio']['output']['voice'],'marin')
            self.assertEqual(json.loads(await anext(gen)),{"audio":"AQAB"})
            self.assertEqual(json.loads(await anext(gen)),{"done":True})
            with self.assertRaises(StopAsyncIteration): await anext(gen)
            self.assertTrue(sock.closed)
    async def test_error(self):
        sock=Socket([{"type":"response.done","response":{"status":"failed"}}])
        with patch.object(v,'connect',return_value=sock):
            result=[json.loads(line) async for line in v.stream_audio('Test','fake')]
            self.assertEqual(len(result),1)
            self.assertIn('error',result[0])
            self.assertTrue(sock.closed)
    async def test_close(self):
        sock=Socket([{"type":"response.output_audio.delta","delta":"AAAA"}])
        with patch.object(v,'connect',return_value=sock):
            gen=v.stream_audio('Test','fake')
            await anext(gen)
            await gen.aclose()
            self.assertTrue(sock.closed)
if __name__=='__main__': unittest.main()


