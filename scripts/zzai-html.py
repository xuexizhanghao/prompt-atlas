"""Parse public, server-rendered gallery HTML. No network or script execution."""
import json
import re
import sys
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

HOSTS = {"www.zzai.app", "zzai.app", "www.openzhenzhen.com", "openzhenzhen.com"}
VOID = set("area base br col embed hr img input link meta param source track wbr".split())
SKIP = {"script", "style", "noscript", "template", "svg", "button"}
DETAIL = re.compile(r"^/prompt-gallery/([A-Za-z0-9][A-Za-z0-9_-]{1,180})/?$")
def clean(s):
    return re.sub(r"[ \t\r\f]+", " ", s).strip()
class GalleryParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tokens = []
        self.depth = []
        self.skip = []
        self.meta = {}
        self.links = []
        self.images = []
        self.title = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if self.skip:
            if tag in SKIP: self.skip.append(tag)
            return
        if tag in SKIP:
            self.skip.append(tag); return
        if tag not in VOID: self.depth.append(tag)
        if tag in ("h1", "h2", "h3", "h4"):
            self.tokens.append(("heading", tag))
        if tag in ("p", "div", "section", "article", "li", "pre", "br"):
            self.tokens.append(("break", "\n"))
        if tag == "a" and a.get("href"):
            self.links.append(a["href"])
        if tag == "img":
            self.images.append((len(self.tokens), a))
        if tag == "meta" and a.get("content"):
            self.meta[a.get("property") or a.get("name") or ""] = a["content"]
    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID: self.handle_endtag(tag)
    def handle_endtag(self, tag):
        if self.skip:
            if tag == self.skip[-1]: self.skip.pop()
            return
        if tag in ("h1", "h2", "h3", "h4"): self.tokens.append(("heading_end", tag))
        if tag in ("p","div","section","article","li","pre"): self.tokens.append(("break","\n"))
        if tag in self.depth:
            i = len(self.depth) - 1 - self.depth[::-1].index(tag)
            del self.depth[i:]
    def handle_data(self, data):
        if self.skip: return
        if "title" in self.depth:
            self.title.append(data); return
        if "head" in self.depth: return
        self.tokens.append(("text", data))
def headings(tokens):
    for i, (kind, tag) in enumerate(tokens):
        if kind != "heading": continue
        end = next((j for j in range(i+1,len(tokens)) if tokens[j][0] in ("heading_end","heading")),len(tokens))
        yield i,end,tag,clean("".join(v for k,v in tokens[i+1:end] if k=="text"))
def body(tokens, start, end):
    s = "".join(v for k,v in tokens[start:end] if k in ("text","break"))
    return re.sub(r"\n[ \t]*\n(?:[ \t]*\n)*","\n\n",s).strip()
def detail_url(href,base):
    u = urlparse(urljoin(base,href))
    m = DETAIL.fullmatch(u.path)
    if u.scheme != "https" or u.hostname not in HOSTS or u.username or u.password or u.port or not m or m.group(1) in {"archive","all","search"}:
        return None
    return "https://"+u.hostname+"/prompt-gallery/"+m.group(1)
def parse(mode,html,base):
    p = GalleryParser();p.feed(html);p.close()
    if mode == "links":
        return list(dict.fromkeys(v for x in p.links if (v:=detail_url(x,base))))
    all_h = list(headings(p.tokens))
    tag_heading = next((h for h in all_h if re.fullmatch(r"(?:主题与风格|Tags)", h[3], re.I)), None)
    tags = []
    if tag_heading:
        stop = next((h[0] for h in all_h if h[0] > tag_heading[0]), len(p.tokens))
        tags = re.findall(r"#([^#\n]+)", body(p.tokens, tag_heading[1]+1, stop))
    if mode == "tags":
        return [clean(t)[:120] for t in tags[:30]]
    primary = next((h for h in all_h if h[2]=="h1" and h[3]),None)
    section = next((h for h in all_h if h[2]=="h2" and re.search(r"提示词|\bPrompt\b",h[3],re.I)),None)
    if not primary or not section: raise ValueError("no public prompt section")
    title = primary[3]
    before = body(p.tokens,0,primary[0])
    header = clean(" ".join(p.title)+" "+before)
    if not re.search(r"AI Image Prompt|·\s*image\b",header,re.I) or re.search(r"AI Video Prompt|·\s*video\b",header,re.I): raise ValueError("not a confirmed image detail")
    model = re.search(r"·\s*([^·|\n]{1,100})\s*·\s*image\b",before,re.I)
    if not model: model=re.search(r"AI Image Prompt\s*·\s*([^|]{1,100})", " ".join(p.title),re.I)
    model = model.group(1).strip() if model else ""
    end = next((h[0] for h in all_h if h[0]>section[0] and h[2] in ("h1","h2")), len(p.tokens))
    langs={}
    for i,j,t,label in all_h:
        if i<=section[0] or i>=end or t not in ("h3","h4"):continue
        lang="zh" if "中文" in label or "Chinese" in label else "en" if "English" in label or "英文" in label else None
        if not lang:continue
        stop=next((h[0] for h in all_h if h[0]>i),end)
        val=body(p.tokens,j+1,min(stop,end))
        # 页面底部的按钮文字会混进正文末尾
        val=re.sub(r"(?:\s*(?:查看 API 模型|探索更多图片和视频提示词[^\n]*))+\s*$","",val)
        if val:langs[lang]=val
    if not langs: raise ValueError("no explicit Chinese or English prompt")
    # Only the image between the title and the prompt heading; do not use unrelated recommended cards.
    candidates=[]
    for pos,a in p.images:
        if primary[0]<=pos<section[0]:
            for key in ("data-src","src"):
                if a.get(key):candidates.append(urljoin(base,a[key]))
    if p.meta.get("og:image"):candidates.append(urljoin(base,p.meta["og:image"]))
    if not candidates:raise ValueError("no public image")
    return {"title":title,"model":model,"media_type":"image","prompts":langs,"images":list(dict.fromkeys(candidates)),"tags":[clean(t)[:120] for t in tags[:30]]}
if __name__=="__main__":
    try:
        print(json.dumps(parse(sys.argv[1],sys.stdin.read(),sys.argv[2]),ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"error":str(e)},ensure_ascii=False));sys.exit(1)
