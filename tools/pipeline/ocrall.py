import sys, json, pymupdf, numpy as np, os
from multiprocessing import Pool
pdf, out = sys.argv[1], sys.argv[2]
def work(rng):
    from rapidocr import RapidOCR, LangRec
    eng = RapidOCR(params={"Rec.lang_type": LangRec.JAPAN})
    d = pymupdf.open(pdf); res = {}
    for p in rng:
        pix = d[p].get_pixmap(dpi=150)
        img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.h, pix.w, pix.n)[:, :, :3]
        r = eng(img)
        res[p] = [] if r.boxes is None else [[float(b[0][0]), float(b[0][1]), float(b[2][0]), float(b[2][1]), t, float(s)] for b, t, s in zip(r.boxes, r.txts, r.scores)]
        print(p, flush=True)
    return res
n = pymupdf.open(pdf).page_count
W = int(os.environ.get('OCR_WORKERS', '3'))
chunks = [list(range(i, n, W)) for i in range(W)]
allr = {}
with Pool(W) as pl:
    for r in pl.map(work, chunks): allr.update(r)
json.dump(allr, open(out, 'w'), ensure_ascii=False)
