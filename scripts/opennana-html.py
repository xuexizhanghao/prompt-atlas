"""Extract only visible public gallery HTML, never embedded application state."""
import json, re, sys
from urllib.parse import urljoin, urlparse
from importlib.util import spec_from_file_location, module_from_spec
from pathlib import Path

spec = spec_from_file_location("gallery", Path(__file__).with_name("zzai-html.py"))
base = module_from_spec(spec)
spec.loader.exec_module(base)
DETAIL = re.compile(r"^/awesome-prompt-gallery/([A-Za-z0-9][A-Za-z0-9_-]{0,179})/?$")
HOSTS = {"opennana.com", "www.opennana.com"}

class GalleryParser(base.GalleryParser):
    def __init__(self):
        super().__init__()
        self.page_tags = []
        self.sections = []
        self.section_ends = []

    def handle_starttag(self, tag, attrs):
        if tag == "meta" and "head" in self.depth and not self.skip:
            meta = dict(attrs)
            if meta.get("property") == "article:tag" and meta.get("content"):
                self.page_tags.append(meta["content"])
        if tag == "section" and not self.skip:
            self.sections.append((len(self.tokens), len(self.depth)))
        super().handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        super().handle_endtag(tag)
        if tag == "section" and not self.skip and self.sections and len(self.depth) == self.sections[-1][1]:
            start, _ = self.sections.pop()
            self.section_ends.append((start, len(self.tokens), self.getpos()))

def parse(mode, html, url):
    p = GalleryParser()
    p.feed(html)
    p.close()
    if mode == "links":
        links = []
        for href in p.links:
            u = urlparse(urljoin(url, href))
            if u.scheme == "https" and u.hostname in HOSTS and not u.username and not u.password and not u.port and DETAIL.fullmatch(u.path):
                links.append("https://opennana.com" + u.path.rstrip("/"))
        return list(dict.fromkeys(links))
    headings = list(base.headings(p.tokens))
    title = next((h for h in headings if h[2] == "h1" and h[3]), None)
    tags = p.page_tags
    if not tags:
        keywords = p.meta.get("keywords", "").split(",")
        tags = [value for value in keywords if not re.search(r"提示词|\bprompt\b", value, re.I)
                and (not title or value.strip() != title[3])]
    tags = list(dict.fromkeys(value.strip()[:120] for value in tags if value.strip()))[:50]
    if mode == "tags":
        return tags
    section = next((h for h in headings if h[2] == "h2" and re.search(r"提示词|\bPrompt\b", h[3], re.I)), None)
    example = next((h for h in headings if h[2] == "h2" and re.search(r"示例图片|Example Images?", h[3], re.I)), None)
    if not title or not section or not example or example[0] >= section[0]:
        raise ValueError("no_public_image_prompt_section")
    end = next((h[0] for h in headings if h[0] > section[0] and h[2] in ("h1", "h2")), len(p.tokens))
    prompt_sections = [item for item in p.section_ends if item[0] <= section[0] < item[1]]
    if prompt_sections:
        _, section_end, (line, column) = max(prompt_sections)
        end = min(end, section_end)
        lines = html.split("\n")
        html = "\n".join(lines[:line - 1] + [lines[line - 1][:column]])
    header = base.body(p.tokens, title[0], section[0])
    body = base.body(p.tokens, section[1] + 1, end)
    if re.search(r"付费|付費|解锁|解鎖|购买|購買|会员专享|登录后|仅会员|积分|\b(?:premium|paywall|unlock|purchase|subscribe|sign in)\b", title[3] + "\n" + body, re.I):
        raise ValueError("paid_or_restricted")
    # Require explicit public language blocks and visible prompt text.
    # Restrict extraction to pre/code blocks so unrelated UI text is never stored.
    class PromptParser(base.HTMLParser):
        def __init__(self):
            super().__init__(convert_charrefs=True)
            self.lang = None
            self.capture = None
            self.blocks = []
            self.skip = []
            self.in_prompt = False
        def handle_starttag(self, tag, attrs):
            if self.skip:
                if tag in ("script", "style", "template", "noscript"): self.skip.append(tag)
                return
            if tag in ("script", "style", "template", "noscript"): self.skip.append(tag); return
            a = dict(attrs)
            if self.in_prompt and tag in ("pre", "code") and ("hidden" in a or a.get("aria-hidden") == "true" or re.search(r"display\s*:\s*none|visibility\s*:\s*hidden", a.get("style", ""), re.I)):
                self.skip.append(tag); return
            if tag == "pre" or (tag == "code" and self.capture is None):
                if self.capture is None: self.capture = [tag, self.lang, []]
        def handle_endtag(self, tag):
            if self.skip:
                if tag == self.skip[-1]: self.skip.pop()
                return
            if self.capture and tag == self.capture[0]:
                self.blocks.append((self.capture[1], "".join(self.capture[2]).strip()))
                self.capture = None
        def handle_data(self, data):
            if self.skip: return
            if data.strip() in ("提示词", "Prompt", "Prompts"): self.in_prompt = True
            if self.capture: self.capture[2].append(data)
            elif data.strip() in ("English", "英文"): self.lang = "en"
            elif data.strip() in ("中文", "Chinese", "简体中文"): self.lang = "zh"
    q = PromptParser()
    q.feed(html)

    prompts = {}
    for lang, val in q.blocks:
        if lang and val and re.sub(r"\s+", " ", val) in re.sub(r"\s+", " ", body) and len(val) <= 30000:
            prompts.setdefault(lang, val)
    if not prompts:
        raise ValueError("no_explicit_public_prompt")
    images = []
    for pos, attrs in p.images:
        if example[0] <= pos <= section[0]:
            for k in ("data-src","src"):
                if attrs.get(k): images.append(urljoin(url, attrs[k]))
    if not images: raise ValueError("no_public_image")
    model = re.search(r"(?:模型|Model)\s*[:：]\s*([^\n]{1,100})", header, re.I)
    author = re.search(r"(?:来源|Source)\s*[:：]\s*(@[A-Za-z0-9_]+)", header, re.I)
    original = next((urljoin(url,a) for a in p.links if author and ("x.com/"+author.group(1)[1:]+"/status/").lower() in a.lower()), "")
    return {"tags": tags, "title": title[3], "model": model.group(1).strip() if model else "", "author": author.group(1) if author else "", "original_source": original, "prompts": prompts, "images": list(dict.fromkeys(images))}

if __name__ == "__main__":
    try: print(json.dumps(parse(sys.argv[1], sys.stdin.read(), sys.argv[2]), ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        sys.exit(1)
