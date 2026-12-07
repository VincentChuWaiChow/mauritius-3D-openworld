// fetch() for flaky public servers such as Overpass mirrors: network errors, 429 and 5xx
// are retried, after the server's Retry-After when it sends one, else with exponential
// backoff. Other statuses, and the last attempt's response, are returned as they are.
export async function fetchWithRetry(url,options={},{tries=4,delay=2000,maxWait=60_000,log=()=>{},sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
  for(let attempt=1;;attempt++){
    let res,error;
    try{res=await fetch(url,options);}catch(e){error=e;}
    if(!(error||res.status===429||res.status>=500)||attempt>=tries){if(error)throw error;return res;}
    const wait=Math.min(maxWait,retryAfter(res?.headers.get('retry-after'))??delay*2**(attempt-1));
    log(`${error?error.cause?.code||error.message:'HTTP '+res.status}; retry ${attempt} of ${tries-1} in ${wait/1000} s`);
    await res?.body?.cancel();
    await sleep(wait);
  }
}

/** Retry-After in ms: seconds or an HTTP date; null when absent or unreadable. */
export function retryAfter(value,now=Date.now()){
  if(!value)return null;
  if(/^\d+$/.test(value.trim()))return Number(value)*1000;
  const at=Date.parse(value);
  return Number.isNaN(at)?null:Math.max(0,at-now);
}
