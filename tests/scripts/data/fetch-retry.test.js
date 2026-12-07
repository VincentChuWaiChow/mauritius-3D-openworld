import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fetchWithRetry,retryAfter} from '../../../scripts/data/fetch-retry.mjs';

// A local server that answers each request with the next scripted reply; 'drop' closes the socket.
async function serve(replies){
  const seen=[];
  const server=createServer((req,res)=>{
    const reply=replies[Math.min(seen.length,replies.length-1)];seen.push(req.method);
    if(reply==='drop')return req.socket.destroy();
    res.writeHead(reply.status,reply.headers||{});res.end(reply.body??'');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  return {url:`http://127.0.0.1:${server.address().port}/`,seen,close:()=>new Promise(r=>server.close(r))};
}
const quiet=waits=>({sleep:async ms=>{waits.push(ms);},log:()=>{}});

test('fetchWithRetry retries 504s and dropped connections, then returns the success',async()=>{
  const s=await serve([{status:504},'drop',{status:200,body:'{"ok":true}'}]),waits=[];
  try{
    const res=await fetchWithRetry(s.url,{method:'POST'},{...quiet(waits),delay:100});
    assert.deepEqual(await res.json(),{ok:true});
    assert.equal(s.seen.length,3);assert.deepEqual(waits,[100,200]);
  }finally{await s.close();}
});
test('fetchWithRetry follows Retry-After and caps the wait',async()=>{
  const s=await serve([{status:429,headers:{'retry-after':'3'}},{status:503,headers:{'retry-after':'600'}},{status:200}]),waits=[];
  try{
    assert.equal((await fetchWithRetry(s.url,{},{...quiet(waits),maxWait:60_000})).status,200);
    assert.deepEqual(waits,[3000,60_000]);
  }finally{await s.close();}
});
test('fetchWithRetry does not retry client errors and gives up after its tries',async()=>{
  const bad=await serve([{status:400}]),down=await serve([{status:502}]),waits=[];
  try{
    assert.equal((await fetchWithRetry(bad.url,{},quiet(waits))).status,400);assert.equal(bad.seen.length,1);
    assert.equal((await fetchWithRetry(down.url,{},{...quiet(waits),tries:3})).status,502);assert.equal(down.seen.length,3);
  }finally{await bad.close();await down.close();}
});
test('fetchWithRetry rethrows the network error once its tries run out',async()=>{
  const s=await serve(['drop']),waits=[];
  try{
    await assert.rejects(fetchWithRetry(s.url,{},{...quiet(waits),tries:2}),TypeError);
    assert.equal(s.seen.length,2);assert.equal(waits.length,1);
  }finally{await s.close();}
});
test('Retry-After is read as seconds or an HTTP date',()=>{
  const now=Date.parse('2026-12-06T06:00:00Z');
  assert.equal(retryAfter('120',now),120_000);
  assert.equal(retryAfter('Sun, 06 Dec 2026 06:00:30 GMT',now),30_000);
  assert.equal(retryAfter('Sun, 06 Dec 2026 05:00:00 GMT',now),0);
  assert.equal(retryAfter(null,now),null);assert.equal(retryAfter('soon',now),null);
});
