"""Build marine API v1 from a saved Overpass snapshot, offline and stdlib-only.

Never closes an open way, simplifies a ring, or drops a broken relation member.
Any rejected marine feature fails the build before the output is written.
"""
import argparse
import hashlib
import json
import math
import sys
from collections import Counter
from pathlib import Path


SOURCE_URL = 'https://overpass-api.de/api/interpreter'
QUERY = ('[out:json][timeout:45];(nwr[natural=reef](-20.6,57.2,-19.9,57.9);'
         'nwr[water=lagoon](-20.6,57.2,-19.9,57.9);'
         'nwr[natural=bay][name~"lagoon|lagon",i](-20.6,57.2,-19.9,57.9););out body geom;')
REGION = (57.2, -20.6, 57.9, -19.9)
SETTLEMENTS = {'city', 'town', 'village', 'hamlet', 'quarter'}
DEFAULT_PLACES = Path(__file__).resolve().parents[2] / 'public/explorer/places.json'


from osm_geometry import polygon_geometry, inside, on_segment


def representative_point(polygons):
    """Widest interior scanline midpoint, with holes subtracted by even/odd parity.

    Scan between vertex latitudes, never at a vertex. This works for concave
    surfaces and narrow coastal strips without centroid-in-hole failures.
    """
    best = None
    for polygon in polygons:
        levels = sorted({p[1] for ring in polygon for p in ring})
        for low, high in zip(levels, levels[1:]):
            y = (low + high) / 2
            intersections = sorted(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
                                   for ring in polygon for a, b in zip(ring, ring[1:])
                                   if (a[1] > y) != (b[1] > y))
            for left, right in zip(intersections[::2], intersections[1::2]):
                candidate = [(left + right) / 2, y]
                if (right > left and inside(candidate, polygon[0])
                        and not any(inside(candidate, hole) or any(on_segment(candidate, a, b)
                                    for a, b in zip(hole, hole[1:])) for hole in polygon[1:])):
                    if best is None or right - left > best[0]:
                        best = (right - left, candidate)
    if best is None:
        raise ValueError('no valid interior representative point')
    return best[1]


def nearest_name(center, places):
    lon, lat = map(math.radians, center)
    def distance(place):
        x, y = map(math.radians, place['center'])
        return (math.sin((y - lat) / 2) ** 2
                + math.cos(lat) * math.cos(y) * math.sin((x - lon) / 2) ** 2, place['id'])
    return min(places, key=distance)['name']


def marine_kind(tags):
    if tags.get('natural') == 'reef':
        return 'reef'
    if tags.get('water') == 'lagoon' or (tags.get('natural') == 'bay'
            and any(term in tags.get('name', '').lower() for term in ('lagoon', 'lagon'))):
        return 'lagoon'
    return None


def build(source, destination, places_path=DEFAULT_PLACES):
    raw = source.read_bytes()
    snapshot = json.loads(raw)
    if snapshot.get('remark'):
        raise ValueError('incomplete Overpass response has a remark; no output written')
    timestamp = snapshot.get('osm3s', {}).get('timestamp_osm_base')
    if not timestamp or not isinstance(snapshot.get('elements'), list):
        raise ValueError('missing snapshot timestamp or elements')
    places_raw = places_path.read_bytes()
    places = [p for p in json.loads(places_raw)['places']
              if p.get('kind') in SETTLEMENTS and p.get('name') and p.get('id')
              and isinstance(p.get('center'), list) and len(p['center']) == 2
              and all(isinstance(v, (int, float)) and math.isfinite(v) for v in p['center'])]
    features, rejected, seen = [], [], set()
    for element in snapshot['elements']:
        kind = marine_kind(element.get('tags', {}))
        if not kind:
            continue
        ident = str(element.get('type', '?'))[0] + str(element.get('id', '?'))
        try:
            if ident in seen:
                raise ValueError('duplicate source identifier')
            seen.add(ident)
            polygons = polygon_geometry(element)
            center = representative_point(polygons)
            coords = [p for polygon in polygons for ring in polygon for p in ring]
            name = element.get('tags', {}).get('name')
            reef_type = element.get('tags', {}).get('reef') if kind == 'reef' else None
            generated = not bool(name)
            if generated:
                if not places:
                    raise ValueError('missing settlement anchors for generated label')
                label = ('Coral reef' if reef_type == 'coral' else 'Reef') if kind == 'reef' else 'Lagoon'
                name = label + ' near ' + nearest_name(center, places)
            features.append(dict(id=ident, kind=kind, name=name, generatedLabel=generated,
                                 center=center, bounds=[min(p[0] for p in coords), min(p[1] for p in coords),
                                                        max(p[0] for p in coords), max(p[1] for p in coords)],
                                 geometry=dict(type='Polygon' if len(polygons) == 1 else 'MultiPolygon',
                                               coordinates=polygons[0] if len(polygons) == 1 else polygons),
                                 sourceUrl=f"https://www.openstreetmap.org/{element['type']}/{element['id']}"))
            if kind == 'reef':
                features[-1]['reefType'] = reef_type
        except (KeyError, TypeError, ValueError) as error:
            rejected.append(f'Rejected marine feature {ident}: {error}')
    if rejected:
        raise ValueError('\n'.join(rejected) + '\nNo output written; repair source rather than inventing geometry.')
    document = dict(version=1, source=dict(url=SOURCE_URL, timestamp=timestamp, query=QUERY,
                                         sha256=hashlib.sha256(raw).hexdigest()),
                    license='ODbL-1.0', attribution='© OpenStreetMap contributors',
                    features=sorted(features, key=lambda feature: feature['id']))
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(document, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n',
                           encoding='utf8')
    print(f"Imported {len(features)} marine features; rejected 0; "
          f"places SHA-256 {hashlib.sha256(places_raw).hexdigest()}")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='saved Overpass out body geom JSON; never downloaded')
    parser.add_argument('destination', type=Path, help='marine API v1 JSON output')
    parser.add_argument('--places', type=Path, default=DEFAULT_PLACES, help='existing places index used only for approximate labels')
    arguments = parser.parse_args()
    try:
        build(arguments.source, arguments.destination, arguments.places)
    except (OSError, KeyError, TypeError, ValueError) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
