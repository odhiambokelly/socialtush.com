"""Build a compact backlink index from Common Crawl's domain-level web graph.
Stages (each saves its result, so they can be rerun separately):
  names  : vertices + ranks -> names.npy-like files and rank arrays (by id)
  edges  : edges -> per-target-range bucket files (target id, source harmonic rank)
  index  : buckets -> links/graph-NN.bin blocks + graph.idx
Block = 128 consecutive ids (ids follow the alphabetical order of reversed names):
  raw deflate of: u32 name_bytes | names joined by \n | u32[128] hc rank | u32[128] pagerank rank |
  u32[128] hosts | u32[128] inbound domains | u32[128] outbound domains | u8[128] stored referrers | u32[...] referrer ids (best rank first)
"""
import sys, os, time, zlib, gzip
import numpy as np, polars as pl, pyarrow as pa, pyarrow.csv as pc
SRC, OUT, stage = sys.argv[1], sys.argv[2], sys.argv[3]
LIMIT = int(sys.argv[4]) if len(sys.argv) > 4 else 0      # edge batches, for a trial run
os.makedirs(OUT, exist_ok=True)
B, CAP, NB = 128, 100, 64
t0 = time.time()
def log(*a): print(f'[{time.time()-t0:6.0f}s]', *a, flush=True)
def reader(f, names, types, skip=0, include=None):
    return pc.open_csv(pa.input_stream(os.path.join(SRC, f), compression='gzip', buffer_size=1 << 22),
        read_options=pc.ReadOptions(column_names=names, block_size=1 << 26, skip_rows=skip),
        parse_options=pc.ParseOptions(delimiter='\t', quote_char=False),
        convert_options=pc.ConvertOptions(column_types=types, include_columns=include, strings_can_be_null=False))
p = lambda n: os.path.join(OUT, n)

if stage == 'names':
    hv, hosts, off, last, n = [], [], 0, '', 0
    with open(p('names.txt'), 'wb') as f:
        for b in reader('vertices.txt.gz', ['id', 'name', 'hosts'], {'id': pa.uint32(), 'name': pa.string(), 'hosts': pa.uint32()}):
            s = pl.from_arrow(b.column(1)); ids = b.column(0).to_numpy()
            assert ids[0] == n and ids[-1] == n + len(ids) - 1, 'ids not consecutive'
            n += len(ids)
            hv.append(s.hash(7).to_numpy()); hosts.append(b.column(2).to_numpy())
            f.write(('\n'.join(s.to_list()) + '\n').encode())
    hv = np.concatenate(hv); np.save(p('hosts.npy'), np.concatenate(hosts)); log('vertices', n)
    hr, pr = [], []
    for b in reader('ranks.txt.gz', ['hc', 'hv', 'pr', 'pv', 'name', 'h'], {'hc': pa.uint32(), 'pr': pa.uint32(), 'name': pa.string()}, skip=1, include=['hc', 'pr', 'name']):
        h = b.column(0).to_numpy()
        assert h[0] == (sum(map(len, pr)) + 1) if len(pr) < 3 else True
        hr.append(pl.from_arrow(b.column(2)).hash(7).to_numpy()); pr.append(b.column(1).to_numpy())
    hr = np.concatenate(hr); pr = np.concatenate(pr); log('ranks', len(hr))
    ov = np.argsort(hv); hs = hv[ov]; assert (hs[1:] != hs[:-1]).all(), 'hash clash'; del hv
    pos = np.empty(len(hr), np.uint32); ok = np.empty(len(hr), bool)
    for a in range(0, len(hr), 1 << 23):
        q = np.searchsorted(hs, hr[a:a + (1 << 23)]); q[q == n] = 0
        ok[a:a + (1 << 23)] = hs[q] == hr[a:a + (1 << 23)]; pos[a:a + (1 << 23)] = ov[q]
    log('matched', ok.sum(), 'of', len(hr)); assert ok.mean() > .999
    hc_by_id = np.zeros(n, np.uint32); pr_by_id = np.zeros(n, np.uint32)
    hc_by_id[pos[ok]] = np.flatnonzero(ok) + 1; pr_by_id[pos[ok]] = pr[ok]
    id_by_hc = np.zeros(len(hr) + 1, np.uint32); id_by_hc[1:] = pos
    np.save(p('hc.npy'), hc_by_id); np.save(p('pr.npy'), pr_by_id); np.save(p('id_by_hc.npy'), id_by_hc); log('done')

if stage == 'edges':
    hc = np.load(p('hc.npy')); n = len(hc); width = n // NB + 1
    fs = [open(p(f'bucket-{i:02d}.bin'), 'wb') for i in range(NB)]
    outdeg = np.zeros(n, np.uint32); total = 0
    for k, b in enumerate(reader('edges.txt.gz', ['f', 't'], {'f': pa.uint32(), 't': pa.uint32()})):
        if LIMIT and k >= LIMIT: break
        f = b.column(0).to_numpy(); t = b.column(1).to_numpy(); total += len(f)
        lo = int(f[0]); c = np.bincount(f - lo); outdeg[lo:lo + len(c)] += c.astype(np.uint32)
        r = hc[f]; r = np.where(r == 0, n + 1, r).astype(np.uint64)
        key = (t.astype(np.uint64) << np.uint64(32)) | r
        g = (t // width).astype(np.uint8); o = np.argsort(g, kind='stable'); key = key[o]
        cut = np.searchsorted(g[o], np.arange(NB + 1))
        for i in range(NB): key[cut[i]:cut[i + 1]].tofile(fs[i])
        if k % 40 == 0: log('batch', k, 'edges', total)
    for x in fs: x.close()
    np.save(p('outdeg.npy'), outdeg); log('edges', total)

if stage == 'index':
    from multiprocessing.pool import ThreadPool
    hc, pr, hosts, outdeg, ibh = (np.load(p(x + '.npy'), mmap_mode='r') for x in ('hc', 'pr', 'hosts', 'outdeg', 'id_by_hc'))
    ibh = np.array(ibh); n = len(hc); width = n // NB + 1; indeg = np.zeros(n, np.uint32); keep = np.zeros(n, np.uint8)
    os.makedirs(p('links'), exist_ok=True)
    tmp = open(p('refs.tmp'), 'wb')
    for i in range(NB):
        k = np.fromfile(p(f'bucket-{i:02d}.bin'), np.uint64); k.sort()
        t = (k >> np.uint64(32)).astype(np.uint32); r = (k & np.uint64(0xffffffff)).astype(np.uint32)
        if not len(t): continue
        st = np.flatnonzero(np.r_[True, t[1:] != t[:-1]]); cn = np.diff(np.r_[st, len(t)])
        indeg[t[st]] = cn; keep[t[st]] = np.minimum(cn, CAP)
        within = np.arange(len(t)) - np.repeat(st, cn); m = within < CAP
        r = r[m]; r[r > len(ibh) - 1] = 0
        ibh[r].tofile(tmp)
        if i % 8 == 0: log('bucket', i, 'of', NB)
    tmp.close(); np.save(p('indeg.npy'), indeg)
    refs = np.memmap(p('refs.tmp'), np.uint32, 'r'); ro = np.r_[0, np.cumsum(keep, dtype=np.int64)]
    log('kept links', len(refs), 'domains with links', int((indeg > 0).sum())); assert ro[-1] == len(refs)
    names = open(p('names.txt'), 'rb'); nblk = (n + B - 1) // B
    def block(a):
        j, nm = a; lo, hi = j * B, min(n, j * B + B)
        pad = lambda x, d: np.pad(np.asarray(x[lo:hi], d), (0, B - (hi - lo))).tobytes()
        raw = np.uint32(len(nm)).tobytes() + nm + b''.join(pad(x, np.uint32) for x in (hc, pr, hosts, indeg, outdeg)) + pad(keep, np.uint8) + np.asarray(refs[ro[lo]:ro[hi]]).tobytes()
        c = zlib.compressobj(6, zlib.DEFLATED, -15); return c.compress(raw) + c.flush()
    offs = np.zeros(nblk + 1, np.uint64); pos = 0; PART = 1 << 30; fh = None; part = -1
    hc, pr, hosts, outdeg = map(np.array, (hc, pr, hosts, outdeg))
    def jobs():
        for j in range(nblk): yield j, b''.join(names.readline() for _ in range(min(B, n - j * B)))[:-1]
    with ThreadPool(8) as tp:
        for j, c in enumerate(tp.imap(block, jobs(), chunksize=256)):
            if pos // PART != part:
                part = pos // PART; fh and fh.close(); fh = open(p(f'links/graph-{part:02d}.bin'), 'wb')
            if (pos % PART) + len(c) > PART:                     # a block never crosses two files
                pos = (part + 1) * PART; part += 1; fh.close(); fh = open(p(f'links/graph-{part:02d}.bin'), 'wb')
            offs[j] = pos; fh.write(c); pos += len(c)
            if j % 200000 == 0: log('block', j, 'of', nblk, 'bytes', pos)
    fh.close(); offs[nblk] = pos; offs.tofile(p('links/graph.idx')); log('total bytes', pos)
