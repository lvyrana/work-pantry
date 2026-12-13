"""Optional, local OOXML evidence. Emit counts and fingerprints, never document text."""
import hashlib
import json
import posixpath
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def tag(node):
    return node.tag.rsplit('}', 1)[-1]


def xml(z, name):
    if z.getinfo(name).file_size > 16 * 1024**2:
        raise ValueError()
    data = z.read(name)
    if b'<!DOCTYPE' in data or b'<!ENTITY' in data:
        raise ValueError()
    return ET.fromstring(data)


def relationships(z, name):
    base, file = posixpath.split(name)
    rel = posixpath.join(base, '_rels', file + '.rels')
    if rel not in z.NameToInfo:
        return {}
    return {n.attrib['Id']: (n.attrib['Type'].split('/')[-1],
            posixpath.normpath(posixpath.join(base, n.attrib['Target'])).lstrip('/'))
            for n in xml(z, rel) if n.get('TargetMode') != 'External'}


def text_hash(element):
    text = ''.join(n.text or '' for n in element.iter() if tag(n) == 't')
    return digest(text.strip().encode()) if text.strip() else None


def slides(z):
    pres = 'ppt/presentation.xml'
    order = relationships(z, pres)
    bodies, notes, broken = [], [], []
    for slide in xml(z, pres).iter():
        if tag(slide) != 'sldId':
            continue
        rid = next(v for k, v in slide.attrib.items() if k.endswith('}id'))
        name = order[rid][1]
        bodies.append(text_hash(xml(z, name)))
        for role, target in relationships(z, name).values():
            if role == 'notesSlide':
                for shape in xml(z, target).iter():
                    if tag(shape) != 'sp' or any(tag(n) == 'ph' and n.get('type') in
                            ('sldNum', 'sldImg', 'dt', 'ftr', 'hdr') for n in shape.iter()):
                        continue
                    fingerprint = text_hash(shape)
                    if fingerprint:
                        notes.append([len(bodies), fingerprint])
            if role in ('image', 'video', 'audio') and (
                    target not in z.NameToInfo or not z.getinfo(target).file_size):
                broken.append(len(bodies))
    if not bodies:
        raise ValueError()
    return dict(pages=len(bodies), bodies=bodies, notes=notes,
                missingMediaPages=sorted(set(broken)))


def inspect(path):
    with ZipFile(path) as z:
        files = z.infolist()
        if (len(files) > 10000 or sum(f.file_size for f in files) > 512 * 1024**2
                or len(files) != len(z.NameToInfo)):
            raise ValueError()
        if path.lower().endswith('.pptx'):
            result = slides(z)
        elif path.lower().endswith('.docx'):
            result = dict(body=text_hash(xml(z, 'word/document.xml')))
        else:
            result = dict(sheets=sum(tag(n) == 'sheet' for n in xml(z, 'xl/workbook.xml').iter()))
        for folder in ('media', 'embeddings'):
            result[folder] = sorted({digest(z.read(f)) for f in files if not f.is_dir()
                                     and f.file_size and f.filename.split('/')[1:2] == [folder]})
        return result


if __name__ == '__main__':
    try:
        print(json.dumps(inspect(sys.argv[1])))
    except Exception:
        print(json.dumps({'unavailable': True}))
