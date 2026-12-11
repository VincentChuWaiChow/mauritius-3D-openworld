"""Build the tourist-hotspot register the explorer reads (public/explorer/hotspots/).

Input: scripts/data/hotspots-source.json, the curated research record (sources, OSM and
Wikidata coordinates, Commons photo credits, CGI generation records).
Output: public/explorer/hotspots/index.json with the agreement distance and status worked
out here, so the rule lives in one place and tests can re-check it.

With --media DIR the script also writes the images: DIR/photos/<id>.<ext> and
DIR/cgi/<id>.png are fitted inside 720 x 720 px and saved as WebP (needs Pillow).
Without --media it only rewrites index.json and leaves the images alone.

Status rule (also in docs/hotspots.md):
  verified       OSM and Wikidata agree within 75 m, or within 1500 m for an area
                 feature (a park, mountain or island marked by one point).
  review         both coordinates exist but disagree by more than that.
  single-source  no independent coordinate was found; the OSM point stands alone.
"""
import argparse, json, math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
POINT_LIMIT_M, AREA_LIMIT_M = 75, 1500
LICENSES = {'CC0', 'Public domain', 'CC BY 2.0', 'CC BY 4.0', 'CC BY-SA 3.0', 'CC BY-SA 3.0 de',
            'CC BY-SA 4.0', 'FAL'}
CGI_LABEL = ('AI-generated illustration made from the credited photo. Not surveyed: '
             'parts the photo does not show are inferred.')


def haversine_m(a, b):
    lon1, lat1, lon2, lat2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


def status_of(entry):
    if not entry.get('wikidata'):
        return None, 'single-source'
    d = round(haversine_m(entry['osm']['center'], entry['wikidata']['center']))
    limit = AREA_LIMIT_M if entry.get('areaFeature') else POINT_LIMIT_M
    return d, 'verified' if d <= limit else 'review'


def build(source, out_dir, media=None):
    data = json.loads(source.read_text(encoding='utf8'))
    hotspots = []
    for e in data['hotspots']:
        distance, status = status_of(e)
        item = dict(e, agreementMeters=distance, status=status)
        if e.get('photo'):
            assert e['photo']['license'] in LICENSES, (e['id'], e['photo']['license'])
            item['photo'] = dict(e['photo'], src=f"hotspots/photos/{e['id']}.webp")
        if e.get('cgi'):
            assert e.get('photo'), f"{e['id']}: a CGI render needs its reference photo"
            item['cgi'] = dict(e['cgi'], src=f"hotspots/cgi/{e['id']}.webp", label=CGI_LABEL,
                               license=f"Derived from the photo; shared under its licence ({e['photo']['license']})")
        hotspots.append(item)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / 'index.json').write_text(json.dumps(dict(
        retrieved=data['retrieved'], method='docs/hotspots.md',
        rule=dict(pointMeters=POINT_LIMIT_M, areaMeters=AREA_LIMIT_M),
        hotspots=hotspots), ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    if media:
        from PIL import Image
        for kind in ('photos', 'cgi'):
            (out_dir / kind).mkdir(exist_ok=True)
            for e in hotspots:
                key = 'photo' if kind == 'photos' else 'cgi'
                if not e.get(key):
                    continue
                src = next((media / kind).glob(e['id'] + '.*'))
                im = Image.open(src).convert('RGB')
                im.thumbnail((720, 720), Image.LANCZOS)
                im.save(out_dir / kind / f"{e['id']}.webp", 'WEBP', quality=68, method=6)
    counts = {s: sum(h['status'] == s for h in hotspots) for s in ('verified', 'review', 'single-source')}
    print(len(hotspots), 'hotspots', counts)


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--source', type=Path, default=ROOT / 'scripts/data/hotspots-source.json')
    p.add_argument('--out', type=Path, default=ROOT / 'public/explorer/hotspots')
    p.add_argument('--media', type=Path)
    a = p.parse_args()
    build(a.source, a.out, a.media)
