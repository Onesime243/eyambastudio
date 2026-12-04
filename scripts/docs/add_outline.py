"""Ajoute le plan (signets) et les métadonnées à un PDF produit par Electron, à partir du sommaire HTML.
Usage : python3 -I add_outline.py <guide.html> <guide.pdf> <titre> <auteur>
Les ancres du sommaire (href="#id") correspondent aux destinations nommées écrites par Chromium."""
import re
import sys
from html.parser import HTMLParser
from pypdf import PdfReader, PdfWriter


class TocParser(HTMLParser):
    """Lit la liste imbriquée du sommaire : [(niveau, id, titre)]."""
    def __init__(self):
        super().__init__(); self.items = []; self.depth = 0; self.in_toc = False; self.div_depth = 0; self.cur = None
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'div' and a.get('class') == 'toc' and not self.in_toc: self.in_toc = True; self.div_depth = 1; return
        if not self.in_toc: return
        if tag == 'div': self.div_depth += 1
        elif tag == 'ul': self.depth += 1
        elif tag == 'a' and a.get('href', '').startswith('#'): self.cur = [self.depth, a['href'][1:], '']
    def handle_endtag(self, tag):
        if not self.in_toc: return
        if tag == 'div':
            self.div_depth -= 1
            if self.div_depth == 0: self.in_toc = False
        elif tag == 'ul': self.depth -= 1
        elif tag == 'a' and self.cur: self.items.append(tuple(self.cur)); self.cur = None
    def handle_data(self, data):
        if self.cur is not None: self.cur[2] += data


def main(html_path, pdf_path, title, author):
    parser = TocParser(); parser.feed(open(html_path, encoding='utf-8').read())
    reader = PdfReader(pdf_path); writer = PdfWriter(clone_from=reader)
    dests = {k.lstrip('/'): v for k, v in reader.named_destinations.items()}
    page_index = {id(p.get_object()): i for i, p in enumerate(reader.pages)}
    parents = {}; added = 0
    for level, anchor, text in parser.items:
        d = dests.get(anchor)
        if d is None: continue
        pg = reader.get_destination_page_number(d) if hasattr(reader, 'get_destination_page_number') else None
        if pg is None:
            pg = next((i for i, p in enumerate(reader.pages) if p.indirect_reference == d.get('/Page')), 0)
        parent = parents.get(level - 1)
        parents[level] = writer.add_outline_item(re.sub(r'\s+', ' ', text).strip(), pg, parent=parent)
        for k in [k for k in parents if k > level]: del parents[k]
        added += 1
    writer.add_metadata({'/Title': title, '/Author': author, '/Creator': 'Eyambastudio docs builder'})
    writer.page_mode = '/UseOutlines'
    with open(pdf_path, 'wb') as f: writer.write(f)
    print(f'outline : {added} signet(s)')


if __name__ == '__main__':
    main(*sys.argv[1:5])
