"""Offline Overpass-to-street schema v2 producer (stdlib only).

Selected invalid polygons fail the entire build before output creation. Recursive
support elements are resolved, not rendered. No geometry is rounded or repaired.
"""
import collections
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile
from urllib.parse import urlparse

from build_street_tiles import STEP, KINDS, cell, split_line
from osm_geometry import polygon_geometry, points, inside, on_segment

REGION = (57.18, -20.56, 57.85, -19.94)


def identity(element):
    kind, identifier = element.get('type'), element.get('id')
    if kind not in ('node', 'way', 'relation') or isinstance(identifier, bool) or not isinstance(identifier, int) or identifier <= 0:
        raise ValueError('invalid OSM element type or positive numeric id')
    return kind, identifier


def record_id(key):
    return key[1] if key[0] == 'way' else f'r{key[1]}'


def active(tags, key):
    return key in tags and tags[key] not in ('no', '')


def category(element):
    tags = element.get('tags', {})
    if active(tags, 'building') or active(tags, 'building:part'):
        return 'buildings'
    if tags.get('leisure') in ('park', 'garden') or (tags.get('highway') == 'pedestrian' and tags.get('area') == 'yes'):
        return 'parks'
    return None


def polygons(feature):
    geometry = feature['geometry']
    return [geometry['coordinates']] if geometry['type'] == 'Polygon' else geometry['coordinates']


def owner(feature):
    coords = [point for polygon in polygons(feature) for point in polygon[0]]
    return cell(((min(p[0] for p in coords) + max(p[0] for p in coords)) / 2,
                 (min(p[1] for p in coords) + max(p[1] for p in coords)) / 2))


def covers(point, polygon):
    def boundary(ring):
        return any(on_segment(point, a, b) for a, b in zip(ring, ring[1:]))
    return (inside(point, polygon[0]) or boundary(polygon[0])) and not any(
        inside(point, hole) for hole in polygon[1:])


def segment_covered(a, b, polygon):
    """Split at boundary crossings/vertices; check every open interval, not a centroid."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    cuts = {0., 1.}
    for ring in polygon:
        for c, d in zip(ring, ring[1:]):
            ex, ey = d[0] - c[0], d[1] - c[1]
            determinant = dx * ey - dy * ex
            if abs(determinant) > 1e-20:
                t = ((c[0] - a[0]) * ey - (c[1] - a[1]) * ex) / determinant
                u = ((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / determinant
                if 0 < t < 1 and 0 <= u <= 1:
                    cuts.add(t)
            else:
                for p in (c, d):
                    if on_segment(p, a, b):
                        cuts.add((p[0] - a[0]) / dx if abs(dx) >= abs(dy) else (p[1] - a[1]) / dy)
    cuts = sorted(cuts)
    return all(covers([a[0] + dx * t, a[1] + dy * t], polygon)
               for t in [(left + right) / 2 for left, right in zip(cuts, cuts[1:])])


def contained(part, outline):
    def ring_covered(ring, surface):
        return (all(covers(p, surface) for p in ring[:-1])
                and all(segment_covered(a, b, surface) for a, b in zip(ring, ring[1:])))
    def interior(ring):
        levels = sorted({p[1] for p in ring})
        for low, high in zip(levels, levels[1:]):
            y = (low + high) / 2
            xs = sorted(a[0] + (y-a[1]) * (b[0]-a[0]) / (b[1]-a[1])
                        for a, b in zip(ring, ring[1:]) if (a[1] > y) != (b[1] > y))
            for left, right in zip(xs[::2], xs[1::2]):
                point = [(left + right) / 2, y]
                if inside(point, ring):
                    return point
        raise ValueError('ring has no interior point')
    for polygon in polygons(part):
        outer = polygon[0]
        candidates = [parent for parent in polygons(outline)
                      if ring_covered(outer, parent)
                      # Any enclosed outline courtyard must fit inside a part hole;
                      # checking just one sample would incorrectly accept smaller holes.
                      and not any(covers(interior(hole), [outer])
                                  and not any(ring_covered(hole, [own_hole]) for own_hole in polygon[1:])
                                  for hole in parent[1:])]
        if len(candidates) != 1:
            return False
    return True


def normalize(document):
    elements = document.get('elements')
    if not isinstance(elements, list) or not elements:
        raise ValueError('empty or missing Overpass elements')
    lookup = {}
    for element in elements:
        key = identity(element)
        tags = element.get('tags', {})
        if not isinstance(tags, dict) or any(not isinstance(k, str) or not isinstance(v, str) for k, v in tags.items()):
            raise ValueError(f'{key}: tags must contain raw strings')
        if key in lookup and lookup[key] != element:
            raise ValueError(f'conflicting duplicate OSM element {key}')
        lookup[key] = element

    def way_geometry(element):
        if 'geometry' in element:
            return element['geometry']
        refs = element.get('nodes', [])
        if not refs:
            return None
        nodes = [lookup.get(('node', ref), {}) for ref in refs]
        return [{'lon': n.get('lon'), 'lat': n.get('lat')} for n in nodes]

    def resolved(element):
        output = dict(element)
        if element['type'] == 'way':
            output['geometry'] = way_geometry(element)
        elif element['type'] == 'relation':
            output['members'] = []
            for member in element.get('members', []):
                item = dict(member)
                if member.get('type') == 'way' and 'geometry' not in member:
                    item['geometry'] = way_geometry(lookup.get(('way', member.get('ref')), {}))
                output['members'].append(item)
        return output

    counts = collections.Counter()
    diagnostics, features, suppressed = [], {}, {}
    # Relations first so duplicate selected outer ways are never emitted separately.
    ordered = sorted(lookup.items(), key=lambda pair: (pair[0][0] != 'relation', pair[0]))
    for key, element in ordered:
        selected = category(element)
        if not selected or element.get('tags', {}).get('type') == 'building':
            continue
        if key in suppressed:
            counts['suppressedMemberWays'] += 1
            continue
        if key[0] == 'node':
            counts['unsupported'] += 1
            diagnostics.append(f'{key}: selected node has no polygon geometry')
            continue
        try:
            geometry = polygon_geometry(resolved(element), REGION)
        except (ValueError, TypeError, KeyError) as error:
            raise ValueError(f'Rejected street feature {record_id(key)}: {error}') from error
        feature = {'id': record_id(key), 'source': {'type': key[0], 'id': key[1],
                   'url': f'https://www.openstreetmap.org/{key[0]}/{key[1]}'},
                   'tags': dict(element.get('tags', {})),
                   'geometry': {'type': 'Polygon' if len(geometry) == 1 else 'MultiPolygon',
                                'coordinates': geometry[0] if len(geometry) == 1 else geometry},
                   'points': geometry[0][0]}
        for alias, tag in (('name', 'name'), ('height', 'height'), ('levels', 'building:levels')):
            if tag in feature['tags']:
                feature[alias] = feature['tags'][tag]
        features[key] = (selected, feature)
        counts[selected] += 1
        if key[0] == 'relation':
            for member in element.get('members', []):
                member_key = ('way', member.get('ref'))
                if member.get('type') == 'way' and member.get('role') == 'outer' and category(lookup.get(member_key, {})) == selected:
                    if member_key in suppressed and suppressed[member_key] != key:
                        raise ValueError(f'outer member {member_key} represented by multiple selected relations')
                    suppressed[member_key] = key

    buildings = {feature['id']: feature for kind, feature in features.values() if kind == 'buildings'}

    def member_id(member):
        key = (member.get('type'), member.get('ref'))
        if key[0] not in ('way', 'relation'):
            raise ValueError('mapped building outline/part member must be a way or relation')
        return record_id(suppressed.get(key, key))

    def link(parent, part, evidence):
        if parent is part or not active(part['tags'], 'building:part') or active(parent['tags'], 'building:part'):
            raise ValueError(f'invalid outline/part relationship {parent["id"]}/{part["id"]}')
        if 'parentId' in part and part['parentId'] != parent['id']:
            raise ValueError(f'conflicting mapped parents for part {part["id"]}')
        part['parentId'], part['parentLink'] = parent['id'], evidence
        if part['id'] not in parent.setdefault('partIds', []):
            parent['partIds'].append(part['id'])

    for key, group in sorted(lookup.items()):
        if key[0] != 'relation' or group.get('tags', {}).get('type') != 'building':
            continue
        members = group.get('members', [])
        outlines = [member_id(m) for m in members if m.get('role') == 'outline']
        parts = [member_id(m) for m in members if m.get('role') == 'part']
        if len(outlines) != 1 or not parts or any(i not in buildings for i in outlines + parts):
            raise ValueError(f'incomplete mapped building relation r{key[1]}: requires one resolved outline and parts')
        for identifier in parts:
            link(buildings[outlines[0]], buildings[identifier],
                 {'status': 'mapped', 'method': 'relation', 'relationId': f'r{key[1]}'})
    outlines = [f for f in buildings.values() if not active(f['tags'], 'building:part')]
    for part in buildings.values():
        if not active(part['tags'], 'building:part') or 'parentId' in part:
            continue
        candidates = [outline for outline in outlines if contained(part, outline)]
        if len(candidates) == 1:
            link(candidates[0], part, {'status': 'estimated', 'method': 'containment'})
        else:
            counts['unresolvedParts'] += 1
            diagnostics.append(f'part {part["id"]}: {len(candidates)} containment candidates; parent unresolved')

    tiles = collections.defaultdict(lambda: {'roads': [], 'buildings': [], 'parks': []})
    for kind, feature in features.values():
        parent = buildings.get(feature.get('parentId'))
        tiles[owner(parent or feature)][kind].append(feature)
    for key, element in sorted(lookup.items()):
        tags = element.get('tags', {})
        kind = tags.get('highway', '')
        if key[0] != 'way' or kind.removesuffix('_link') not in KINDS or tags.get('area') == 'yes':
            continue
        try:
            coordinates = points(way_geometry(element), REGION)
        except ValueError as error:
            raise ValueError(f'Rejected street road {key[1]}: {error}') from error
        for tile, runs in split_line(coordinates, precision=None).items():
            for run in runs:
                tiles[tile]['roads'].append({'id': key[1], 'kind': kind, 'points': run, 'tags': dict(tags)})
        counts['roads'] += 1
    if not tiles:
        raise ValueError('no supported street features selected')
    return tiles, dict(counts), diagnostics


def build(source, destination, query_file, source_url):
    source, destination = Path(source), Path(destination)
    if destination.exists():
        raise ValueError('output directory already exists; refusing overwrite')
    query = Path(query_file).read_bytes().decode('utf8')
    if not query.strip() or urlparse(source_url).scheme not in ('https', 'http') or not urlparse(source_url).netloc:
        raise ValueError('requires exact nonempty acquisition query and HTTP(S) source URL')
    raw = source.read_bytes()
    document = json.loads(raw)
    if document.get('remark'):
        raise ValueError(f'incomplete Overpass response: {document["remark"]}')
    timestamp = document.get('osm3s', {}).get('timestamp_osm_base')
    if not isinstance(timestamp, str) or not timestamp.strip():
        raise ValueError('missing actual osm3s.timestamp_osm_base')
    provenance = {'url': source_url, 'query': query, 'timestamp': timestamp,
                  'sha256': hashlib.sha256(raw).hexdigest(), 'license': 'ODbL-1.0',
                  'attribution': '© OpenStreetMap contributors; https://www.openstreetmap.org/copyright'}
    tiles, counts, diagnostics = normalize(document)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(tempfile.mkdtemp(prefix=f'.{destination.name}-', dir=destination.parent))
    def write(name, data):
        (temporary / name).write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False), encoding='utf8')
    try:
        keys = []
        for (x, y), tile in sorted(tiles.items()):
            key = f'{x}_{y}'
            keys.append(key)
            write(f'{key}.json', {'schemaVersion': 2, 'source': provenance, **tile})
        write('index.json', {'schemaVersion': 2, 'source': provenance, 'license': provenance['license'],
                           'attribution': provenance['attribution'], 'input_sha256': provenance['sha256'],
                           'origin': [57, -21], 'cellsPerDegree': STEP, 'keys': keys,
                           'counts': counts, 'diagnostics': diagnostics})
        # Refuse a concurrent creator as well; a nonempty directory cannot be replaced.
        if destination.exists():
            raise ValueError('output directory appeared during build; refusing overwrite')
        os.rename(temporary, destination)
    finally:
        if temporary.exists():
            shutil.rmtree(temporary)
    print(json.dumps({'counts': counts, 'tiles': len(keys), 'diagnostics': diagnostics}))
