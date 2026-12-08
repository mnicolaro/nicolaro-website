"""One-time scene 7 revision for the 310 Doyle Gang Christmas PDF.
Keeps all other scene pages unchanged and writes a one-page scene 7 packet.
"""
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / '310-Doyle-Gang-Christmas-Trail.pdf'
SCENE_FILE = ROOT / '310-Doyle-Gang-Scene-07.pdf'
INK=(0.22,0.20,0.17)
GREEN=(0.065,0.32,0.19)
RED=(0.53,0.11,0.09)

def main():
    with fitz.open(SOURCE) as doc:
        if len(doc) != 14: raise ValueError('The master PDF should contain 14 scene pages.')
        page=doc[6]
        text=page.get_text()
        if 'Carmine' not in text:
            assert 'The Customs & Passport Check' in text, 'Unexpected Scene 7 page.'
            assert 'Assigned Team: Aunt Lucy, Aunt Connie & Joey' in text
            page.add_redact_annot(fitz.Rect(49,98,555,112), fill=(1,1,1))
            page.apply_redactions()
            page.insert_text((51,107),
              'Assigned Team: Aunt Lucy, Aunt Connie, Joey & Carmine — 4 adults (Carmine films separately)',
              fontname='hebo',fontsize=8.35,color=GREEN)
            left,right,top,bottom=51,544,653,756
            page.draw_rect(fitz.Rect(left,top,right,bottom),color=(0.76,0.78,0.73),
                           fill=(0.97,0.97,0.94),width=0.6)
            page.draw_rect(fitz.Rect(left,top,left+4,bottom),color=GREEN,fill=GREEN)
            page.insert_text((left+13,top+17),'ADDITIONAL REMOTE ROLE — CARMINE',
                             fontname='hebo',fontsize=10.4,color=RED)
            page.insert_text((left+13,top+32),
              'Carmine — North Pole Customs Agent (filmed at a separate location).',
              fontname='hebo',fontsize=8.6,color=INK)
            page.insert_text((left+13,top+45),
              'Costume/props: Cowboy or winter hat, makeshift customs badge and an envelope "passport".',
              fontname='helv',fontsize=8.05,color=INK)
            page.insert_text((left+13,top+61),
              '(CUTAWAY: Carmine films this line independently at his own customs checkpoint.)',
              fontname='heit',fontsize=8.65,color=(0.37,0.36,0.34))
            page.insert_text((left+13,top+77),
              'CUSTOMS AGENT (Carmine): Hold on! I found the missing passport — and it belongs to',
              fontname='hebo',fontsize=8.45,color=GREEN)
            page.insert_text((left+13,top+90),
              'a reindeer! Santa owes me one espresso before I let this gang through!',
              fontname='hebo',fontsize=8.45,color=INK)
            temp=SOURCE.with_suffix('.updated.pdf')
            doc.save(temp,garbage=4,deflate=True)
        else:
            temp=None
    if temp: temp.replace(SOURCE)
    with fitz.open(SOURCE) as doc:
        assert len(doc)==14 and 'Carmine' in doc[6].get_text()
        with fitz.open() as one:
            one.insert_pdf(doc,from_page=6,to_page=6)
            one.save(SCENE_FILE,garbage=4,deflate=True)
    print('Scene 7 updated in master PDF; one-page packet ready.')

if __name__=='__main__':
    main()
