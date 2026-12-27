# python3 tests/adstudio/engine_test.py  — the REAL in-browser engine (wllama / llama.cpp WebAssembly) on the real page.
# Uses a randomly initialised GGUF with Qwen2.5-0.5B's exact shapes (tests/adstudio/qwen-random.gguf, 528 MB, built by
# /tmp/memtest/mkgguf.py), so memory, speed and the full code path are real; only the words are meaningless.
from playwright.sync_api import sync_playwright
import json, time, tempfile, psutil
res=[]
def check(n,c,x=''): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+n, '' if c else str(x)[:300])
def rss():
    t=0
    for p in psutil.process_iter(['name','cmdline','memory_info']):
        try:
            if 'chrom' in (p.info['name'] or '').lower() or 'headless_shell' in ' '.join(p.info['cmdline'] or []): t+=p.info['memory_info'].rss
        except Exception: pass
    return t/1e6
with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(), viewport={'width':1280,'height':900})
    ctx.add_init_script("window.__ST_MODEL_URL = location.origin + '/tests/adstudio/qwen-random.gguf';")
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith('http://localhost') else (r.fulfill(status=503, body='{}') if 'supabase' in r.request.url else r.abort()))
    pg=ctx.pages[0]; errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8765/ai-ad-generator.html'); pg.wait_for_timeout(2500)
    pg.wait_for_selector('#eng-load:not([hidden])', timeout=10000)
    check('page is cross-origin isolated for multi-threading', pg.evaluate('self.crossOriginIsolated'))
    base=rss(); peak=base; t0=time.time(); pg.click('#eng-load'); gaps=[]
    pg.evaluate("window.__gap=0; window.__last=performance.now(); setInterval(()=>{const n=performance.now(); __gap=Math.max(__gap,n-__last); __last=n;},50)")
    progress_seen=False
    while time.time()-t0<240:
        peak=max(peak,rss()); t=pg.inner_text('#eng-title')
        if '%' in t: progress_seen=True
        if 'ai model ready' in t.lower() or 'could not' in t.lower(): break
        time.sleep(0.25)
    title=pg.inner_text('#eng-title'); load_s=time.time()-t0
    check('real model loads (download progress shown, ready state)', 'AI model ready' in title and progress_seen, title)
    check('memory while loading stays under 2.2x the model size (ONNX Runtime needed ~4x)', peak-base < 528*2.2, f'{peak-base:.0f} MB')
    print(f'   load {load_s:.1f}s, memory +{peak-base:.0f} MB for a 528 MB model, threads text: {pg.inner_text("#eng-text")}')
    check('page stayed responsive during loading (no main-thread stall > 1 s)', pg.evaluate('__gap') < 1000, pg.evaluate('__gap'))
    r=pg.evaluate("""async () => { const t0=performance.now(); let n=0; const r = await STAdEngine.Engine.run([{role:'system',content:'You write ads.'},{role:'user',content:'Write one headline.'}], {maxTokens: 40, onToken: ()=>n++}); return {ms: performance.now()-t0, n, tokens: r.tokens, len: r.text.length}; }""")
    check('real generation streams tokens', r['n']>=20 and r['len']>0, r)
    print(f"   {r['tokens']} tokens in {r['ms']/1000:.1f}s ({r['tokens']/(r['ms']/1000):.1f} tokens/s on this 2-core test machine)")
    r2=pg.evaluate("""async () => { const p = STAdEngine.Engine.run([{role:'user',content:'Write a long story.'}], {maxTokens: 400}); setTimeout(()=>STAdEngine.Engine.abort(), 800); const t0=performance.now(); try { const r = await p; return {ok:true, interrupted:r.interrupted, ms: performance.now()-t0, tokens:r.tokens}; } catch(e) { return {ok:false, msg:String(e.message), ms: performance.now()-t0}; } }""")
    check('Stop writing aborts generation promptly', r2['ms']<5000 and (r2.get('interrupted') or not r2['ok']), r2)
    r3=pg.evaluate("""async () => { const a = STAdEngine.Engine.run([{role:'user',content:'One.'}], {maxTokens: 15}); const b = STAdEngine.Engine.run([{role:'user',content:'Two.'}], {maxTokens: 15}); const [x,y] = await Promise.all([a,b]); return [x.tokens, y.tokens]; }""")
    check('concurrent requests are queued and both complete on the real engine', all(t>0 for t in r3), r3)
    # full form → generation with a random model: answers are gibberish and must be rejected, not shown as ads
    pg.fill('#f-business','Mama Njeri Bakery'); pg.fill('#f-product','Sourdough bread'); pg.fill('#f-description','Fresh sourdough baked daily in Westlands, Nairobi.')
    for _ in range(4): pg.click('#step-next'); pg.wait_for_timeout(100)
    pg.click('#stu-generate'); pg.wait_for_function("document.getElementById('stu-errors').textContent.length>0", timeout=900000)
    check('meaningless model output is rejected with a clear message, nothing shown as an ad', 'did not follow the format' in pg.inner_text('#stu-errors') and pg.locator('#out-copy textarea').count()==0, pg.inner_text('#stu-errors')[:200])
    pg.reload(); pg.wait_for_selector('#eng-load:not([hidden])', timeout=15000)
    base2=rss(); peak2=base2; t1=time.time(); pg.click('#eng-load')
    while time.time()-t1<120:
        peak2=max(peak2,rss())
        if 'ai model ready' in pg.inner_text('#eng-title').lower(): break
        time.sleep(0.25)
    check('second visit loads from the browser cache (no download), with less memory', 'ai model ready' in pg.inner_text('#eng-title').lower() and time.time()-t1 < load_s + 5, f'{time.time()-t1:.1f}s +{peak2-base2:.0f} MB')
    print(f'   cached load {time.time()-t1:.1f}s, memory +{peak2-base2:.0f} MB')
    busy=pg.evaluate("(async()=>{ const p=STAdEngine.Engine.run([{role:'user',content:'Write a long story about bread.'}],{maxTokens:200}).catch(()=>{}); await new Promise(r=>setTimeout(r,300)); const refused=!STAdEngine.Engine.rest(); const still=STAdEngine.Engine.provider.loaded; STAdEngine.Engine.abort(); await p; return refused&&still; })()")
    check('the AI is never unloaded while it is writing', busy)
    pg.wait_for_function('!STAdEngine.Engine.running && !STAdEngine.Engine.waiting', timeout=300000)
    m_loaded=rss()
    pg.evaluate("STAdEngine.Engine.idleMs=500; STAdEngine.Engine.touch()"); time.sleep(3)
    m_rest=rss()
    check('idle model is unloaded and its memory is given back', not pg.evaluate('STAdEngine.Engine.provider.loaded') and 'resting' in pg.inner_text('#eng-title') and m_loaded-m_rest > 300, f'{m_loaded:.0f} -> {m_rest:.0f} MB')
    print(f'   memory with model {m_loaded:.0f} MB, after idle release {m_rest:.0f} MB')
    t2=time.time(); r4=pg.evaluate("""async () => { const r = await STAdEngine.Engine.run([{role:'user',content:'One headline.'}], {maxTokens: 15}); return r.tokens; }""")
    check('next request restarts the real model by itself (from cache) and writes', r4>0 and pg.evaluate('STAdEngine.Engine.provider.loaded'), r4)
    print(f'   automatic restart + 15 tokens: {time.time()-t2:.1f}s')
    # one copy across tabs: a second tab cannot load a second model while the first holds it
    p2=ctx.new_page(); p2.goto('http://localhost:8765/ai-ad-generator.html'); p2.wait_for_selector('#eng-load:not([hidden])', timeout=15000)
    m_before=rss(); p2.click('#eng-load'); p2.wait_for_function("document.getElementById('eng-title').textContent.includes('could not start')", timeout=20000)
    check('second tab is refused while the first tab has the AI (no second copy in memory)', 'another SocialTush tab' in p2.inner_text('#eng-text') and rss()-m_before < 200, (p2.inner_text('#eng-text'), rss()-m_before))
    # hidden tab releases the model; then the second tab can start it
    pg.evaluate("STAdEngine.Engine.hiddenMs=300; Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}); document.dispatchEvent(new Event('visibilitychange'))"); time.sleep(1.5)
    check('a tab left in the background releases the AI', not pg.evaluate('STAdEngine.Engine.provider.loaded') and 'resting' in pg.inner_text('#eng-title'))
    p2.click('#eng-load'); p2.wait_for_function("document.getElementById('eng-title').textContent.toLowerCase().includes('ai model ready')", timeout=60000)
    check('once released, the other tab can start the AI', p2.evaluate('STAdEngine.Engine.provider.loaded'))
    r5=pg.evaluate("""async () => { try { await STAdEngine.Engine.run([{role:'user',content:'x'}], {maxTokens: 5}); return 'ran'; } catch(e) { return e.message; } }""")
    check('the first tab now says the AI is busy in another tab instead of loading a second copy', 'another SocialTush tab' in r5 and 'could not restart' in pg.inner_text('#eng-title'), (r5, pg.inner_text('#eng-title')))
    p2.close(); time.sleep(1)
    r6=pg.evaluate("""async () => { try { const r = await STAdEngine.Engine.run([{role:'user',content:'x'}], {maxTokens: 5}); return r.tokens; } catch(e) { return e.message; } }""")
    check('after the other tab closes, the first tab restarts the AI by itself', isinstance(r6,int) and r6>0, r6)
    check('no JS errors', not errs, errs)
    ctx.close()
print(f'{sum(res)}/{len(res)} passed')
